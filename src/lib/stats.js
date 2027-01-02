// Statistiche in $ e in %. Conti puri: niente rete e niente ordini. Quello che non si può calcolare bene resta null, con il motivo.
import { moveAt } from './calc.js'

const HOUR = 3600000
// Mezzanotte di oggi, ora svizzera (anche nei giorni del cambio d'ora).
export function zurichMidnight(now = Date.now()) {
  const clock = (t) => Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Zurich', hourCycle: 'h23', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(t).map((p) => [p.type, +p.value]))
  const c = clock(now), t = Math.floor(now / 1000) * 1000 - (c.hour * 3600 + c.minute * 60 + c.second) * 1000
  const h = clock(t).hour
  return h === 0 ? t : h > 12 ? t + (24 - h) * HOUR : t - h * HOUR
}
// 7 giorni: dall'ora piena di 7 giorni fa, perché Lighter dà un punto all'ora.
const weekAgo = (now) => Math.floor(now / HOUR) * HOUR - 7 * 24 * HOUR

// Operazioni vinte, guadagno medio e perdita media in % dell'asset.
export function tally(list) {
  const known = list.filter((o) => Number.isFinite(o.pnl)), won = known.filter((o) => o.pnl > 0), lost = known.filter((o) => o.pnl < 0)
  const mean = (l) => (l.length ? l.reduce((a, o) => a + moveAt(o, o.exit), 0) / l.length : null)
  return { count: list.length, known: known.length, won: won.length, rate: known.length ? (won.length / known.length) * 100 : null, gain: mean(won), loss: mean(lost), total: known.length ? known.reduce((a, o) => a + o.pnl, 0) : null }
}

/* ---------- Prova: il saldo cambia solo quando un'operazione chiude ---------- */
// history dalla più recente. `before` = saldo prima della chiusura; nelle operazioni salvate prima si ricava all'indietro.
export function paperStats({ balance, history, start }, now = Date.now()) {
  let after = balance
  const list = history.map((h) => {
    const before = h.before ?? after - h.pnl
    after = before
    return { ...h, before, share: before > 0 ? (h.pnl / before) * 100 : null }
  })
  const whole = Math.abs(after - start) < 0.01 // ci sono tutte, dal saldo di partenza
  const since = (from) => {
    const first = list.filter((h) => h.at >= from).at(-1)
    if (first && !whole && list.at(-1).at >= from) return { why: 'mancano le operazioni più vecchie' }
    const base = first ? first.before : balance
    return { money: balance - base, pct: base > 0 ? ((balance - base) / base) * 100 : null }
  }
  return { list, periods: { today: since(zurichMidnight(now)), week: since(weekAgo(now)), all: { money: balance - start, pct: ((balance - start) / start) * 100 } } }
}

/* ---------- Reale: punti orari (ultimi 10 giorni) e giornalieri di Lighter ---------- */
// Punto: [ms, guadagno totale, entrate totali, uscite totali]. Patrimonio = guadagno + entrate - uscite: depositi e prelievi restano a parte.
const worth = (p) => p[1] + p[2] - p[3]
const flat = (a, b) => Math.abs(a[2] - b[2]) < 0.005 && Math.abs(a[3] - b[3]) < 0.005

// Crescita in %: si moltiplicano le crescite tra un punto e il successivo, ognuna sul patrimonio di quel momento.
// Così un deposito o un prelievo non sembra un guadagno o una perdita.
function growth(points) {
  let f = 1
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], gain = b[1] - a[1]
    if (Math.abs(gain) < 1e-6) continue
    const base = worth(a) + b[2] - a[2]
    if (!(base > 0) || gain <= -base) return null
    f *= 1 + gain / base
  }
  return (f - 1) * 100
}

// wealth = { points, first, floating }: first = primo giorno (ms), floating = guadagno in corso. open = posizioni aperte (openedAt può mancare).
export function realStats({ wealth, list, open, since }, now = Date.now()) {
  if (!wealth?.points.length) return { list: list.map((o) => ({ ...o, share: null })), periods: null }
  // Posizione aperta su Lighter ma non tra le esecuzioni lette: è aperta da prima, non si sa da quando.
  if (wealth.held > open.length) open = [...open, { openedAt: null }]
  const { points, first, floating } = wealth, last = points.at(-1)
  const calm = [last[0], last[1] - floating, last[2], last[3]] // il guadagno in corso non conta finché non chiudi
  const zero = (t) => [t, 0, 0, 0]
  const from = (start) => {
    if (open.some((o) => !o.openedAt || o.openedAt < start)) return { why: 'hai una posizione aperta da prima: si aggiorna quando chiudi' }
    const i = points.findIndex((p) => p[0] === start)
    if (i < 0 && !(first > start)) return { why: 'dati di Lighter non completi' }
    const part = [...(i < 0 ? [zero(start), ...points.slice(0, -1)] : points.slice(i, -1)), calm]
    return { money: calm[1] - part[0][1], pct: growth(part) }
  }
  // Lighter parte dal 1° gennaio 2025: se il conto c'era già, la % di prima non si conosce.
  const old = first <= Date.UTC(2025, 0, 1) && Math.abs(points[0][1]) > 0.005
  const all = { money: calm[1], pct: old ? null : growth([zero(0), ...points.slice(0, -1), calm]) }

  // % sul patrimonio di un'operazione = risultato / patrimonio appena prima di chiuderla. Si parte dall'ultimo punto in cui non c'era
  // niente di aperto e si aggiungono le operazioni chiuse da lì; con un deposito o un prelievo in mezzo non si calcola.
  const spans = [...list.map((o) => [o.openedAt ?? -Infinity, o.at]), ...open.map((o) => [o.openedAt ?? -Infinity, Infinity])]
  const share = (o) => {
    if (!Number.isFinite(o.pnl) || !o.openedAt) return null
    const next = points.find((p) => p[0] >= o.at)
    if (!next) return null
    for (let i = points.length - 1; i >= 0; i--) {
      const p = points[i]
      if (p[0] > o.openedAt) continue
      if (p[0] < since || !flat(p, next)) return null
      if (spans.some(([a, b]) => a < p[0] && b > p[0])) continue
      const between = list.filter((x) => x !== o && x.at > p[0] && x.at <= o.at)
      if (between.some((x) => !Number.isFinite(x.pnl))) return null
      const base = worth(p) + between.reduce((a, x) => a + x.pnl + (x.funding || 0), 0)
      return base > 0 ? (o.pnl / base) * 100 : null
    }
    return null
  }
  return { list: list.map((o) => ({ ...o, share: share(o) })), periods: { today: from(zurichMidnight(now)), week: from(weekAgo(now)), all } }
}
