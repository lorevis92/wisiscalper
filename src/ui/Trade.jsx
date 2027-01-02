import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { MARKETS } from '../lib/config.js'
import { closePosition, openPosition, setLevels, warmUp } from '../lib/broker.js'
import { levelError, levelFromPct, liquidation, moveAt, pctFromLevel, pnlAt, qtyFor } from '../lib/calc.js'
import { fmt, liqAway, move, parseNum, pct, signed, toInput, usd } from '../lib/num.js'
import Stops from './Stops.jsx'
import { account, dragging, liqKey, liquidated, live, settings, ticket, toast, useStore } from '../lib/store.js'

// Whiskey reagisce al trade.
const MOODS = { profit: 'godo', loss: 'aiuto', idle: 'che noia', liq: 'sbranato' }
function Photo({ mood, small }) {
  return <figure className={`photo ${mood} ${small ? 'small' : ''}`}>
    <img src={`/art/mood-${mood}.jpg`} alt={small ? '' : `Whiskey: ${MOODS[mood]}`} />
    <figcaption>{MOODS[mood]}</figcaption>
  </figure>
}

export default function Trade({ symbol }) {
  const pos = useStore(account, (a) => a.positions[symbol])
  const [side, setSide] = useState(0)
  const [edit, setEdit] = useState(null)
  const key = liqKey(symbol)
  const lost = useStore(liquidated, (l) => l[key])
  const inPct = useStore(settings, (s) => s.pctMode)
  useEffect(() => { if (pos) { setSide(0); if (liquidated.get()[key]) liquidated.set({ [key]: null }) } else setEdit(null) }, [!!pos])

  if (pos) return <>
    <PositionBar pos={pos} edit={edit} onEdit={(k) => setEdit(edit === k ? null : k)} />
    {edit && <LevelEditor key={edit} kind={edit} pos={pos} onDone={() => setEdit(null)} />}
  </>
  const pick = (s) => { setSide(side === s ? 0 : s); warmUp() }
  return <>
    <div className={`sides ${side ? 'picked' : ''}`}>
      <button className={`side sk long ${side === 1 ? 'on' : ''}`} aria-expanded={side === 1} onClick={() => pick(1)}>LONG</button>
      <Photo mood={lost ? 'liq' : 'idle'} small />
      <button className={`side sk short ${side === -1 ? 'on' : ''}`} aria-expanded={side === -1} onClick={() => pick(-1)}>SHORT</button>
    </div>
    {lost && !side && <section className="position sk" aria-label="Liquidato">
      <i className="tape" />
      <Photo mood="liq" />
      <div className="info">
        <div className="pos-tag">{symbol}</div>
        <div className="pos-pnl r">Liquidato</div>
        {(inPct ? lost.move : lost.pnl) != null && <p className="lost r">{inPct ? move(lost.move) : usd(lost.pnl)}</p>}
        <button className="thin sk" onClick={() => liquidated.set({ [key]: null })}>HO CAPITO</button>
      </div>
    </section>}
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
  const drag = useStore(dragging, (d) => d)
  // Mentre trascini sul grafico, qui si vede già il valore nuovo.
  const level = (k) => (drag.symbol === pos.symbol && drag.kind === k ? drag.price : pos[k])
  const sl = level('sl'), tp = level('tp')
  const inPct = useStore(settings, (s) => s.pctMode)
  const short = (v) => usd(v, Math.abs(v) >= 1000 ? 0 : 2)
  const money = usd(now)
  const onMargin = (now / pos.margin) * 100
  const asset = ((exit - pos.entry) / pos.entry) * 100 // movimento del prezzo: positivo se sale, anche in short
  const close = <button className="thin sk" disabled={!!busy} onClick={() => closePosition(pos)}>{busy === 'close' ? 'CHIUDO…' : 'CHIUDI'}</button>
  if (inPct) {
    const at = moveAt(pos, exit)
    const end = (k, name, v) => <button className={edit === k ? 'on' : ''} onClick={() => onEdit(k)}>
      <span>{name}</span>{v == null ? <b className={k === 'sl' ? 'r' : ''}>metti</b> : <><b className={moveAt(pos, v) >= 0 ? 'g' : 'r'}>{move(moveAt(pos, v))}</b><small>{fmt(v, m.pd)}</small></>}
    </button>
    return (
      <section className="position sk in-pct" aria-label="Posizione aperta">
        <i className="tape" />
        <Photo mood={!Number.isFinite(at) ? 'idle' : at >= 0 ? 'profit' : 'loss'} />
        <div className="info">
          <div className="pos-tag">{pos.side === 1 ? 'LONG' : 'SHORT'} {pos.lev}x, {pos.symbol}<small>entrata {fmt(pos.entry, m.pd)}</small></div>
          <div className={`pos-pnl ${at >= 0 ? 'g' : 'r'}`}>{move(at)}</div>
          <div className="ends">
            {end('sl', 'allo stop', sl)}{end('tp', 'al target', tp)}
            <div><span>liquidazione</span><b>{liqAway(pos.liq, px.mark)}</b>{pos.liq && <small>{fmt(pos.liq, m.pd)}</small>}</div>
          </div>
          {close}
        </div>
        <Stops pos={pos} />
      </section>
    )
  }
  return (
    <section className="position sk" aria-label="Posizione aperta">
      <i className="tape" />
      <Photo mood={!Number.isFinite(now) ? 'idle' : now >= 0 ? 'profit' : 'loss'} />
      <div className="info">
        <div className="pos-tag">{pos.side === 1 ? 'LONG' : 'SHORT'} {pos.lev}x, {pos.symbol}</div>
        <div className="pos-now"><div className={`pos-pnl ${now >= 0 ? 'g' : 'r'} ${money.length > 10 ? 'long-n' : ''}`}>{money}</div>
          <span>prezzo {pos.symbol}<b className={asset >= 0 ? 'g' : 'r'}>{pct(asset)}</b></span>
        </div>
        <div className="pcts">margine <b className={onMargin >= 0 ? 'g' : 'r'}>{pct(onMargin)}</b></div>
        <div className="ends">
          <button className={edit === 'sl' ? 'on' : ''} onClick={() => onEdit('sl')}>
            <span>allo stop</span>{sl == null ? <b className="r">metti</b> : <b className={pnlAt(pos, sl) >= 0 ? 'g' : 'r'}>{short(pnlAt(pos, sl))}</b>}
          </button>
          <button className={edit === 'tp' ? 'on' : ''} onClick={() => onEdit('tp')}>
            <span>al target</span>{tp == null ? <b>metti</b> : <b className={pnlAt(pos, tp) >= 0 ? 'g' : 'r'}>{short(pnlAt(pos, tp))}</b>}
          </button>
          <div><span>liquidazione</span><b>{pos.liq ? fmt(pos.liq, m.pd) : '—'}</b></div>
        </div>
        {close}
      </div>
      <Stops pos={pos} />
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
    <div className="editor sk">
      <LevelRow kind={kind} label={name} symbol={pos.symbol} side={pos.side} base={pos.entry} unit={unit} setUnit={setUnit} price={price} setPrice={setPrice} money={pnlAt(pos, price)} />
      {err && <p className="err">{err}</p>}
      <div className="row2">
        {pos[kind] != null && <button className="ghost sk" disabled={!!busy} onClick={async () => (await setLevels(pos, { [kind]: null })) && onDone()}>Togli</button>}
        <button className="solid sk" disabled={!!err || !!busy} onClick={async () => (await setLevels(pos, { [kind]: price })) && onDone()}>{busy === 'levels' ? 'Invio…' : 'Imposta'}</button>
      </div>
    </div>
  )
}

/* ---------- campi ---------- */
// Campo numerico: mentre scrivi mostra il tuo testo, altrimenti il valore attuale.
export function Num({ value, decimals, onChange, thousands, label, suffix, className = '' }) {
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
  const inPct = useStore(settings, (s) => s.pctMode)
  const at = moveAt({ side, entry: base }, price)
  return (
    <div className={`level ${on ? '' : 'off'} ${inPct ? 'in-pct' : ''}`}>
      {onToggle
        ? <button className="lv-name" role="switch" aria-checked={on} onClick={onToggle}><i className="sw" />{label}</button>
        : <span className="lv-name">{label}</span>}
      {on && <>
        <div className="seg sk">
          <button aria-pressed={unit === 'pct'} onClick={() => setUnit('pct')}>%</button>
          <button aria-pressed={unit === 'price'} onClick={() => setUnit('price')}>{inPct ? 'Prezzo' : '$'}</button>
        </div>
        {unit === 'pct'
          ? <Num key="pct" label={`${label} in percentuale`} value={p} decimals={3} suffix="%" onChange={(v) => setPrice(levelFromPct(symbol, kind, side, base, v), v)} />
          : <Num key="price" label={`${label} come prezzo`} value={price} decimals={m.pd} thousands onChange={(v) => setPrice(v)} />}
        {inPct ? <span className={`lv-out ${at >= 0 ? 'g' : 'r'}`}><b>{move(at)}</b><small>{fmt(price, m.pd)}</small></span>
        : <span className={`lv-out ${money >= 0 ? 'g' : 'r'}`}><b>{usd(money, Math.abs(money) >= 1000 ? 0 : 2)}</b><small>{unit === 'pct' ? fmt(price, m.pd) : pct(p, 2)}</small></span>}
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
  const inPct = useStore(settings, (s) => s.pctMode)
  const [more, setMore] = useState(false)
  // Alto quanto lo spazio che resta sotto i pulsanti: CONFERMA si vede sempre.
  const box = useRef(null)
  useLayoutEffect(() => {
    const fit = () => box.current?.style.setProperty('--y', `${box.current.parentElement.getBoundingClientRect().bottom}px`)
    fit()
    addEventListener('scroll', fit, { passive: true })
    return () => removeEventListener('scroll', fit)
  }, [])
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
    : balance != null && t.margin > balance ? inPct ? 'Margine oltre i soldi liberi' : `Hai ${fmt(balance)} $ liberi`
    : size < m.minQuote || qty < m.minBase ? inPct ? 'Margine troppo basso per Lighter' : `Posizione minima ${m.minQuote} $`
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
    <section ref={box} className={`ticket sk ${side === 1 ? 'is-long' : 'is-short'}`} aria-label={side === 1 ? 'Apri long' : 'Apri short'}>
      <i className="tape" />
      <h2><span className={side === 1 ? 'g' : 'r'}>{side === 1 ? 'LONG' : 'SHORT'}</span><button onClick={onDone} aria-label="Chiudi">✕</button></h2>
      <div className="line">
        <span>Leva</span><output className="lev">{t.lev}x</output>
        <input type="range" aria-label="Leva" min="1" max={m.maxLev} value={t.lev} style={{ '--p': `${((t.lev - 1) / (m.maxLev - 1)) * 100}%` }} onChange={(e) => ticket.set({ lev: Number(e.target.value) })} />
        <div className="pills">{LEVS.map((l) => <button key={l} aria-pressed={l === t.lev} onClick={() => ticket.set({ lev: l })}>{l}x</button>)}</div>
      </div>
      <div className="line">
        <span>Margine</span>
        <div className="pills recent">{chips.map((c) => <button key={c} aria-pressed={c === t.margin} onClick={() => setMargin(c)}>{fmt(c, 0)}</button>)}</div>
        <Num className="big" label="Margine in dollari" value={t.margin} decimals={2} thousands suffix="$" onChange={(v) => setMargin(v)} />
      </div>
      <LevelRow label="Stop loss" {...level('sl')} />
      <LevelRow label="Take profit" {...level('tp')} />
      <div className="line slim"><span>Liquidazione</span><b>{inPct ? <><small>{fmt(liq, m.pd)}</small> {liqAway(liq, px.mark)}</> : liq ? fmt(liq, m.pd) : '—'}</b></div>
      <button className="more" aria-expanded={more} onClick={() => setMore(!more)}>{inPct ? `Margine al ${balance > 0 ? fmt((t.margin / balance) * 100, 0) : '—'}% del saldo libero` : `Posizione ${fmt(size, 0)} $, liberi ${fmt(balance, 0)} $`}, {t.marginMode === 'cross' ? 'incrociato' : 'isolato'} <span>{more ? '▲' : '▼'}</span></button>
      {more && <div className="extra">
        <p>Entrata <b>{fmt(ref, m.pd)}</b></p><p>Quantità <b>{fmt(qty, m.sd)}</b></p>
        <div className="seg wide sk">
          <button aria-pressed={t.marginMode === 'isolated'} onClick={() => ticket.set({ marginMode: 'isolated' })}>Isolato</button>
          <button aria-pressed={t.marginMode === 'cross'} onClick={() => ticket.set({ marginMode: 'cross' })}>Incrociato</button>
        </div>
        <label className="slip">Slippage massimo<Num label="Slippage massimo" value={t.slip} decimals={2} suffix="%" onChange={(v) => v > 0 && v <= 2 && ticket.set({ slip: v })} /></label>
      </div>}
      <button className="confirm sk" disabled={!!err || !!busy} onClick={confirm}>
        <b>{busy === 'open' ? 'Invio…' : err || `CONFERMA ${side === 1 ? 'LONG' : 'SHORT'}`}</b>
        {!err && !busy && <small>{mode === 'real' ? 'Soldi veri' : 'Prova'} · {sl == null ? 'senza stop loss' : inPct ? `allo stop ${move(moveAt({ side, entry: ref }, sl))}, al massimo ${signed(at(sl))} $` : `rischi ${signed(at(sl))} $`}{tp != null && !inPct && ` · punti a ${signed(at(tp))} $`}</small>}
      </button>
    </section>
  )
}
