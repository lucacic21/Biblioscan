'use strict';
// Gestione dell'archivio ISBN.
//   GET    /api/archive?q=&limit=&offset=     elenco / ricerca (pubblico, sono solo dati bibliografici)
//   POST   /api/archive {action:'upsert', book}      salva/corregge un libro        (richiede chiave admin)
//   POST   /api/archive {action:'import', isbns:[]}  importa fino a 25 ISBN per volta (richiede chiave admin)
//   DELETE /api/archive?isbn=                 elimina un libro                        (richiede chiave admin)
// La chiave admin è la variabile ARCHIVE_ADMIN_KEY, inviata nell'header x-admin-key.
const crypto = require('crypto');
const { normalize } = require('./_lib/isbn');
const archive = require('./_lib/archive');
const { lookupExternal } = require('./_lib/sources');

function checkAdmin(req) {
  const expected = process.env.ARCHIVE_ADMIN_KEY;
  if (!expected) return { ok: false, status: 503, error: 'ARCHIVE_ADMIN_KEY non impostata su Vercel: le modifiche all\'archivio sono disattivate.' };
  const got = String((req.headers && (req.headers['x-admin-key'] || req.headers['X-Admin-Key'])) || '');
  const a = Buffer.from(got);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false, status: 401, error: 'Chiave admin errata.' };
  return { ok: true };
}

async function pool(items, size, worker) {
  const out = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const i = next++;
      out[i] = await worker(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, run));
  return out;
}

async function importOne(raw) {
  const n = normalize(raw);
  if (!n) return { input: String(raw), status: 'invalid' };
  try {
    const existing = await archive.getBook(n.isbn13);
    if (existing) return { isbn: n.isbn13, status: 'exists', title: existing.title };
    const { book, errors } = await lookupExternal(n.isbn13);
    if (!book) return { isbn: n.isbn13, status: 'not_found', detail: errors.join('; ') || undefined };
    book.source = 'import';
    await archive.upsertBook(book);
    return { isbn: n.isbn13, status: 'added', title: book.title };
  } catch (e) {
    return { isbn: n.isbn13, status: 'error', detail: e.message };
  }
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!archive.enabled()) {
    res.status(503).json({ error: 'Archivio non configurato: imposta SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY su Vercel (vedi README).' });
    return;
  }

  try {
    if (req.method === 'GET') {
      const q = ((req.query && req.query.q) || '').toString().trim();
      const limit = Math.min(Math.max(parseInt(req.query && req.query.limit, 10) || 25, 1), 100);
      const offset = Math.max(parseInt(req.query && req.query.offset, 10) || 0, 0);
      if (q) {
        const items = await archive.search(q, limit);
        res.status(200).json({ items, total: items.length, query: q });
      } else {
        res.status(200).json(await archive.list(limit, offset));
      }
      return;
    }

    const auth = checkAdmin(req);
    if (!auth.ok) {
      res.status(auth.status).json({ error: auth.error });
      return;
    }

    if (req.method === 'DELETE') {
      const n = normalize((req.query && req.query.isbn) || '');
      if (!n) { res.status(400).json({ error: 'ISBN non valido' }); return; }
      await archive.deleteBook(n.isbn13);
      res.status(200).json({ ok: true, isbn: n.isbn13 });
      return;
    }

    if (req.method === 'POST') {
      const body = req.body || {};
      if (body.action === 'upsert') {
        const b = body.book || {};
        const n = normalize(b.isbn);
        if (!n) { res.status(400).json({ error: 'ISBN non valido' }); return; }
        if (!String(b.title || '').trim()) { res.status(400).json({ error: 'Il titolo è obbligatorio' }); return; }
        // Aggiornamento parziale: i campi non inviati restano quelli già in archivio.
        const existing = await archive.getBook(n.isbn13);
        const sent = {};
        Object.keys(b).forEach(k => { if (b[k] !== undefined) sent[k] = b[k]; });
        const merged = Object.assign({}, existing || {}, sent, { isbn: n.isbn13, source: b.source || (existing && existing.source) || 'manual' });
        const saved = await archive.upsertBook(merged);
        res.status(200).json({ ok: true, book: saved });
        return;
      }
      if (body.action === 'import') {
        const list = Array.isArray(body.isbns) ? body.isbns : [];
        if (list.length === 0) { res.status(400).json({ error: 'Nessun ISBN da importare' }); return; }
        if (list.length > 25) { res.status(400).json({ error: 'Massimo 25 ISBN per richiesta: l\'app invia i lotti in automatico.' }); return; }
        const results = await pool(list, 4, importOne);
        const summary = results.reduce((acc, r) => { acc[r.status] = (acc[r.status] || 0) + 1; return acc; }, {});
        res.status(200).json({ ok: true, summary, results });
        return;
      }
      res.status(400).json({ error: 'Azione non riconosciuta' });
      return;
    }

    res.status(405).json({ error: 'Metodo non consentito' });
  } catch (e) {
    res.status(500).json({ error: 'Errore interno: ' + (e && e.message ? e.message : e) });
  }
};
