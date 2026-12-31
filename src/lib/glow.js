import { STOCH, TFS } from './config.js'
import { pnlAt } from './calc.js'
import { candles, onCandles } from './feed.js'
import { EMA, trendOf } from './ema.js'
import { crossOf, stochRsi } from './indicators.js'
import { createStore, settings } from './store.js'

// Candele su cui si legge lo Stoch RSI: di partenza solo quelle chiuse (l'ultima della lista è in corso).
export const rsiBars = (list) => (settings.get().rsiMode === 'live' ? list : list.slice(0, -1))

// Stoch RSI attuale (k, e in read anche D e incrocio) e trend sul 4h. Stoch RSI attuale di ogni timeframe: calcolato qui una volta sola, al massimo ogni secondo, per lista, striscia e bordi.
export const stoch = createStore({ symbol: null, k: {}, read: {}, trend: null })
export function watchStoch(symbol) {
  const calc = () => {
    const k = {}, read = {}
    for (const t of TFS) {
      const s = stochRsi(rsiBars(candles(symbol, t.id)))
      k[t.id] = s.k.at(-1)
      read[t.id] = { k: s.k.at(-1), d: s.d.at(-1), cross: crossOf(s.k, s.d) }
    }
    stoch.set({ symbol, k, read, trend: trendOf(symbol, candles(symbol, EMA.trendTf)) })
  }
  calc()
  let wait = null
  const off = onCandles((s) => { if (s === symbol) wait ??= setTimeout(() => { wait = null; calc() }, 1000) })
  return () => { off(); clearTimeout(wait) }
}

export const zoneOf = (k) => (k == null ? '' : k >= STOCH.high ? 'high' : k <= STOCH.low ? 'low' : '')

// Zona dominante e frase col trend, come in RSI ALGO SYSTEM: i timeframe lunghi pesano di più, e di più se K è estremo.
const WEIGHTS = { '1m': 1, '3m': 1.5, '5m': 2, '15m': 3, '45m': 3.5, '1h': 4, '4h': 5, '1d': 6 }
export function trendText(k, trend) {
  if (trend == null) return null
  let low = 0, high = 0
  for (const id in WEIGHTS) {
    const v = WEIGHTS[id] * (0.85 + 0.15 * Math.abs(stochSignal(k[id])))
    if (zoneOf(k[id]) === 'low') low += v
    if (zoneOf(k[id]) === 'high') high += v
  }
  const up = trend > 0
  if (!trend || (!low && !high)) return { tone: trend ? (up ? 'up' : 'down') : '', text: trend ? `Trend ${up ? 'rialzista' : 'ribassista'} sul ${EMA.trendTf}` : `Prezzo sulla EMA 200 del ${EMA.trendTf}` }
  if (low >= high) return up ? { tone: 'up', text: 'Ipervenduto in trend rialzista' } : { tone: 'caution', text: 'Ipervenduto, ma trend ribassista · rischio alto' }
  return up ? { tone: 'strong', text: 'Forte spinta rialzista · ipercomprato' } : { tone: 'down', text: 'Ipercomprato in trend ribassista' }
}

// Forza del segnale da -1 a 1: negativa = ipercomprato o perdita, positiva = ipervenduto o guadagno, 0 = luce spenta.
export const stochSignal = (k) => (k == null ? 0 : k < STOCH.low ? (STOCH.low - k) / STOCH.low : k > STOCH.high ? (STOCH.high - k) / (100 - STOCH.high) : 0)
// Cresce col ritorno sul margine: circa un terzo al 2%, due terzi al 5%, quasi piena dal 15%.
export function posSignal(pos, px) {
  const r = pos && px ? pnlAt(pos, pos.side === 1 ? px.bid : px.ask) / pos.margin : NaN
  return Number.isFinite(r) ? Math.sign(r) * (1 - Math.exp(-Math.abs(r) / 0.05)) : 0
}
