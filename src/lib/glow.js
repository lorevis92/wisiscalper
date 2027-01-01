import { TFS } from './config.js'
import { pnlAt } from './calc.js'
import { candles, onCandles } from './feed.js'
import { EMA, trendOf } from './ema.js'
import { crossOf, stochRsi } from './indicators.js'
import { signalsOf } from './signals.js'
import { createStore, settings } from './store.js'

// Candele su cui si legge lo Stoch RSI: di partenza solo quelle chiuse (l'ultima della lista è in corso).
export const rsiBars = (list) => (settings.get().rsiMode === 'live' ? list : list.slice(0, -1))

// Stoch RSI attuale (k, e in read anche D e incrocio) e trend sul 4h. Stoch RSI attuale di ogni timeframe: calcolato qui una volta sola, al massimo ogni secondo, per lista, striscia e bordi.
export const stoch = createStore({ symbol: null, k: {}, read: {}, trend: null, signals: signalsOf({}) })
export function watchStoch(symbol) {
  const calc = () => {
    const k = {}, read = {}
    for (const t of TFS) {
      const s = stochRsi(rsiBars(candles(symbol, t.id)))
      k[t.id] = s.k.at(-1)
      read[t.id] = { k: s.k.at(-1), d: s.d.at(-1), cross: crossOf(s.k, s.d) }
    }
    stoch.set({ symbol, k, read, signals: signalsOf(read), trend: trendOf(symbol, candles(symbol, EMA.trendTf)) })
  }
  calc()
  let wait = null
  const off = onCandles((s) => { if (s === symbol) wait ??= setTimeout(() => { wait = null; calc() }, 1000) })
  return () => { off(); clearTimeout(wait) }
}

// Zona dominante (signals.js) letta insieme al trend, come in RSI ALGO SYSTEM.
export function trendText(zone, trend) {
  if (trend == null) return null
  const up = trend > 0
  if (!trend || !zone) return { tone: trend ? (up ? 'up' : 'down') : '', text: trend ? `Trend ${up ? 'rialzista' : 'ribassista'} sul ${EMA.trendTf}` : `Prezzo sulla EMA 200 del ${EMA.trendTf}` }
  if (zone === 'low') return up ? { tone: 'up', text: 'Ipervenduto in trend rialzista' } : { tone: 'caution', text: 'Ipervenduto, ma trend ribassista · rischio alto' }
  return up ? { tone: 'strong', text: 'Forte spinta rialzista · ipercomprato' } : { tone: 'down', text: 'Ipercomprato in trend ribassista' }
}

// Forza della luce da -1 a 1: negativa = perdita, positiva = guadagno, 0 = spenta (per lo Stoch RSI: ringSignal).
// Cresce col ritorno sul margine: circa un terzo al 2%, due terzi al 5%, quasi piena dal 15%.
export function posSignal(pos, px) {
  const r = pos && px ? pnlAt(pos, pos.side === 1 ? px.bid : px.ask) / pos.margin : NaN
  return Number.isFinite(r) ? Math.sign(r) * (1 - Math.exp(-Math.abs(r) / 0.05)) : 0
}
