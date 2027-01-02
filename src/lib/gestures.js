// Movimento libero sui grafici. La libreria, finché la scala dei prezzi è automatica, ignora il trascinamento in verticale e
// riadatta i prezzi a ogni spostamento: appena muovi il grafico la scala automatica si spegne e la vista resta dove la lasci.
// Un dito lo gestisce la libreria (con il suo slancio); due dita e rotella le gestiamo qui: si ingrandisce nel punto in mezzo alle
// dita (o sotto il mouse), tempo e prezzo insieme. Solo la scala dei prezzi cambia lo schiacciamento, e lo zoom lo mantiene. Il doppio tocco sulla scala dei prezzi chiama `reset`.
const MIN_BAR = 0.6, MAX_BAR = 60 // px per candela

// Massimo e minimo delle candele tra due posizioni. Vicino ai bordi il peso cresce piano, da poco fuori a poco dentro: così
// una candela che entra o esce dalla vista non fa scattare l'altezza.
export function reach(bars, from, to) {
  const fade = (to - from) * 0.16, l = from - fade / 2, r = to + fade / 2, mid = (from + to) / 2
  const at = (i) => Math.min(1, Math.max(0, Math.min(i + 0.5 - l, r - i + 0.5) / fade))
  const a = Math.max(0, Math.ceil(l - 0.5)), z = Math.min(bars.length - 1, Math.floor(r + 0.5))
  if (z - a < 1) return null
  const c = bars[Math.min(z, Math.max(a, Math.round(mid)))], m = (c.high + c.low) / 2
  let hi = c.high, lo = c.low
  for (let i = a; i <= z; i++) { const k = at(i); hi = Math.max(hi, m + (bars[i].high - m) * k); lo = Math.min(lo, m + (bars[i].low - m) * k) }
  return hi > lo ? { hi, lo } : null
}

// Nuova vista dopo uno zoom di `want` volte attorno a f = { x, y } (px). v: prezzo = a - b * y, candela = from + x / w * (to - from);
// h = altezza del riquadro dei prezzi. Con lo stesso fattore sui due assi, rimpicciolendo il grafico si appiattisce: il tempo in vista
// cresce più in fretta dell'escursione dei prezzi. Quindi il fattore del prezzo è quello che lascia alle candele in vista la stessa
// altezza sullo schermo. Dipende solo dallo zoom del tempo: ai limiti i due assi si fermano insieme.
export function zoomed(v, bars, f, want, w, h) {
  const len = v.to - v.from, was = w / len
  const bar = Math.min(Math.max(MAX_BAR, was), Math.max(Math.min(MIN_BAR, was), was * want)), k = bar / was
  const i = v.from + (f.x / w) * len, from = i - f.x / bar, p = v.a - v.b * f.y
  const r0 = reach(bars, v.from, v.to), r1 = reach(bars, from, from + w / bar)
  let b = v.b / k
  if (r0 && r1) {
    const same = (v.b * (r1.hi - r1.lo)) / (r0.hi - r0.lo)
    // Il punto tra le dita resta fermo: se così le candele uscissero sopra o sotto, si stringe quanto basta, mai più dello zoom del tempo.
    const top = Math.min(h * 0.04, (v.a - r0.hi) / v.b), bottom = Math.max(h * 0.96, (v.a - r0.lo) / v.b)
    const need = Math.max(f.y - top > 1 ? (r1.hi - p) / (f.y - top) : 0, bottom - f.y > 1 ? (p - r1.lo) / (bottom - f.y) : 0)
    b = Math.min(Math.max(same, need), Math.max(same, v.b / k))
  }
  return { i, p, k, bar, b }
}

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
  const paneH = () => chart.panes()[0].getHeight()
  let now = null
  const begin = (ts) => { base = { f: fingers(ts), v: now || view(), bars: series.data() } }
  // Mette il punto { i, p } sotto (x, y) con la nuova scala.
  function apply(v, { i, p, bar, b }, x, y) {
    const from = i - x / bar, to = from + time.width() / bar, a = p + b * y
    time.setVisibleLogicalRange({ from, to })
    scale().setVisibleRange({ from: a - b * v.bottom, to: a - b * v.top })
    onMove()
    return { ...v, from, to, a, b }
  }
  function two(ts) {
    const { f, v, bars } = base, g = fingers(ts)
    if (v) now = apply(v, zoomed(v, bars, f, g.d / f.d, time.width(), paneH()), g.x, g.y)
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
  const back = () => { moved = false; spin = null; reset() }

  // Mouse: trascinare o usare la rotella ferma la vista, doppio clic sulla scala la riporta in automatico.
  let down = null, spin = null // spin = zoom con la rotella in corso
  const mouseDown = (e) => { spin = null; down = e.button === 0 ? local(e) : null }
  const mouseMove = (e) => {
    if (!down || !(e.buttons & 1)) { down = null; return }
    const p = local(e)
    if (Math.abs(p.x - down.x) + Math.abs(p.y - down.y) >= 5 && (full || !onAxis(down))) { hold(); onMove() }
  }
  // Rotella: come due dita, attorno al mouse. Gli scatti ravvicinati nello stesso punto sono un unico zoom: avanti e indietro si torna uguali.
  const wheel = (e) => {
    hold()
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) { spin = null; return onMove() } // di lato scorre il tempo, come prima
    if (e.cancelable) e.preventDefault()
    e.stopPropagation()
    const q = local(e), f = { x: Math.min(q.x, time.width()), y: Math.min(q.y, paneH()) }
    if (!spin || Date.now() - spin.at > 700 || Math.hypot(spin.f.x - f.x, spin.f.y - f.y) > 4) spin = { f, v: view(), bars: series.data(), want: 1 }
    spin.at = Date.now()
    if (!spin.v) return
    const px = e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 120 : 1)
    const z = zoomed(spin.v, spin.bars, spin.f, spin.want * Math.exp(-Math.max(-120, Math.min(120, px)) / 1000), time.width(), paneH())
    spin.want = z.k
    apply(spin.v, z, spin.f.x, spin.f.y)
  }
  const dbl = (e) => { if (onAxis(local(e))) back() }

  const on = [['touchstart', touchStart, { passive: true }], ['touchmove', touchMove, { passive: false }], ['touchend', touchEnd, { passive: false }], ['touchcancel', touchEnd, { passive: false }],
    ['mousedown', mouseDown], ['mousemove', mouseMove], ['wheel', wheel, { passive: false }], ['dblclick', dbl]]
  for (const [n, f, o] of on) el.addEventListener(n, f, { capture: true, ...o })
  return {
    moved: () => moved,
    auto: () => { moved = false },
    justZoomed: () => multi || Date.now() - lastMulti < 400,
    off: () => { for (const [n, f] of on) el.removeEventListener(n, f, { capture: true }) },
  }
}
