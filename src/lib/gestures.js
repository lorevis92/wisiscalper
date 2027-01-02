// Movimento libero sui grafici. La libreria, finché la scala dei prezzi è automatica, ignora il trascinamento in verticale e
// riadatta i prezzi a ogni spostamento: appena muovi il grafico la scala automatica si spegne e la vista resta dove la lasci.
// Un dito lo gestisce la libreria (con il suo slancio); due dita le gestiamo qui: si ingrandisce nel punto in mezzo alle dita,
// tempo e prezzo insieme. Il doppio tocco sulla scala dei prezzi chiama `reset`.
const MIN_BAR = 0.6, MAX_BAR = 60 // px per candela

export function freeMove(el, { chart, series, full, reset, onMove }) {
  let moved = false // true = vista scelta a mano
  let start = null, base = null, multi = false, lastMulti = 0, tapAt = null
  const scale = () => chart.priceScale('right', 0), time = chart.timeScale()
  const local = (t) => { const r = el.getBoundingClientRect(); return { x: t.clientX - r.left, y: t.clientY - r.top } }
  const mine = (e) => [...e.touches].filter((t) => el.contains(t.target))
  const onAxis = (p) => p.x > time.width()
  const hold = () => { if (!moved) { moved = true; scale().setAutoScale(false) } }

  // Vista di partenza del gesto: prezzo = a - b * y, candela = from + x / w * (to - from).
  const view = () => {
    const lr = time.getVisibleLogicalRange(), pr = scale().getVisibleRange(), p0 = series.coordinateToPrice(0), p1 = series.coordinateToPrice(100)
    if (!lr || !pr || p0 == null || p1 == null) return null
    const b = (p0 - p1) / 100
    return { from: lr.from, to: lr.to, a: p0, b, top: (p0 - pr.to) / b, bottom: (p0 - pr.from) / b }
  }
  const fingers = (ts) => {
    const p = ts.slice(0, 2).map(local), q = p[1] || p[0]
    return { n: p.length, x: (p[0].x + q.x) / 2, y: (p[0].y + q.y) / 2, d: p[1] ? Math.max(20, Math.hypot(p[0].x - q.x, p[0].y - q.y)) : 1 }
  }
  let now = null
  const begin = (ts) => { base = { f: fingers(ts), v: now || view() } }
  function two(ts) {
    const { f, v } = base, g = fingers(ts), w = time.width()
    if (!v) return
    const len = v.to - v.from, want = g.d / f.d, bar = Math.min(MAX_BAR, Math.max(MIN_BAR, (w / len) * want))
    const size = w / bar, from = v.from + (f.x / w) * len - (g.x / w) * size
    const b = v.b / want, a = v.a - v.b * f.y + b * g.y
    now = { ...v, from, to: from + size, a, b }
    time.setVisibleLogicalRange({ from, to: from + size })
    scale().setVisibleRange({ from: a - b * v.bottom, to: a - b * v.top })
    onMove()
  }

  const touchStart = (e) => {
    const ts = mine(e)
    if (ts.length === 1) { start = { ...local(ts[0]), at: Date.now() }; multi = false; now = null; return }
    if (ts.length < 2 || onAxis(local(ts[0])) || onAxis(local(ts[1]))) return
    multi = true
    hold(); begin(ts)
  }
  const touchMove = (e) => {
    const ts = mine(e)
    if (!ts.length) return
    if (multi) { // anche il dito che resta dopo lo zoom continua da qui, senza salti
      if (e.cancelable) e.preventDefault()
      e.stopPropagation()
      if (base.f.n !== Math.min(2, ts.length)) begin(ts)
      return two(ts)
    }
    if (!start) return
    const p = local(ts[0]), dx = Math.abs(p.x - start.x), dy = Math.abs(p.y - start.y)
    if (!start.on && dx + dy >= 5) {
      // Nella pagina un gesto che parte in verticale scorre la pagina (stessa regola della libreria): qui non si tocca nulla.
      start.on = full || (!onAxis(start) && dx * 0.5 > dy) ? 'chart' : 'page'
      if (start.on === 'chart') hold()
    }
    if (start.on === 'chart') onMove()
  }
  const touchEnd = (e) => {
    const ts = mine(e)
    if (multi) {
      lastMulti = Date.now()
      if (ts.length) begin(ts); else { multi = false; base = now = null }
    } else if (start && !start.on && onAxis(start)) {
      const twice = tapAt && Date.now() - tapAt.at < 450 && Math.hypot(tapAt.x - start.x, tapAt.y - start.y) < 30
      tapAt = twice ? null : { x: start.x, y: start.y, at: Date.now() }
      if (twice) { if (e.cancelable) e.preventDefault(); back() }
    }
    if (!ts.length) start = null
  }
  const back = () => { moved = false; reset() }

  // Mouse: trascinare o usare la rotella ferma la vista, doppio clic sulla scala la riporta in automatico.
  let down = null
  const mouseDown = (e) => { down = e.button === 0 ? local(e) : null }
  const mouseMove = (e) => {
    if (!down || !(e.buttons & 1)) { down = null; return }
    const p = local(e)
    if (Math.abs(p.x - down.x) + Math.abs(p.y - down.y) >= 5 && (full || !onAxis(down))) { hold(); onMove() }
  }
  const wheel = () => { hold(); onMove() }
  const dbl = (e) => { if (onAxis(local(e))) back() }

  const on = [['touchstart', touchStart, { passive: true }], ['touchmove', touchMove, { passive: false }], ['touchend', touchEnd, { passive: false }], ['touchcancel', touchEnd, { passive: false }],
    ['mousedown', mouseDown], ['mousemove', mouseMove], ['wheel', wheel, { passive: true }], ['dblclick', dbl]]
  for (const [n, f, o] of on) el.addEventListener(n, f, { capture: true, ...o })
  return {
    moved: () => moved,
    auto: () => { moved = false },
    justZoomed: () => multi || Date.now() - lastMulti < 400,
    off: () => { for (const [n, f] of on) el.removeEventListener(n, f, { capture: true }) },
  }
}
