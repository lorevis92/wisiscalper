import { useSyncExternalStore } from 'react'

export function createStore(initial) {
  let state = initial
  const subs = new Set()
  return {
    get: () => state,
    set(patch) {
      state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) }
      subs.forEach((f) => f())
    },
    sub: (f) => (subs.add(f), () => subs.delete(f)),
  }
}
export const useStore = (store, sel) => useSyncExternalStore(store.sub, () => sel(store.get()))

const load = (key, def) => {
  try { return { ...def, ...JSON.parse(localStorage.getItem(key) || '{}') } } catch { return def }
}
export function persisted(key, def) {
  const s = createStore(load(key, def))
  s.sub(() => { try { localStorage.setItem(key, JSON.stringify(s.get())) } catch { /* memoria del browser non disponibile */ } })
  return s
}

// Preferenze: tutto resta com'era l'ultima volta.
export const settings = persisted('wisiscalper_settings', {
  theme: 'light',
  mode: 'paper', // 'paper' = Prova, 'real' = Reale
  pctMode: false, // Modalità %: con una posizione aperta si vede la % dell'asset al posto dei $
  symbol: 'BTC',
  tfs: ['1m', '3m', '5m', '15m'],
  tfView: 'list', // timeframe sopra i grafici: 'list' = lista, 'strip' = striscia
  rsiMode: 'closed', // Stoch RSI: 'closed' = a candela chiusa, 'live' = anche la candela in corso
  glow: 'stoch', // bordi luminosi: 'stoch', 'pos' o 'off'
  glowPower: 'medium', // 'soft', 'medium', 'strong'
  colorLow: null, // ipervenduto e guadagno; null = verde del tema
  colorHigh: null, // ipercomprato e perdita; null = rosso del tema
  showPos: false, // linee della posizione, su tutti i grafici
  showObd: false, // zone OBD, su tutti i grafici
  showDots: true, // pallini di entrata, su tutti i grafici
  showDraw: true, // disegni, su tutti i grafici: nascosti restano salvati e i loro avvisi attivi
  showLiq: false, // LIQUIDITY: massimi e minimi non ancora presi, su tutti i grafici
  stopEven: 0, // PAREGGIO: % oltre l'entrata, in guadagno
  stopPlus: 0.05, // PAREGGIO+: % oltre l'entrata, in guadagno
  stopTight: 0.05, // distanza % di STRETTO dal prezzo
  stopWide: 0.15, // distanza % di LARGO dal prezzo
  alertNear: 0.05, // avviso di avvicinamento: distanza % da un livello o da una linea di tendenza
  breakMin: 5, // avviso di breakout: minuti della candela che deve chiudere oltre la linea (1, 5, 15)
  drawColor: 'ink', // ultimo colore scelto per i disegni
  nearAt: 0, // quando sono state cambiate le due qui sopra, per la copia online
  device: null, // nome casuale di questo dispositivo, per le notifiche
  code: '',
})
// Prima OBD e POSITION erano per timeframe: se uno era acceso, ora è acceso ovunque.
{
  const { posOn, obdOn } = settings.get()
  const any = (o) => Object.values(o).some(Boolean)
  if (posOn || obdOn) settings.set({ showPos: any(posOn || {}), showObd: any(obdOn || {}), posOn: undefined, obdOn: undefined })
}
export const ticket = persisted('wisiscalper_ticket', {
  margin: 1000,
  recent: [500, 1000, 2000],
  lev: 10,
  sl: { on: true, unit: 'pct', pct: 0.2 },
  tp: { on: true, unit: 'pct', pct: 0.4 },
  marginMode: 'isolated',
  slip: 0.1,
})
// Dati che cambiano di continuo.
export const live = createStore({ px: {}, conn: 'off' }) // px[symbol] = {last, mark, bid, ask, change}
export const account = createStore({ positions: {}, balance: null, equity: null, calm: null, busy: null }) // calm = patrimonio senza il guadagno in corso, fermo finché non chiudi
// Entrate in Reale ricavate dalle esecuzioni di Lighter, per i pallini sui grafici.
export const entries = createStore({ list: [] })
// Livello che si sta trascinando sul grafico: in alto si vede subito quanto vale.
export const dragging = createStore({ symbol: null, kind: null, price: null })
// Ultima liquidazione non ancora vista, per modalità e coin.
export const liquidated = persisted('wisiscalper_liquidated', {})
export const liqKey = (symbol) => `${settings.get().mode}:${symbol}`
export const toasts = createStore({ list: [] })

let tid = 0
export function toast(text, kind = 'info', ms = 4500) {
  const id = ++tid
  toasts.set((s) => ({ list: [...s.list.slice(-2), { id, text, kind }] }))
  setTimeout(() => toasts.set((s) => ({ list: s.list.filter((t) => t.id !== id) })), ms)
}
