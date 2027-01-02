// Collegamento a Lighter: firma le operazioni con il firmatario ufficiale (server/signer) e le invia.
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import './signer/wasm_exec.js'

const BASE = process.env.LIGHTER_URL || 'https://mainnet.zklighter.elliot.ai'
const CHAIN_ID = 304
const DIR = join(process.cwd(), 'server', 'signer')
const G = globalThis

const TX = { ORDER: 14, CANCEL: 15, MODIFY: 17, LEVERAGE: 20, GROUP: 28 }
const TYPE = { MARKET: 1, SL: 2, TP: 4 }
const IOC = 0
const STOP_SLIPPAGE = 0.03 // peggior prezzo accettato quando scatta SL o TP, come il default di Lighter
const EXPIRY_MS = 28 * 24 * 3600 * 1000
const INVALID_NONCE = 21104

export const MARKETS = { BTC: { id: 1, maxLev: 50 }, ETH: { id: 0, maxLev: 50 } }

export class TradeError extends Error {}

export const config = () => ({
  account: Number(process.env.LIGHTER_ACCOUNT_INDEX),
  keyIndex: Number(process.env.LIGHTER_API_KEY_INDEX),
  key: (process.env.LIGHTER_API_PRIVATE_KEY || '').trim().replace(/^0x/, ''),
  maxUsd: Number(process.env.MAX_POSITION_USD) || 20000,
})
export const isConfigured = () =>
  !!(process.env.LIGHTER_ACCOUNT_INDEX && process.env.LIGHTER_API_KEY_INDEX && process.env.LIGHTER_API_PRIVATE_KEY)

/* ---------- firmatario ---------- */
let ready = null
async function boot() {
  const [wasm, manifest] = await Promise.all([
    readFile(join(DIR, 'main.wasm')),
    readFile(join(DIR, 'main.manifest.json'), 'utf8'),
  ])
  if (createHash('sha256').update(wasm).digest('hex') !== JSON.parse(manifest).sha256)
    throw new Error('Il file del firmatario non è integro')
  const go = new G.Go()
  const { instance } = await WebAssembly.instantiate(wasm, go.importObject)
  go.run(instance)
  for (let i = 0; i < 500 && typeof G._selectClient !== 'function'; i++) await new Promise((r) => setTimeout(r, 10))
  const c = config()
  // Chiavi ECDSA: 32 byte. Chiavi Schnorr (formato storico): 40 byte.
  if (c.key.length === 64)
    await call(G._createECDSAClientByPrv(c.key, CHAIN_ID, c.account, 0, Date.now() + 600000, c.keyIndex, false))
  else if (c.key.length === 80) await call(G._createClientByPrv(c.key, CHAIN_ID, c.account, 0, c.keyIndex, false))
  else throw new TradeError('LIGHTER_API_PRIVATE_KEY non ha un formato valido')
}
export function initSigner() {
  ready ??= boot().catch((e) => { ready = null; throw e })
  return ready
}
async function call(promise) {
  const pending = await promise
  const res = typeof pending === 'function' ? await pending() : pending
  if (res?.error) throw new TradeError(`Firma rifiutata: ${res.error}`)
  return res
}

/* ---------- rete ---------- */
async function http(path, form, headers) {
  const res = await fetch(BASE + path, {
    signal: AbortSignal.timeout(8000),
    headers,
    ...(form && { method: 'POST', body: new URLSearchParams(form) }),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || (json.code && json.code !== 200)) {
    const err = new TradeError(json.message || `Lighter ha risposto ${res.status}`)
    err.code = json.code
    throw err
  }
  return json
}
const nextNonce = async () => {
  const c = config()
  return Number((await http(`/api/v1/nextNonce?account_index=${c.account}&api_key_index=${c.keyIndex}`)).nonce)
}
const metaCache = {}
async function meta(symbol) {
  const m = MARKETS[symbol]
  if (!m) throw new TradeError('Mercato non valido')
  if (!metaCache[symbol]) {
    const d = (await http(`/api/v1/orderBookDetails?market_id=${m.id}`)).order_book_details?.find((x) => x.market_id === m.id)
    if (!d || d.symbol !== symbol) throw new TradeError('Dati del mercato non trovati')
    metaCache[symbol] = {
      ...m,
      pd: Number(d.price_decimals),
      sd: Number(d.size_decimals),
      minBase: Number(d.min_base_amount),
      minQuote: Number(d.min_quote_amount),
    }
  }
  return metaCache[symbol]
}
async function best(m) {
  const b = await http(`/api/v1/orderBookOrders?market_id=${m.id}&limit=1`)
  const ask = Number(b.asks?.[0]?.price), bid = Number(b.bids?.[0]?.price)
  if (!(ask > 0 && bid > 0)) throw new TradeError('Book vuoto, riprova')
  return { ask, bid }
}

/* ---------- operazioni ---------- */
const pInt = (m, p) => Math.round(p * 10 ** m.pd)
const qInt = (m, q) => Math.floor(q * 10 ** m.sd + 1e-6)
const num = (v, name) => {
  const n = Number(v)
  if (!Number.isFinite(n) || n <= 0) throw new TradeError(`${name} non valido`)
  return n
}
const worst = (price, isAsk, slip) => price * (isAsk ? 1 - slip : 1 + slip)

// Un ordine nell'ordine di argomenti richiesto dal firmatario.
const order = (m, { qty, price, isAsk, type, reduceOnly = 0, trigger = 0, expiry = 0 }) => [
  m.id, 0, String(qty), String(pInt(m, price)), isAsk, type, IOC, reduceOnly, String(trigger ? pInt(m, trigger) : 0), expiry,
]
// SL e TP: quantità 0 = legati all'intera posizione, solo in riduzione.
const exitOrder = (m, type, trigger, isAsk) =>
  order(m, { qty: 0, price: worst(trigger, isAsk, STOP_SLIPPAGE), isAsk, type, reduceOnly: 1, trigger, expiry: Date.now() + EXPIRY_MS })

// Invia una sola operazione. "Rifiutata" solo se Lighter lo dice chiaramente: senza risposta, con un errore del server
// o con una risposta illeggibile l'operazione potrebbe essere passata, quindi l'esito è incerto.
async function sendTx(type, info) {
  let res, json
  try {
    res = await fetch(`${BASE}/api/v1/sendTx`, {
      method: 'POST', body: new URLSearchParams({ tx_type: type, tx_info: info }), signal: AbortSignal.timeout(8000),
    })
    json = await res.json().catch(() => null)
  } catch { return { state: 'unsure', reason: 'Lighter non risponde' } }
  if (res.ok && json?.code === 200) return { state: 'ok' }
  const reason = json?.message || `Lighter ha risposto ${res.status}`
  const refused = (res.ok && json?.code) || (res.status >= 400 && res.status < 500 && res.status !== 408)
  return { state: refused ? 'refused' : 'unsure', reason, code: json?.code }
}

// Operazioni: { type, sign, name, warn }. name = come chiamarla nei messaggi, warn = cosa ricordare se non passa.
// Si firma tutto prima, poi si invia una alla volta con nonce consecutivi: la successiva parte solo se la precedente è accettata.
// Si riprova (una volta) solo se Lighter rifiuta la prima per il nonce vecchio: lì non è ancora partito niente.
async function send(ops, firstNonce) {
  const c = config()
  for (let attempt = 0; ; attempt++) {
    const nonce = attempt === 0 && firstNonce !== undefined ? firstNonce : await nextNonce()
    const signed = []
    for (let i = 0; i < ops.length; i++) signed.push(await call(ops[i].sign(c.account, nonce + i)))
    let retry = false
    for (let i = 0; i < ops.length; i++) {
      const r = await sendTx(ops[i].type, signed[i].txInfo)
      if (r.state === 'ok') continue
      if (r.state === 'refused' && r.code === INVALID_NONCE && i === 0 && attempt === 0) { retry = true; break }
      throw failure(ops, i, r)
    }
    if (!retry) return signed.map((x) => x.txHash)
  }
}
// Dice cosa è passato e cosa no quando la sequenza si ferma all'operazione i.
function failure(ops, i, { state, reason }) {
  const unsure = state === 'unsure'
  const names = (list) => list.map((o) => o.name).join(', ')
  const parts = [unsure ? reason : `Lighter ha rifiutato: ${reason}`]
  if (i > 0) parts.push(`Applicato: ${names(ops.slice(0, i))}`)
  if (unsure) parts.push(`Esito incerto: ${ops[i].name}`)
  const not = ops.slice(unsure ? i + 1 : i)
  if (not.length) parts.push(`Non applicato: ${names(not)}`)
  if (unsure && ops[i].warn) parts.push('ATTENZIONE: controlla subito lo stop loss')
  for (const o of not) if (o.warn) parts.push(`ATTENZIONE: ${o.warn}`)
  return Object.assign(new TradeError(parts.join('. ')), { unsure })
}
const cancelTx = (m, id, name, warn) => ({ type: TX.CANCEL, name, warn, sign: (a, n) => G._signCancelOrder(a, m.id, String(id), n) })

export async function open({ market, side, margin, lev, mode, sl, tp, slip, stale = [] }) {
  await initSigner()
  const m = await meta(market)
  const [nonce, book] = await Promise.all([nextNonce(), best(m)])
  if (side !== 1 && side !== -1) throw new TradeError('Direzione non valida')
  lev = Math.round(num(lev, 'Leva'))
  if (lev > m.maxLev) throw new TradeError(`Leva massima ${m.maxLev}x`)
  const usd = num(margin, 'Margine') * lev
  if (usd > config().maxUsd) throw new TradeError(`Posizione da ${Math.round(usd)} $ oltre il tetto di ${config().maxUsd} $ (MAX_POSITION_USD)`)
  const slipFrac = Math.min(num(slip, 'Slippage'), 2) / 100
  const isAsk = side === 1 ? 0 : 1
  const exitAsk = 1 - isAsk
  const ref = isAsk ? book.bid : book.ask
  const qty = qInt(m, usd / ref)
  if (qty / 10 ** m.sd < m.minBase || (qty / 10 ** m.sd) * ref < m.minQuote) throw new TradeError('Posizione troppo piccola per Lighter')
  if (sl != null && (num(sl, 'Stop loss') - ref) * side >= 0) throw new TradeError('Lo stop loss è dal lato sbagliato del prezzo')
  if (tp != null && (num(tp, 'Take profit') - ref) * side <= 0) throw new TradeError('Il take profit è dal lato sbagliato del prezzo')

  const entry = order(m, { qty, price: worst(ref, isAsk, slipFrac), isAsk, type: TYPE.MARKET })
  const exits = []
  if (tp != null) exits.push(exitOrder(m, TYPE.TP, Number(tp), exitAsk))
  if (sl != null) exits.push(exitOrder(m, TYPE.SL, Number(sl), exitAsk))
  if (exits.length === 2) exits[1][9] = exits[0][9] // stessa scadenza, richiesta da Lighter

  const txs = stale.slice(0, 6).map((id) => cancelTx(m, id, 'vecchio SL/TP tolto'))
  txs.push({ type: TX.LEVERAGE, name: `leva ${lev}x`, sign: (a, n) => G._signUpdateLeverage(a, m.id, Math.round(10000 / lev), mode === 'cross' ? 0 : 1, n) })
  const name = ['apertura della posizione', sl != null && 'stop loss', tp != null && 'take profit'].filter(Boolean).join(' + ')
  txs.push(
    exits.length === 0
      ? { type: TX.ORDER, name, sign: (a, n) => G._signCreateOrder(a, ...entry, n) }
      : { type: TX.GROUP, name, sign: (a, n) => G._signCreateGroupedOrders(a, exits.length === 2 ? 3 : 1, 1 + exits.length, ...entry, ...exits.flat(), n) },
  )
  return { hashes: await send(txs, nonce), qty: qty / 10 ** m.sd }
}

export async function close({ market, side, qty }) {
  await initSigner()
  const m = await meta(market)
  const [nonce, book] = await Promise.all([nextNonce(), best(m)])
  if (side !== 1 && side !== -1) throw new TradeError('Direzione non valida')
  const isAsk = side === 1 ? 1 : 0
  // Chiudere conta più del prezzo perfetto: margine del 3% e solo riduzione.
  const o = order(m, { qty: Math.round(num(qty, 'Quantità') * 10 ** m.sd), price: worst(isAsk ? book.bid : book.ask, isAsk, STOP_SLIPPAGE), isAsk, type: TYPE.MARKET, reduceOnly: 1 })
  return { hashes: await send([{ type: TX.ORDER, name: 'chiusura della posizione', sign: (a, n) => G._signCreateOrder(a, ...o, n) }], nonce) }
}

// changes: { sl?: {id, price, base}, tp?: {...} }. price null = togli.
export async function levels({ market, side, changes }) {
  await initSigner()
  const m = await meta(market)
  if (side !== 1 && side !== -1) throw new TradeError('Direzione non valida')
  const isAsk = side === 1 ? 1 : 0
  const txs = []
  for (const kind of ['sl', 'tp']) {
    const c = changes?.[kind]
    if (!c) continue
    const label = kind === 'sl' ? 'stop loss' : 'take profit'
    if (c.price == null) { if (c.id) txs.push(cancelTx(m, c.id, `${label} tolto`, kind === 'sl' && 'lo stop loss è ancora attivo')); continue }
    const trigger = num(c.price, kind === 'sl' ? 'Stop loss' : 'Take profit')
    const name = `${label} a ${trigger}`
    if (c.id) {
      const base = Math.round((Number(c.base) || 0) * 10 ** m.sd)
      txs.push({ type: TX.MODIFY, name, warn: kind === 'sl' && 'lo stop loss non è stato spostato, controlla dov\'è', sign: (a, n) => G._signModifyOrder(a, m.id, String(c.id), base, pInt(m, worst(trigger, isAsk, STOP_SLIPPAGE)), pInt(m, trigger), n) })
    } else {
      const o = exitOrder(m, kind === 'sl' ? TYPE.SL : TYPE.TP, trigger, isAsk)
      txs.push({ type: TX.ORDER, name, warn: kind === 'sl' && 'lo stop loss NON è stato messo', sign: (a, n) => G._signCreateOrder(a, ...o, n) })
    }
  }
  if (!txs.length) return { hashes: [] }
  return { hashes: await send(txs) }
}

export async function authToken() {
  await initSigner()
  const c = config()
  return (await call(G._createAuthToken(c.account, c.keyIndex))).token
}

// Una pagina di storico: 100 esecuzioni, più gli ordini (per sapere come si è chiusa) e il funding dello stesso periodo.
// cursors: { fills, orders, funding }; assente = dall'inizio, '' = finito. Sola lettura.
// only 'fills' = solo le esecuzioni, una richiesta sola: serve ai pallini di entrata sui grafici.
export async function history({ cursors = {}, only }) {
  const c = config()
  const authorization = await authToken()
  const page = async (path, key, cursor) => {
    const j = await http(`/api/v1/${path}&account_index=${c.account}&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, null, { authorization })
    const rows = j[key] || []
    return { rows, cursor: rows.length < 100 ? '' : j.next_cursor || '' }
  }
  const fills = cursors.fills === '' ? { rows: [], cursor: '' } : await page('trades?market_type=perp&sort_by=timestamp&sort_dir=desc', 'trades', cursors.fills)
  const oldest = Math.min(...fills.rows.map((f) => f.timestamp))
  const ms = (t) => (t > 1e14 ? t / 1000 : t > 1e11 ? t : t * 1000)
  // Va indietro fino a coprire le esecuzioni, al massimo 4 pagine: 60 richieste al minuto in tutto.
  const cover = async (path, key, cursor, time) => {
    const rows = []
    try {
      for (let i = 0; i < 4 && cursor !== ''; i++) {
        const p = await page(path, key, cursor)
        rows.push(...p.rows); cursor = p.cursor
        if (Math.min(...p.rows.map((x) => ms(time(x)))) <= oldest) break
      }
      return { rows, cursor }
    } catch { return { rows, cursor, failed: true } } // quel dato resta "—", lo storico si vede lo stesso
  }
  const none = { rows: [], cursor: undefined }
  const [orders, funding] = fills.rows.length && only !== 'fills' ? await Promise.all([
    cover('accountInactiveOrders?market_type=perp', 'orders', cursors.orders, (o) => o.updated_at || o.timestamp),
    cover('positionFunding?side=all', 'position_fundings', cursors.funding, (x) => x.timestamp),
  ]) : [none, none]
  return {
    account: c.account, fills: fills.rows, funding: funding.rows, fundingFailed: !!funding.failed,
    orders: orders.rows.map((o) => ({ order_id: o.order_id, order_index: o.order_index, type: o.type })),
    cursors: { fills: fills.cursor, orders: orders.cursor, funding: funding.cursor },
  }
}

// Andamento del conto per le statistiche: punti orari (ultimi 10 giorni, il massimo di Lighter) e giornalieri, con depositi e prelievi
// separati dal guadagno, più il guadagno delle posizioni aperte in questo momento. Sola lettura.
export async function equity() {
  const c = config(), now = Date.now(), headers = { authorization: await authToken() }
  const pnl = async (resolution, from) => ((await http(`/api/v1/pnl?by=index&value=${c.account}&resolution=${resolution}&start_timestamp=${from}&end_timestamp=${now}&count_back=0`, null, headers)).pnl || [])
    .map((p) => [p.timestamp * 1000, p.trade_pnl || 0, p.inflow || 0, p.outflow || 0])
  const [hours, days, acc] = await Promise.all([pnl('1h', now - 9 * 86400000), pnl('1d', Date.UTC(2025, 0, 1)), http(`/api/v1/account?by=index&value=${c.account}`, null, headers)])
  const me = acc.accounts?.[0]
  if (!me) throw new TradeError('Conto non trovato')
  const points = [...new Map([...days, ...hours].map((p) => [p[0], p])).values()].sort((a, b) => a[0] - b[0])
  const held = (me.positions || []).filter((p) => Number(p.position))
  return { points, first: days[0]?.[0] ?? null, held: held.length, floating: held.reduce((a, p) => a + (Number(p.unrealized_pnl) || 0), 0) }
}

export async function txStatus(hash) {
  if (!/^[0-9a-fA-Fx]{16,140}$/.test(String(hash))) throw new TradeError('Codice operazione non valido')
  const t = await http(`/api/v1/tx?by=hash&value=${hash}`)
  let reason = null
  try {
    const info = JSON.parse(t.event_info || '{}')
    reason = info.message || info.ae || null
    if (typeof reason === 'string' && reason.startsWith('{')) reason = JSON.parse(reason).message || reason
  } catch { /* nessun dettaglio */ }
  return { status: t.status, reason }
}
