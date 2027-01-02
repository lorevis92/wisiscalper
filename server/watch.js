import { randomUUID } from 'node:crypto'
import { COINS, mergeDocs, scan, track, withAlert, wording } from '../src/lib/alertRules.js'
import { sendTo } from './push.js'
import { KEY, parse, redis } from './store.js'

// Sorveglianza delle linee ad app chiusa. Il cron la avvia ogni minuto; se nessuna linea ha l'avviso acceso finisce subito.
// Altrimenti resta collegata al flusso dei prezzi di Lighter finché non subentra quella del minuto dopo: nessun momento scoperto.
// Legge solo prezzi pubblici e disegni: non conosce gli ordini e non importa `lighter.js`.
const REST = process.env.LIGHTER_URL || 'https://mainnet.zklighter.elliot.ai'
const WS = `${REST.replace(/^http/, 'ws')}/stream`
const MARKET = { BTC: 1, ETH: 0 }
const RUN_MS = 170000 // se il cron salta un giro, questa copre anche il successivo
const POLL_MS = 12000 // ogni quanto rilegge disegni e impostazioni
const OLD_S = 12 * 3600 // oltre, non si recupera: si riparte dal prezzo di adesso

const row = (c) => ({ time: Math.floor(c.t / 1000), high: +c.h, low: +c.l, close: +c.c })
const clock = (t) => new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' }).format(t * 1000)

export async function watch() {
  const t0 = Date.now(), me = randomUUID(), sec = () => Date.now() / 1000
  const [docText, statesText, subsText] = await redis('MGET', KEY.doc, KEY.states, KEY.subs)
  let doc = mergeDocs(parse(docText), null), subs = parse(subsText, [])
  const idle = () => !subs.length || !COINS.some((c) => withAlert(doc[c]).length)
  if (idle()) return { idle: true }
  const saved = parse(statesText, {}), states = saved.states || {}, seen = saved.seen || {}
  for (const c of COINS) if (!(sec() - seen[c]?.time < OLD_S)) delete seen[c]

  let saving = Promise.resolve(), sent = 0
  const jobs = new Set()
  const save = () => {
    const ids = new Set(COINS.flatMap((c) => withAlert(doc[c]).map((d) => d.id)))
    for (const id in states) if (!ids.has(id)) delete states[id]
    const text = JSON.stringify({ states, seen })
    saving = saving.then(() => redis('SET', KEY.states, text)).catch(() => {})
  }
  async function announce(symbol, f) {
    // Nel passaggio tra un minuto e l'altro due sorveglianze convivono per pochi secondi: avvisa solo la prima.
    const mine = await redis('SET', KEY.fired(f.d.id, f.kind), '1', 'NX', 'EX', 15).catch(() => 'OK')
    if (!mine) return
    // I dispositivi con l'app aperta hanno già avvisato da soli.
    const to = subs
    const here = await redis('MGET', ...to.map((s) => KEY.here(s.id))).catch(() => [])
    const { title, body } = wording(symbol, f)
    const late = sec() - f.t > 90 ? ` (alle ${clock(f.t)})` : ''
    sent += await sendTo(to.filter((_, i) => !here[i]), { title, body: body + late, tag: `wisi-${f.d.id}${f.kind === 'break' ? '-b' : ''}`, url: `/?s=${symbol}${f.d.tf ? `&tf=${f.d.tf}` : ''}` })
  }
  function handle(symbol, bars) {
    const r = track(seen[symbol], bars, sec())
    let changed = !seen[symbol]
    seen[symbol] = r.seen
    for (const step of r.steps) {
      const s = scan(doc[symbol], states, step, doc.near, doc.brk)
      changed ||= s.changed
      for (const f of s.fires) { const j = announce(symbol, f).catch((e) => console.error('avviso', e.message)).finally(() => jobs.delete(j)); jobs.add(j) }
    }
    if (changed) save()
  }
  // Prima si apre il flusso, poi si leggono le candele: tra la fine di una sorveglianza e l'inizio dell'altra non si perde nulla.
  async function catchUp(symbol) {
    const last = seen[symbol]?.time
    const n = last ? Math.min(500, Math.ceil((sec() - last) / 60) + 2) : 2
    const q = `market_id=${MARKET[symbol]}&resolution=1m&start_timestamp=0&end_timestamp=${Date.now()}&count_back=${n}`
    const r = await fetch(`${REST}/api/v1/candles?${q}`, { signal: AbortSignal.timeout(6000) })
    const bars = ((await r.json()).c || []).map(row)
    if (bars.length) handle(symbol, last ? bars : bars.slice(-1))
  }

  let ws = null, lastMsg = 0, stopped = false, retry = null
  const held = {}
  function connect() {
    if (stopped) return
    clearTimeout(retry)
    if (ws) { ws.onclose = ws.onmessage = ws.onopen = ws.onerror = null; try { ws.close() } catch { /* già chiusa */ } }
    lastMsg = Date.now()
    for (const c of COINS) held[c] = []
    const mine = (ws = new WebSocket(WS))
    mine.onopen = () => { for (const c of COINS) mine.send(JSON.stringify({ type: 'subscribe', channel: `candle/${MARKET[c]}/1m` })) }
    mine.onerror = () => {}
    mine.onclose = () => { retry = setTimeout(connect, 1000) }
    mine.onmessage = (e) => {
      lastMsg = Date.now()
      let m
      try { m = JSON.parse(e.data) } catch { return }
      if (m.type === 'ping') return mine.send('{"type":"pong"}')
      const c = m.candles?.length && COINS.find((x) => m.channel === `candle:${MARKET[x]}:1m`)
      if (!c) return
      const bars = m.candles.map(row)
      if (!held[c]) return handle(c, bars)
      held[c].push(...bars)
      if (m.type !== 'subscribed/candle') return
      catchUp(c).catch((err) => console.error('candele', c, err.name)).finally(() => { if (ws !== mine) return; const rest = held[c]; held[c] = null; if (!stopped) handle(c, rest) })
    }
  }
  await redis('SET', KEY.leader, me, 'EX', 300)
  connect()

  let why = 'tempo'
  while (Date.now() - t0 < RUN_MS) {
    await new Promise((r) => setTimeout(r, Math.min(POLL_MS, RUN_MS - (Date.now() - t0))))
    if (Date.now() - lastMsg > 20000) connect()
    try {
      const [leader, d, s] = await redis('MGET', KEY.leader, KEY.doc, KEY.subs)
      if (leader && leader !== me) { why = 'cambio'; break }
      doc = mergeDocs(parse(d), null); subs = parse(s, [])
      if (idle()) { why = 'nessuna linea'; break }
    } catch { /* archivio momentaneamente non raggiungibile: si continua con quello che si sa */ }
  }
  stopped = true
  clearTimeout(retry)
  ws.onclose = ws.onmessage = null
  ws.close()
  await Promise.all(jobs)
  if (why !== 'cambio') save() // chi subentra ha già il suo stato
  await saving
  return { why, seconds: Math.round((Date.now() - t0) / 1000), sent }
}
