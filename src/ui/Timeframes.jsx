import { STOCH, TFS } from '../lib/config.js'
import { stoch, stochSignal, zoneOf } from '../lib/glow.js'
import { settings, useStore } from '../lib/store.js'

const NAME = { low: 'ipervenduto', high: 'ipercomprato' }
const label = (id, v) => `Grafico ${id}, Stoch RSI ${v == null ? 'non ancora disponibile' : Math.round(v)}${zoneOf(v) ? `, ${NAME[zoneOf(v)]}` : ''}`

// Stoch RSI di tutti i timeframe a colpo d'occhio, a lista o a striscia. Un tocco mostra o nasconde il grafico.
export default function Timeframes({ symbol, tfs, toggle }) {
  const view = useStore(settings, (s) => s.tfView)
  const s = useStore(stoch, (x) => x)
  const k = s.symbol === symbol ? s.k : {}
  return view === 'strip' ? <Strip k={k} tfs={tfs} toggle={toggle} /> : <List k={k} tfs={tfs} toggle={toggle} />
}

function List({ k, tfs, toggle }) {
  const ready = TFS.filter((t) => k[t.id] != null)
  const n = { low: 0, high: 0, '': 0 }
  for (const t of ready) n[zoneOf(k[t.id])]++
  const [main, other] = n.low >= n.high ? ['low', 'high'] : ['high', 'low']
  return (
    <section className="tfs" aria-label="Stoch RSI dei timeframe">
      <div className="tfs-head">
        {!ready.length ? <h2>Leggo i timeframe…</h2>
          : !n[main] ? <h2>Nessun estremo</h2>
          : <h2><b className={main}>{n[main]}</b> su {ready.length} <span>in {NAME[main]}{n[other] > 0 && <small>e {n[other]} in {NAME[other]}</small>}</span></h2>}
        <button className="swap sk" onClick={() => settings.set({ tfView: 'strip' })}>STRISCIA</button>
      </div>
      <div className="ladder" style={{ '--lo': `${STOCH.low}%`, '--hi': `${100 - STOCH.high}%` }}>
        <div className="zones" aria-hidden="true"><i /><i /></div>
        {TFS.map((t) => {
          const v = k[t.id], zone = zoneOf(v)
          return <button key={t.id} className={`rung ${zone}`} aria-pressed={tfs.includes(t.id)} aria-label={label(t.id, v)} onClick={() => toggle(t.id)}
            style={{ '--i': zone ? 0.3 + 0.7 * Math.abs(stochSignal(v)) : 0 }}>
            <span>{t.id}</span>
            <div className="track">{v != null && <i style={{ transform: `translateX(${v}%)` }} />}</div>
            <b>{v == null ? '–' : Math.round(v)}</b>
          </button>
        })}
        <div className="scale" aria-hidden="true">{[0, STOCH.low, 50, STOCH.high, 100].map((v) => <span key={v} style={{ left: `${v}%` }}>{v}</span>)}</div>
      </div>
    </section>
  )
}

function Strip({ k, tfs, toggle }) {
  return (
    <div className="strip">
      {TFS.map((t) => <button key={t.id} aria-pressed={tfs.includes(t.id)} aria-label={label(t.id, k[t.id])} className={zoneOf(k[t.id])} onClick={() => toggle(t.id)}>
        <span>{t.id}</span><b>{k[t.id] == null ? '–' : Math.round(k[t.id])}</b>
      </button>)}
      <button className="to-list" onClick={() => settings.set({ tfView: 'list' })} aria-label="Passa alla lista dei timeframe">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4H14 M2 8H14 M2 12H14" /></svg>
      </button>
    </div>
  )
}
