import { BASES, BASE_SEC, MARKETS, REST_URL, SYMBOLS, symbolOf, TFS } from './config.js'
import { live } from './store.js'
import { ws } from './ws.js'

/* ---------- candele ---------- */
const data = {} // `${symbol}:${base}` -> { list, at }
const listeners = new Set()
export const onCandles = (f) => (listeners.add(f), () => listeners.delete(f))
const emit = (symbol, base, reset) => listeners.forEach((f) => f(symbol, base, reset))

const row = (c) => ({ time: Math.floor((c.t > 1e12 ? c.t / 1000 : c.t)), open: +c.o, high: +c.h, low: +c.l, close: +c.c })

async function page(symbol, base, end) {
  const q = `market_id=${MARKETS[symbol].id}&resolution=${base}&start_timestamp=0&end_timestamp=${end}&count_back=500`
  for (const url of [`${REST_URL}/api/v1/candles?${q}`, `/api/candles?${q}`]) {
    try {
      const r = await fetch(url)
      if (r.ok) return ((await r.json()).c || []).map(row)
    } catch { /* passa alla riserva */ }
  }
  throw new Error('candele non disponibili')
}
async function loadBase(symbol, base) {
  let list = await page(symbol, base, Date.now())
  // Il 3m si ricava dall'1m: serve il doppio di storico.
  if (base === '1m' && list.length) list = [...(await page(symbol, base, list[0].time * 1000 - 1).catch(() => [])), ...list]
  const map = new Map(list.map((c) => [c.time, c]))
  const old = data[`${symbol}:${base}`]?.list.at(-1)
  if (old && old.time >= (list.at(-1)?.time ?? 0)) map.set(old.time, old)
  data[`${symbol}:${base}`] = { list: [...map.values()].sort((a, b) => a.time - b.time), at: Date.now() }
  emit(symbol, base, true)
}
const loading = new Set()
export async function loadCandles(symbol, force) {
  for (const base of BASES) {
    const key = `${symbol}:${base}`
    if (loading.has(key) || (!force && Date.now() - (data[key]?.at || 0) < 60000 && data[key]?.live)) continue
    loading.add(key)
    try { await loadBase(symbol, base); data[key].live = true } catch { setTimeout(() => loadCandles(symbol), 4000) } finally { loading.delete(key) }
  }
}
function merge(symbol, base, c) {
  const d = data[`${symbol}:${base}`]
  if (!d) return
  const last = d.list.at(-1)
  if (!last || c.time > last.time) { d.list.push(c); if (d.list.length > 1400) d.list.shift() }
  else if (c.time === last.time) d.list[d.list.length - 1] = c
  else { const i = d.list.findLastIndex((x) => x.time === c.time); if (i >= 0) d.list[i] = c }
}
export function candles(symbol, tfId) {
  const tf = TFS.find((t) => t.id === tfId)
  const src = data[`${symbol}:${tf.base}`]?.list
  if (!src) return []
  if (tf.sec === BASE_SEC[tf.base]) return src
  const out = []
  for (const c of src) {
    const time = Math.floor(c.time / tf.sec) * tf.sec
    const last = out.at(-1)
    if (last?.time === time) { last.high = Math.max(last.high, c.high); last.low = Math.min(last.low, c.low); last.close = c.close }
    else out.push({ ...c, time })
  }
  if (out.length && out[0].time < src[0].time) out.shift() // prima candela incompleta
  return out
}
export const minuteCandles = (symbol) => data[`${symbol}:1m`]?.list || []

/* ---------- book ---------- */
const books = {} // symbol -> {asks: Map, bids: Map, nonce}
const apply = (map, rows) => { for (const { price, size } of rows || []) +size > 0 ? map.set(+price, +size) : map.delete(+price) }
const bestOf = (b) => {
  let ask = Infinity, bid = 0
  for (const p of b.asks.keys()) if (p < ask) ask = p
  for (const p of b.bids.keys()) if (p > bid) bid = p
  return { ask, bid }
}
function onBook(m, symbol) {
  const o = m.order_book
  let b = books[symbol]
  if (m.type.startsWith('subscribed') || !b) b = books[symbol] = { asks: new Map(), bids: new Map(), nonce: null }
  else if (b.nonce != null && o.begin_nonce != null && o.begin_nonce !== b.nonce) {
    delete books[symbol] // si è perso un pezzo: si richiede il book intero
    return ws.resubscribe(`order_book/${MARKETS[symbol].id}`)
  }
  apply(b.asks, o.asks); apply(b.bids, o.bids)
  b.nonce = o.nonce
  const { ask, bid } = bestOf(b)
  if (ask < Infinity && bid > 0 && ask >= bid) price(symbol, { ask, bid })
}
// Prezzo medio a cui un ordine a mercato di quella quantità verrebbe eseguito adesso.
export function sweep(symbol, isBuy, qty) {
  const b = books[symbol]
  if (!b) return null
  const rows = [...(isBuy ? b.asks : b.bids)].sort((x, y) => (isBuy ? x[0] - y[0] : y[0] - x[0]))
  let left = qty, cost = 0
  for (const [p, s] of rows) { const t = Math.min(left, s); cost += t * p; left -= t; if (left <= 1e-12) return cost / qty }
  return null
}

/* ---------- prezzi ---------- */
let queued = {}, frame = null
function price(symbol, patch) {
  queued[symbol] = { ...queued[symbol], ...patch }
  frame ??= setTimeout(() => {
    frame = null
    const q = queued
    queued = {}
    live.set((s) => {
      const px = { ...s.px }
      for (const k in q) px[k] = { ...px[k], ...q[k] }
      return { px }
    })
  }, 120)
}
const positive = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => Number.isFinite(v)))

function onMessage(m) {
  const [kind, id, res] = m.channel.split(/[:/]/)
  const symbol = symbolOf(id)
  if (!symbol) return
  if (kind === 'order_book' && m.order_book) onBook(m, symbol)
  else if (kind === 'market_stats' && m.market_stats) {
    const s = m.market_stats
    price(symbol, positive({ last: +s.last_trade_price || NaN, mark: +s.mark_price || NaN, change: +s.daily_price_change }))
  } else if (kind === 'candle' && m.candles?.length) {
    for (const c of m.candles) merge(symbol, res, row(c))
    if (res === '1m') price(symbol, { last: +m.candles.at(-1).c })
    emit(symbol, res, false)
  }
}

let current = null
export function watch(symbol) {
  if (current && current !== symbol) {
    for (const b of BASES) { ws.unsubscribe(`candle/${MARKETS[current].id}/${b}`); if (data[`${current}:${b}`]) data[`${current}:${b}`].live = false }
  }
  current = symbol
  for (const b of BASES) ws.subscribe(`candle/${MARKETS[symbol].id}/${b}`)
  loadCandles(symbol)
}
export function startFeed(symbol) {
  ws.handlers.add(onMessage)
  let opened = 0
  ws.onStatus = (conn) => {
    live.set({ conn })
    if (conn === 'open') { for (const s of SYMBOLS) delete books[s]; if (opened++) loadCandles(current, true) }
  }
  for (const s of SYMBOLS) { ws.subscribe(`market_stats/${MARKETS[s].id}`); ws.subscribe(`order_book/${MARKETS[s].id}`) }
  watch(symbol)
  ws.start()
}
