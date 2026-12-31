const cache = {}
const nf = (d) => (cache[d] ??= new Intl.NumberFormat('it-IT', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always' }))

export const fmt = (n, d = 2) => (Number.isFinite(n) ? nf(d).format(n) : '—')
export const signed = (n, d = 2) => (Number.isFinite(n) ? (n < 0 ? '−' : '+') + nf(d).format(Math.abs(n)) : '—')
// K e D: un decimale sotto 10, altrimenti intero.
export const kText = (v) => (v == null ? '–' : fmt(v, v < 10 ? 1 : 0))
export const usd = (n, d = 2) => (Number.isFinite(n) ? `${signed(n, d)} $` : '—')
export const pct = (n, d = 2) => (Number.isFinite(n) ? `${signed(n, d)}%` : '—')

// Legge un numero scritto all'italiana o all'inglese. thousands: "1.000" vale mille (margini e prezzi, non percentuali).
export function parseNum(text, { thousands = false } = {}) {
  let s = String(text ?? '').replace(/[\s$%']/g, '')
  if (!s) return NaN
  if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '')
  else if (s.includes(',')) s = s.replace(',', '.')
  else if (thousands && /^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '')
  return /^\d*\.?\d*$/.test(s) && s !== '.' ? Number(s) : NaN
}
// Testo per un campo modificabile: virgola decimale, senza separatore delle migliaia.
export const toInput = (n, d) => (Number.isFinite(n) ? String(Number(n.toFixed(d))).replace('.', ',') : '')
export const roundTo = (n, d) => Number(n.toFixed(d))
