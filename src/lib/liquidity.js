// LIQUIDITY: massimi e minimi chiari non ancora presi, dove si accumulano gli stop.
// 1. Swing: massimo più alto delle `length` candele prima e delle `length` dopo (minimo: più basso). Solo candele chiuse.
// 2. Preso: una candela successiva, compresa quella in corso, va oltre anche solo con l'ombra. Toccarlo alla pari non basta.
// 3. Uguali: punti non presi, tutti entro `equal` ATR l'uno dall'altro, formano un gruppo.
export const LIQ = { length: 5, atr: 14, equal: 0.15 }

function atrOf(bars) {
  let atr = null, sum = 0
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i], c = bars[i - 1].close
    const tr = Math.max(b.high, c) - Math.min(b.low, c)
    if (i <= LIQ.atr) { sum += tr; if (i === LIQ.atr) atr = sum / LIQ.atr } else atr = (atr * (LIQ.atr - 1) + tr) / LIQ.atr
  }
  return atr
}

// Punti non presi alla chiusura dell'ultima candela. bars: l'ultima è in corso e qui non conta.
// side 1 = massimo, -1 = minimo; power = quante candele prima il punto è rimasto l'estremo.
export function swings(bars) {
  const closed = bars.slice(0, -1), n = closed.length, k = LIQ.length, points = []
  for (const side of [1, -1]) {
    const v = closed.map((b) => (side === 1 ? b.high : -b.low))
    let beyond = -Infinity // estremo di tutte le candele successive
    for (let i = n - 1; i >= k; i--) {
      if (i < n - k && v[i] >= beyond) {
        let ok = true
        for (let j = 1; j <= k && ok; j++) ok = v[i] >= v[i - j] && v[i] > v[i + j]
        if (ok) {
          let p = 1
          while (i - p >= 0 && v[i - p] <= v[i]) p++
          points.push({ side, i, price: side * v[i], power: p })
        }
      }
      beyond = Math.max(beyond, v[i])
    }
  }
  return { points, near: (atrOf(closed) || 0) * LIQ.equal }
}

// Toglie i punti presi dalla candela in corso e unisce quelli uguali, partendo dal gruppo più numeroso.
// Ogni gruppo è in ordine di tempo; un punto da solo è un gruppo di uno.
export function pools({ points, near }, now) {
  const out = []
  for (const side of [1, -1]) {
    let left = points.filter((p) => p.side === side && (side === 1 ? now.high <= p.price : now.low >= p.price)).sort((a, b) => a.price - b.price)
    while (left.length) {
      let from = 0, size = 0
      for (let a = 0, b = 0; b < left.length; b++) {
        while (left[b].price - left[a].price > near + 1e-9) a++
        if (b - a + 1 > size) { from = a; size = b - a + 1 }
      }
      out.push(left.slice(from, from + size).sort((a, b) => a.i - b.i))
      left = left.filter((_, i) => i < from || i >= from + size)
    }
  }
  return out
}

// Disegno: linee dietro le candele, monete davanti alla griglia, oltre il livello, dove non ci sono candele vicine. Gli indici contano anche le candele più vecchie del grafico: `offset` è quante sono.
const R = 4.5, GAP = 5, STEP = 3
export function liquidityPrimitive(colors) {
  let chart = null, series = null, request = null, groups = [], offset = 0
  const coin = (ctx, x, y) => {
    ctx.beginPath(); ctx.arc(x, y, R, 0, 7); ctx.fillStyle = '#F4BA24'; ctx.fill()
    ctx.lineWidth = 0.75; ctx.strokeStyle = '#111111'; ctx.stroke()
    ctx.beginPath(); ctx.arc(x, y, R - 2.2, 0, 7); ctx.lineWidth = 0.7; ctx.strokeStyle = 'rgba(17,17,17,.4)'; ctx.stroke()
  }
  const draw = (target, front) => {
    if (!groups.length || !chart) return
    const ts = chart.timeScale()
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize: { width, height } }) => {
      const marks = []
      for (const g of groups) {
        const pts = g.map((p) => ({ ...p, x: ts.logicalToCoordinate(p.i - offset), y: series.priceToCoordinate(p.price) }))
        if (pts.some((p) => p.x == null || p.y == null) || pts.at(-1).x < -R) continue
        const n = pts.length
        if (n > 1 && !front) {
          ctx.beginPath()
          pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)))
          ctx.lineWidth = Math.min(1.5, 0.5 + n * 0.2); ctx.globalAlpha = Math.min(0.85, 0.4 + n * 0.1)
          ctx.strokeStyle = colors.coinLine; ctx.stroke(); ctx.globalAlpha = 1
        }
        // Il mucchietto sta sul punto più recente: alla sua destra, oltre il livello, non ci sono candele.
        pts.forEach((p, i) => marks.push({ ...p, n: i === n - 1 ? n : 1 }))
      }
      if (!front) return
      // Prima le più importanti: più punti allineati, poi gli estremi più forti. Chi si sovrappone resta fuori.
      marks.sort((a, b) => b.n - a.n || b.power - a.power)
      const placed = []
      ctx.font = "500 10px 'DM Mono', monospace"; ctx.textBaseline = 'middle'
      for (const m of marks) {
        const pile = Math.min(m.n, 4), y = m.y - m.side * (GAP + R), top = y - m.side * (pile - 1) * STEP
        const text = m.n > 1 ? `x${m.n}` : ''
        const box = [m.x - R - 1, Math.min(y, top) - R - 1, m.x + R + (text ? 4 + ctx.measureText(text).width : 1), Math.max(y, top) + R + 1]
        if (box[2] < 0 || box[0] > width || box[3] < 0 || box[1] > height) continue
        if (placed.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue
        placed.push(box)
        // Dal basso verso l'alto, come una pila vera.
        for (let i = 0; i < pile; i++) coin(ctx, m.x, Math.max(y, top) - i * STEP)
        if (text) { ctx.fillStyle = colors.fg; ctx.fillText(text, m.x + R + 3, (y + top) / 2) }
      }
    })
  }
  const views = [false, true].map((front) => ({ zOrder: () => (front ? 'normal' : 'bottom'), renderer: () => ({ draw: (t) => draw(t, front) }) }))
  return {
    attached(p) { chart = p.chart; series = p.series; request = p.requestUpdate },
    detached() { chart = series = request = null },
    paneViews: () => views,
    set(g, off = 0) { groups = g; offset = off; request?.() },
  }
}
