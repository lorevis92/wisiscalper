import { STOCH, TFS } from './config.js'

// Segnali di RSI ALGO SYSTEM, stesse regole e stessi numeri. Solo lettura dell'indicatore: qui non si tocca nessun ordine.
// 1. Confluenza: quanti timeframe sono nella stessa zona. Dal 60% "Zona di attenzione Long/Short", sotto "Confluenza parziale".
// 2. Zona di attenzione su un timeframe grande: K incrocia D dentro la zona (o a 5 punti), sull'ultima candela o su quella prima.
// 3. Allineamento 0-100: i timeframe in zona pesati, i lunghi di più; quelli nella zona opposta tolgono metà del loro peso.
const WEIGHTS = { '1m': 1, '3m': 1.5, '5m': 2, '15m': 3, '45m': 3.5, '1h': 4, '4h': 5, '1d': 6, '1w': 7 }
const TOTAL = Object.values(WEIGHTS).reduce((a, w) => a + w, 0)
const IN_ZONE_BASE = 0.85 // appena in zona vale l'85% del peso, il resto arriva verso 0 o 100
const OPPOSITE_PENALTY = 0.5
const SIGNAL_TFS = ['1d', '4h', '1h'] // vince il più grande
const SIGNAL_MAX_AGO = 1
const ATTENTION = 0.6 // quota di timeframe nella stessa zona
const STRONG_SCORE = 0.6

export const zoneOf = (k) => (k == null ? '' : k >= STOCH.high ? 'high' : k <= STOCH.low ? 'low' : '')
// Quanto è estremo: da -1 (100, ipercomprato) a 1 (0, ipervenduto).
export const stochSignal = (k) => (k == null ? 0 : k < STOCH.low ? (STOCH.low - k) / STOCH.low : k > STOCH.high ? (STOCH.high - k) / (100 - STOCH.high) : 0)
// Luce di un timeframe: si accende già sul bordo della zona (22%) e cresce verso l'estremo.
export const ringSignal = (k) => { const z = zoneOf(k); return z ? (z === 'low' ? 1 : -1) * (0.22 + 0.78 * Math.abs(stochSignal(k))) : 0 }
// Incrocio fresco dentro la zona: vale per il lampo dorato di un grafico e per la zona di attenzione.
export const freshCross = (r) => !!r?.cross?.inZone && r.cross.ago <= SIGNAL_MAX_AGO

// read: { '1m': { k, d, cross }, ... }, i timeframe senza dati non contano.
export function signalsOf(read) {
  const ready = TFS.map((t) => t.id).filter((id) => read[id]?.k != null && read[id].d != null)
  const n = { low: 0, high: 0 }, weight = { low: 0, high: 0 }
  let kUp = 0
  for (const id of ready) {
    const { k, d } = read[id], zone = zoneOf(k)
    if (k > d) kUp++
    if (zone) { n[zone]++; weight[zone] += WEIGHTS[id] * (IN_ZONE_BASE + (1 - IN_ZONE_BASE) * Math.abs(stochSignal(k))) }
  }
  const side = n.low >= n.high ? 'low' : 'high', other = side === 'low' ? 'high' : 'low'
  const zone = !weight.low && !weight.high ? '' : weight.low >= weight.high ? 'low' : 'high' // dominante per peso: punteggio e trend
  const score = zone ? Math.min(1, Math.max(0, (weight[zone] - OPPOSITE_PENALTY * weight[zone === 'low' ? 'high' : 'low']) / TOTAL)) : 0
  const tf = SIGNAL_TFS.find((id) => ready.includes(id) && freshCross(read[id]))
  return {
    ready: ready.length, total: TFS.length, side, count: n[side], others: n[other], kUp,
    level: !ready.length ? 'wait' : !n[side] ? 'none' : n[side] / ready.length >= ATTENTION ? 'attention' : 'partial',
    zone, score, strong: score >= STRONG_SCORE,
    cross: tf ? { tf, side: read[tf].cross.up ? 'low' : 'high' } : null,
  }
}
