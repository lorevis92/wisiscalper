// Reale: gli ordini passano da /api/trade (la chiave resta su Vercel), posizioni e ordini arrivano in diretta da Lighter.
import { MARKETS, symbolOf } from './config.js'
import { liquidation } from './calc.js'
import { realStats } from './stats.js'
import { buildHistory, entriesOf, openOf } from './history.js'
import { account, entries, liquidated, live, persisted, settings, toast } from './store.js'
import { ws } from './ws.js'

const meta = persisted('wisiscalper_real', { opened: {} }) // quando è stata aperta ogni posizione, per il segno sul grafico
let acc = null, raw = {}, orders = {}, timer = null, balance = null, equity = null

export async function api(action, body = {}, code = settings.get().code) {
  let res
  try {
    res = await fetch('/api/trade', { method: 'POST', headers: { 'content-type': 'application/json', 'x-app-code': code }, body: JSON.stringify({ action, ...body }) })
  } catch { throw Object.assign(new Error('Connessione assente'), { unsure: true }) }
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(json.error || `Errore ${res.status}`), { unsure: json.unsure ?? res.status >= 500, status: res.status })
  return json
}

// Operazioni chiuse, lette da Lighter. older = aggiunge quelle precedenti a quelle già lette.
let past = null, wealth = null
export async function loadHistory(older) {
  let p = older && past ? past : { fills: [], orders: [], funding: [], cursors: {}, fundingFailed: false }
  const shown = (x) => buildHistory({ ...x, fundingFrom: x.fundingFailed ? null : x.cursors.funding === '' ? 0 : Math.min(...x.funding.map((f) => f.timestamp * 1000)) })
    .filter((o) => !o.partial || x.cursors.fills === '') // aperta prima dei dati letti: si vede quando è completa
  // Andamento del patrimonio, per le statistiche: se non arriva, lo storico si vede lo stesso.
  const asked = older && wealth ? wealth : api('equity').catch(() => null)
  const had = p.account == null ? 0 : shown(p).length
  for (let i = 0; i < 3; i++) {
    const r = await api('history', { cursors: p.cursors })
    const cursors = { ...r.cursors }
    for (const k in p.cursors) cursors[k] ??= p.cursors[k]
    p = { account: r.account, fills: [...p.fills, ...r.fills], orders: [...p.orders, ...r.orders], funding: [...p.funding, ...r.funding], cursors, fundingFailed: p.fundingFailed || r.fundingFailed }
    if (cursors.fills === '' || shown(p).length >= had + 8) break
  }
  past = p
  wealth = await asked
  addFills(p.account, p.fills)
  const more = p.cursors.fills !== ''
  return { ...realStats({ wealth, list: shown(p), open: openOf(p), since: more ? Math.min(...p.fills.map((f) => f.timestamp)) : 0 }), more }
}

// Entrate per i pallini sui grafici. All'inizio fino a 10 pagine di esecuzioni, distanziate (il limite è 60 richieste al minuto);
// poi, quando una posizione cambia, solo quelle nuove. Se non arrivano mancano i pallini, tutto il resto funziona.
let fills = new Map(), complete = false, turn = 0, later = null, seen = ''
function addFills(id, rows) {
  const before = fills.size
  for (const f of rows) fills.set(String(f.trade_id_str ?? f.trade_id), f)
  if (fills.size > before) entries.set({ list: entriesOf({ account: id, fills: [...fills.values()] }) })
  return fills.size - before
}
async function readEntries(tries = 3) {
  const mine = ++turn
  try {
    let cursor
    for (let i = 0; i < 10 && cursor !== ''; i++) {
      if (i) await new Promise((r) => setTimeout(r, 2000))
      if (mine !== turn) return
      const r = await api('history', { only: 'fills', cursors: cursor ? { fills: cursor } : {} })
      if (mine !== turn) return
      if (addFills(r.account, r.fills) < r.fills.length && complete) return // si è arrivati a quelle già lette
      cursor = r.cursors.fills
    }
    complete = true
  } catch { if (mine === turn && tries > 1) later = setTimeout(() => readEntries(tries - 1), 30000) }
}
function watchEntries(positions) {
  const now = Object.values(positions).map((p) => [p.symbol, p.side, p.entry].join(':')).sort().join()
  if (now === seen) return
  seen = now
  clearTimeout(later)
  later = setTimeout(readEntries, 3000) // il tempo che Lighter registri l'esecuzione
}
function forgetEntries() {
  turn++; clearTimeout(later)
  fills = new Map(); complete = false; seen = ''
  entries.set({ list: [] })
}

const EXITS = { 'stop-loss': 'sl', 'stop-loss-limit': 'sl', 'take-profit': 'tp', 'take-profit-limit': 'tp' }
const alive = (o) => ['open', 'pending', 'in-progress'].includes(o.status)
const exitsOf = (symbol) => Object.values(orders).filter((o) => o.market_index === MARKETS[symbol].id && EXITS[o.type] && alive(o))

// Patrimonio fermo per la Modalità %: con una posizione aperta non segue il guadagno in corso. Si ricalcola quando cambiano le
// posizioni, dopo un attimo: saldo e posizioni arrivano da Lighter in due messaggi separati.
let calm = null, calmFor = null, calmTimer = null, known = false
function settleCalm() {
  if (!known || equity == null) return
  const list = Object.values(raw).filter((p) => +p.position)
  const now = list.map((p) => `${p.market_id}:${p.sign}:${p.position}`).sort().join()
  const value = () => equity - list.reduce((a, p) => {
    const mark = live.get().px[symbolOf(p.market_id)]?.mark
    return a + (mark ? (mark - p.avg_entry_price) * Math.abs(p.position) * (+p.sign < 0 ? -1 : 1) : +p.unrealized_pnl || 0)
  }, 0)
  if (calm == null || (!list.length && now === calmFor)) calm = value()
  if (now === calmFor) return
  calmFor = now
  clearTimeout(calmTimer)
  calmTimer = setTimeout(() => { if (calmFor !== now) return; calm = null; build() }, 2500)
}

function build() {
  if (settings.get().mode !== 'real') return
  const positions = {}
  for (const p of Object.values(raw)) {
    const symbol = symbolOf(p.market_id), qty = Math.abs(+p.position)
    if (!symbol || !(qty > 0)) continue
    const side = +p.sign < 0 ? -1 : 1, entry = +p.avg_entry_price
    const imf = +p.initial_margin_fraction // percentuale, es. "10.00" = 10x
    const lev = Math.round((imf > 100 ? 10000 : 100) / imf) || 1
    const mode = p.margin_mode === 1 ? 'isolated' : 'cross'
    const margin = mode === 'isolated' && +p.allocated_margin > 0 ? +p.allocated_margin : (qty * entry) / lev
    const pos = { symbol, side, qty, qtyText: String(p.position).replace('-', ''), entry, lev, mode, margin, liq: +p.liquidation_price || (mode === 'isolated' ? liquidation(symbol, { side, qty, entry, backing: margin }) : null), sl: null, tp: null, openedAt: meta.get().opened[symbol] || null }
    for (const o of exitsOf(symbol)) {
      if (o.is_ask !== (side === 1)) continue
      const kind = EXITS[o.type]
      pos[kind] = +o.trigger_price
      pos[`${kind}Order`] = { id: o.order_id || String(o.order_index), base: +o.initial_base_amount || 0 }
    }
    positions[symbol] = pos
  }
  for (const s of Object.keys(meta.get().opened)) if (!positions[s] && Date.now() - meta.get().opened[s] > 15000) meta.set((m) => { const { [s]: _, ...opened } = m.opened; return { opened } })
  for (const s of Object.keys(account.get().positions)) if (!positions[s] && Date.now() - (atLiq[s] || 0) < 60000 && account.get().busy !== 'close') {
    delete atLiq[s]
    liquidated.set({ [`real:${s}`]: { at: Date.now(), pnl: null } })
    toast(`Liquidata · ${s}`, 'loss', 9000)
  }
  settleCalm()
  account.set({ positions, balance, equity, calm })
  if (acc != null) watchEntries(positions)
}
// Lighter non dice perché una posizione sparisce: se poco prima il mark price era alla liquidazione, è stata liquidata.
const atLiq = {} // symbol -> ultima volta che il mark price era lì
live.sub(() => {
  if (acc == null) return
  for (const p of Object.values(account.get().positions)) {
    const mark = live.get().px[p.symbol]?.mark
    if (p.liq && mark && (mark - p.liq) * p.side <= p.liq * 0.0003) atLiq[p.symbol] = Date.now()
  }
})
function onMessage(m) {
  if (acc == null) return
  const [kind, id] = m.channel.split(/[:/]/)
  if (Number(id) !== acc) return
  if (kind === 'account_all_positions' && m.positions) {
    known = true
    raw = m.type.startsWith('subscribed') ? { ...m.positions } : { ...raw, ...m.positions }
  } else if (kind === 'account_all_orders' && m.orders) {
    if (m.type.startsWith('subscribed')) orders = {}
    for (const list of Object.values(m.orders)) for (const o of list || []) orders[o.order_id || o.order_index] = o
    for (const k in orders) if (!alive(orders[k])) delete orders[k]
  } else if (kind === 'user_stats' && m.stats) { balance = +m.stats.available_balance; equity = +m.stats.portfolio_value || null }
  else return
  build()
}
ws.handlers.add(onMessage)

export async function connectReal(code) {
  const s = await api('status', {}, code)
  disconnectReal()
  acc = s.account
  const auth = async () => {
    const { token } = await api('status')
    ws.unsubscribe(`account_all_orders/${acc}`)
    ws.subscribe(`account_all_orders/${acc}`, token)
  }
  ws.subscribe(`account_all_positions/${acc}`)
  ws.subscribe(`user_stats/${acc}`)
  ws.subscribe(`account_all_orders/${acc}`, s.token)
  timer = setInterval(() => auth().catch(() => {}), 45 * 60000) // il permesso di lettura dura un'ora
  build()
  clearTimeout(later)
  later = setTimeout(readEntries, 1500)
}
export function disconnectReal() {
  clearInterval(timer)
  if (acc != null) for (const c of ['account_all_positions', 'user_stats', 'account_all_orders']) ws.unsubscribe(`${c}/${acc}`)
  forgetEntries()
  acc = null; raw = {}; orders = {}; balance = null; equity = null
  clearTimeout(calmTimer)
  calm = null; calmFor = null; known = false; past = null; wealth = null
}

const until = (test, ms) => new Promise((res) => {
  if (test()) return res(true)
  const t = setTimeout(() => { off(); res(false) }, ms)
  const off = account.sub(() => { if (test()) { clearTimeout(t); off(); res(true) } })
})
// "Accettato" non vuol dire eseguito: si aspetta di vederlo sul conto, altrimenti si chiede a Lighter il motivo.
async function confirm(hashes, test, ms = 6000) {
  if (await until(test, ms)) return
  let reason = null
  for (const hash of hashes || []) {
    const t = await api('tx', { hash }).catch(() => null)
    if (t?.reason || t?.status === 0) { reason = t.reason || 'operazione rifiutata'; break }
  }
  if (test()) return
  throw new Error(reason ? `Lighter ha rifiutato: ${reason}` : 'Nessuna conferma da Lighter. Controlla su app.lighter.xyz prima di riprovare.')
}
const pos = (s) => account.get().positions[s]
const same = (a, b) => (a == null || b == null ? a == b : Math.abs(a - b) < 1e-6)

export const realBroker = {
  warm: () => api('warm').catch(() => {}),
  async open({ symbol, side, margin, lev, mode, sl, tp, slip }) {
    const stale = exitsOf(symbol).map((o) => o.order_id || String(o.order_index)) // SL/TP rimasti da posizioni già chiuse
    meta.set((m) => ({ opened: { ...m.opened, [symbol]: Date.now() } }))
    const r = await api('open', { market: symbol, side, margin, lev, mode, sl, tp, slip, stale })
    await confirm(r.hashes, () => !!pos(symbol))
    if (sl != null && !(await until(() => pos(symbol)?.sl != null, 4000)))
      toast('Attenzione: posizione aperta ma lo stop loss non risulta. Impostalo subito.', 'loss', 15000)
    return { entry: pos(symbol)?.entry }
  },
  async close(p) {
    const r = await api('close', { market: p.symbol, side: p.side, qty: p.qtyText })
    await confirm(r.hashes, () => !pos(p.symbol))
  },
  async levels(p, ch) {
    const changes = {}
    for (const k of Object.keys(ch)) changes[k] = { price: ch[k], id: p[`${k}Order`]?.id, base: p[`${k}Order`]?.base }
    const r = await api('levels', { market: p.symbol, side: p.side, changes })
    await confirm(r.hashes, () => !pos(p.symbol) || Object.keys(ch).every((k) => same(pos(p.symbol)[k], ch[k])))
  },
}
