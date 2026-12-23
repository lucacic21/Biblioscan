'use strict';
// GET /api/book-lookup?isbn=...   -> dati del libro (archivio prima, poi fonti esterne; salva in archivio)
// GET /api/book-lookup?q=...      -> ricerca per titolo/autore (archivio + Google Books), elenco di candidati
const { normalize } = require('./_lib/isbn');
const archive = require('./_lib/archive');
const { lookupExternal, googleSearch } = require('./_lib/sources');

async function byIsbn(isbn13) {
  const warnings = [];
  if (archive.enabled()) {
    try {
      const hit = await archive.getBook(isbn13);
      if (hit) return { status: 200, body: { found: true, from: 'archive', archived: true, book: hit, warnings } };
    } catch (e) {
      warnings.push('Archivio non raggiungibile: ' + e.message);
    }
  }

  const { book, errors } = await lookupExternal(isbn13);
  warnings.push(...errors);
  if (!book) return { status: 200, body: { found: false, isbn: isbn13, archived: false, warnings } };

  let archived = false;
  if (archive.enabled()) {
    try {
      await archive.upsertBook(book);
      archived = true;
    } catch (e) {
      warnings.push('Salvataggio in archivio non riuscito: ' + e.message);
    }
  }
  return { status: 200, body: { found: true, from: book.source, archived, book, warnings } };
}

async function byText(q) {
  const warnings = [];
  const results = [];
  const seen = new Set();
  const push = (b, from) => {
    if (!b.isbn || seen.has(b.isbn)) return;
    seen.add(b.isbn);
    results.push({ isbn: b.isbn, title: b.title, authors: b.authors, publisher: b.publisher, year: b.year, coverUrl: b.coverUrl, from });
  };

  if (archive.enabled()) {
    try {
      (await archive.search(q, 8)).forEach(b => push(b, 'archive'));
    } catch (e) {
      warnings.push('Archivio non raggiungibile: ' + e.message);
    }
  }
  try {
    (await googleSearch(q, 6)).forEach(b => push(b, 'google_books'));
  } catch (e) {
    warnings.push('Google Books: ' + e.message);
  }
  return { status: 200, body: { results, warnings } };
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const query = req.query || {};
  try {
    const raw = (query.isbn || '').toString().trim();
    const q = (query.q || '').toString().trim();

    if (raw) {
      const n = normalize(raw);
      if (!n) {
        res.status(400).json({ found: false, error: 'ISBN non valido: controlla le cifre (deve essere un ISBN-13 che inizia per 978/979, oppure un ISBN-10, con il check digit corretto).' });
        return;
      }
      const out = await byIsbn(n.isbn13);
      res.status(out.status).json(out.body);
      return;
    }

    if (q) {
      const asIsbn = normalize(q);
      if (asIsbn) {
        const out = await byIsbn(asIsbn.isbn13);
        res.status(out.status).json(out.body);
        return;
      }
      const out = await byText(q);
      res.status(out.status).json(out.body);
      return;
    }

    res.status(400).json({ found: false, error: 'Fornisci ?isbn= oppure ?q=' });
  } catch (e) {
    res.status(500).json({ found: false, error: 'Errore interno: ' + (e && e.message ? e.message : e) });
  }
};
