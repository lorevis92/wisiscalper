import { STOCH, TFS } from '../lib/config.js'
import { stoch } from '../lib/glow.js'
import { ringSignal, signalsOf, zoneOf } from '../lib/signals.js'
import { kText } from '../lib/num.js'
import { settings, useStore } from '../lib/store.js'
import Signals from './Signals.jsx'

const NAME = { low: 'ipervenduto', high: 'ipercomprato' }
const label = (id, v) => `Grafico ${id}, Stoch RSI ${v == null ? 'non ancora disponibile' : Math.round(v)}${zoneOf(v) ? `, ${NAME[zoneOf(v)]}` : ''}`

// Stoch RSI di tutti i timeframe a colpo d'occhio, a lista o a striscia. Un tocco mostra o nasconde il grafico.
export default function Timeframes({ symbol, tfs, toggle }) {
  const view = useStore(settings, (s) => s.tfView)
  const s = useStore(stoch, (x) => x)
  const mine = s.symbol === symbol
  const k = mine ? s.k : {}, sig = mine ? s.signals : NONE
  const signals = <Signals s={sig} trend={mine ? s.trend : null} />
  return view === 'strip' ? <Strip k={k} tfs={tfs} toggle={toggle} signals={signals} /> : <List k={k} s={sig} tfs={tfs} toggle={toggle} signals={signals} />
}

const NONE = signalsOf({})

function List({ k, s, tfs, toggle, signals }) {
  const other = s.side === 'low' ? 'high' : 'low'
  return (
    <section className="tfs" aria-label="Stoch RSI dei timeframe">
      <div className="tfs-head">
        {!s.ready ? <h2>Leggo i timeframe…</h2>
          : !s.count ? <h2>Nessun estremo</h2>
          : <h2><b className={s.side}>{s.count}</b> su {s.total} <span>in {NAME[s.side]}{s.others > 0 && <small>e {s.others} in {NAME[other]}</small>}</span></h2>}
        <button className="swap sk" onClick={() => settings.set({ tfView: 'strip' })}>STRISCIA</button>
      </div>
      {signals}
      <div className="ladder" style={{ '--lo': `${STOCH.low}%`, '--hi': `${100 - STOCH.high}%` }}>
        <div className="zones" aria-hidden="true"><i /><i /></div>
        {TFS.map((t) => {
          const v = k[t.id], zone = zoneOf(v)
          return <button key={t.id} className={`rung ${zone} ${s.cross?.tf === t.id ? 'fresh' : ''}`} aria-pressed={tfs.includes(t.id)} aria-label={label(t.id, v)} onClick={() => toggle(t.id)}
            style={{ '--i': Math.abs(ringSignal(v)) }}>
            <span>{t.id}</span>
            <div className="track">{v != null && <i style={{ transform: `translateX(${v}%)` }} />}</div>
            <b>{kText(v)}</b>
          </button>
        })}
        <div className="scale" aria-hidden="true">{[0, STOCH.low, 50, STOCH.high, 100].map((v) => <span key={v} style={{ left: `${v}%` }}>{v}</span>)}</div>
      </div>
    </section>
  )
}

function Strip({ k, tfs, toggle, signals }) {
  return <>
    <div className="strip">
      {TFS.map((t) => <button key={t.id} aria-pressed={tfs.includes(t.id)} aria-label={label(t.id, k[t.id])} className={zoneOf(k[t.id])} onClick={() => toggle(t.id)}>
        <span>{t.id}</span><b>{kText(k[t.id])}</b>
      </button>)}
      <button className="to-list" onClick={() => settings.set({ tfView: 'list' })} aria-label="Passa alla lista dei timeframe">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4H14 M2 8H14 M2 12H14" /></svg>
      </button>
    </div>
    {signals}
  </>
}
