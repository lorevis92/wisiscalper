// Regole degli avvisi, le stesse nell'app e sul server (`server/watch.js`): qui niente browser e niente React.
import { fmt } from './num.js'

export const DECIMALS = { BTC: 1, ETH: 2 }
export const COINS = Object.keys(DECIMALS)
export const NEAR_MIN = 0.01, NEAR_MAX = 5, NEAR_START = 0.05

// Prezzo della linea all'istante t (secondi). La linea di tendenza prosegue oltre il secondo punto; prima del primo non esiste.
export function levelAt(d, t) {
  if (d.kind === 'level') return d.a.p
  if (d.kind !== 'trend' || !d.b || t < d.a.t) return null
  const p = d.a.p + ((d.b.p - d.a.p) * (t - d.a.t)) / (d.b.t - d.a.t)
  return p > 0 ? p : null
}
// Quando avvisare: 'near' = si avvicina, 'touch' = tocca, 'break' = una candela chiude oltre. Nessuna scelta = avviso spento.
// I disegni fatti prima delle scelte hanno solo `alert`: acceso voleva dire vicino e tocco.
export const ALERTS = ['near', 'touch', 'break']
export const BREAK_MINUTES = [1, 5, 15]
export const hasLine = (d) => d.kind === 'level' || d.kind === 'trend'
export const alertsOf = (d) => (!hasLine(d) ? [] : Array.isArray(d.al) ? d.al : d.alert ? ['near', 'touch'] : [])
export const withAlert = (list) => (list || []).filter((d) => alertsOf(d).length)
// Dopo un avviso ci si riarma solo a questa distanza dalla linea (%).
export const rearmAt = (near) => Math.max(near * 2, near + 0.05)

// Il tratto di prezzo percorso dall'ultima volta, candela da 1 minuto per candela: così contano anche le punte tra due controlli.
// seen = { time, high, low, px } già guardato; bars = candele { time, high, low, close } in ordine.
export function track(seen, bars, now) {
  const steps = []
  let s = seen
  for (const b of bars) {
    if (s && b.time < s.time) continue
    const same = s?.time === b.time
    let lo = Math.min(b.close, s?.px ?? b.close), hi = Math.max(b.close, s?.px ?? b.close)
    if (s && (!same || b.high > s.high)) hi = Math.max(hi, b.high)
    if (s && (!same || b.low < s.low)) lo = Math.min(lo, b.low)
    // closed = ultimo prezzo della candela da 1 minuto appena finita
    steps.push({ t: Math.min(now, b.time + 60), lo, hi, px: b.close, bar: b.time, ...(s && !same && { closed: { time: s.time, px: s.px } }) })
    s = { time: b.time, high: same ? Math.max(s.high, b.high) : b.high, low: same ? Math.min(s.low, b.low) : b.low, px: b.close }
  }
  return { steps, seen: s }
}

// Un passo per tutti i disegni di una coin. states[id] = { sig, side, near, touch, last, brk }: near, touch e brk = avviso ancora
// da dare; last = lato dell'ultima candela chiusa (di `minutes` minuti). Restituisce gli avvisi, solo quelli scelti.
export function scan(list, states, { t, lo, hi, px, bar, closed }, near, minutes = 5) {
  const sec = minutes * 60, bucket = (x) => Math.floor(x / sec)
  const end = closed && bucket(closed.time) !== bucket(bar) ? (bucket(closed.time) + 1) * sec : null
  const fires = []
  let changed = false
  for (const d of list) {
    const want = alertsOf(d)
    if (!want.length) { if (states[d.id]) { delete states[d.id]; changed = true } continue } // riacceso, riparte da capo
    const line = levelAt(d, t)
    if (line == null) continue
    const far = (p) => (Math.abs(p - line) / line) * 100
    const side = Math.sign(px - line), sig = JSON.stringify([d.a, d.b]), s = states[d.id]
    // Linea nuova o spostata: si parte da qui, senza avvisare se il prezzo le è già accanto.
    if (s?.sig !== sig) { states[d.id] = { sig, side, near: far(px) > near, touch: far(px) > 0.003, last: side, brk: true }; changed = true; continue }
    s.last ??= side; s.brk ??= true
    // Breakout: la candela chiude dall'altra parte rispetto alla precedente.
    const at = end && levelAt(d, end), now = at ? Math.sign(closed.px - at) : 0
    if (now && now !== s.last) {
      if (s.last && s.brk) { s.brk = false; if (want.includes('break')) fires.push({ kind: 'break', up: now > 0, minutes, d, line: at, px: closed.px, t: end }) }
      s.last = now; changed = true
    }
    const touched = (lo <= line && hi >= line) || side !== s.side
    s.side = side
    if (touched && s.touch) { s.touch = s.near = false; changed = true; if (want.includes('touch')) fires.push({ kind: 'touch', d, line, px, t }) }
    else if (!touched && s.near && Math.min(far(lo), far(hi)) <= near) { s.near = false; changed = true; if (want.includes('near')) fires.push({ kind: 'near', d, line, px, t }) }
    else if (far(px) >= rearmAt(near) && !(s.near && s.touch && s.brk)) { s.near = s.touch = s.brk = true; changed = true }
  }
  return { fires, changed }
}

export function wording(symbol, { kind, up, minutes, d, line, px }) {
  const level = d.kind === 'level', f = (v) => fmt(v, DECIMALS[symbol])
  if (kind === 'break') return { title: `${symbol} breakout verso ${up ? 'l\'alto' : 'il basso'}`, body: `Candela ${minutes}m chiusa a ${f(px)}, ${up ? 'sopra' : 'sotto'} ${level ? 'il livello' : 'la linea'} ${f(line)}` }
  return {
    title: kind === 'touch' ? `${symbol} ha toccato ${level ? 'il livello' : 'la linea di tendenza'}` : `${symbol} vicino ${level ? 'al livello' : 'alla linea di tendenza'}`,
    body: `${level ? 'Livello' : 'Linea'} ${f(line)}, prezzo ${f(px)}`,
  }
}

/* ---------- copia online ---------- */
// Documento: { BTC: [], ETH: [], gone: { id: quando }, near, brk, nearAt }. Di ogni disegno vale la modifica più recente (u);
// uno cancellato non torna più.
const KEEP_GONE = 90 * 86400000
const point = (p) => (Number.isFinite(p?.t) && p?.p > 0 && Number.isFinite(p.p) ? { t: p.t, p: p.p } : null)
function clean(d) {
  const a = point(d?.a), b = point(d?.b)
  if (!/^[a-z0-9]{6,24}$/.test(d?.id || '') || !['level', 'trend', 'seg', 'rect'].includes(d.kind) || !a || (d.kind !== 'level' && !b) || (d.kind === 'trend' && b.t <= a.t)) return null
  const al = Array.isArray(d.al) ? ALERTS.filter((x) => d.al.includes(x)) : null
  return { id: d.id, kind: d.kind, a, ...(b && d.kind !== 'level' && { b }), alert: hasLine(d) && (al ? al.length > 0 : !!d.alert), ...(al && hasLine(d) && { al }), ...(/^[a-z]{3,8}$/.test(d.c || '') && { c: d.c }), ...(/^\d{1,2}[mhdw]$/.test(d.tf || '') && { tf: d.tf }), u: Number(d.u) || 0 }
}
export function mergeDocs(x, y, now = Date.now()) {
  const out = { gone: {} }
  for (const g of [x?.gone, y?.gone]) for (const [id, at] of Object.entries(g || {})) if (now - at < KEEP_GONE) out.gone[id] = Math.max(at, out.gone[id] || 0)
  for (const c of COINS) {
    const m = new Map()
    for (const raw of [...(Array.isArray(x?.[c]) ? x[c] : []), ...(Array.isArray(y?.[c]) ? y[c] : [])]) {
      const d = clean(raw)
      if (d && !out.gone[d.id] && !(m.get(d.id)?.u >= d.u)) m.set(d.id, d)
    }
    out[c] = [...m.values()].sort((a, b) => (a.id < b.id ? -1 : 1)).slice(-100)
  }
  const last = (Number(y?.nearAt) || 0) > (Number(x?.nearAt) || 0) ? y : x?.near ? x : y
  out.near = Math.min(NEAR_MAX, Math.max(NEAR_MIN, Number(last?.near) || NEAR_START))
  out.brk = BREAK_MINUTES.includes(last?.brk) ? last.brk : 5
  out.nearAt = Number(last?.nearAt) || 0
  return out
}
