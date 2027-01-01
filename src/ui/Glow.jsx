import { posSignal, stoch } from '../lib/glow.js'
import { ringSignal } from '../lib/signals.js'
import { account, live, settings, useStore } from '../lib/store.js'

const POWER = { soft: 0.45, medium: 0.72, strong: 1 }
const step = (v) => Math.round(v * 40) / 40 // a gradini: si ridisegna solo quando la luce cambia davvero

// Bordo luminoso di un grafico. Due strati fermi, uno per colore: cambia solo l'opacità, che non pesa sul grafico.
export default function Glow({ symbol, tf }) {
  const by = useStore(settings, (s) => s.glow)
  return by === 'off' ? null : by === 'pos' ? <ByPosition symbol={symbol} /> : <ByStoch symbol={symbol} tf={tf} />
}
function ByStoch({ symbol, tf }) {
  return <Light v={useStore(stoch, (s) => (s.symbol === symbol ? step(ringSignal(s.k[tf])) : 0))} />
}
function ByPosition({ symbol }) {
  const pos = useStore(account, (a) => a.positions[symbol])
  return <Light v={useStore(live, (l) => step(posSignal(pos, l.px[symbol])))} />
}
function Light({ v }) {
  const power = useStore(settings, (s) => s.glowPower)
  const p = POWER[power] ?? POWER.medium
  return <>
    <i className={`glow is-low ${power}`} style={{ opacity: Math.max(0, v) * p }} />
    <i className={`glow is-high ${power}`} style={{ opacity: Math.max(0, -v) * p }} />
  </>
}
