import { useEffect, useState } from 'react'
import { paper, resetPaper } from '../lib/paper.js'
import { api } from '../lib/real.js'
import { fmt } from '../lib/num.js'
import { Ops, RealHistory, Sum } from './History.jsx'
import { Num } from './Trade.jsx'
import { settings, useStore } from '../lib/store.js'

function Dist({ name, id, min = 0.01 }) {
  const value = useStore(settings, (s) => s[id])
  return <div><span>{name}</span><Num label={`Distanza di ${name}`} value={value} decimals={3} suffix="%" onChange={(v) => v >= min && v <= 5 && settings.set({ [id]: v })} /></div>
}

// Colori di partenza: verde e rosso del tema, come --green e --red in styles.css.
const COLORS = { light: ['#00996A', '#E8352A'], dark: ['#12B981', '#FF4B3E'] }
const GLOW_NOTE = {
  stoch: 'Si accendono appena lo Stoch RSI entra in zona (20 o 80) e crescono fino a 0 e a 100.',
  pos: 'Guadagno o perdita: più cresce il ritorno sul margine, più luce. Senza posizione aperta restano spenti.',
  off: 'Nessuna luce. I colori restano nella lista dei timeframe.',
}
function GlowMenu() {
  const { theme, glow, glowPower, colorLow, colorHigh } = useStore(settings, (s) => s)
  const pick = (key, now, list) => list.map(([id, name]) => <button key={id} aria-pressed={now === id} onClick={() => settings.set({ [key]: id })}>{name}</button>)
  return <>
    <h2>Bordi luminosi</h2>
    <div className="seg wide sk">{pick('glow', glow, [['stoch', 'Stoch RSI'], ['pos', 'Posizione'], ['off', 'Spenti']])}</div>
    <p className="note">{GLOW_NOTE[glow]}</p>
    <div className="colors">
      <label><input type="color" value={colorLow ?? COLORS[theme][0]} onChange={(e) => settings.set({ colorLow: e.target.value })} /><span>Ipervenduto<small>e guadagno</small></span></label>
      <label><input type="color" value={colorHigh ?? COLORS[theme][1]} onChange={(e) => settings.set({ colorHigh: e.target.value })} /><span>Ipercomprato<small>e perdita</small></span></label>
    </div>
    <button className="ghost sk" disabled={!colorLow && !colorHigh} onClick={() => settings.set({ colorLow: null, colorHigh: null })}>Colori di partenza</button>
    {glow !== 'off' && <>
      <p className="sub">Intensità</p>
      <div className="seg wide sk">{pick('glowPower', glowPower, [['soft', 'Leggera'], ['medium', 'Media'], ['strong', 'Forte']])}</div>
    </>}
  </>
}

export default function Menu({ onClose }) {
  const { theme, mode, rsiMode, showLiq } = useStore(settings, (s) => s)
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
          <p><strong>Dall'entrata, in guadagno</strong></p>
          <Dist name="Pareggio" id="stopEven" min={0} />
          <Dist name="Pareggio+" id="stopPlus" />
          <small>Sopra l'entrata nei long, sotto negli short. Pareggio da 0% (proprio all'entrata) a 5%, Pareggio+ da 0,01% a 5%.</small>
          <p><strong>Dal prezzo attuale</strong></p>
          <Dist name="Stretto" id="stopTight" />
          <Dist name="Largo" id="stopWide" />
          <small>Quanto resta dietro il prezzo del momento, da 0,01% a 5%.</small>
        </div>

        <h2>Tema</h2>
        <div className="seg wide sk">
          <button aria-pressed={theme === 'light'} onClick={() => settings.set({ theme: 'light' })}>Chiaro</button>
          <button aria-pressed={theme === 'dark'} onClick={() => settings.set({ theme: 'dark' })}>Scuro</button>
        </div>

        <h2>Stoch RSI</h2>
        <div className="seg wide sk">
          <button aria-pressed={rsiMode === 'closed'} onClick={() => settings.set({ rsiMode: 'closed' })}>A candela chiusa</button>
          <button aria-pressed={rsiMode === 'live'} onClick={() => settings.set({ rsiMode: 'live' })}>In tempo reale</button>
        </div>
        <p className="note">{rsiMode === 'live' ? 'Conta anche la candela in corso: il valore può cambiare fino alla chiusura.' : 'Il valore cambia solo quando la candela chiude, e poi resta fermo.'} Vale per lista, striscia, bordi luminosi e grafici.</p>

        <h2>Liquidità</h2>
        <div className="seg wide sk">
          <button aria-pressed={showLiq} onClick={() => settings.set({ showLiq: true })}>On</button>
          <button aria-pressed={!showLiq} onClick={() => settings.set({ showLiq: false })}>Off</button>
        </div>
        <p className="note">Una moneta su massimi e minimi non ancora presi, su tutti i grafici. Quelli alla pari sono uniti e contati: x2, x3…</p>

        <GlowMenu />

        {mode === 'real' ? <><h2>Operazioni in Reale</h2><RealHistory /></> : <>
          <h2>Conto di Prova</h2>
          <div className="paper-sum"><b>{fmt(balance)} $</b><Sum list={history} /></div>
          {/* Le operazioni salvate prima avevano "why" al posto di "how". */}
          <Ops list={history.map((h) => ({ ...h, how: h.how ?? ({ Chiusa: 'A mano', Liquidata: 'Liquidazione' }[h.why] || h.why) }))} />
          <button className="ghost sk" onClick={() => { if (sure) resetPaper(); setSure(!sure) }}>{sure ? 'Tocca ancora per azzerare' : 'Azzera la Prova'}</button>
        </>}
        <p className="credit">Grafici: <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">TradingView Lightweight Charts™</a></p>
      </aside>
    </div>
  )
}
