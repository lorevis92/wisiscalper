import { useEffect, useState } from 'react'
import { MARKETS } from '../lib/config.js'
import { paper, resetPaper } from '../lib/paper.js'
import { api } from '../lib/real.js'
import { fmt, usd } from '../lib/num.js'
import { Num } from './Trade.jsx'
import { settings, useStore } from '../lib/store.js'

export default function Menu({ onClose }) {
  const { theme, mode, stopTight, stopWide } = useStore(settings, (s) => s)
  const { balance, history } = useStore(paper, (s) => s)
  const [code, setCode] = useState(settings.get().code)
  const [ask, setAsk] = useState(false)
  const [state, setState] = useState({})
  const [sure, setSure] = useState(false)
  useEffect(() => {
    const esc = (e) => e.key === 'Escape' && onClose()
    addEventListener('keydown', esc)
    return () => removeEventListener('keydown', esc)
  }, [])

  const goReal = async () => {
    setState({ wait: true })
    try {
      await api('status', {}, code)
      settings.set({ code, mode: 'real' })
      onClose()
    } catch (e) { setState({ err: e.message }) }
  }
  const total = history.reduce((a, h) => a + h.pnl, 0)
  const wins = history.filter((h) => h.pnl > 0).length

  return (
    <div className="modal" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="menu" role="dialog" aria-label="Menu">
        <i className="tape" />
        <button className="x" onClick={onClose} aria-label="Chiudi">✕</button>
        <h2>Modalità</h2>
        <div className="seg wide sk">
          <button aria-pressed={mode === 'paper'} onClick={() => { settings.set({ mode: 'paper' }); setAsk(false) }}>Prova</button>
          <button aria-pressed={mode === 'real'} onClick={() => mode !== 'real' && setAsk(true)}>Reale</button>
        </div>
        <p className="note">{mode === 'real' ? 'Gli ordini partono davvero sul tuo conto Lighter.' : 'Soldi finti, prezzi e book veri di Lighter.'}</p>
        {ask && mode !== 'real' && <form onSubmit={(e) => { e.preventDefault(); goReal() }}>
          <label>Codice dell'app<input type="password" autoComplete="current-password" value={code} onChange={(e) => setCode(e.target.value)} /></label>
          <button className="solid sk" disabled={!code || state.wait}>{state.wait ? 'Controllo…' : 'Passa a Reale'}</button>
          {state.err && <p className="err">{state.err}</p>}
        </form>}

        <h2>Distanza dello stop</h2>
        <div className="dist">
          <span>Stretto</span><Num label="Distanza di Stretto" value={stopTight} decimals={2} suffix="%" onChange={(v) => v >= 0.01 && v <= 5 && settings.set({ stopTight: v })} />
          <span>Largo</span><Num label="Distanza di Largo" value={stopWide} decimals={2} suffix="%" onChange={(v) => v >= 0.01 && v <= 5 && settings.set({ stopWide: v })} />
        </div>
        <p className="note">Quanto resta dietro il prezzo attuale, da 0,01% a 5%.</p>

        <h2>Tema</h2>
        <div className="seg wide sk">
          <button aria-pressed={theme === 'light'} onClick={() => settings.set({ theme: 'light' })}>Chiaro</button>
          <button aria-pressed={theme === 'dark'} onClick={() => settings.set({ theme: 'dark' })}>Scuro</button>
        </div>

        <h2>Conto di Prova</h2>
        <div className="paper-sum"><b>{fmt(balance)} $</b><span>{history.length ? `${history.length} trade · ${wins} vinti · ${usd(total)}` : 'Nessun trade chiuso'}</span></div>
        <ul className="hist">
          {history.slice(0, 30).map((h) => <li key={h.at}>
            <span><b>{h.symbol} {h.side === 1 ? 'long' : 'short'} {h.lev}x</b><small>{h.why} · {new Date(h.at).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</small></span>
            <span className="hx"><b className={h.pnl >= 0 ? 'g' : 'r'}>{usd(h.pnl)}</b><small>{fmt(h.entry, MARKETS[h.symbol].pd)} → {fmt(h.exit, MARKETS[h.symbol].pd)}</small></span>
          </li>)}
        </ul>
        <button className="ghost sk" onClick={() => { if (sure) resetPaper(); setSure(!sure) }}>{sure ? 'Tocca ancora per azzerare' : 'Azzera la Prova'}</button>
        <p className="credit">Grafici: <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">TradingView Lightweight Charts™</a></p>
      </aside>
    </div>
  )
}
