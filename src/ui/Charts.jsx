import { useEffect, useRef, useState } from 'react'
import { CandlestickSeries, createChart, LineSeries, LineStyle } from 'lightweight-charts'
import { MARKETS, STOCH, TFS } from '../lib/config.js'
import { candles, loadOlder, longCandles, onCandles } from '../lib/feed.js'
import { stochRsi } from '../lib/indicators.js'
import { obdPrimitive, orderBlocks } from '../lib/orderBlocks.js'
import { setLevels } from '../lib/broker.js'
import { levelError } from '../lib/calc.js'
import { fmt, roundTo } from '../lib/num.js'
import { account, dragging, live, settings, toast, useStore } from '../lib/store.js'

export default function Charts({ symbol, theme }) {
  const tfs = useStore(settings, (s) => s.tfs)
  const toggle = (id) => settings.set((s) => ({ tfs: s.tfs.includes(id) ? s.tfs.filter((x) => x !== id) : [...s.tfs, id] }))
  const shown = TFS.filter((t) => tfs.includes(t.id))
  return <>
    <Strip symbol={symbol} tfs={tfs} toggle={toggle} />
    <div className="grid">
      {shown.map((tf) => <Chart key={`${symbol}:${tf.id}:${theme}`} symbol={symbol} tf={tf} />)}
      {!shown.length && <p className="empty">Tocca un timeframe qui sopra per vedere il suo grafico.</p>}
    </div>
  </>
}

// Stoch RSI di tutti i timeframe a colpo d'occhio. Un tocco mostra o nasconde il grafico.
function Strip({ symbol, tfs, toggle }) {
  const [k, setK] = useState({})
  useEffect(() => {
    const calc = () => setK(Object.fromEntries(TFS.map((t) => [t.id, stochRsi(candles(symbol, t.id)).k.at(-1)])))
    calc()
    let wait = null
    const off = onCandles((s) => { if (s === symbol) wait ??= setTimeout(() => { wait = null; calc() }, 1000) })
    return () => { off(); clearTimeout(wait) }
  }, [symbol])
  return (
    <div className="strip">
      {TFS.map((t) => {
        const v = k[t.id]
        const zone = v == null ? '' : v >= STOCH.high ? 'high' : v <= STOCH.low ? 'low' : ''
        return <button key={t.id} aria-pressed={tfs.includes(t.id)} className={zone} onClick={() => toggle(t.id)}>
          <span>{t.id}</span><b>{v == null ? '–' : Math.round(v)}</b><i style={{ height: `${v ?? 0}%` }} />
        </button>
      })}
    </div>
  )
}

const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim()
const local = (t) => new Date(t * 1000)
const hhmm = (t) => local(t).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
const ddmm = (t) => local(t).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' })

function Chart({ symbol, tf }) {
  const box = useRef(null), api = useRef(null)
  const pos = useStore(account, (a) => a.positions[symbol])
  const on = useStore(settings, (s) => !!s.posOn[tf.id])
  const obd = useStore(settings, (s) => !!s.obdOn[tf.id])
  const m = MARKETS[symbol]

  useEffect(() => {
    const c = { text: css('--text2'), line: css('--grid'), up: css('--green'), down: css('--red'), fg: css('--ink'), muted: css('--muted') }
    const chart = createChart(box.current, {
      autoSize: true,
      layout: { background: { color: 'transparent' }, textColor: c.text, fontFamily: "'DM Mono', monospace", fontSize: 10, attributionLogo: false, panes: { separatorColor: c.fg, enableResize: false } },
      grid: { vertLines: { visible: false }, horzLines: { color: c.line } },
      rightPriceScale: { borderVisible: false, minimumWidth: 62 },
      timeScale: { borderVisible: false, timeVisible: tf.sec < 86400, rightOffset: 6, barSpacing: 7, tickMarkFormatter: (t, type) => (type < 3 ? ddmm(t) : hhmm(t)) },
      localization: { locale: 'it-IT', timeFormatter: (t) => `${ddmm(t)} ${tf.sec < 86400 ? hhmm(t) : ''}` },
      crosshair: { mode: 0 },
      handleScroll: { vertTouchDrag: false }, // il dito in verticale scorre la pagina
      handleScale: { axisPressedMouseMove: { price: false } },
    })
    const price = chart.addSeries(CandlestickSeries, {
      upColor: c.up, downColor: c.down, wickUpColor: c.up, wickDownColor: c.down, borderVisible: false,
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
    const d = chart.addSeries(LineSeries, { ...osc, color: c.muted, lineWidth: 1 }, 1)
    const k = chart.addSeries(LineSeries, { ...osc, color: c.fg, lineWidth: 2, lastValueVisible: true }, 1)
    for (const v of [STOCH.high, STOCH.low]) k.createPriceLine({ price: v, color: v === STOCH.high ? c.down : c.up, lineStyle: LineStyle.Dotted, lineWidth: 1, axisLabelVisible: false })
    chart.panes()[0].setStretchFactor(3)
    chart.panes()[1].setStretchFactor(1)
    api.current = { chart, price, levels: null }

    // Zone OBD: si ricalcolano solo quando cambia una candela chiusa, non a ogni prezzo.
    const zones = obdPrimitive(c)
    price.attachPrimitive(zones)
    let sig = ''
    const drawObd = () => {
      const list = candles(symbol, tf.id)
      if (!settings.get().obdOn[tf.id] || list.length < 2) { if (sig) { sig = ''; zones.set(null) } return }
      const long = longCandles(symbol, tf.id)
      const b = long.list.at(-2)
      const now = [long.list.length, long.list[0].time, long.start, b.time, b.high, b.low, b.close, b.volume].join()
      if (now !== sig) { sig = now; zones.set(orderBlocks(long.list, long.start), long.list.length - list.length, list.length) }
      if (zones.wantsHistory()) loadOlder(symbol, tf.base)
    }
    api.current.drawObd = drawObd

    let first = true, lastTime = 0
    const draw = (full) => {
      const list = candles(symbol, tf.id)
      if (!list.length) return
      const s = stochRsi(list)
      const point = (arr) => (c2, i) => (arr[i] == null ? { time: c2.time } : { time: c2.time, value: arr[i] })
      if (full || list.at(-1).time !== lastTime) {
        price.setData(list); k.setData(list.map(point(s.k))); d.setData(list.map(point(s.d)))
      } else {
        const i = list.length - 1
        price.update(list[i])
        if (s.k[i] != null) k.update({ time: list[i].time, value: s.k[i] })
        if (s.d[i] != null) d.update({ time: list[i].time, value: s.d[i] })
      }
      lastTime = list.at(-1).time
      if (first) { first = false; chart.timeScale().setVisibleLogicalRange({ from: list.length - 54, to: list.length + 6 }) }
      drawObd()
    }
    draw(true)
    const off = onCandles((s, base, reset) => { if (s === symbol && base === tf.base) draw(reset) })
    return () => { off(); api.current = null; chart.remove() }
  }, [])

  useEffect(() => { api.current?.drawObd() }, [obd])

  const visible = !!(on && pos)
  useEffect(() => {
    const a = api.current
    if (!a) return
    a.levels = visible ? [pos.entry, pos.sl, pos.tp] : null
    a.price.applyOptions({}) // ricalcola la scala
  }, [visible, pos?.entry, pos?.sl, pos?.tp])

  return (
    <article className="card sk">
      <i className="tape" />
      <div className="card-head"><h3>{tf.id}</h3><Countdown sec={tf.sec} /></div>
      <div className="plot">
        <div ref={box} className="canvas" />
        {visible && <Overlay api={api} pos={pos} m={m} />}
        <div className="tools">
          <button aria-pressed={obd} aria-label="Order Block Detector: zone di supporto e resistenza"
            onClick={() => settings.set((s) => ({ obdOn: { ...s.obdOn, [tf.id]: !obd } }))}>OBD</button>
          <button aria-pressed={on} onClick={() => {
            settings.set((s) => ({ posOn: { ...s.posOn, [tf.id]: !on } }))
            if (!on && !pos) toast(`Nessuna posizione aperta su ${symbol}: entrata, TP e SL compaiono quando ne apri una`)
          }}>POSITION</button>
        </div>
      </div>
    </article>
  )
}

function Countdown({ sec }) {
  const [, tick] = useState(0)
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t) }, [])
  const left = sec - (Math.floor(Date.now() / 1000) % sec)
  const h = Math.floor(left / 3600), mm = String(Math.floor((left % 3600) / 60)).padStart(2, '0'), ss = String(left % 60).padStart(2, '0')
  return <span className="count" title="Alla prossima candela">{h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`}</span>
}

// Linee senza scritte: entrata tratteggiata, TP con la corona, SL con la X. Si trascinano dalla corona e dalla X;
// quanto valgono si legge in alto e l'ordine cambia quando alzi il dito.
function Overlay({ api, pos, m }) {
  const els = useRef({})
  const drag = useRef(null)
  const [ghost, setGhost] = useState(null) // {kind, price}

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
      show({ kind, price: pos[kind] })
    },
    onPointerMove: (e) => {
      const g = drag.current
      if (!g) return
      g.moved = g.moved || Math.abs(e.clientY - g.y0) > 3
      const p = g.moved && api.current?.price.coordinateToPrice(g.c0 + e.clientY - g.y0)
      if (!(p > 0)) return
      g.price = roundTo(p, m.pd)
      show({ kind, price: g.price })
    },
    onPointerUp: async () => {
      const g = drag.current
      if (!g) return
      const end = () => { drag.current = null; show(null) }
      if (!g.moved || g.price === pos[kind]) return end()
      const err = levelError(kind, pos.side, g.price, live.get().px[pos.symbol] || {}, pos.liq)
      if (err) { toast(err, 'loss'); return end() }
      await setLevels(pos, { [kind]: g.price })
      end()
    },
    onPointerCancel: () => { drag.current = null; show(null) },
  })
  const line = (kind) => {
    const v = ghost?.kind === kind ? ghost.price : pos[kind]
    if (v == null) return null
    return (
      <div key={kind} ref={(el) => { els.current[kind] = el }} className={`lvl ${kind} ${ghost?.kind === kind ? 'moving' : ''}`}>
        {kind !== 'entry' && <>
          <svg className="wave" viewBox="0 0 360 6" preserveAspectRatio="none" aria-hidden="true"><path d="M0 3 Q90 1.4 180 3 T360 3" /></svg>
          <button className="knob" aria-label={kind === 'tp' ? 'Trascina il take profit' : 'Trascina lo stop loss'} {...events(kind)}>
            <svg viewBox="-12 -12 24 24" aria-hidden="true">{kind === 'tp'
              ? <path className="crown" d="M-6 4 L-7 -4 L-2.5 0 L0 -6 L2.5 0 L7 -4 L6 4 Z" />
              : <path className="cross" d="M-4 -4 L4 4 M4 -4 L-4 4" />}</svg>
          </button>
        </>}
      </div>
    )
  }
  return <div className="overlay">{line('entry')}{line('tp')}{line('sl')}</div>
}
