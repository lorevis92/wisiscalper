import { MARKETS, SYMBOLS } from '../lib/config.js'
import { fmt, pct, usd } from '../lib/num.js'
import { pnlAt } from '../lib/calc.js'
import { account, live, settings, useStore } from '../lib/store.js'

export default function Header({ onMenu }) {
  const mode = useStore(settings, (s) => s.mode)
  const conn = useStore(live, (s) => s.conn)
  const money = useStore(account, (a) => a.equity ?? a.balance)
  const on = conn === 'open'
  return (
    <header className="head">
      <div className="tex" />
      <img className="logo" src="/art/whiskey-scalper.png" alt="" />
      <h1 className="name">WisiScalper</h1>
      <button className="burger sk" onClick={onMenu} aria-label="Menu">☰</button>
      <button className={`mode sk ${mode}`} onClick={onMenu}>
        <i className={on ? 'dot on' : 'dot'} aria-label={on ? 'In diretta' : 'Connessione in corso'} />
        {mode === 'real' ? 'REALE' : 'PROVA'} {fmt(money)} $
      </button>
    </header>
  )
}

export function Markets() {
  const symbol = useStore(settings, (s) => s.symbol)
  const other = SYMBOLS.find((s) => s !== symbol)
  const px = useStore(live, (l) => l.px[symbol])
  const opx = useStore(live, (l) => l.px[other])
  const pos = useStore(account, (a) => a.positions[other])
  const out = pos && opx && pnlAt(pos, pos.side === 1 ? opx.bid : opx.ask)
  return (
    <div className="markets">
      <div role="tablist">
        {SYMBOLS.map((s) => <button key={s} role="tab" aria-selected={s === symbol} onClick={() => settings.set({ symbol: s })}><b>{s}</b></button>)}
      </div>
      {/* Con una posizione sull'altra coin si vede quanto sta facendo, altrimenti la variazione del giorno. */}
      {out != null
        ? <small className={out >= 0 ? 'g' : 'r'}>{other} {usd(out)}</small>
        : <small className={px?.change >= 0 ? 'g' : 'r'}>{pct(px?.change)}</small>}
      <span className="px">{fmt(px?.last, MARKETS[symbol].pd)}</span>
    </div>
  )
}
