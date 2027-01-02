// Storico del Reale: dalle esecuzioni di Lighter alle operazioni complete, dall'apertura alla chiusura.
// Regola: quello che Lighter non dice resta null (a schermo "—"), non si stima.
const EPS = 1e-9
const num = (v) => (v == null || v === '' ? NaN : Number(v))

const HOW = { liquidation: 'Liquidazione', deleverage: 'Riduzione forzata (ADL)', 'market-settlement': 'Chiusura del mercato' }
function howOf(fill, id, orders) {
  if (HOW[fill.type]) return HOW[fill.type]
  const type = orders.get(String(id))
  if (!type) return null
  return type.startsWith('stop-loss') ? 'Stop loss' : type.startsWith('take-profit') ? 'Take profit' : HOW[type] || 'A mano'
}

// Ripercorre le esecuzioni: operazioni chiuse (done) e ancora aperte (open, per mercato).
function replay({ account, fills, orders = [] }) {
  const types = new Map(orders.flatMap((o) => [[String(o.order_id ?? o.order_index), o.type], [String(o.order_index), o.type]]))
  const list = [...new Map(fills.map((f) => [String(f.trade_id_str ?? f.trade_id), f])).values()].sort((a, b) => a.trade_id - b.trade_id)
  const open = {}, done = []
  for (const f of list) {
    const ask = f.ask_account_id === account
    if (ask === (f.bid_account_id === account)) continue // non mia, o scambio con me stesso
    const me = ask === f.is_maker_ask ? 'maker' : 'taker'
    const before = num(f[`${me}_position_size_before`]), size = num(f.size), price = num(f.price)
    if (!Number.isFinite(before) || !(size > 0)) continue
    const m = f.market_id, dir = ask ? -1 : 1
    const start = (side) => ({ id: String(f.trade_id_str ?? f.trade_id), market: m, symbol: f.market_symbol || String(m), side, size: 0, openQty: 0, openQuote: 0, closeQty: 0, closeQuote: 0, pnl: 0, lev: null, margin: null, openedAt: f.timestamp, partial: false, how: [] })
    let op = open[m]
    if (Math.abs(before) < EPS) op = null
    else if (!op || Math.abs(op.size - before) > EPS) {
      // L'apertura non è tra i dati caricati: prezzo medio e quantità li dice comunque Lighter, l'orario no.
      op = { ...start(Math.sign(before)), openQty: Math.abs(before), openQuote: Math.abs(num(f[`${me}_entry_quote_before`])), openedAt: null, partial: true }
    }
    const closing = op && dir !== op.side ? Math.min(size, Math.abs(before)) : 0
    if (closing) {
      const pnl = num(f[ask ? 'ask_account_pnl' : 'bid_account_pnl'])
      const imf = num(f[`${me}_initial_margin_fraction_before`]), kept = num(f[`${me}_allocated_margin_usdc_before`])
      op.closeQty += closing; op.closeQuote += closing * price
      op.pnl = op.pnl == null || !Number.isFinite(pnl) ? null : op.pnl + pnl
      if (imf > 0) op.lev = Math.round(10000 / imf)
      if (op.margin == null && kept > 0) op.margin = kept / 1e6
      op.how.push(howOf(f, ask ? f.ask_id_str ?? f.ask_id : f.bid_id_str ?? f.bid_id, types))
      if (Math.abs(before) - closing < EPS) { done.push({ ...op, at: f.timestamp }); op = null }
    }
    const adding = size - closing
    if (adding > EPS) {
      op ??= start(dir)
      const kept = num(f[`${me}_allocated_margin_usdc_after`])
      op.openQty += adding; op.openQuote += adding * price
      if (kept > 0) op.margin = kept / 1e6 // solo isolato: nell'incrociato Lighter non assegna un margine
    }
    if (op) op.size = Math.round((before + dir * size) * 1e9) / 1e9
    open[m] = op
  }
  return { open, done }
}
// Entrate di tutte le operazioni, chiuse e aperta: orario della prima esecuzione, prezzo medio. Solo se l'apertura è tra i dati.
export function entriesOf(data) {
  const { open, done } = replay(data)
  const point = (o, isOpen) => ({ symbol: o.symbol, side: o.side, entry: o.openQuote / o.openQty, at: o.openedAt, open: isOpen })
  return [...done.map((o) => point(o, false)), ...Object.values(open).filter(Boolean).map((o) => point(o, true))].filter((e) => e.at)
}

// Posizioni ancora aperte secondo le esecuzioni: openedAt null = aperta prima dei dati letti.
export const openOf = (data) => Object.values(replay(data).open).filter(Boolean).map((o) => ({ symbol: o.symbol, openedAt: o.openedAt }))

// fills, orders, funding: come arrivano da Lighter. fundingFrom: da quando (ms) il funding è completo; null = non disponibile.
export function buildHistory({ account, fills, orders, funding, fundingFrom }) {
  const { done } = replay({ account, fills, orders })
  return done.reverse().map((o) => ({
    id: o.id, symbol: o.symbol, side: o.side, lev: o.lev, margin: o.margin, qty: o.openQty, entry: o.openQuote / o.openQty, exit: o.closeQuote / o.closeQty,
    openedAt: o.openedAt, at: o.at, pnl: o.pnl, partial: o.partial,
    funding: o.openedAt == null || fundingFrom == null || o.openedAt < fundingFrom ? null
      : funding.reduce((a, x) => (x.market_id === o.market && x.position_side === (o.side === 1 ? 'long' : 'short') && x.timestamp * 1000 > o.openedAt && x.timestamp * 1000 <= o.at ? a + Number(x.change) : a), 0),
    how: o.how.includes(null) ? null : [...new Set(o.how)].join(' + '),
  }))
}
