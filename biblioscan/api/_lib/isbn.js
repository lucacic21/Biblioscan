'use strict';
// Utilità ISBN condivise dalle funzioni serverless.
// Un ISBN è accettato solo se ha il check digit corretto: questo scarta le letture
// sbagliate del barcode (cifre scambiate, EAN di altri prodotti, prezzi, ecc.).

function clean(raw) {
  return String(raw == null ? '' : raw).toUpperCase().replace(/[^0-9X]/g, '');
}

function check13(d) {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += (i % 2 === 0 ? 1 : 3) * Number(d[i]);
  return (10 - (sum % 10)) % 10;
}

function isValid13(d) {
  return /^97[89]\d{10}$/.test(d) && Number(d[12]) === check13(d);
}

function isValid10(d) {
  if (!/^\d{9}[\dX]$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const v = d[i] === 'X' ? 10 : Number(d[i]);
    sum += (10 - i) * v;
  }
  return sum % 11 === 0;
}

function to13(d10) {
  const base = '978' + d10.slice(0, 9);
  return base + check13(base + '0');
}

function to10(d13) {
  if (!/^978\d{10}$/.test(d13)) return null;
  const core = d13.slice(3, 12);
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += (10 - i) * Number(core[i]);
  const c = (11 - (sum % 11)) % 11;
  return core + (c === 10 ? 'X' : String(c));
}

// Restituisce { isbn13, isbn10 } oppure null se il codice non è un ISBN valido.
function normalize(raw) {
  const d = clean(raw);
  if (d.length === 13 && isValid13(d)) return { isbn13: d, isbn10: to10(d) };
  if (d.length === 10 && isValid10(d)) {
    const d13 = to13(d);
    return { isbn13: d13, isbn10: d };
  }
  return null;
}

module.exports = { clean, normalize, isValid13, isValid10, to13, to10, check13 };
