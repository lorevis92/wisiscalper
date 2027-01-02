import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CandlestickSeries, createChart, LineSeries, LineStyle } from 'lightweight-charts'
import { MARKETS, STOCH, TFS } from '../lib/config.js'
import { candles, loadOlder, longCandles, onCandles } from '../lib/feed.js'
import { entriesPrimitive, useEntries } from '../lib/entries.js'
import { emaLine, emaNow } from '../lib/ema.js'
import { rsiBars, stoch, watchStoch } from '../lib/glow.js'
import { stochRsi } from '../lib/indicators.js'
import { freshCross, zoneOf } from '../lib/signals.js'
import { liquidityPrimitive, pools, swings } from '../lib/liquidity.js'
import { obdPrimitive, orderBlocks } from '../lib/orderBlocks.js'
import { setLevels } from '../lib/broker.js'
import { levelError, moveAt, pnlAt } from '../lib/calc.js'
import { fmt, kText, liqAway, move as movePct, roundTo, usd } from '../lib/num.js'
import { account, dragging, live, settings, ticket, toast, useStore } from '../lib/store.js'
import { freeMove } from '../lib/gestures.js'
import { opening } from '../lib/alerts.js'
import { drawings, drawingsPrimitive } from '../lib/drawings.js'
import Drawings, { PENCIL } from './Drawings.jsx'
import Glow from './Glow.jsx'
import Stops from './Stops.jsx'
import Timeframes from './Timeframes.jsx'

export default function Charts({ symbol, theme }) {
  const tfs = useStore(settings, (s) => s.tfs)
  const toggle = (id) => settings.set((s) => ({ tfs: s.tfs.includes(id) ? s.tfs.filter((x) => x !== id) : [...s.tfs, id] }))
  const [full, setFull] = useState(null) // timeframe a tutto schermo
  // Notifica toccata: si apre il grafico su cui è nata la linea.
  const wanted = useStore(opening, (o) => o.tf)
  useEffect(() => {
    if (!wanted) return
    const tf = TFS.find((t) => t.id === wanted)
    if (tf) setFull(tf)
    opening.set({ tf: null })
  }, [wanted])
  const rsiMode = useStore(settings, (s) => s.rsiMode)
  useEffect(() => watchStoch(symbol), [symbol, rsiMode])
  const shown = TFS.filter((t) => tfs.includes(t.id))
  return <>
    <Timeframes symbol={symbol} tfs={tfs} toggle={toggle} />
    <div className="grid">
      {shown.map((tf) => <Chart key={`${symbol}:${tf.id}:${theme}`} symbol={symbol} tf={tf} onFull={() => setFull(tf)} />)}
      {!shown.length && <p className="empty">Tocca un timeframe qui sopra per vedere il suo grafico.</p>}
    </div>
    {full && <FullChart key={`${symbol}:${full.id}`} symbol={symbol} tf={full} onClose={() => setFull(null)} />}
  </>
}

// Un grafico a tutto schermo: zoom e scorrimento liberi, tre pulsanti dello stop in basso, vicino al pollice.
function FullChart({ symbol, tf, onClose }) {
  const pos = useStore(account, (a) => a.positions[symbol])
  const px = useStore(live, (l) => l.px[symbol]) || {}
  const inPct = useStore(settings, (s) => s.pctMode)
  const worth = inPct ? moveAt : pnlAt, text = inPct ? movePct : usd
  const now = pos ? worth(pos, pos.side === 1 ? px.bid : px.ask) : NaN
  // Il tasto Indietro del telefono chiude il grafico, come la X.
  const back = () => history.back()
  useEffect(() => {
    history.pushState({ full: true }, '')
    const esc = (e) => e.key === 'Escape' && back()
    addEventListener('popstate', onClose)
    addEventListener('keydown', esc)
    document.body.style.overflow = 'hidden'
    return () => { removeEventListener('popstate', onClose); removeEventListener('keydown', esc); document.body.style.overflow = '' }
  }, [])
  return createPortal(
    <div className="full" role="dialog" aria-modal="true" aria-label={`Grafico ${symbol} ${tf.id}`}>
      <header>
        <h3>{symbol} {tf.id}</h3>
        <Countdown tf={tf} />
        {pos
          ? <div className="full-pnl"><b className={now >= 0 ? 'g' : 'r'}>{text(now)}</b><small>{inPct ? 'stop' : 'allo stop'} {pos.sl == null ? '—' : text(worth(pos, pos.sl))}{inPct && ` · liq ${liqAway(pos.liq, px.mark)}`}</small></div>
          : <div className="full-pnl"><span>{fmt(px.last, MARKETS[symbol].pd)}</span></div>}
        <button onClick={back} aria-label="Chiudi il grafico">✕</button>
      </header>
      <Reading symbol={symbol} tf={tf.id} />
      <Chart symbol={symbol} tf={tf} full />
      {pos && <Stops pos={pos} />}
      <Glow symbol={symbol} tf={tf.id} />
    </div>, document.body)
}

// K, D e l'ultimo incrocio (nelle ultime 3 candele).
function Reading({ symbol, tf }) {
  const s = useStore(stoch, (x) => (x.symbol === symbol ? x.read[tf] : null))
  const c = s?.cross, zone = zoneOf(s?.k)
  return <div className="read">
    <span>K <b>{kText(s?.k)}</b></span><span className="rd">D <b>{kText(s?.d)}</b></span>
    {zone && <span className={`zone ${zone}`}>{zone === 'low' ? 'Ipervenduto' : 'Ipercomprato'}</span>}
    {c && <span className={`cross ${c.up ? 'up' : 'down'}`}>{c.up ? '↑ K sopra D' : '↓ K sotto D'}</span>}
  </div>
}
// Due respiri di luce dorata quando K incrocia D dentro la zona, sulla candela attuale o su quella prima.
function Pulse({ symbol, tf }) {
  const on = useStore(stoch, (x) => x.symbol === symbol && freshCross(x.read[tf]))
  return on ? <i className="pulse" /> : null
}

const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim()
const local = (t) => new Date(t * 1000)
const hhmm = (t) => local(t).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
// Candele aggiunte davanti alla vecchia prima candela; negativo se è stata tolta.
const addedBefore = (list, time, sec) => { const i = list.findIndex((c) => c.time >= time); return i < 0 ? 0 : i || Math.round((time - list[0].time) / sec) }
const ddmm = (t) => local(t).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' })

function Chart({ symbol, tf, full, onFull }) {
  const box = useRef(null), api = useRef(null), edge = useRef(null), tap = useRef(null)
  const [tool, setTool] = useState(null) // matita: null = disegni bloccati, 'menu', 'edit' = modifica, o la forma in corso
  const pos = useStore(account, (a) => a.positions[symbol])
  const on = useStore(settings, (s) => s.showPos)
  const obd = useStore(settings, (s) => s.showObd)
  const liq = useStore(settings, (s) => s.showLiq)
  const showDots = useStore(settings, (s) => s.showDots)
  const entered = useEntries(symbol)
  const rsiMode = useStore(settings, (s) => s.rsiMode)
  const m = MARKETS[symbol]

  useEffect(() => {
    const c = { text: css('--text2'), line: css('--grid'), up: css('--green'), down: css('--red'), fg: css('--ink'), muted: css('--muted'), coinLine: css('--coin-line'), bg: css(full ? '--bg' : '--card') }
    const chart = createChart(box.current, {
      autoSize: true,
      layout: { background: { color: 'transparent' }, textColor: c.text, fontFamily: "'DM Mono', monospace", fontSize: 10, attributionLogo: false, panes: { separatorColor: css('--edge'), enableResize: false } },
      grid: { vertLines: { visible: false }, horzLines: { color: c.line } },
      rightPriceScale: { borderVisible: false, minimumWidth: 62 },
      timeScale: { borderVisible: false, timeVisible: tf.sec < 86400, rightOffset: 6, barSpacing: 7, tickMarkFormatter: (t, type) => (type < 3 ? ddmm(t) : hhmm(t)) },
      localization: { locale: 'it-IT', timeFormatter: (t) => `${ddmm(t)} ${tf.sec < 86400 ? hhmm(t) : ''}` },
      crosshair: { mode: 0 },
      // Nella pagina un gesto che parte in verticale scorre la pagina; a tutto schermo muove il grafico e si può tirare anche la
      // scala dei prezzi. Il resto del movimento è in lib/gestures.js.
      handleScroll: { vertTouchDrag: !!full },
      handleScale: { axisPressedMouseMove: { time: true, price: !!full }, pinch: false, mouseWheel: false },
    })
    // EMA 200: aggiunta prima delle candele, così resta dietro. La scala segue solo le candele.
    const ema = chart.addSeries(LineSeries, { color: css('--ema'), lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat: { type: 'custom', minMove: 10 ** -m.pd, formatter: (p) => fmt(p, m.pd) }, autoscaleInfoProvider: () => null })
    // La linea è trasparente: l'etichetta sulla scala è a parte, così resta piena e leggibile.
    const emaTag = ema.createPriceLine({ price: 0, lineVisible: false, axisLabelVisible: false, axisLabelColor: css('--gold'), axisLabelTextColor: '#111111' })
    const price = chart.addSeries(CandlestickSeries, {
      upColor: c.up, downColor: c.down, wickUpColor: c.up, wickDownColor: c.down, borderVisible: false, priceLineStyle: LineStyle.Dotted,
      priceFormat: { type: 'custom', minMove: 10 ** -m.pd, formatter: (p) => fmt(p, m.pd) },
      // Con "Position" attivo la scala si allarga per far entrare entrata, SL e TP, senza schiacciare le candele.
      autoscaleInfoProvider: (orig) => {
        const r = orig()
        const p = api.current?.levels
        if (!r?.priceRange || !p) return r
        let { minValue, maxValue } = r.priceRange
        const room = (maxValue - minValue) * 1.6
        for (const v of p) if (v != null && v > minValue - room && v < maxValue + room) { minValue = Math.min(minValue, v); maxValue = Math.max(maxValue, v) }
        return { ...r, priceRange: { minValue, maxValue } }
      },
    })
    price.priceScale().applyOptions({ scaleMargins: { top: 0.14, bottom: 0.1 } })
    const osc = { priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat: { type: 'custom', minMove: 1, formatter: (v) => String(Math.round(v)) }, autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }) }
    const d = chart.addSeries(LineSeries, { ...osc, color: `${c.muted}B0`, lineWidth: 1 }, 1)
    const k = chart.addSeries(LineSeries, { ...osc, color: c.fg, lineWidth: 1.25, lastValueVisible: true }, 1)
    for (const v of [STOCH.high, STOCH.low]) k.createPriceLine({ price: v, color: `${v === STOCH.high ? c.down : c.up}80`, lineStyle: LineStyle.Dotted, lineWidth: 1, axisLabelVisible: false })
    chart.panes()[0].setStretchFactor(3)
    chart.panes()[1].setStretchFactor(1)
    api.current = { chart, price, levels: null }

    // A tutto schermo si scorre anche nelle candele più vecchie, caricate man mano.
    const source = () => (full ? longCandles(symbol, tf.id).list : candles(symbol, tf.id))
    const reset = () => {
      move?.auto()
      const n = source().length
      for (const i of [0, 1]) chart.priceScale('right', i).applyOptions({ autoScale: true })
      chart.timeScale().setVisibleLogicalRange({ from: n - (full ? 70 : 54), to: n + 6 })
    }
    api.current.reset = reset
    const move = freeMove(box.current, { chart, series: price, full: !!full, reset, onMove: () => placeEdge() })
    if (full) chart.timeScale().subscribeVisibleLogicalRangeChange((r) => { if (r && r.from < 20 && source().length < 5000) loadOlder(symbol, tf.base) })

    // Zone OBD: si ricalcolano solo quando cambia una candela chiusa, non a ogni prezzo.
    const zones = obdPrimitive(c)
    price.attachPrimitive(zones)
    let sig = ''
    const drawObd = () => {
      const list = source()
      if (!settings.get().showObd || list.length < 2) { if (sig) { sig = ''; zones.set(null) } return }
      const long = longCandles(symbol, tf.id)
      const b = long.list.at(-2)
      const now = [long.list.length, long.list[0].time, long.start, b.time, b.high, b.low, b.close, b.volume].join()
      if (now !== sig) { sig = now; zones.set(orderBlocks(long.list, long.start), long.list.length - list.length, list.length) }
      if (zones.wantsHistory()) loadOlder(symbol, tf.base)
    }
    api.current.drawObd = drawObd

    // Disegni: sotto i pallini. Il rettangolo segue margine e leva impostati.
    const pen = drawingsPrimitive({ ...c, soft: c.text, glass: css('--glass'), edge: css('--edge'), tag: css('--tag') }, symbol, tf)
    price.attachPrimitive(pen)
    pen.set(settings.get().showDraw ? drawings.get()[symbol] : [])
    api.current.pen = pen
    const offTicket = ticket.sub(pen.update), offMode = settings.sub(pen.update)
    chart.subscribeClick((p) => { if (!move.justZoomed()) tap.current?.(p) })

    const dots = entriesPrimitive(c)
    price.attachPrimitive(dots)
    api.current.dots = dots

    // LIQUIDITY: i punti si ricalcolano quando chiude una candela; a ogni prezzo si tolgono solo quelli appena presi.
    const coins = liquidityPrimitive(c)
    price.attachPrimitive(coins)
    let liqSig = '', found = null, liqNow = ''
    const drawLiq = () => {
      const list = source()
      if (!settings.get().showLiq || list.length < 2) { if (liqSig) { liqSig = ''; coins.set([]) } return }
      const b = list.at(-2), now = list.at(-1)
      const sig = [list.length, list[0].time, b.time, b.high, b.low, b.close].join()
      if (sig !== liqSig) { liqSig = sig; found = swings(list); liqNow = '' }
      const left = found.points.filter((p) => (p.side === 1 ? now.high <= p.price : now.low >= p.price)).length
      if (String(left) !== liqNow) { liqNow = String(left); coins.set(pools(found, now)) }
    }
    api.current.drawLiq = drawLiq

    // EMA fuori dalla vista: la sua etichetta resta sul bordo della scala, con la freccia verso la linea.
    let emaValue = null, raf = 0
    const placeEdge = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        const tag = edge.current
        if (!tag) return
        const h = chart.panes()[0].getHeight(), y = emaValue == null ? null : ema.priceToCoordinate(emaValue)
        tag.hidden = y == null || (y >= 0 && y <= h)
        if (tag.hidden) return
        tag.textContent = `${y < 0 ? '▲' : '▼'} ${fmt(emaValue, m.pd)}`
        tag.style.top = y < 0 ? '2px' : `${h - 20}px`
        tag.style.width = `${chart.priceScale('right').width()}px`
      })
    }
    chart.timeScale().subscribeVisibleLogicalRangeChange(placeEdge)
    chart.timeScale().subscribeSizeChange(placeEdge)
    let emaKey = ''
    const drawEma = (list, all) => {
      const e = emaLine(symbol, tf.id, list), last = list.at(-1)
      emaValue = e && emaNow(e, last.close)
      if (!e) { if (emaKey) { emaKey = ''; ema.setData([]) } }
      else if (all || e.key !== emaKey) {
        emaKey = e.key
        ema.setData(list.map((x) => { const value = x === last ? emaValue : e.at.get(x.time); return value == null ? { time: x.time } : { time: x.time, value } }))
      } else ema.update({ time: last.time, value: emaValue })
      emaTag.applyOptions({ price: emaValue ?? 0, axisLabelVisible: emaValue != null })
      placeEdge()
    }

    let first = true, lastTime = 0, firstTime = 0, lastClose = 0
    const draw = (all) => {
      const list = source()
      if (!list.length) return
      dots.bars(list)
      pen.bars(list)
      // Anche la candela appena chiusa può ricevere un ultimo ritocco: in quel caso si ridisegna tutto.
      const whole = all || list.at(-1).time !== lastTime || list[0].time !== firstTime || list.at(-2)?.close !== lastClose
      const live = settings.get().rsiMode === 'live'
      // Vista scelta a mano: con una candela nuova o più storico restano sullo schermo le stesse candele.
      const kept = whole && !first && move.moved() ? chart.timeScale().getVisibleLogicalRange() : null
      const shift = kept ? addedBefore(list, firstTime, tf.sec) : 0
      const s = whole || live ? stochRsi(rsiBars(list)) : null
      const point = (arr) => (c2, i) => (arr[i] == null ? { time: c2.time } : { time: c2.time, value: arr[i] })
      if (whole) {
        price.setData(list); k.setData(list.map(point(s.k))); d.setData(list.map(point(s.d)))
      } else {
        const i = list.length - 1
        price.update(list[i])
        if (s?.k[i] != null) k.update({ time: list[i].time, value: s.k[i] })
        if (s?.d[i] != null) d.update({ time: list[i].time, value: s.d[i] })
      }
      drawEma(list, whole)
      if (kept) chart.timeScale().setVisibleLogicalRange({ from: kept.from + shift, to: kept.to + shift })
      lastTime = list.at(-1).time; firstTime = list[0].time; lastClose = list.at(-2)?.close
      if (first) { first = false; reset() }
      drawObd()
      drawLiq()
    }
    api.current.draw = draw
    draw(true)
    const off = onCandles((s, base, all) => { if (s === symbol && base === tf.base) draw(all) })
    return () => { off(); move.off(); offTicket(); offMode(); cancelAnimationFrame(raf); api.current = null; chart.remove() }
  }, [])

  useEffect(() => { api.current?.drawObd() }, [obd])
  useEffect(() => { api.current?.drawLiq() }, [liq])
  useEffect(() => { api.current?.dots.set(showDots ? entered : []) }, [entered, showDots])
  useEffect(() => { api.current?.draw(true) }, [rsiMode])

  const visible = !!(on && pos)
  useEffect(() => {
    const a = api.current
    if (!a) return
    a.levels = visible ? [pos.entry, pos.sl, pos.tp] : null
    a.price.applyOptions({}) // ricalcola la scala
  }, [visible, pos?.entry, pos?.sl, pos?.tp])

  return (
    <article className={full ? 'full-body' : 'card sk'}>
      {!full && <>
        <Glow symbol={symbol} tf={tf.id} />
        <Pulse symbol={symbol} tf={tf.id} />
        <i className="tape" />
        <div className="card-head"><h3>{tf.id}</h3><Countdown tf={tf} />
          <button className="zoom" onClick={onFull} aria-label={`Apri il grafico ${tf.id} a tutto schermo`}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.5 2H14V6.5 M14 2L9 7 M6.5 14H2V9.5 M2 14L7 9" /></svg>
          </button>
        </div>
        <Reading symbol={symbol} tf={tf.id} />
      </>}
      <div className="plot">
        <div ref={box} className="canvas" />
        <span ref={edge} className="ema-edge" title="EMA 200" hidden />
        <Drawings api={api} tap={tap} symbol={symbol} tf={tf} tool={tool} setTool={setTool} />
        {visible && <Overlay api={api} pos={pos} m={m} />}
        <div className="tools">
          <button aria-pressed={obd} aria-label="Order Block Detector: zone di supporto e resistenza"
            onClick={() => settings.set({ showObd: !obd })}>OBD</button>
          <button aria-pressed={on} onClick={() => {
            settings.set({ showPos: !on })
            if (!on && !pos) toast(`Nessuna posizione aperta su ${symbol}: entrata, TP e SL compaiono quando ne apri una`)
          }}>POSITION</button>
          {full && <button onClick={() => api.current?.reset()} aria-label="Rimetti a posto zoom e scala">AUTO</button>}
          <button className={`pen ${tool && tool !== 'menu' ? 'editing' : ''}`} aria-pressed={!!tool} aria-label={!tool ? 'Disegni: apri il menu' : tool === 'menu' ? 'Disegni: modifica quelli esistenti' : 'Disegni: blocca'} onClick={() => {
            if (tool === 'menu') settings.set({ showDraw: true })
            setTool(!tool ? 'menu' : tool === 'menu' ? 'edit' : null)
          }}><svg viewBox="0 0 20 20" aria-hidden="true"><path d={PENCIL} /></svg></button>
        </div>
      </div>
    </article>
  )
}

function Countdown({ tf: { sec, shift = 0 } }) {
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t) }, [])
  const left = sec - ((Math.floor(Date.now() / 1000) - shift) % sec)
  const g = Math.floor(left / 86400), h = Math.floor((left % 86400) / 3600), mm = String(Math.floor((left % 3600) / 60)).padStart(2, '0'), ss = String(left % 60).padStart(2, '0')
  return <span className="count" title="Alla prossima candela">{g ? `${g}g ` : ''}{g || h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`}</span>
}

// Linee senza scritte: entrata tratteggiata, TP con la corona, SL con la X. Si trascinano dalla corona e dalla X;
// mentre trascini, accanto al dito c'è quanto valgono. L'ordine cambia quando alzi il dito.
function Overlay({ api, pos, m }) {
  const els = useRef({})
  const drag = useRef(null)
  const inPct = useStore(settings, (s) => s.pctMode)
  const [ghost, setGhost] = useState(null) // {kind, price, held}: held = il dito è ancora giù

  useEffect(() => {
    let id
    const place = () => {
      const a = api.current
      if (a) {
        const h = a.chart.panes()[0].getHeight()
        const right = a.chart.priceScale('right').width()
        const knobs = []
        for (const kind of ['entry', 'sl', 'tp']) {
          const el = els.current[kind]
          if (!el) continue
          const v = drag.current?.kind === kind ? drag.current.price : pos[kind]
          const y = a.price.priceToCoordinate(v)
          if (y == null) { el.style.visibility = 'hidden'; continue }
          const cy = kind === 'entry' ? y : Math.min(h - 14, Math.max(14, y))
          el.style.visibility = 'visible'
          el.style.right = `${right}px`
          el.style.transform = `translateY(${cy}px)`
          el.dataset.off = y < 0 ? 'up' : y > h ? 'down' : ''
          if (kind !== 'entry') knobs.push({ el, y, cy, at: cy })
        }
        // Corona e X vicine: si scostano nell'ordine dei prezzi, così ognuna si prende col dito. Le linee restano al loro prezzo.
        const GAP = 28
        const [p, q] = knobs.sort((x, y) => x.y - y.y)
        if (q && q.at - p.at < GAP) {
          const mid = Math.min(h - 14 - GAP / 2, Math.max(14 + GAP / 2, (p.at + q.at) / 2))
          p.at = mid - GAP / 2; q.at = mid + GAP / 2
        }
        const near = !!q && q.at - p.at < 48
        knobs.forEach((x, i) => {
          x.el.style.setProperty('--dy', `${x.at - x.cy}px`)
          x.el.dataset.near = near ? (i ? 'below' : 'above') : ''
        })
      }
      id = requestAnimationFrame(place)
    }
    place()
    return () => cancelAnimationFrame(id)
  }, [pos])

  const show = (g) => { setGhost(g); dragging.set(g ? { symbol: pos.symbol, ...g } : { symbol: null, kind: null, price: null }) }
  useEffect(() => () => { if (drag.current) dragging.set({ symbol: null, kind: null, price: null }) }, [])

  const events = (kind) => ({
    onPointerDown: (e) => {
      if (account.get().busy) return
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      // Un livello fuori scala si prende dal bordo, dove sta il suo simbolo.
      const h = api.current.chart.panes()[0].getHeight()
      const c0 = Math.min(h, Math.max(0, api.current.price.priceToCoordinate(pos[kind])))
      drag.current = { kind, price: pos[kind], y0: e.clientY, c0 }
      show({ kind, price: pos[kind], held: true })
    },
    onPointerMove: (e) => {
      const g = drag.current
      if (!g) return
      g.moved = g.moved || Math.abs(e.clientY - g.y0) > 3
      const p = g.moved && api.current?.price.coordinateToPrice(g.c0 + e.clientY - g.y0)
      if (!(p > 0)) return
      g.price = roundTo(p, m.pd)
      show({ kind, price: g.price, held: true })
    },
    onPointerUp: async () => {
      const g = drag.current
      if (!g) return
      const end = () => { drag.current = null; show(null) }
      if (!g.moved || g.price === pos[kind]) return end()
      const err = levelError(kind, pos.side, g.price, live.get().px[pos.symbol] || {}, pos.liq)
      if (err) { toast(err, 'loss'); return end() }
      show({ kind, price: g.price, held: false })
      await setLevels(pos, { [kind]: g.price })
      end()
    },
    onPointerCancel: () => { drag.current = null; show(null) },
  })
  const line = (kind) => {
    const v = ghost?.kind === kind ? ghost.price : pos[kind]
    if (v == null) return null
    const money = (inPct ? moveAt : pnlAt)(pos, v)
    return (
      <div key={kind} ref={(el) => { els.current[kind] = el }} className={`lvl ${kind} ${ghost?.kind === kind ? 'moving' : ''}`}>
        {kind !== 'entry' && <>
          <svg className="wave" viewBox="0 0 360 6" preserveAspectRatio="none" aria-hidden="true"><path d="M0 3 Q90 1.4 180 3 T360 3" /></svg>
          <button className="knob" aria-label={kind === 'tp' ? 'Trascina il take profit' : 'Trascina lo stop loss'} {...events(kind)}>
            <svg viewBox="-12 -12 24 24" aria-hidden="true">{kind === 'tp'
              ? <path className="crown" d="M-6 4 L-7 -4 L-2.5 0 L0 -6 L2.5 0 L7 -4 L6 4 Z" />
              : <path className="cross" d="M-4 -4 L4 4 M4 -4 L-4 4" />}</svg>
          </button>
          {ghost?.kind === kind && ghost.held && <output className={`worth sk ${money >= 0 ? 'g' : 'r'}`}>{(inPct ? movePct : usd)(money)}</output>}
        </>}
      </div>
    )
  }
  return <div className="overlay">{line('entry')}{line('tp')}{line('sl')}</div>
}
