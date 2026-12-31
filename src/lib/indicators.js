import { STOCH } from './config.js'

function rsi(close, n) {
  const out = new Array(close.length).fill(null)
  let g = 0, l = 0
  for (let i = 1; i < close.length; i++) {
    const d = close[i] - close[i - 1], up = Math.max(d, 0), dn = Math.max(-d, 0)
    if (i <= n) { g += up / n; l += dn / n } else { g = (g * (n - 1) + up) / n; l = (l * (n - 1) + dn) / n }
    if (i >= n) out[i] = l === 0 ? 100 : 100 - 100 / (1 + g / l)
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
// Incrocio K/D nelle ultime 3 candele, come in RSI ALGO SYSTEM. ago = candele fa; inZone = dentro la zona, o a 5 punti.
export function crossOf(k, d) {
  const i = k.length - 1
  for (let j = i; j > i - 3 && j > 0; j--) {
    if (k[j] == null || d[j] == null || k[j - 1] == null || d[j - 1] == null) break
    if (k[j - 1] <= d[j - 1] && k[j] > d[j]) return { up: true, ago: i - j, inZone: k[j] <= STOCH.low + 5 }
    if (k[j - 1] >= d[j - 1] && k[j] < d[j]) return { up: false, ago: i - j, inZone: k[j] >= STOCH.high - 5 }
  }
  return null
}
export function stochRsi(candles) {
  const r = rsi(candles.map((c) => c.close), STOCH.rsi)
  const raw = []
  r.forEach((v, i) => {
    raw[i] = null
    if (i < STOCH.stoch - 1) return
    const w = r.slice(i - STOCH.stoch + 1, i + 1)
    if (w.includes(null)) return
    const lo = Math.min(...w), hi = Math.max(...w)
    raw[i] = hi === lo ? raw[i - 1] ?? 50 : ((v - lo) / (hi - lo)) * 100
  })
  const k = sma(raw, STOCH.k)
  return { k, d: sma(k, STOCH.d) }
}
