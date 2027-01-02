import { useEffect, useRef, useState } from 'react'
import { MARKETS } from '../lib/config.js'
import { alertsOf, hasLine, levelAt } from '../lib/alertRules.js'
import { addDrawing, changeDrawing, DRAW_COLORS, drawColor, drawings, moveOf, removeDrawing } from '../lib/drawings.js'
import { fmt, move, pct, roundTo } from '../lib/num.js'
import { settings, useStore } from '../lib/store.js'

const Icon = ({ d }) => <svg viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg>
export const PENCIL = 'M4 16 L5 12.5 L13.5 4 L16 6.5 L7.5 15 Z M11.8 5.7 L14.3 8.2'
const TOOLS = [
  ['level', 'Livello', 'M2 10 H18 M10 7.5 V12.5'],
  ['trend', 'Tendenza', 'M3.5 15.5 L16.5 4.5 M3.5 13.8 V17.2 M16.5 2.8 V6.2'],
  ['seg', 'Segmento', 'M5 14.5 L15 5.5 M5 14.5 h.01 M15 5.5 h.01 M3.4 14.5 a1.6 1.6 0 1 0 3.2 0 a1.6 1.6 0 1 0 -3.2 0 M13.4 5.5 a1.6 1.6 0 1 0 3.2 0 a1.6 1.6 0 1 0 -3.2 0'],
  ['rect', 'Rettangolo', 'M3 5 H17 V15 H3 Z'],
]
const EYE = 'M2 10 Q10 2.5 18 10 Q10 17.5 2 10 Z M12.4 10 A2.4 2.4 0 1 1 7.6 10 A2.4 2.4 0 1 1 12.4 10'
const EYE_OFF = `${EYE} M4 16.5 L16 3.5`
const BELL = 'M4 14 Q6 12 6 8.5 A4 4 0 0 1 14 8.5 Q14 12 16 14 Z M8.7 16.5 H11.3'
const BIN = 'M4 6 H16 M8 6 V4 H12 V6 M5.5 6 L6.3 16.5 H13.7 L14.5 6 M8.6 9 V13.5 M11.4 9 V13.5'
const DONE = 'M4 10.5 L8.2 14.5 L16 5.5'
const WHEN = [['near', 'Si avvicina'], ['touch', 'Tocca'], ['break', 'Breakout']]
const MIN_BARS = 10 // larghezza di partenza del rettangolo, se trascini dritto in verticale

// Disegni su un grafico. `tool` = null (bloccati: il dito li attraversa), 'menu', 'edit' (modifica) o la forma che si sta disegnando.
// In modifica un disegno si sposta solo dopo averlo selezionato, e solo dalle maniglie: scorrimento, SL e TP restano come sono.
export default function Drawings({ api, tap, symbol, tf, tool, setTool }) {
  const list = useStore(drawings, (s) => s[symbol])
  const show = useStore(settings, (s) => s.showDraw)
  const [sel, setSel] = useState(null)
  const [sub, setSub] = useState(null) // scelte aperte nella barra: 'color' o 'alert'
  const [draft, setDraft] = useState(null)
  const [first, setFirst] = useState(null) // primo punto della linea di tendenza
  const root = useRef(null), grips = useRef({}), dock = useRef(null), start = useRef(null), drag = useRef(null), quiet = useRef(0)
  const { pd } = MARKETS[symbol]
  const using = tool && tool !== 'menu' && tool !== 'edit' ? tool : null
  const item = draft?.id ? draft : show && tool === 'edit' && list.find((d) => d.id === sel)
  const shown = useRef(null)
  shown.current = item

  useEffect(() => { api.current?.pen.set(show ? list : [], sel, draft) }, [list, sel, draft, show])
  useEffect(() => { if (!show && tool === 'edit') setTool(null) }, [show])
  useEffect(() => setSub(null), [sel, tool])
  useEffect(() => { start.current = null; setFirst(null); setDraft(null); if (tool !== 'edit') setSel(null) }, [tool])
  // Tocco sul grafico: solo in modifica seleziona il disegno, oppure chiude la selezione.
  tap.current = ({ point, paneIndex }) => {
    if (using || Date.now() < quiet.current) return
    if (tool !== 'edit') return tool && setTool(null)
    setSel(point && !paneIndex ? api.current.pen.hit(point.x, point.y) : null)
  }

  // Lo strato dei gesti copre solo i prezzi; le maniglie seguono il disegno.
  const active = !!using || !!item
  useEffect(() => {
    if (!active) return
    let id
    const place = () => {
      id = requestAnimationFrame(place)
      const pen = api.current?.pen
      if (!pen?.ready() || !root.current) return
      const { w, h } = pen.size()
      root.current.style.width = `${w}px`; root.current.style.height = `${h}px`
      // Barra sopra il riquadro dello Stoch RSI: prezzi, SL e TP restano liberi.
      if (dock.current) { dock.current.style.left = `${w / 2}px`; dock.current.style.top = `${h + 40}px` }
      const d = shown.current
      if (!d) return
      const q = pen.place(d)
      const put = (k, x, y, ok = true) => {
        const el = grips.current[k]
        if (!el) return
        el.style.visibility = ok && x > -6 && x < w + 6 && y > -6 && y < h + 6 ? 'visible' : 'hidden'
        el.style.transform = `translate(${x}px,${y}px)`
      }
      const lim = (v, a, b) => Math.min(b, Math.max(a, v))
      if (d.kind === 'level') return put('all', w / 2, lim(q.ya, 12, h - 12))
      // Punti troppo vicini: restano visibili solo se si possono prendere col dito, e la maniglia centrale si scosta.
      const gap = Math.hypot(q.xb - q.xa, q.yb - q.ya), x = lim((q.xa + q.xb) / 2, 24, w - 64)
      const line = d.kind !== 'rect' && Math.abs(q.xb - q.xa) > 1 ? q.ya + ((q.yb - q.ya) * (x - q.xa)) / (q.xb - q.xa) : d.kind === 'seg' ? (q.ya + q.yb) / 2 : Math.min(q.ya, q.yb) // sul bordo alto, per non coprire i numeri
      const y = lim(line, 12, h - 12), steep = d.kind !== 'rect' && Math.abs(q.yb - q.ya) > Math.abs(q.xb - q.xa)
      const off = d.kind === 'rect' ? (Math.abs(q.xb - q.xa) < 90 ? (y > 48 ? -34 : 34) : 0) : gap < 90 && !steep ? (y > h / 2 ? -36 : 36) : 0
      const aside = gap < 90 && steep ? (x > w / 2 ? -36 : 36) : 0
      put('a', q.xa, q.ya, gap >= 40); put('b', q.xb, q.yb, gap >= 40)
      const inView = Math.max(q.xa, q.xb) > 0 && Math.min(q.xa, q.xb) < w
      put('all', x + aside, y + off, inView || d.kind === 'trend')
    }
    place()
    return () => cancelAnimationFrame(id)
  }, [active])

  /* ---------- disegno nuovo ---------- */
  const point = (e) => {
    const r = root.current.getBoundingClientRect(), p = api.current.pen.at(e.clientX - r.left, Math.min(r.height, Math.max(0, e.clientY - r.top)))
    return { t: p.t, p: roundTo(p.p, pd) }
  }
  const build = (from, to) => {
    const c = settings.get().drawColor
    if (using === 'level') return { kind: 'level', a: to, c }
    if (using === 'seg') return { kind: 'seg', a: from, b: to, c }
    if (using === 'rect') return { kind: 'rect', c, a: from, b: Math.abs(to.t - from.t) < 4 * tf.sec ? { ...to, t: from.t + (to.t < from.t ? -1 : 1) * MIN_BARS * tf.sec } : to }
    const b = to.t === from.t ? { ...to, t: to.t + tf.sec } : to
    return from.t < b.t ? { kind: 'trend', a: from, b, c } : { kind: 'trend', a: b, b: from, c }
  }
  const mark = (a) => ({ kind: 'trend', a, c: settings.get().drawColor })
  const draw = {
    onPointerDown: (e) => {
      if (!e.isPrimary || !api.current?.pen.ready()) return
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      const p = point(e)
      start.current = { p, x: e.clientX, y: e.clientY }
      if (using === 'level' || first) setDraft(build(first || p, p))
    },
    onPointerMove: (e) => {
      const s = start.current
      if (!s || !e.isPrimary) return
      s.moved = s.moved || Math.hypot(e.clientX - s.x, e.clientY - s.y) > (using === 'rect' ? 6 : 20)
      if (using === 'level' || first || s.moved) setDraft(build(first || s.p, point(e)))
    },
    onPointerUp: (e) => {
      const s = start.current
      if (!s || !e.isPrimary) return
      start.current = null
      const p = point(e)
      if (using === 'rect' && (!s.moved || p.p === s.p.p)) return setDraft(null)
      const two = using === 'trend' || using === 'seg'
      if (two && !first && !s.moved) { setFirst(p); return setDraft(mark(p)) }
      const from = first || s.p
      if (two && from.t === p.t && from.p === p.p) return setDraft(mark(from))
      const d = { ...build(from, p), id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, tf: tf.id }
      d.al = hasLine(d) ? ['near', 'touch'] : []; d.alert = d.al.length > 0
      quiet.current = Date.now() + 500
      addDrawing(symbol, d)
      if (!show) settings.set({ showDraw: true }) // un disegno nuovo li fa tornare visibili
      setDraft(null); setTool('edit'); setSel(d.id) // si resta in modifica, con la forma nuova selezionata
    },
    onPointerCancel: () => { start.current = null; setDraft(first ? mark(first) : null) },
  }

  /* ---------- disegno selezionato ---------- */
  const grip = (part) => ({
    ref: (el) => { grips.current[part] = el },
    onPointerDown: (e) => {
      if (drag.current) return
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY, from: item, now: item }
    },
    onPointerMove: (e) => {
      const g = drag.current, pen = api.current?.pen
      if (!g || e.pointerId !== g.pointer || !pen?.ready()) return
      if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 4) return
      g.moved = true
      const dt = Math.round((e.clientX - g.x) / pen.barWidth()) * tf.sec, dy = e.clientY - g.y
      const shift = (p) => ({ t: p.t + dt, p: roundTo(pen.priceAt(pen.place({ a: p }).ya + dy), pd) })
      const d = { ...g.from }
      if (d.kind === 'level') d.a = { ...d.a, p: shift(d.a).p }
      else { if (part !== 'b') d.a = shift(d.a); if (part !== 'a') d.b = shift(d.b) }
      if (d.kind === 'trend' && d.b.t <= d.a.t) part === 'a' ? (d.a.t = d.b.t - tf.sec) : (d.b.t = d.a.t + tf.sec)
      if (!(d.a.p > 0) || (d.b && !(d.b.p > 0))) return
      g.now = d
      setDraft(d)
    },
    onPointerUp: (e) => {
      const g = drag.current
      if (!g || e.pointerId !== g.pointer) return
      drag.current = null
      if (g.moved) changeDrawing(symbol, g.now)
      quiet.current = Date.now() + 300
      setDraft(null)
    },
    onPointerCancel: () => { drag.current = null; setDraft(null) },
  })
  const bells = item ? alertsOf(item) : []
  const ringWhen = (id) => {
    const al = WHEN.map(([x]) => x).filter((x) => (x === id ? !bells.includes(x) : bells.includes(x)))
    changeDrawing(symbol, { ...item, al, alert: al.length > 0 })
  }
  const inPct = useStore(settings, (s) => s.pctMode)
  const value = (d) => (inPct && d.b && d.kind !== 'trend' ? move(d.kind === 'seg' ? Math.abs(moveOf(symbol, d).asset) : moveOf(symbol, d).asset) : d.kind === 'rect' || d.kind === 'seg' ? pct(moveOf(symbol, d).asset) : fmt(levelAt(d, Date.now() / 1000), pd))
  const hint = using === 'level' ? 'Tocca il prezzo del livello' : using === 'rect' ? 'Trascina da un prezzo all\'altro' : first ? 'Tocca il secondo punto' : 'Tocca il primo punto'

  return <>
    {tool === 'menu' && <div className="pen-menu sk" role="menu">
      {TOOLS.map(([id, name, d]) => <button key={id} role="menuitem" onClick={() => setTool(id)}><Icon d={d} />{name}</button>)}
      <button role="menuitem" className="eye" disabled={!list.length && show} aria-label={show ? 'Nascondi i disegni' : 'Mostra i disegni'}
        onClick={() => { settings.set({ showDraw: !show }); setTool(null) }}><Icon d={show ? EYE : EYE_OFF} />{show ? 'Nascondi' : 'Mostra'}</button>
    </div>}
    {active && <div ref={root} className={`pen-layer ${using ? 'using' : ''}`}>
      {using && <div className="pen-pad" {...draw} />}
      {item && (item.kind === 'level' ? ['all'] : ['a', 'b', 'all']).map((k) =>
        <button key={k} className={`grip ${k === 'all' ? 'move' : ''}`} aria-label={k === 'all' ? 'Sposta il disegno' : 'Sposta il punto'} {...grip(k)}><i /></button>)}
    </div>}
    {active && <div ref={dock} className="pen-dock">
      {item && sub === 'color' && <div className="pen-sub sk" role="group" aria-label="Colore">
        {Object.entries(DRAW_COLORS).map(([c, [, , name]]) => <button key={c} className="ink-dot" aria-label={name} aria-pressed={(item.c || 'ink') === c}
          onClick={() => { settings.set({ drawColor: c }); changeDrawing(symbol, { ...item, c }); setSub(null) }}><i style={{ background: drawColor(c) }} /></button>)}
      </div>}
      {item && sub === 'alert' && <div className="pen-sub sk" role="group" aria-label="Quando avvisare">
        {WHEN.map(([id, name]) => <button key={id} className="when" aria-pressed={bells.includes(id)} onClick={() => ringWhen(id)}>{name}</button>)}
      </div>}
      <div className="pen-bar sk">
        {using ? <><span>{hint}</span><button onClick={() => setTool(null)} aria-label="Annulla">✕</button></> : item && <>
          <output>{value(item)}</output>
          <button className="ink-dot" aria-label="Colore" aria-expanded={sub === 'color'} onClick={() => setSub(sub === 'color' ? null : 'color')}><i style={{ background: drawColor(item.c) }} /></button>
          {hasLine(item) && <button className={`bell ${bells.length ? 'on' : ''}`} aria-expanded={sub === 'alert'} aria-label={bells.length ? 'Avviso acceso: scegli quando' : 'Avviso spento: scegli quando'}
            onClick={() => setSub(sub === 'alert' ? null : 'alert')}><Icon d={bells.length ? BELL : `${BELL} M3.5 3.5 L16.5 17`} /></button>}
          <button className="bin" aria-label="Cancella il disegno" onClick={() => { removeDrawing(symbol, item.id); setSel(null) }}><Icon d={BIN} /></button>
          <button aria-label="Fatto" onClick={() => setSel(null)}><Icon d={DONE} /></button>
        </>}
      </div>
    </div>}
  </>
}
