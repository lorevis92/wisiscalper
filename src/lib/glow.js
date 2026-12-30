import { STOCH, TFS } from './config.js'
import { pnlAt } from './calc.js'
import { candles, onCandles } from './feed.js'
import { stochRsi } from './indicators.js'
import { createStore } from './store.js'

// Stoch RSI attuale di ogni timeframe: calcolato qui una volta sola, al massimo ogni secondo, per lista, striscia e bordi.
export const stoch = createStore({ symbol: null, k: {} })
export function watchStoch(symbol) {
  const calc = () => stoch.set({ symbol, k: Object.fromEntries(TFS.map((t) => [t.id, stochRsi(candles(symbol, t.id)).k.at(-1)])) })
  calc()
  let wait = null
  const off = onCandles((s) => { if (s === symbol) wait ??= setTimeout(() => { wait = null; calc() }, 1000) })
  return () => { off(); clearTimeout(wait) }
}

export const zoneOf = (k) => (k == null ? '' : k >= STOCH.high ? 'high' : k <= STOCH.low ? 'low' : '')

// Forza del segnale da -1 a 1: negativa = ipercomprato o perdita, positiva = ipervenduto o guadagno, 0 = luce spenta.
export const stochSignal = (k) => (k == null ? 0 : k < STOCH.low ? (STOCH.low - k) / STOCH.low : k > STOCH.high ? (STOCH.high - k) / (100 - STOCH.high) : 0)
// Cresce col ritorno sul margine: circa un terzo al 2%, due terzi al 5%, quasi piena dal 15%.
export function posSignal(pos, px) {
  const r = pos && px ? pnlAt(pos, pos.side === 1 ? px.bid : px.ask) / pos.margin : NaN
  return Number.isFinite(r) ? Math.sign(r) * (1 - Math.exp(-Math.abs(r) / 0.05)) : 0
}
