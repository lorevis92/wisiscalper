import { trendText } from '../lib/glow.js'

const SIDE = { low: 'LONG', high: 'SHORT' }
const ZONE = { low: 'Ipervenduto', high: 'Ipercomprato' }
const STRONG = { low: 'Eccesso di ribasso', high: 'Eccesso di rialzo' }

// Segnali a colpo d'occhio, sopra la scala dei timeframe: confluenza, zona di attenzione su 1h, 4h o 1d, allineamento, trend.
// Sono solo indicazioni: niente qui si può toccare e niente muove ordini.
export default function Signals({ s, trend }) {
  const ctx = trendText(s.zone, trend)
  const mark = { up: '▲', strong: '▲', down: '▼', caution: '▼' }[ctx?.tone]
  const score = Math.round(s.score * 100), up = s.kUp * 2 > s.ready, down = s.kUp * 2 < s.ready
  const strong = s.level === 'attention' ? STRONG[s.side] : s.strong ? STRONG[s.zone] : ZONE[s.zone] ?? 'Nessuna zona estrema'
  return (
    <div className="signals" role="status">
      {s.level === 'attention' && <p className={`sig-zone ${s.side}`}><span>Zona di attenzione</span> <b>{SIDE[s.side]}</b> <small>{s.count} su {s.ready}</small></p>}
      {s.level === 'partial' && <p className={`sig-part ${s.side}`}><span>Confluenza parziale</span> <small>{s.count} su {s.ready} in {ZONE[s.side].toLowerCase()}</small></p>}
      {s.level === 'none' && <p className="sig-part"><span>{up ? 'Momentum rialzista' : down ? 'Momentum ribassista' : 'Momentum in equilibrio'}</span> <small>K sopra D in {s.kUp} su {s.ready}</small></p>}
      {s.cross && <p key={`${s.cross.tf}${s.cross.side}`} className={`sig-cross ${s.cross.side}`}><i aria-hidden="true" /><span>Zona di attenzione <b>{s.cross.tf}</b></span> <em>{SIDE[s.cross.side]}</em></p>}
      {s.ready > 0 && <div className={`sig-score ${s.zone}`}>
        <span>Allineamento<small>{strong}</small></span><b>{score}<small>/100</small></b>
        <i aria-hidden="true"><i style={{ transform: `scaleX(${s.score})` }} /></i>
      </div>}
      <p className={`trend ${ctx?.tone ?? ''}`}>{ctx ? <>{mark && <i aria-hidden="true">{mark}</i>}{ctx.text}</> : 'Trend 4h: leggo lo storico…'}</p>
    </div>
  )
}
