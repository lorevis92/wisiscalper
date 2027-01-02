import { useState } from 'react'
import { setLevels } from '../lib/broker.js'
import { behind, levelError, moveAt, pnlAt, stopAt } from '../lib/calc.js'
import { move as movePct, usd } from '../lib/num.js'
import { account, live, settings, toast, useStore } from '../lib/store.js'

const KINDS = [['even', 'PAREGGIO'], ['plus', 'PAREGGIO+'], ['tight', 'STRETTO'], ['wide', 'LARGO']]
const fromEntry = (kind) => kind === 'even' || kind === 'plus'

// Trailing a mano: un tocco sposta lo stop, senza conferma. Sotto ogni pulsante c'è quanto si incassa se scatta lì.
export default function Stops({ pos }) {
  const px = useStore(live, (l) => l.px[pos.symbol]) || {}
  const conn = useStore(live, (l) => l.conn)
  const busy = useStore(account, (a) => a.busy)
  const { stopEven, stopPlus, stopTight, stopWide, pctMode } = useStore(settings, (s) => s)
  const [sent, setSent] = useState(null)
  const dist = { even: stopEven, plus: stopPlus, tight: stopTight, wide: stopWide }

  const move = async (kind) => {
    // Al tocco si rileggono posizione e prezzo: quelli sullo schermo possono avere qualche decimo di secondo.
    const p = account.get().positions[pos.symbol], now = live.get().px[pos.symbol] || {}
    if (!p || account.get().busy) return
    const price = stopAt(p, kind, now, dist[kind])
    const err = price == null ? 'Aspetto i prezzi da Lighter…' : levelError('sl', p.side, price, now, p.liq)
    if (fromEntry(kind) && price != null && !((behind(p.side, now) - price) * p.side > 0))
      return toast(`Il prezzo non è ancora abbastanza avanti per ${kind === 'plus' ? 'PAREGGIO+' : 'PAREGGIO'}: lo stop resta dov'è`, 'loss')
    if (err) return toast(err, 'loss')
    if (price === p.sl) return
    setSent(kind)
    await setLevels(p, { sl: price })
    setSent(null)
  }
  return (
    <div className="stops" role="group" aria-label="Sposta lo stop">
      {KINDS.map(([kind, name]) => {
        const price = stopAt(pos, kind, px, dist[kind])
        const early = !!levelError('sl', pos.side, price, px, pos.liq)
        // PAREGGIO e PAREGGIO+ si possono toccare anche presto: avvisano e non toccano lo stop.
        const off = !!busy || conn !== 'open' || !(behind(pos.side, px) > 0) || price == null || (early && !fromEntry(kind))
        const money = price == null ? NaN : (pctMode ? moveAt : pnlAt)(pos, price)
        return (
          <button key={kind} className={early ? 'early' : ''} disabled={off} onClick={() => move(kind)}>
            <span className="sk">{sent === kind ? 'SPOSTO…' : name}</span>
            <small className={money >= 0 ? 'g' : 'r'}>{pctMode ? movePct(money) : usd(money, Math.abs(money) >= 1000 ? 0 : 2)}</small>
          </button>
        )
      })}
    </div>
  )
}
