import { STOCH } from './config.js'

function rsi(close, n) {
  const out = new Array(close.length).fill(null)
  let g = 0, l = 0
  for (let i = 1; i < close.length; i++) {
    const d = close[i] - close[i - 1], up = Math.max(d, 0), dn = Math.max(-d, 0)
    if (i <= n) { g += up / n; l += dn / n } else { g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n }
    if (i >= n) out[i] = l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l)
  }
  return out
}
function sma(v, n) {
  return v.map((_, i) => {
    if (i < n - 1) return null
    let s = 0
    for (let j = i - n + 1; j <= i; j++) { if (v[j] == null) return null; s += v[j] }
    return s / n
  })
}
export function stochRsi(candles) {
  const r = rsi(candles.map((c) => c.close), STOCH.rsi)
  const raw = r.map((v, i) => {
    if (i < STOCH.stoch - 1) return null
    const w = r.slice(i - STOCH.stoch + 1, i + 1)
    if (w.includes(null)) return null
    const lo = Math.min(...w), hi = Math.max(...w)
    return hi === lo ? 50 : ((v - lo) / (hi - lo)) * 100
  })
  const k = sma(raw, STOCH.k)
  return { k, d: sma(k, STOCH.d) }
}
