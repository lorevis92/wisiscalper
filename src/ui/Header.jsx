import { useEffect, useState } from 'react'
import { MARKETS, SYMBOLS } from '../lib/config.js'
import { fmt, move, pct, usd } from '../lib/num.js'
import { moveAt, pnlAt } from '../lib/calc.js'
import { account, live, settings, useStore } from '../lib/store.js'

// Saldo e modalità: oro in Prova, rosso in Reale. Un tocco apre il menu.
function Balance({ onMenu }) {
  const mode = useStore(settings, (s) => s.mode)
  const conn = useStore(live, (s) => s.conn)
  const still = useStore(settings, (s) => s.pctMode) // Modalità %: il saldo cambia solo quando chiudi
  const money = useStore(account, (a) => (still ? a.calm : a.equity ?? a.balance))
  const on = conn === 'open'
  return (
    <button className={`mode sk ${mode}`} onClick={onMenu}>
      <i className={on ? 'dot on' : 'dot'} aria-label={on ? 'In diretta' : 'Connessione in corso'} />
      {mode === 'real' ? 'REALE' : 'PROVA'} {fmt(money)} $
    </button>
  )
}

// Con una posizione aperta, quando la testata è scorsa via: su PC logo, nome, saldo e menu restano grandi uguali ai lati
// del blocco centrale (su una riga sopra, se la finestra è stretta); su telefono una riga con il solo saldo.
// La riga ha il suo posto già riservato sopra la parte fissa (.with-bar), quindi non copre e non sposta niente.
export function Compact({ onMenu }) {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    // Compare quando la parte centrale si è fermata in alto.
    const check = () => setShown(document.querySelector('.head').getBoundingClientRect().bottom <= parseFloat(getComputedStyle(document.querySelector('.top')).top) + 0.5)
    check()
    addEventListener('scroll', check, { passive: true })
    addEventListener('resize', check)
    return () => { removeEventListener('scroll', check); removeEventListener('resize', check) }
  }, [])
  return (
    <div className={`compact ${shown ? 'shown' : ''}`}>
      <img className="logo" src="/art/whiskey-scalper.png" alt="" />
      <b className="name">WisiScalper</b>
      <Balance onMenu={onMenu} />
      <button className="burger sk" onClick={onMenu} aria-label="Menu">☰</button>
    </div>
  )
}

export default function Header({ onMenu }) {
  return (
    <header className="head">
      <div className="tex" />
      <img className="logo" src="/art/whiskey-scalper.png" alt="" />
      <h1 className="name">WisiScalper</h1>
      <button className="burger sk" onClick={onMenu} aria-label="Menu">☰</button>
      <Balance onMenu={onMenu} />
    </header>
  )
}

export function Markets() {
  const symbol = useStore(settings, (s) => s.symbol)
  const other = SYMBOLS.find((s) => s !== symbol)
  const px = useStore(live, (l) => l.px[symbol])
  const opx = useStore(live, (l) => l.px[other])
  const pos = useStore(account, (a) => a.positions[other])
  const inPct = useStore(settings, (s) => s.pctMode)
  const out = pos && opx && (inPct ? moveAt : pnlAt)(pos, pos.side === 1 ? opx.bid : opx.ask)
  return (
    <div className="markets">
      <div role="tablist">
        {SYMBOLS.map((s) => <button key={s} role="tab" aria-selected={s === symbol} onClick={() => settings.set({ symbol: s })}><b>{s}</b></button>)}
      </div>
      {/* Con una posizione sull'altra coin si vede quanto sta facendo, altrimenti la variazione del giorno. */}
      {out != null
        ? <small className={out >= 0 ? 'g' : 'r'}>{other} {(inPct ? move : usd)(out)}</small>
        : <small className={px?.change >= 0 ? 'g' : 'r'}>{pct(px?.change)}</small>}
      <span className="px">{fmt(px?.last, MARKETS[symbol].pd)}</span>
    </div>
  )
}
