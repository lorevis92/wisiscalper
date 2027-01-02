import { MARKETS } from './config.js'
import { roundTo } from './num.js'

export const pnlAt = (pos, price) => (price - pos.entry) * pos.side * pos.qty
 // in $
export const moveAt = (pos, price) => ((price - pos.entry) / pos.entry) * 100 * pos.side // in % dell'asset, positivo se a favore

// Distanza in % dal prezzo -> prezzo, e viceversa. kind: 'sl' | 'tp'
export const levelFromPct = (symbol, kind, side, ref, pct) =>
  roundTo(ref * (1 + ((kind === 'tp' ? side : -side) * pct) / 100), MARKETS[symbol].pd)
export const pctFromLevel = (kind, side, ref, price) => ((price - ref) / ref) * 100 * (kind === 'tp' ? side : -side)

export function qtyFor(symbol, usdSize, price) {
  const f = 10 ** MARKETS[symbol].sd
  return Math.floor((usdSize / price) * f + 1e-6) / f
}

// Prezzo di liquidazione: dove il margine rimasto scende al mantenimento.
export function liquidation(symbol, { side, qty, entry, backing }) {
  if (!(qty > 0)) return null
  const p = (side * qty * entry - backing) / (qty * (side - MARKETS[symbol].mm))
  return p > 0 && Number.isFinite(p) ? p : null
}

// Il prezzo da cui misurare lo stop: tra quello di uscita e il mark price (su cui scatta) il più vicino allo stop.
export const behind = (side, px) => (side === 1 ? Math.min(px.bid, px.mark) : Math.max(px.ask, px.mark))
// Stop "even" e "plus" = `dist` % oltre l'entrata, in guadagno (0 = all'entrata); altrimenti `dist` % dietro il prezzo: sotto nel long, sopra nello short.
// Si arrotonda a favore: i pareggi non rendono mai meno del dovuto, gli altri non si avvicinano mai al prezzo.
export function stopAt(pos, kind, px, dist) {
  const f = 10 ** MARKETS[pos.symbol].pd
  const fromEntry = kind === 'even' || kind === 'plus'
  const raw = fromEntry ? pos.entry * (1 + (pos.side * dist) / 100) : behind(pos.side, px) * (1 - (pos.side * dist) / 100)
  if (!(raw > 0)) return null
  const up = fromEntry === (pos.side === 1)
  return (up ? Math.ceil(raw * f - 1e-6) : Math.floor(raw * f + 1e-6)) / f
}

// Un livello è valido se non scatterebbe subito. Restituisce un messaggio o null.
export function levelError(kind, side, price, live, liq) {
  if (!(price > 0)) return 'Valore non valido'
  const now = kind === 'sl' ? (side === 1 ? Math.min(live.bid, live.mark) : Math.max(live.ask, live.mark))
    : side === 1 ? Math.max(live.ask, live.mark) : Math.min(live.bid, live.mark)
  const wrong = kind === 'sl' ? (price - now) * side >= 0 : (price - now) * side <= 0
  if (wrong) return kind === 'sl' ? `Lo stop va ${side === 1 ? 'sotto' : 'sopra'} il prezzo attuale` : `Il take profit va ${side === 1 ? 'sopra' : 'sotto'} il prezzo attuale`
  if (kind === 'sl' && liq && (price - liq) * side <= 0) return 'Lo stop è oltre la liquidazione: abbassa la leva o avvicinalo'
  return null
}
