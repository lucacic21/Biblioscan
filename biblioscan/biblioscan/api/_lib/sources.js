'use strict';
// Fonti esterne gratuite per i dati dei libri: Google Books e Open Library.
const { normalize, to13 } = require('./isbn');

async function fetchJson(url, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) {
      const err = new Error('HTTP ' + res.status);
      err.status = res.status;
      throw err;
    }
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

function https(u) {
  return u ? String(u).replace(/^http:\/\//i, 'https://') : '';
}

function googleKeyParam() {
  return process.env.GOOGLE_BOOKS_API_KEY ? '&key=' + encodeURIComponent(process.env.GOOGLE_BOOKS_API_KEY) : '';
}

function pickIsbn13(identifiers) {
  for (const id of identifiers || []) {
    if (id.type === 'ISBN_13') {
      const n = normalize(id.identifier);
      if (n) return n.isbn13;
    }
  }
  for (const id of identifiers || []) {
    if (id.type === 'ISBN_10') {
      const n = normalize(id.identifier);
      if (n) return n.isbn13;
    }
  }
  return '';
}

function mapGoogle(item, isbnOverride) {
  const v = (item && item.volumeInfo) || {};
  const sale = (item && item.saleInfo) || {};
  const priceObj = sale.retailPrice || sale.listPrice || null;
  return {
    isbn: isbnOverride || pickIsbn13(v.industryIdentifiers),
    title: v.title || '',
    subtitle: v.subtitle || '',
    authors: (v.authors || []).join(', '),
    publisher: v.publisher || '',
    year: v.publishedDate ? String(v.publishedDate).slice(0, 4) : '',
    language: v.language || '',
    pageCount: v.pageCount || null,
    categories: (v.categories || []).join(', '),
    description: (v.description || '').slice(0, 2000),
    coverUrl: https(v.imageLinks && (v.imageLinks.thumbnail || v.imageLinks.smallThumbnail)),
    source: 'google_books',
    newPrice: priceObj && typeof priceObj.amount === 'number' ? priceObj.amount : null,
    newPriceCurrency: priceObj && priceObj.currencyCode ? priceObj.currencyCode : null
  };
}

async function googleByIsbn(isbn13) {
  const url = 'https://www.googleapis.com/books/v1/volumes?q=isbn:' + isbn13 + '&country=IT&maxResults=1' + googleKeyParam();
  const data = await fetchJson(url);
  if (!data.items || !data.items.length) return null;
  const book = mapGoogle(data.items[0], isbn13);
  return book.title ? book : null;
}

async function openLibraryByIsbn(isbn13) {
  const url = 'https://openlibrary.org/api/books?bibkeys=ISBN:' + isbn13 + '&format=json&jscmd=data';
  const data = await fetchJson(url);
  const e = data['ISBN:' + isbn13];
  if (!e || !e.title) return null;
  return {
    isbn: isbn13,
    title: e.title,
    subtitle: e.subtitle || '',
    authors: (e.authors || []).map(a => a.name).join(', '),
    publisher: (e.publishers && e.publishers[0] && e.publishers[0].name) || '',
    year: e.publish_date ? (String(e.publish_date).match(/\d{4}/) || [''])[0] : '',
    language: '',
    pageCount: e.number_of_pages || null,
    categories: (e.subjects || []).slice(0, 5).map(s => s.name).join(', '),
    description: '',
    coverUrl: https(e.cover && (e.cover.medium || e.cover.small)),
    source: 'open_library',
    newPrice: null,
    newPriceCurrency: null
  };
}

// Prova Google Books, poi Open Library. Un errore di una fonte (quota, rete) non blocca l'altra.
async function lookupExternal(isbn13) {
  const errors = [];
  try {
    const g = await googleByIsbn(isbn13);
    if (g) return { book: g, errors };
  } catch (e) {
    errors.push('Google Books: ' + e.message);
  }
  try {
    const o = await openLibraryByIsbn(isbn13);
    if (o) return { book: o, errors };
  } catch (e) {
    errors.push('Open Library: ' + e.message);
  }
  return { book: null, errors };
}

async function googleSearch(q, max = 5) {
  const url = 'https://www.googleapis.com/books/v1/volumes?q=' + encodeURIComponent(q) + '&country=IT&maxResults=' + max + googleKeyParam();
  const data = await fetchJson(url);
  const out = [];
  for (const item of data.items || []) {
    const b = mapGoogle(item);
    if (b.isbn && b.title) out.push(b);
  }
  return out;
}

module.exports = { lookupExternal, googleSearch, googleByIsbn, openLibraryByIsbn, mapGoogle, to13 };
