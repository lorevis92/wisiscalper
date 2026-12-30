import { useEffect, useState } from 'react'
import { MARKETS } from '../lib/config.js'
import { closePosition, openPosition, setLevels, warmUp } from '../lib/broker.js'
import { levelError, levelFromPct, liquidation, pctFromLevel, pnlAt, qtyFor } from '../lib/calc.js'
import { fmt, parseNum, pct, signed, toInput, usd } from '../lib/num.js'
import { account, live, settings, ticket, toast, useStore } from '../lib/store.js'

export default function Trade({ symbol }) {
  const pos = useStore(account, (a) => a.positions[symbol])
  const [side, setSide] = useState(0)
  const [edit, setEdit] = useState(null)
  useEffect(() => { if (pos) setSide(0); else setEdit(null) }, [!!pos])

  if (pos) return <>
    <PositionBar pos={pos} edit={edit} onEdit={(k) => setEdit(edit === k ? null : k)} />
    {edit && <LevelEditor key={edit} kind={edit} pos={pos} onDone={() => setEdit(null)} />}
  </>
  const pick = (s) => { setSide(side === s ? 0 : s); warmUp() }
  return <>
    <div className={`sides ${side ? 'picked' : ''}`}>
      <button className={`side long ${side === 1 ? 'on' : ''}`} aria-expanded={side === 1} onClick={() => pick(1)}>LONG</button>
      <button className={`side short ${side === -1 ? 'on' : ''}`} aria-expanded={side === -1} onClick={() => pick(-1)}>SHORT</button>
    </div>
    {side !== 0 && <>
      <div className="veil" onClick={() => setSide(0)} />
      <Ticket symbol={symbol} side={side} onDone={() => setSide(0)} />
    </>}
  </>
}

/* ---------- posizione aperta ---------- */
function PositionBar({ pos, edit, onEdit }) {
  const px = useStore(live, (l) => l.px[pos.symbol]) || {}
  const busy = useStore(account, (a) => a.busy)
  const exit = pos.side === 1 ? px.bid : px.ask
  const now = pnlAt(pos, exit)
  const m = MARKETS[pos.symbol]
  const at = (v) => (v == null ? null : pnlAt(pos, v))
  // Binario: a sinistra lo stop, a destra il take profit. Se manca uno dei due non c'è scala.
  const lo = pos.sl, hi = pos.tp
  const spot = (v) => Math.min(100, Math.max(0, ((v - lo) / (hi - lo)) * 100))
  const track = lo != null && hi != null && Number.isFinite(exit)
  const cls = now >= 0 ? 'g' : 'r'
  return (
    <section className="position" aria-label="Posizione aperta">
      <div className="pos-main">
        <div>
          <div className="pos-tag"><b className={pos.side === 1 ? 'g' : 'r'}>{pos.side === 1 ? 'LONG' : 'SHORT'}<span className="lev-tag">{pos.lev}x</span></b><span>{fmt(pos.qty * pos.entry, 0)} $ da {fmt(pos.entry, m.pd)}</span></div>
          <div className={`pos-pnl ${cls}`}>{usd(now)}<small>{pct((now / pos.margin) * 100)}</small></div>
        </div>
        <button className="close" disabled={!!busy} onClick={() => closePosition(pos)}>{busy === 'close' ? 'Chiudo…' : 'CHIUDI'}</button>
      </div>
      {track && <div className="track" aria-hidden="true">
        <i className={`fill ${cls}`} style={{ left: `${Math.min(spot(pos.entry), spot(exit))}%`, width: `${Math.abs(spot(exit) - spot(pos.entry))}%` }} />
        <i className="tick" style={{ left: `${spot(pos.entry)}%` }} />
        <i className={`now ${cls}`} style={{ left: `${spot(exit)}%` }} />
      </div>}
      <div className="ends">
        <button className={edit === 'sl' ? 'on' : ''} onClick={() => onEdit('sl')}>
          <span>Stop loss</span>
          {pos.sl == null ? <b className="r">Senza stop</b> : <b className={at(pos.sl) >= 0 ? 'g' : 'r'}>{usd(at(pos.sl))}</b>}
          <small>{pos.sl == null ? 'tocca per metterlo' : fmt(pos.sl, m.pd)}</small>
        </button>
        <div><span>Liquidazione</span><b>{pos.liq ? fmt(pos.liq, m.pd) : '—'}</b><small>{pos.mode === 'cross' ? 'incrociato' : 'isolato'}</small></div>
        <button className={`end ${edit === 'tp' ? 'on' : ''}`} onClick={() => onEdit('tp')}>
          <span>Take profit</span>
          {pos.tp == null ? <b>Nessuno</b> : <b className="g">{usd(at(pos.tp))}</b>}
          <small>{pos.tp == null ? 'tocca per metterlo' : fmt(pos.tp, m.pd)}</small>
        </button>
      </div>
    </section>
  )
}

function LevelEditor({ kind, pos, onDone }) {
  const px = useStore(live, (l) => l.px[pos.symbol]) || {}
  const busy = useStore(account, (a) => a.busy)
  const start = pos[kind] ?? levelFromPct(pos.symbol, kind, pos.side, px.last || pos.entry, ticket.get()[kind].pct || 0.2)
  const [price, setPrice] = useState(start)
  const [unit, setUnit] = useState('price')
  const name = kind === 'sl' ? 'Stop loss' : 'Take profit'
  const err = levelError(kind, pos.side, price, px, pos.liq)
  return (
    <div className="editor">
      <LevelRow kind={kind} label={name} symbol={pos.symbol} side={pos.side} base={pos.entry} unit={unit} setUnit={setUnit} price={price} setPrice={setPrice} money={pnlAt(pos, price)} />
      {err && <p className="err">{err}</p>}
      <div className="row2">
        {pos[kind] != null && <button className="ghost" disabled={!!busy} onClick={async () => (await setLevels(pos, { [kind]: null })) && onDone()}>Togli</button>}
        <button className="solid" disabled={!!err || !!busy} onClick={async () => (await setLevels(pos, { [kind]: price })) && onDone()}>{busy === 'levels' ? 'Invio…' : 'Imposta'}</button>
      </div>
    </div>
  )
}

/* ---------- campi ---------- */
// Campo numerico: mentre scrivi mostra il tuo testo, altrimenti il valore attuale.
function Num({ value, decimals, onChange, thousands, label, suffix, className = '' }) {
  const [text, setText] = useState(null)
  const bad = text !== null && !(parseNum(text, { thousands }) >= 0)
  return (
    <label className={`num ${bad ? 'bad' : ''} ${className}`}>
      <input
        aria-label={label} inputMode="decimal" autoComplete="off" value={text ?? toInput(value, decimals)}
        onFocus={(e) => { const el = e.target; setText(toInput(value, decimals)); requestAnimationFrame(() => el.select()) }}
        onChange={(e) => { setText(e.target.value); onChange(parseNum(e.target.value, { thousands })) }}
        onBlur={() => setText(null)}
        onKeyDown={(e) => e.key === 'Enter' && e.target.blur()}
      />
      {suffix && <span>{suffix}</span>}
    </label>
  )
}

// SL o TP, scrivibile in % sul prezzo oppure come valore del titolo.
function LevelRow({ kind, label, symbol, side, base, unit, setUnit, price, setPrice, money, on = true, onToggle }) {
  const m = MARKETS[symbol]
  const p = pctFromLevel(kind, side, base, price)
  return (
    <div className={`level ${on ? '' : 'off'}`}>
      {onToggle
        ? <button className="lv-name" role="switch" aria-checked={on} onClick={onToggle}><i className="sw" />{label}</button>
        : <span className="lv-name">{label}</span>}
      {on && <>
        <div className="seg">
          <button aria-pressed={unit === 'pct'} onClick={() => setUnit('pct')}>%</button>
          <button aria-pressed={unit === 'price'} onClick={() => setUnit('price')}>$</button>
        </div>
        {unit === 'pct'
          ? <Num key="pct" label={`${label} in percentuale`} value={p} decimals={3} suffix="%" onChange={(v) => setPrice(levelFromPct(symbol, kind, side, base, v), v)} />
          : <Num key="price" label={`${label} come prezzo`} value={price} decimals={m.pd} thousands onChange={(v) => setPrice(v)} />}
        <span className={`lv-out ${money >= 0 ? 'g' : 'r'}`}><b>{usd(money, Math.abs(money) >= 1000 ? 0 : 2)}</b><small>{unit === 'pct' ? fmt(price, m.pd) : pct(p, 2)}</small></span>
      </>}
    </div>
  )
}

/* ---------- ordine nuovo ---------- */
const LEVS = [5, 10, 20, 50]

function Ticket({ symbol, side, onDone }) {
  const t = useStore(ticket, (s) => s)
  const px = useStore(live, (l) => l.px[symbol]) || {}
  const { balance, busy } = useStore(account, (a) => a)
  const mode = useStore(settings, (s) => s.mode)
  const [more, setMore] = useState(false)
  // Il prezzo scritto a mano resta fermo; quello ricavato dalla % segue il mercato.
  const [fixed, setFixed] = useState({ sl: null, tp: null })

  const m = MARKETS[symbol]
  const ref = side === 1 ? px.ask : px.bid
  const ready = ref > 0 && px.mark > 0
  const size = t.margin * t.lev
  const qty = ready ? qtyFor(symbol, size, ref) : 0
  const levelOf = (k) => (t[k].on ? (t[k].unit === 'price' && fixed[k] != null ? fixed[k] : levelFromPct(symbol, k, side, ref, t[k].pct)) : null)
  const sl = levelOf('sl'), tp = levelOf('tp')
  const liq = ready ? liquidation(symbol, { side, qty, entry: ref, backing: t.marginMode === 'cross' ? Math.max(balance ?? 0, t.margin) : t.margin }) : null
  const at = (v) => (v == null ? 0 : (v - ref) * side * qty)

  const err = !ready ? 'Aspetto i prezzi da Lighter…'
    : !(t.margin > 0) ? 'Scrivi il margine'
    : balance != null && t.margin > balance ? `Hai ${fmt(balance)} $ liberi`
    : size < m.minQuote || qty < m.minBase ? `Posizione minima ${m.minQuote} $`
    : (sl != null && levelError('sl', side, sl, px, liq)) || (tp != null && levelError('tp', side, tp, px)) || null

  const level = (k) => ({
    kind: k, symbol, side, base: ref || 1, unit: t[k].unit, price: levelOf(k) ?? NaN, money: at(levelOf(k)), on: t[k].on,
    onToggle: () => ticket.set({ [k]: { ...t[k], on: !t[k].on } }),
    setUnit: (unit) => { setFixed({ ...fixed, [k]: unit === 'price' ? levelOf(k) : null }); ticket.set({ [k]: { ...t[k], unit } }) },
    setPrice: (price, typed) => {
      if (t[k].unit === 'price') setFixed({ ...fixed, [k]: price })
      const p = typed ?? pctFromLevel(k, side, ref, price)
      if (p > 0) ticket.set({ [k]: { ...t[k], pct: p } }) // anche un prezzo si ricorda come distanza: domani il prezzo sarà un altro
    },
  })
  const setMargin = (margin) => ticket.set({ margin })

  const confirm = async () => {
    const o = { symbol, side, margin: t.margin, lev: t.lev, mode: t.marginMode, sl, tp, slip: t.slip }
    const r = await openPosition(o)
    if (!r) return
    ticket.set((s) => ({ recent: [t.margin, ...s.recent.filter((x) => x !== t.margin)].slice(0, 4) }))
    toast(`${side === 1 ? 'Long' : 'Short'} ${symbol} aperto a ${fmt(r.entry, m.pd)}`, 'win')
    onDone()
  }
  const chips = [...new Set(t.recent)].sort((a, b) => a - b)

  return (
    <section className={`ticket ${side === 1 ? 'is-long' : 'is-short'}`} aria-label={side === 1 ? 'Apri long' : 'Apri short'}>
      <div className="field">
        <div className="f-head"><span>Margine</span><span className="muted">Liberi {fmt(balance, 0)} $</span></div>
        <div className="f-row">
          <Num className="big" label="Margine in dollari" value={t.margin} decimals={2} thousands suffix="$" onChange={(v) => setMargin(v)} />
          <div className="chips">{chips.map((c) => <button key={c} aria-pressed={c === t.margin} onClick={() => setMargin(c)}>{fmt(c, 0)}</button>)}</div>
        </div>
      </div>
      <div className="field">
        <div className="f-head"><span>Leva</span><span className="muted">Posizione <b>{fmt(size, 0)} $</b></span></div>
        <div className="f-row">
          <output className="lev">{t.lev}x</output>
          <input type="range" aria-label="Leva" min="1" max={m.maxLev} value={t.lev} style={{ '--p': `${((t.lev - 1) / (m.maxLev - 1)) * 100}%` }} onChange={(e) => ticket.set({ lev: Number(e.target.value) })} />
          <div className="chips tight">{LEVS.map((l) => <button key={l} aria-pressed={l === t.lev} onClick={() => ticket.set({ lev: l })}>{l}</button>)}</div>
        </div>
      </div>
      <div className="field levels">
        <LevelRow label="Stop loss" {...level('sl')} />
        <LevelRow label="Take profit" {...level('tp')} />
      </div>
      <dl className="sum">
        <div><dt>Entrata</dt><dd>{fmt(ref, m.pd)}</dd></div>
        <div><dt>Liquidazione</dt><dd>{liq ? fmt(liq, m.pd) : '—'}</dd></div>
        <div><dt>Quantità</dt><dd>{fmt(qty, m.sd)}</dd></div>
      </dl>
      <button className="more" aria-expanded={more} onClick={() => setMore(!more)}>Altro: {t.marginMode === 'cross' ? 'incrociato' : 'isolato'}, slippage {fmt(t.slip, 2)}% <span>{more ? '▲' : '▼'}</span></button>
      {more && <div className="extra">
        <div className="seg wide">
          <button aria-pressed={t.marginMode === 'isolated'} onClick={() => ticket.set({ marginMode: 'isolated' })}>Isolato</button>
          <button aria-pressed={t.marginMode === 'cross'} onClick={() => ticket.set({ marginMode: 'cross' })}>Incrociato</button>
        </div>
        <label className="slip">Slippage massimo<Num label="Slippage massimo" value={t.slip} decimals={2} suffix="%" onChange={(v) => v > 0 && v <= 2 && ticket.set({ slip: v })} /></label>
      </div>}
      <button className="confirm" disabled={!!err || !!busy} onClick={confirm}>
        <b>{busy === 'open' ? 'Invio…' : err || `CONFERMA ${side === 1 ? 'LONG' : 'SHORT'}`}</b>
        {!err && !busy && <small>{mode === 'real' ? 'Soldi veri' : 'Prova'} · {sl != null ? `rischi ${signed(at(sl))} $` : 'senza stop loss'}{tp != null && ` · punti a ${signed(at(tp))} $`}</small>}
      </button>
    </section>
  )
}
