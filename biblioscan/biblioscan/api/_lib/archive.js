'use strict';
// Archivio ISBN su Supabase (Postgres) tramite REST. Se SUPABASE_URL e
// SUPABASE_SERVICE_ROLE_KEY non sono impostate l'archivio è semplicemente disattivato
// e l'app continua a funzionare con le sole fonti esterne.

function enabled() {
  return !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

async function sb(path, { method = 'GET', body, headers = {} } = {}) {
  const base = process.env.SUPABASE_URL.replace(/\/+$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const res = await fetch(base + '/rest/v1/' + path, {
    method,
    headers: Object.assign({
      apikey: key,
      Authorization: 'Bearer ' + key,
      'Content-Type': 'application/json'
    }, headers),
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error('Supabase ' + res.status + ': ' + text.slice(0, 200));
  }
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  return { data, headers: res.headers };
}

function fromRow(r) {
  if (!r) return null;
  return {
    isbn: r.isbn,
    title: r.title || '',
    subtitle: r.subtitle || '',
    authors: r.authors || '',
    publisher: r.publisher || '',
    year: r.year || '',
    language: r.language || '',
    pageCount: r.page_count || null,
    categories: r.categories || '',
    description: r.description || '',
    coverUrl: r.cover_url || '',
    source: r.source || 'archive',
    newPrice: r.new_price == null ? null : Number(r.new_price),
    newPriceCurrency: r.new_price_currency || null,
    updatedAt: r.updated_at || null
  };
}

function toRow(b) {
  return {
    isbn: b.isbn,
    title: b.title || '',
    subtitle: b.subtitle || null,
    authors: b.authors || null,
    publisher: b.publisher || null,
    year: b.year || null,
    language: b.language || null,
    page_count: b.pageCount || null,
    categories: b.categories || null,
    description: b.description || null,
    cover_url: b.coverUrl || null,
    source: b.source || 'manual',
    new_price: b.newPrice == null ? null : b.newPrice,
    new_price_currency: b.newPriceCurrency || null,
    updated_at: new Date().toISOString()
  };
}

async function getBook(isbn13) {
  const { data } = await sb('books?isbn=eq.' + encodeURIComponent(isbn13) + '&select=*&limit=1');
  return fromRow(data && data[0]);
}

async function upsertBook(book) {
  const { data } = await sb('books?on_conflict=isbn', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: toRow(book)
  });
  return fromRow(data && data[0]);
}

async function deleteBook(isbn13) {
  await sb('books?isbn=eq.' + encodeURIComponent(isbn13), { method: 'DELETE' });
}

function sanitizeTerm(t) {
  return String(t || '').replace(/[,()*%\\"]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

async function search(term, limit = 10) {
  const t = sanitizeTerm(term);
  if (!t) return [];
  const enc = encodeURIComponent(t);
  const digits = t.replace(/[^0-9X]/gi, '');
  const parts = ['title.ilike.*' + enc + '*', 'authors.ilike.*' + enc + '*'];
  if (digits.length >= 4) parts.push('isbn.like.*' + encodeURIComponent(digits) + '*');
  const { data } = await sb('books?select=*&or=(' + parts.join(',') + ')&order=updated_at.desc&limit=' + limit);
  return (data || []).map(fromRow);
}

async function list(limit = 25, offset = 0) {
  const { data, headers } = await sb(
    'books?select=*&order=updated_at.desc&limit=' + limit + '&offset=' + offset,
    { headers: { Prefer: 'count=exact' } }
  );
  const range = headers.get('content-range') || '';
  const total = Number((range.split('/')[1] || '').replace(/[^0-9]/g, '')) || (data || []).length;
  return { items: (data || []).map(fromRow), total };
}

async function lastSnapshots(isbn13, n = 5) {
  const { data } = await sb('price_snapshots?isbn=eq.' + encodeURIComponent(isbn13) + '&order=checked_at.desc&limit=' + n);
  return data || [];
}

async function addSnapshot(row) {
  await sb('price_snapshots', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: row });
}

module.exports = { enabled, getBook, upsertBook, deleteBook, search, list, lastSnapshots, addSnapshot, fromRow, toRow, sanitizeTerm };
