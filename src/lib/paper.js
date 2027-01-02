// Prova: soldi finti, prezzi veri. Gli ordini si eseguono sul book reale di Lighter dopo 300 ms, come sull'account gratuito.
import { MARKETS, PAPER_DELAY_MS, PAPER_START } from './config.js'
import { liquidation, moveAt, pnlAt, qtyFor } from './calc.js'
import { minuteCandles, onCandles, sweep } from './feed.js'
import { account, liquidated, live, persisted, settings, toast } from './store.js'
import { fmt, move, usd } from './num.js'

export const paper = persisted('wisiscalper_paper', { balance: PAPER_START, positions: {}, history: [] })
const wait = () => new Promise((r) => setTimeout(r, PAPER_DELAY_MS))
const px = (s) => live.get().px[s] || {}
const fillPrice = (s, isBuy, qty) => sweep(s, isBuy, qty) ?? (isBuy ? px(s).ask : px(s).bid)

export function syncPaper() {
  if (settings.get().mode !== 'paper') return
  const { balance, positions } = paper.get()
  account.set({ positions, equity: balance, calm: balance, balance: balance - Object.values(positions).reduce((a, p) => a + p.margin, 0) })
}
function settle(symbol, price, how, at = Date.now()) {
  const { [symbol]: p, ...rest } = paper.get().positions
  if (!p) return
  // In isolato non si può perdere più del margine.
  const pnl = p.mode === 'isolated' ? Math.max(pnlAt(p, price), -p.margin) : pnlAt(p, price)
  paper.set((s) => ({
    balance: Math.max(0, s.balance + pnl),
    positions: rest,
    history: [{ symbol, side: p.side, lev: p.lev, margin: p.margin, qty: p.qty, entry: p.entry, exit: price, pnl, how, openedAt: p.openedAt, at, before: s.balance }, ...s.history].slice(0, 500),
  }))
  syncPaper()
  const why = { 'A mano': 'Chiusa', Liquidazione: 'Liquidata' }[how] || how
  if (how === 'Liquidazione') liquidated.set({ [`paper:${symbol}`]: { at: Date.now(), pnl, move: moveAt(p, price) } })
  toast(`${why} · ${symbol} ${settings.get().pctMode ? move(moveAt(p, price)) : usd(pnl)}`, pnl >= 0 ? 'win' : 'loss', 6000)
}

export const paperBroker = {
  async open({ symbol, side, margin, lev, mode, sl, tp }) {
    if (margin > account.get().balance) throw new Error(`In Prova hai ${fmt(account.get().balance)} $ liberi`)
    await wait()
    if (paper.get().positions[symbol]) throw new Error('C\'è già una posizione aperta')
    const qty = qtyFor(symbol, margin * lev, side === 1 ? px(symbol).ask : px(symbol).bid)
    if (qty < MARKETS[symbol].minBase || margin * lev < MARKETS[symbol].minQuote) throw new Error('Posizione troppo piccola')
    const entry = fillPrice(symbol, side === 1, qty)
    if (!(entry > 0)) throw new Error('Prezzo non disponibile, riprova')
    const liq = liquidation(symbol, { side, qty, entry, backing: mode === 'cross' ? paper.get().balance : margin })
    paper.set((s) => ({ positions: { ...s.positions, [symbol]: { symbol, side, qty, entry, lev, margin, mode, liq, sl, tp, openedAt: Date.now(), checked: Date.now() } } }))
    syncPaper()
    return { entry }
  },
  async close(p) {
    await wait()
    settle(p.symbol, fillPrice(p.symbol, p.side === -1, p.qty), 'A mano')
  },
  async levels(p, ch) {
    paper.set((s) => (s.positions[p.symbol] ? { positions: { ...s.positions, [p.symbol]: { ...s.positions[p.symbol], ...ch } } } : {}))
    syncPaper()
  },
}

// Come su Lighter: SL, TP e liquidazione scattano sul mark price, poi si esce a mercato.
function check() {
  for (const p of Object.values(paper.get().positions)) {
    const { mark } = px(p.symbol)
    if (!mark) continue
    const hit = (lvl, dir) => lvl != null && (mark - lvl) * p.side * dir >= 0
    if (hit(p.liq, -1)) settle(p.symbol, p.liq, 'Liquidazione')
    else if (hit(p.sl, -1)) settle(p.symbol, fillPrice(p.symbol, p.side === -1, p.qty), 'Stop loss')
    else if (hit(p.tp, 1)) settle(p.symbol, fillPrice(p.symbol, p.side === -1, p.qty), 'Take profit')
  }
}
// Se l'app era chiusa, si guarda nelle candele da 1 minuto se nel frattempo un livello è stato toccato (nel dubbio vince lo stop).
function catchUp(symbol) {
  const p = paper.get().positions[symbol]
  if (!p) return
  for (const c of minuteCandles(symbol)) {
    if (c.time * 1000 <= p.checked) continue
    const bad = p.side === 1 ? c.low : c.high, good = p.side === 1 ? c.high : c.low
    if (p.sl != null && (bad - p.sl) * p.side <= 0) return settle(symbol, p.sl, 'Stop loss', c.time * 1000)
    if (p.liq != null && (bad - p.liq) * p.side <= 0) return settle(symbol, p.liq, 'Liquidazione', c.time * 1000)
    if (p.tp != null && (good - p.tp) * p.side >= 0) return settle(symbol, p.tp, 'Take profit', c.time * 1000)
  }
  paper.set((s) => ({ positions: { ...s.positions, [symbol]: { ...s.positions[symbol], checked: Date.now() } } }))
}
export function startPaper() {
  live.sub(check)
  onCandles((symbol, base, reset) => { if (base === '1m' && reset) catchUp(symbol) })
  setInterval(() => { // segna fino a quando l'app ha controllato dal vivo
    if (live.get().conn !== 'open') return
    const pos = paper.get().positions
    if (Object.keys(pos).length) paper.set({ positions: Object.fromEntries(Object.entries(pos).map(([k, p]) => [k, { ...p, checked: Date.now() }])) })
  }, 15000)
  syncPaper()
}
export function resetPaper() {
  paper.set({ balance: PAPER_START, positions: {}, history: [] })
  liquidated.set({ 'paper:BTC': null, 'paper:ETH': null })
  syncPaper()
}
