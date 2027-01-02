import { useEffect, useState } from 'react'
import { MARKETS } from '../lib/config.js'
import { moveAt } from '../lib/calc.js'
import { tally } from '../lib/stats.js'
import { loadHistory } from '../lib/real.js'
import { fmt, move, pct, usd } from '../lib/num.js'

import { account, useStore } from '../lib/store.js'

const when = (t, more) => (t ? new Date(t).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', ...more }) : '—')
const FULL = { year: 'numeric', second: '2-digit' }
function lasted(ms) {
  if (!(ms >= 0)) return '—'
  const s = Math.round(ms / 1000), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60)
  return d ? `${d} g ${h} h` : h ? `${h} h ${m} min` : m ? `${m} min ${s % 60} s` : `${s} s`
}
const tone = (v) => (v == null ? '' : v >= 0 ? 'g' : 'r')
const opt = (v, f) => (Number.isFinite(v) ? f(v) : '—')
const decimals = (symbol, p) => MARKETS[symbol]?.pd ?? (p >= 100 ? 2 : p >= 1 ? 4 : 6)

// Elenco delle operazioni chiuse, uguale in Prova e in Reale. Un tocco apre i dettagli. Un dato che manca è "—".
export function Ops({ list }) {
  const [open, setOpen] = useState(null)
  const [shown, setShown] = useState(50)
  return <><ul className="hist">
    {list.slice(0, shown).map((o) => {
      const key = o.id ?? `${o.symbol}:${o.at}`, d = decimals(o.symbol, o.entry), on = open === key, asset = moveAt(o, o.exit)
      return <li key={key}>
        <button aria-expanded={on} onClick={() => setOpen(on ? null : key)}>
          <span><b>{o.symbol} {o.side === 1 ? 'long' : 'short'} {o.lev ? `${o.lev}x` : ''}</b><small>{o.how ?? '—'} · {when(o.at)}</small></span>
          <span className="hx"><b className={tone(o.pnl)}>{usd(o.pnl)}</b><small>{fmt(o.entry, d)} → {fmt(o.exit, d)}</small></span>
          <span className="ho"><span>asset <b className={tone(asset)}>{move(asset)}</b></span><span>patrimonio {o.share == null ? '—' : <b className={tone(o.share)}>{pct(o.share)}</b>}</span></span>
        </button>
        {on && <dl>
          <dt>Mercato</dt><dd>{o.symbol}</dd>
          <dt>Direzione</dt><dd className={o.side === 1 ? 'g' : 'r'}>{o.side === 1 ? 'Long' : 'Short'}</dd>
          <dt>Leva</dt><dd>{o.lev ? `${o.lev}x` : '—'}</dd>
          <dt>Margine</dt><dd>{opt(o.margin, (v) => `${fmt(v)} $`)}</dd>
          <dt>Quantità</dt><dd>{opt(o.qty, (v) => `${v.toLocaleString('it-IT', { maximumFractionDigits: 6 })} ${o.symbol}`)}</dd>
          <dt>Entrata</dt><dd>{fmt(o.entry, d)}</dd>
          <dt>Uscita</dt><dd>{fmt(o.exit, d)}</dd>
          <dt>Aperta</dt><dd>{when(o.openedAt, FULL)}</dd>
          <dt>Chiusa</dt><dd>{when(o.at, FULL)}</dd>
          <dt>Durata</dt><dd>{o.openedAt ? lasted(o.at - o.openedAt) : '—'}</dd>
          <dt>Risultato</dt><dd className={tone(o.pnl)}>{usd(o.pnl)}</dd>
          <dt>Sull'asset</dt><dd className={tone(asset)}>{move(asset)}</dd>
          <dt>Sul patrimonio</dt><dd className={tone(o.share)}>{o.share == null ? 'dati insufficienti' : pct(o.share, 3)}</dd>
          <dt>Funding</dt><dd className={o.funding ? tone(o.funding) : ''}>{opt(o.funding, (v) => (v === 0 ? '0,00 $' : usd(v, Math.abs(v) < 0.01 ? 4 : 2)))}</dd>
          <dt>Chiusura</dt><dd>{o.how ?? '—'}</dd>
        </dl>}
      </li>
    })}
  </ul>
  {list.length > shown && <button className="ghost sk" onClick={() => setShown(shown + 50)}>Mostra altre</button>}</>
}

// Quanto è cresciuto il patrimonio, poi com'è andata l'insieme delle operazioni. periods null = Lighter non ha dato l'andamento.
export function Stats({ list, periods, part, open }) {
  const t = tally(list)
  const row = (name, p) => <li key={name}><span>{name}</span>{p.why ? <em>{p.why}</em>
    : <><b className={tone(p.money)}>{usd(p.money)}</b>{p.pct == null ? <em>% non calcolabile</em> : <strong className={tone(p.pct)}>{pct(p.pct)}</strong>}</>}</li>
  return <div className="stats">
    <h3>Patrimonio</h3>
    {periods ? <ul>{row('Oggi', periods.today)}{row('7 giorni', periods.week)}{row('Totale', periods.all)}</ul> : <p className="note">Lighter non ha dato l'andamento del conto: oggi, 7 giorni e totale non si possono calcolare adesso.</p>}
    {periods && <p className="note">Oggi parte da mezzanotte, ora svizzera.{part != null && ' Depositi e prelievi non contano.'}{open && ' La posizione aperta conta quando la chiudi.'}</p>}
    <h3>Operazioni {part && <small>le ultime {t.count} lette</small>}</h3>
    {!t.count ? <p className="note">Nessuna operazione chiusa</p> : <ul>
      <li><span>Vinte</span><b>{t.won} su {t.known}</b><strong>{t.rate == null ? '—' : `${fmt(t.rate, 0)}%`}</strong></li>
      <li><span>Guadagno medio</span><b>asset</b><strong className="g">{t.gain == null ? '—' : move(t.gain)}</strong></li>
      <li><span>Perdita media</span><b>asset</b><strong className="r">{t.loss == null ? '—' : move(t.loss)}</strong></li>
      <li><span>Risultato</span><b className={tone(t.total)}>{t.total == null ? '—' : usd(t.total)}</b><strong /></li>
    </ul>}
    {t.known < t.count && <p className="note">{t.count - t.known} senza risultato: non contate.</p>}
  </div>
}

export function RealHistory() {
  const [s, setS] = useState({ list: [], more: false, wait: true })
  const open = useStore(account, (a) => Object.keys(a.positions).length > 0)
  const load = async (older) => {
    setS((x) => ({ ...x, wait: true, err: null }))
    try { const r = await loadHistory(older); setS({ ...r, wait: false }) } catch (e) { setS((x) => ({ ...x, wait: false, err: e.message })) }
  }
  useEffect(() => { load(false) }, [])
  return <>
    {(s.list.length > 0 || (!s.wait && !s.err)) && <Stats list={s.list} periods={s.periods} part={!!s.more} open={open} />}
    <Ops list={s.list} />
    {s.err && <p className="err">{s.err}</p>}
    {s.wait ? <p className="note">Leggo le operazioni da Lighter…</p>
      : s.err ? <button className="ghost sk" onClick={() => load(s.list.length > 0)}>Riprova</button>
      : s.more && <button className="ghost sk" onClick={() => load(true)}>Carica le precedenti</button>}
  </>
}
