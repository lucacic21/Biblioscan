'use strict';
// Statistiche di prezzo (funzioni pure, testabili senza rete).

const r2 = x => Math.round(x * 100) / 100;
const r05 = x => Math.round(x * 2) / 2; // arrotonda ai 50 centesimi

function quantile(sorted, p) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

// Statistiche con scarto dei valori anomali (regola dell'IQR, solo se ci sono almeno 5 prezzi).
function summarize(values) {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return null;
  let kept = v;
  if (v.length >= 5) {
    const q1 = quantile(v, 0.25);
    const q3 = quantile(v, 0.75);
    const iqr = q3 - q1;
    kept = v.filter(x => x >= q1 - 1.5 * iqr && x <= q3 + 1.5 * iqr);
  }
  const sum = kept.reduce((a, b) => a + b, 0);
  return {
    count: kept.length,
    removed: v.length - kept.length,
    min: r2(kept[0]),
    p25: r2(quantile(kept, 0.25)),
    median: r2(quantile(kept, 0.5)),
    p75: r2(quantile(kept, 0.75)),
    max: r2(kept[kept.length - 1]),
    mean: r2(sum / kept.length)
  };
}

// Inserzioni che vendono più libri insieme (non confrontabili con il singolo volume).
const LOT_RE = /\b(lotto|stock|bundle|kit|collezione\s+completa|serie\s+completa|set\s+di|\d+\s*(libri|volumi|romanzi)|libri\s+(usati|vari|misti))\b/i;
function isLot(title) {
  return LOT_RE.test(String(title || ''));
}

function isNew(item) {
  const id = String(item.conditionId || '');
  if (id) return ['1000', '1500', '1750'].includes(id);
  const c = String(item.condition || '').toLowerCase();
  return /nuovo|new/.test(c) && !/usato|used|come nuovo|like new/.test(c);
}

// Moltiplicatori sul prezzo mediano dell'usato: sono una regola empirica (ipotesi), non un dato di mercato.
const CONDITION_FACTORS = { 'Nuovo': 1, 'Usato - Ottimo': 1, 'Usato - Buono': 0.85, 'Usato - Discreto': 0.7 };

function suggest(usedStats, newStats, condition) {
  const factor = CONDITION_FACTORS[condition] != null ? CONDITION_FACTORS[condition] : 1;
  const wantsNew = condition === 'Nuovo';
  const base = wantsNew && newStats && newStats.count >= 3 ? newStats : usedStats;
  if (!base || base.count < 3) return null;
  return {
    condition: condition || 'Usato - Ottimo',
    basis: base === newStats ? 'new' : 'used',
    factor,
    samples: base.count,
    quick: r05(base.p25 * factor),
    fair: r05(base.median * factor),
    ambitious: r05(base.p75 * factor)
  };
}

module.exports = { quantile, summarize, isLot, isNew, suggest, CONDITION_FACTORS, r05 };
