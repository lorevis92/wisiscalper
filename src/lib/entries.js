import { useMemo } from 'react'
import { paper } from './paper.js'
import { account, entries, settings, useStore } from './store.js'

// Entrate da segnare sui grafici: { symbol, side, entry, at }. Posizione aperta e operazioni passate della modalità in uso.
// Senza orario di apertura il punto non si conosce e non si segna.
export function useEntries(symbol) {
  const mode = useStore(settings, (s) => s.mode)
  const pos = useStore(account, (a) => a.positions[symbol])
  const old = useStore(paper, (p) => p.history)
  const real = useStore(entries, (e) => e.list)
  return useMemo(() => {
    const list = mode === 'real' ? real.filter((e) => e.symbol === symbol) : old.filter((h) => h.symbol === symbol).map((h) => ({ ...h, at: h.openedAt }))
    // In Reale vale l'orario delle esecuzioni; finché non sono arrivate, quello in cui hai confermato.
    const known = mode === 'real' && pos && list.some((e) => e.open && e.side === pos.side && !(Math.abs(e.at - pos.openedAt) > 60000 && pos.openedAt))
    if (pos && !known) list.push({ symbol, side: pos.side, entry: pos.entry, at: pos.openedAt })
    return list.filter((e) => e.at && e.entry > 0).sort((a, b) => b.at - a.at)
  }, [mode, symbol, old, real, pos?.side, pos?.entry, pos?.openedAt])
}

// Pallini sul prezzo di entrata, nella candela di quell'orario. Quelli quasi sovrapposti diventano uno solo, metà e metà se
// sono sia long sia short: così tra un pallino e l'altro la candela si vede sempre.
export function entriesPrimitive(colors) {
  let chart = null, series = null, request = null, points = [], bars = []
  const indexAt = (t) => { // ultima candela iniziata entro t (secondi)
    let lo = 0, hi = bars.length - 1
    if (hi < 0 || t < bars[0].time) return null
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (bars[mid].time <= t) lo = mid; else hi = mid - 1 }
    return lo
  }
  const draw = (target) => {
    if (!points.length || !chart) return
    const ts = chart.timeScale()
    const r = Math.min(3.4, Math.max(2, ts.options().barSpacing * 0.45))
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize: { width, height } }) => {
      const dots = []
      for (const p of points) {
        const i = indexAt(p.at / 1000)
        const x = i == null ? null : ts.logicalToCoordinate(i), y = x == null ? null : series.priceToCoordinate(p.entry)
        if (y == null || x < -r || x > width + r || y < -r || y > height + r) continue
        const near = dots.find((d) => Math.hypot(d.x - x, d.y - y) < r * 3)
        if (near) near[p.side] = true
        else dots.push({ x, y, [p.side]: true })
      }
      const fill = (d, color, from, to) => { ctx.beginPath(); ctx.arc(d.x, d.y, r, from, to); ctx.fillStyle = color; ctx.fill() }
      for (const d of dots) {
        // Un filo del colore dello sfondo lo stacca dalla candela, anche se è dello stesso colore.
        ctx.beginPath(); ctx.arc(d.x, d.y, r + 1.1, 0, 7); ctx.fillStyle = colors.bg; ctx.fill()
        if (d[1]) fill(d, colors.up, 0, Math.PI * (d[-1] ? 1 : 2)) // long sotto, short sopra
        if (d[-1]) fill(d, colors.down, Math.PI, Math.PI * (d[1] ? 2 : 3))
      }
    })
  }
  const view = { zOrder: () => 'normal', renderer: () => ({ draw }) }
  return {
    attached(p) { chart = p.chart; series = p.series; request = p.requestUpdate },
    detached() { chart = series = request = null },
    paneViews: () => [view],
    bars(list) { bars = list },
    set(list) { points = list; request?.() },
  }
}
