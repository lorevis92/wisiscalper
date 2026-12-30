import { useEffect, useState } from 'react'
import { MARKETS } from '../lib/config.js'
import { loadHistory } from '../lib/real.js'
import { fmt, usd } from '../lib/num.js'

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
  return <ul className="hist">
    {list.map((o) => {
      const key = o.id ?? `${o.symbol}:${o.at}`, d = decimals(o.symbol, o.entry), on = open === key
      return <li key={key}>
        <button aria-expanded={on} onClick={() => setOpen(on ? null : key)}>
          <span><b>{o.symbol} {o.side === 1 ? 'long' : 'short'} {o.lev ? `${o.lev}x` : ''}</b><small>{o.how ?? '—'} · {when(o.at)}</small></span>
          <span className="hx"><b className={tone(o.pnl)}>{usd(o.pnl)}</b><small>{fmt(o.entry, d)} → {fmt(o.exit, d)}</small></span>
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
          <dt>Funding</dt><dd className={o.funding ? tone(o.funding) : ''}>{opt(o.funding, (v) => (v === 0 ? '0,00 $' : usd(v, Math.abs(v) < 0.01 ? 4 : 2)))}</dd>
          <dt>Chiusura</dt><dd>{o.how ?? '—'}</dd>
        </dl>}
      </li>
    })}
  </ul>
}

export function Sum({ list }) {
  if (!list.length) return <span>Nessuna operazione chiusa</span>
  const known = list.filter((o) => Number.isFinite(o.pnl))
  const total = known.reduce((a, o) => a + o.pnl, 0)
  return <span>{list.length} operazioni · {known.filter((o) => o.pnl > 0).length} vinte · <strong className={tone(total)}>{known.length ? usd(total) : '—'}</strong>
    {known.length < list.length && ` · ${list.length - known.length} senza risultato`}</span>
}

export function RealHistory() {
  const [s, setS] = useState({ list: [], more: false, wait: true })
  const load = async (older) => {
    setS((x) => ({ ...x, wait: true, err: null }))
    try { const r = await loadHistory(older); setS({ ...r, wait: false }) } catch (e) { setS((x) => ({ ...x, wait: false, err: e.message })) }
  }
  useEffect(() => { load(false) }, [])
  return <>
    <div className="paper-sum">
      {(s.list.length > 0 || (!s.wait && !s.err)) && <Sum list={s.list} />}
      {s.more && s.list.length > 0 && <span> · le più recenti</span>}
    </div>
    <Ops list={s.list} />
    {s.err && <p className="err">{s.err}</p>}
    {s.wait ? <p className="note">Leggo le operazioni da Lighter…</p>
      : s.err ? <button className="ghost sk" onClick={() => load(s.list.length > 0)}>Riprova</button>
      : s.more && <button className="ghost sk" onClick={() => load(true)}>Carica le precedenti</button>}
  </>
}
