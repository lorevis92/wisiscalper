// OBD (Order Block Detector): zone di supporto e resistenza. Stesse regole di RSI ALGO SYSTEM, sulle candele di Lighter.
// 1. Picco: volume maggiore delle `length` candele prima e delle `length` dopo. Contano solo le candele chiuse.
// 2. Tendenza: massimo sopra le `length` candele dopo = ribassista; minimo sotto = rialzista; altrimenti resta la precedente.
//    Prima del primo cambio deciso non si creano zone, a meno che le candele partano dall'inizio dello storico.
// 3. Zona: rialzista = supporto, dal minimo alla metà della candela; ribassista = resistenza, dalla metà al massimo.
// 4. La zona sparisce quando una candela successiva chiude oltre il lato sbagliato.
// 5. Si mostrano le `perSide` zone più recenti per lato, nate fino all'ultima candela visibile.
// 6. Se ne mancano, si cercano candele più vecchie, fino a `depth` prima dell'ultima visibile.
export const OB = { length: 5, perSide: 3, depth: 1000 }

// L'ultima candela della lista è quella in corso. Restituisce { zones, from, atStart }.
export function orderBlocks(bars, atStart = false) {
  const k = OB.length
  const closed = bars.length - 1
  const last = closed - 1 - k // ultima candela con tutte le successive già chiuse
  const bull = []
  let state = false, first = -1
  for (let x = 0; x <= last; x++) {
    let hi = -Infinity, lo = Infinity
    for (let j = x + 1; j <= x + k; j++) { hi = Math.max(hi, bars[j].high); lo = Math.min(lo, bars[j].low) }
    const top = bars[x].high > hi, bottom = bars[x].low < lo
    if (top) state = false
    else if (bottom) state = true
    if (first < 0 && (top || bottom)) first = x
    bull.push(state)
  }
  const from = atStart ? k : Math.max(k, first < 0 ? Infinity : first)
  const zones = []
  for (let i = from; i <= last; i++) {
    const b = bars[i]
    let ok = b.volume > 0
    for (let j = i - k; j <= i + k && ok; j++) if (j !== i && bars[j].volume >= b.volume) ok = false
    if (!ok) continue
    const half = (b.high + b.low) / 2
    const z = bull[i] ? { side: 'support', i, top: half, bottom: b.low } : { side: 'resistance', i, top: b.high, bottom: half }
    for (let j = i + 1; j < closed && ok; j++) ok = bull[i] ? bars[j].close >= z.bottom : bars[j].close <= z.top
    if (ok) zones.push({ ...z, mid: (z.top + z.bottom) / 2 })
  }
  return { zones, from, atStart }
}
const side = (res, right, name) => res.zones.filter((z) => z.side === name && z.i <= right).slice(-OB.perSide)
export const visibleBlocks = (res, right) => [...side(res, right, 'support'), ...side(res, right, 'resistance')]
export const needsHistory = (res, right) =>
  !res.atStart && visibleBlocks(res, right).length < OB.perSide * 2 && right - Math.min(res.from, right) < OB.depth

// Disegno dietro le candele: rettangolo dal picco al bordo destro, con la linea di metà zona.
// Gli indici delle zone contano anche le candele più vecchie del grafico: `offset` è quante sono.
export function obdPrimitive(colors) {
  let chart = null, series = null, request = null, res = null, offset = 0, count = 0
  const right = () => {
    const v = chart?.timeScale().getVisibleLogicalRange()
    return v ? offset + Math.min(count - 1, Math.floor(v.to)) : null
  }
  const draw = (target) => {
    const to = res && right()
    if (to == null) return
    const ts = chart.timeScale()
    target.useBitmapCoordinateSpace(({ context: ctx, bitmapSize, horizontalPixelRatio: hr, verticalPixelRatio: vr }) => {
      const half = ts.options().barSpacing / 2
      const px = Math.max(1, Math.round(hr)), py = Math.max(1, Math.round(vr))
      for (const z of visibleBlocks(res, to)) {
        const x = ts.logicalToCoordinate(z.i - offset)
        const y1 = series.priceToCoordinate(z.top), y2 = series.priceToCoordinate(z.bottom), ym = series.priceToCoordinate(z.mid)
        if (x == null || y1 == null || y2 == null) continue
        const left = Math.max(-px, Math.round((x - half) * hr)), w = bitmapSize.width - left
        const top = Math.round(y1 * vr), h = Math.max(1, Math.round((y2 - y1) * vr))
        if (w <= 0) continue
        const color = z.side === 'support' ? colors.up : colors.down
        ctx.fillStyle = `${color}29`
        ctx.fillRect(left, top, w, h)
        ctx.fillStyle = `${color}59`
        ctx.fillRect(left, top, w, py)
        ctx.fillRect(left, top + h - py, w, py)
        ctx.fillRect(left, top, px, h)
        ctx.fillStyle = `${colors.muted}8C`
        ctx.fillRect(left, Math.round(ym * vr), w, py)
      }
    })
  }
  const view = { zOrder: () => 'bottom', renderer: () => ({ draw }) }
  return {
    attached(p) { chart = p.chart; series = p.series; request = p.requestUpdate },
    detached() { chart = series = request = null },
    paneViews: () => [view],
    set(r, off = 0, n = 0) { res = r; offset = off; count = n; request?.() },
    wantsHistory() { const to = res && right(); return to != null && needsHistory(res, to) },
  }
}
