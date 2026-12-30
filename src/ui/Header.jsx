import { useState } from 'react'
import { MARKETS, SYMBOLS } from '../lib/config.js'
import { fmt, pct, usd } from '../lib/num.js'
import { pnlAt } from '../lib/calc.js'
import { account, live, settings, useStore } from '../lib/store.js'

export function Logo() {
  const [missing, setMissing] = useState(false)
  return (
    <span className="logo">
      {missing ? <b>WISI</b> : <img src="/logo/wisi-logo.png" alt="WISI" onError={() => setMissing(true)} />}
      <b className="red">SCALPER</b>
    </span>
  )
}

export default function Header({ onMenu }) {
  const mode = useStore(settings, (s) => s.mode)
  const conn = useStore(live, (s) => s.conn)
  const symbol = useStore(settings, (s) => s.symbol)
  return (
    <header>
      <div className="bar">
        <button className="burger" onClick={onMenu} aria-label="Menu">☰</button>
        <Logo />
        <button className={`mode ${mode}`} onClick={onMenu}>
          <i className={conn === 'open' ? 'dot on' : 'dot'} aria-label={conn === 'open' ? 'In diretta' : 'Connessione in corso'} />
          {mode === 'real' ? 'REALE' : 'PROVA'}
        </button>
      </div>
      <div className="markets" role="tablist">
        {SYMBOLS.map((s) => <Market key={s} s={s} active={s === symbol} />)}
      </div>
    </header>
  )
}

function Market({ s, active }) {
  const px = useStore(live, (l) => l.px[s])
  const pos = useStore(account, (a) => a.positions[s])
  const out = pos && px && pnlAt(pos, pos.side === 1 ? px.bid : px.ask)
  return (
    <button role="tab" aria-selected={active} className={`market ${active ? 'active' : ''}`} onClick={() => settings.set({ symbol: s })}>
      <span className="sym">{s}</span>
      <span className="px">{fmt(px?.last, MARKETS[s].pd)}</span>
      {pos && !active
        ? <span className={`chg ${out >= 0 ? 'g' : 'r'}`}>{usd(out)}</span>
        : <span className={`chg ${px?.change >= 0 ? 'g' : 'r'}`}>{pct(px?.change)}</span>}
    </button>
  )
}
