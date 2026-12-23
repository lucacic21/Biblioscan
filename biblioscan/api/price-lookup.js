'use strict';
// GET /api/price-lookup?isbn=...&title=...&authors=...&condition=...
// Cerca le inserzioni eBay attive (Browse API), scarta lotti e aste, calcola mediana e quartili
// per nuovo e usato, propone un prezzo di vendita e salva uno storico nell'archivio.
//
// Richiede EBAY_CLIENT_ID e EBAY_CLIENT_SECRET (gratuite su developer.ebay.com).
// ATTENZIONE: la Browse API mostra solo i prezzi RICHIESTI dalle inserzioni attive, non i venduti.
const { normalize } = require('./_lib/isbn');
const archive = require('./_lib/archive');
const { summarize, isLot, isNew, suggest } = require('./_lib/prices');

let cachedToken = null;
let tokenExpiry = 0;

async function getToken() {
  if (cachedToken && Date.now() < tokenExpiry) return cachedToken;
  const id = process.env.EBAY_CLIENT_ID;
  const secret = process.env.EBAY_CLIENT_SECRET;
  if (!id || !secret) {
    const e = new Error('Credenziali eBay mancanti (EBAY_CLIENT_ID / EBAY_CLIENT_SECRET)');
    e.code = 'no_credentials';
    throw e;
  }
  const res = await fetch('https://api.ebay.com/identity/v1/oauth2/token', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Authorization: 'Basic ' + Buffer.from(id + ':' + secret).toString('base64')
    },
    body: 'grant_type=client_credentials&scope=' + encodeURIComponent('https://api.ebay.com/oauth/api_scope')
  });
  if (!res.ok) throw new Error('Token eBay rifiutato (' + res.status + '): controlla Client ID/Secret e che siano di Production');
  const data = await res.json();
  cachedToken = data.access_token;
  tokenExpiry = Date.now() + Math.max((data.expires_in || 7200) - 60, 60) * 1000;
  return cachedToken;
}

async function ebaySearch(token, marketplace, params) {
  const url = new URL('https://api.ebay.com/buy/browse/v1/item_summary/search');
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  url.searchParams.set('limit', '50');
  const res = await fetch(url.toString(), {
    headers: { Authorization: 'Bearer ' + token, 'X-EBAY-C-MARKETPLACE-ID': marketplace }
  });
  if (!res.ok) {
    const t = await res.text();
    throw new Error('eBay ' + res.status + ': ' + t.slice(0, 160));
  }
  const data = await res.json();
  return data.itemSummaries || [];
}

function parseItems(raw) {
  const items = [];
  let lots = 0;
  let auctions = 0;
  for (const it of raw) {
    const price = it.price && Number(it.price.value);
    if (!Number.isFinite(price) || price <= 0) continue;
    const options = it.buyingOptions || [];
    if (options.length && !options.includes('FIXED_PRICE')) { auctions++; continue; }
    if (isLot(it.title)) { lots++; continue; }
    const ship = it.shippingOptions && it.shippingOptions[0] && it.shippingOptions[0].shippingCost;
    items.push({
      title: it.title,
      price,
      currency: it.price.currency,
      shipping: ship && Number.isFinite(Number(ship.value)) ? Number(ship.value) : null,
      condition: it.condition || '',
      isNew: isNew(it),
      url: it.itemWebUrl,
      image: it.image && it.image.imageUrl ? it.image.imageUrl.replace(/^http:\/\//i, 'https://') : null
    });
  }
  return { items, lots, auctions };
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const query = req.query || {};
  const n = normalize(query.isbn || '');
  const title = (query.title || '').toString().trim();
  const authors = (query.authors || '').toString().trim();
  const condition = (query.condition || 'Usato - Ottimo').toString();
  const marketplace = (query.marketplace || 'EBAY_IT').toString();

  if (!n && !title) {
    res.status(400).json({ error: 'Fornisci un ISBN valido oppure un titolo' });
    return;
  }

  const out = { isbn: n ? n.isbn13 : null, ebay: { available: false }, suggestion: null, previous: null, referencePrice: null, warnings: [] };
  const archiveOn = archive.enabled() && !!n;

  if (archiveOn) {
    try {
      const book = await archive.getBook(n.isbn13);
      if (book && book.newPrice != null) out.referencePrice = { amount: book.newPrice, currency: book.newPriceCurrency || 'EUR' };
      const snaps = await archive.lastSnapshots(n.isbn13, 1);
      if (snaps[0]) {
        out.previous = {
          checkedAt: snaps[0].checked_at,
          medianUsed: snaps[0].median_used == null ? null : Number(snaps[0].median_used),
          nUsed: snaps[0].n_used,
          currency: snaps[0].currency
        };
      }
    } catch (e) {
      out.warnings.push('Archivio: ' + e.message);
    }
  }

  try {
    const token = await getToken();
    const attempts = [];
    if (n) {
      attempts.push({ label: 'gtin', params: { gtin: n.isbn13 } });
      attempts.push({ label: 'isbn', params: { q: n.isbn13 } });
    }
    if (title) attempts.push({ label: 'titolo', params: { q: (title + ' ' + authors.split(',')[0]).trim() } });

    // Prova le ricerche in ordine (GTIN, ISBN come testo, titolo): si ferma alla prima che dà
    // almeno 3 inserzioni utili, altrimenti tiene quella con più risultati.
    let parsed = null;
    let used = null;
    for (const a of attempts) {
      const p = parseItems(await ebaySearch(token, marketplace, a.params));
      if (!parsed || p.items.length > parsed.items.length) { parsed = p; used = a.label; }
      if (parsed.items.length >= 3) break;
    }

    const items = parsed ? parsed.items : [];
    const usedStats = summarize(items.filter(i => !i.isNew).map(i => i.price));
    const newStats = summarize(items.filter(i => i.isNew).map(i => i.price));
    out.ebay = {
      available: true,
      queryUsed: used,
      currency: items[0] ? items[0].currency : 'EUR',
      used: usedStats,
      new: newStats,
      excluded: { lots: parsed ? parsed.lots : 0, auctions: parsed ? parsed.auctions : 0 },
      items: items.slice().sort((a, b) => a.price - b.price).slice(0, 8)
    };
    out.suggestion = suggest(usedStats, newStats, condition);

    if (archiveOn && (usedStats || newStats)) {
      try {
        const book = await archive.getBook(n.isbn13);
        if (book) {
          await archive.addSnapshot({
            isbn: n.isbn13,
            source: 'ebay',
            n_used: usedStats ? usedStats.count : 0,
            n_new: newStats ? newStats.count : 0,
            min_used: usedStats ? usedStats.min : null,
            median_used: usedStats ? usedStats.median : null,
            max_used: usedStats ? usedStats.max : null,
            median_new: newStats ? newStats.median : null,
            currency: out.ebay.currency
          });
        }
      } catch (e) {
        out.warnings.push('Storico prezzi non salvato: ' + e.message);
      }
    }
  } catch (e) {
    out.ebay = { available: false, reason: e.code === 'no_credentials' ? 'no_credentials' : 'error', message: e.message };
  }

  res.status(200).json(out);
};
