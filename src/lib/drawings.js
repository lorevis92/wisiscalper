import { levelAt } from './alertRules.js'
import { MARKETS } from './config.js'
import { qtyFor } from './calc.js'
import { fmt, pct, usd } from './num.js'
import { persisted, ticket } from './store.js'

// Disegni per coin: { id, kind: 'level' | 'trend' | 'rect', a: { t, p }, b: { t, p }, alert, tf, u }. t in secondi, p = prezzo,
// tf = timeframe su cui è nato, u = ultima modifica. gone = cancellati, per non farli tornare da un altro dispositivo.
// Sono solo disegni: nessun ordine li legge.
export const drawings = persisted('wisiscalper_drawings', { BTC: [], ETH: [], gone: {} })
export const addDrawing = (symbol, d) => drawings.set((s) => ({ [symbol]: [...s[symbol], { ...d, u: Date.now() }] }))
export const changeDrawing = (symbol, d) => drawings.set((s) => ({ [symbol]: s[symbol].map((x) => (x.id === d.id ? { ...d, u: Date.now() } : x)) }))
export const removeDrawing = (symbol, id) => drawings.set((s) => ({ [symbol]: s[symbol].filter((x) => x.id !== id), gone: { ...s.gone, [id]: Date.now() } }))

// Dal primo prezzo del rettangolo al secondo, con margine e leva impostati adesso.
export function moveOf(symbol, d) {
  const { margin, lev } = ticket.get(), qty = qtyFor(symbol, margin * lev, d.a.p)
  const money = qty * (d.b.p - d.a.p)
  return { asset: ((d.b.p - d.a.p) / d.a.p) * 100, money, onMargin: (money / margin) * 100 }
}

const now = () => Date.now() / 1000
const NEAR_TAP = 15 // px: quanto vicino a una linea vale come toccarla

export function drawingsPrimitive(colors, symbol, tf) {
  const { pd } = MARKETS[symbol]
  let chart = null, series = null, request = null, bars = [], items = [], picked = null, axis = []

  // Tempo <-> posizione. Il centro di una candela è la metà della sua durata: così un punto sta al posto giusto su ogni timeframe.
  const step = () => { const ts = chart.timeScale(), x0 = ts.logicalToCoordinate(0); return { x0, w: ts.logicalToCoordinate(1) - x0 } }
  const indexOf = (t) => {
    let lo = 0, hi = bars.length - 1
    if (t < bars[0].time) return (t - bars[0].time) / tf.sec - 0.5
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (bars[mid].time <= t) lo = mid; else hi = mid - 1 }
    const part = (t - bars[lo].time) / tf.sec
    return lo + (lo === bars.length - 1 ? part : Math.min(1, part)) - 0.5
  }
  const xOf = (t) => { const { x0, w } = step(); return x0 + indexOf(t) * w }
  const yOf = (p) => series.priceToCoordinate(p)
  const ready = () => chart && bars.length > 1 && yOf(bars[0].close) != null
  const size = () => ({ w: chart.timeScale().width(), h: chart.panes()[0].getHeight() })
  const place = (d) => ({ xa: xOf(d.a.t), ya: yOf(d.a.p), ...(d.b && { xb: xOf(d.b.t), yb: yOf(d.b.p) }) })

  const bell = (ctx, x, y) => {
    ctx.beginPath()
    ctx.moveTo(x - 4, y + 2.5); ctx.quadraticCurveTo(x - 2.6, y + 1, x - 2.6, y - 1); ctx.arc(x, y - 1, 2.6, Math.PI, 0); ctx.quadraticCurveTo(x + 2.6, y + 1, x + 4, y + 2.5); ctx.closePath()
    ctx.moveTo(x - 1, y + 4); ctx.lineTo(x + 1, y + 4); ctx.stroke()
  }
  const label = (ctx, d, box, small, { width: w, height: h }) => {
    const v = moveOf(symbol, d), head = pct(v.asset)
    const rows = small ? [] : [['LONG', 1], ['SHORT', -1]].map(([name, s]) => [name, `${usd(v.money * s)}  ${pct(v.onMargin * s, 1)}`, v.money * s >= 0 ? colors.up : colors.down])
    const mono = "500 10px 'DM Mono', monospace", hand = "600 9.5px 'Barlow', sans-serif"
    ctx.font = mono
    const wide = Math.max(ctx.measureText(head).width, ...rows.map((r) => ctx.measureText(r[1]).width + 32)) + 12, tall = 15 + rows.length * 13
    const mid = (Math.max(box.l, 0) + Math.min(box.r, w)) / 2
    const x = Math.min(w - wide - 4, Math.max(4, mid - wide / 2))
    // Dentro il rettangolo se ci sta, altrimenti subito oltre il prezzo di arrivo.
    const inside = box.b - box.t > tall + 8, up = d.b.p >= d.a.p
    const y = Math.min(h - tall - 3, Math.max(3, inside ? (Math.max(box.t, 0) + Math.min(box.b, h)) / 2 - tall / 2 : up ? box.t - tall - 4 : box.b + 4))
    ctx.fillStyle = colors.glass; ctx.strokeStyle = colors.edge; ctx.lineWidth = 1
    ctx.beginPath(); ctx.roundRect(x, y, wide, tall, [7, 3, 8, 3]); ctx.fill(); ctx.stroke()
    ctx.textBaseline = 'middle'; ctx.textAlign = 'center'; ctx.fillStyle = colors.fg
    ctx.fillText(head, x + wide / 2, y + 8)
    rows.forEach(([name, text, color], i) => {
      const ry = y + 20 + i * 13
      ctx.font = hand; ctx.textAlign = 'left'; ctx.fillStyle = colors.soft; ctx.fillText(name, x + 6, ry)
      ctx.font = mono; ctx.textAlign = 'right'; ctx.fillStyle = color; ctx.fillText(text, x + wide - 6, ry)
    })
  }
  const box = (q) => ({ l: Math.min(q.xa, q.xb), r: Math.max(q.xa, q.xb, Math.min(q.xa, q.xb) + 3), t: Math.min(q.ya, q.yb), b: Math.max(q.ya, q.yb) })

  const paint = (under) => (target) => {
    if (!items.length || !ready()) return
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const W = mediaSize.width
      for (const d of items) {
        const q = place(d), on = d.id === picked
        if (q.ya == null || (d.b && q.yb == null)) continue
        if (under) {
          if (d.kind !== 'rect') continue
          const r = box(q)
          ctx.fillStyle = `${d.b.p >= d.a.p ? colors.up : colors.down}14`
          ctx.fillRect(r.l, r.t, r.r - r.l, r.b - r.t)
          continue
        }
        ctx.strokeStyle = `${colors.fg}${on ? 'E0' : d.alert || d.kind === 'rect' ? '85' : '55'}`
        ctx.lineWidth = on ? 1.4 : 1
        ctx.setLineDash([])
        const line = (x1, y1, x2, y2) => { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke() }
        if (d.kind === 'level') {
          line(0, q.ya, W, q.ya)
          if (d.alert) bell(ctx, W - 48, q.ya - 8)
        } else if (d.kind === 'trend' && !d.b) {
          ctx.beginPath(); ctx.arc(q.xa, q.ya, 3.5, 0, 7); ctx.stroke()
        } else if (d.kind === 'trend') {
          line(q.xa, q.ya, q.xb, q.yb)
          const slope = (q.yb - q.ya) / (q.xb - q.xa)
          if (q.xb < W) { ctx.setLineDash([3, 4]); line(q.xb, q.yb, W, q.yb + slope * (W - q.xb)); ctx.setLineDash([]) }
          if (d.alert && q.xa < W - 52) bell(ctx, W - 48, q.ya + slope * (W - 48 - q.xa) - 9)
        } else {
          const r = box(q)
          if (r.r < 0 || r.l > W) continue
          line(r.l, r.t, r.r, r.t); line(r.l, r.b, r.r, r.b)
          ctx.globalAlpha = 0.45; line(r.l, r.t, r.l, r.b); line(r.r, r.t, r.r, r.b); ctx.globalAlpha = 1
          label(ctx, d, r, !on && r.r - r.l < 24 && r.b - r.t < 24, mediaSize)
        }
      }
    })
  }
  const views = [{ zOrder: () => 'bottom', renderer: () => ({ draw: paint(true) }) }, { zOrder: () => 'normal', renderer: () => ({ draw: paint(false) }) }]
  // Il prezzo della linea sta sulla scala, così non copre le candele.
  const tag = (d) => {
    const y = () => { const p = levelAt(d, now()); return p == null || !ready() ? null : yOf(p) }
    return { coordinate: () => y() ?? -100, visible: () => y() != null, tickVisible: () => false, text: () => fmt(levelAt(d, now()), pd), textColor: () => colors.fg, backColor: () => colors.tag }
  }
  return {
    attached(p) { chart = p.chart; series = p.series; request = p.requestUpdate },
    detached() { chart = series = request = null },
    paneViews: () => views,
    priceAxisViews: () => axis,
    bars(list) { bars = list },
    // draft = disegno in corso o in movimento: prende il posto di quello salvato.
    set(list, sel = null, draft = null) {
      items = draft ? [...list.filter((d) => d.id !== draft.id), draft] : list
      picked = draft?.id ?? sel
      axis = items.filter((d) => d.kind === 'level' || (d.kind === 'trend' && d.b)).map(tag)
      request?.()
    },
    update: () => request?.(),
    ready, size, place,
    barWidth: () => step().w,
    priceAt: (y) => series.coordinateToPrice(y),
    // Punto del grafico sotto il dito, sul centro della candela.
    at(x, y) {
      const { x0, w } = step(), i = Math.round((x - x0) / w), last = bars.length - 1
      const t = i < 0 ? bars[0].time + i * tf.sec : i > last ? bars[last].time + (i - last) * tf.sec : bars[i].time
      return { t: t + tf.sec / 2, p: series.coordinateToPrice(y) }
    },
    // Disegno toccato: prima le linee, poi l'interno di un rettangolo.
    hit(x, y) {
      if (!ready()) return null
      let best = null, min = NEAR_TAP
      for (const d of items) {
        const q = place(d)
        let far = Infinity
        if (d.kind === 'level') far = Math.abs(y - q.ya)
        else if (d.kind === 'trend') {
          const k = (q.yb - q.ya) / (q.xb - q.xa)
          far = x < q.xa ? Math.hypot(x - q.xa, y - q.ya) : Math.abs(q.ya + k * (x - q.xa) - y) / Math.hypot(1, k)
        } else {
          const r = box(q), out = Math.hypot(Math.max(r.l - x, 0, x - r.r), Math.max(r.t - y, 0, y - r.b))
          far = out ? out : NEAR_TAP - 1
        }
        if (far < min) { min = far; best = d.id }
      }
      return best
    },
  }
}
