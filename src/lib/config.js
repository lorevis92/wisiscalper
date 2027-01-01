// Mercati e timeframe. pd/sd = decimali di prezzo e quantità su Lighter; mm = margine di mantenimento.
export const MARKETS = {
  BTC: { id: 1, pd: 1, sd: 5, minBase: 0.00007, minQuote: 10, maxLev: 50, mm: 0.012 },
  ETH: { id: 0, pd: 2, sd: 4, minBase: 0.002, minQuote: 10, maxLev: 50, mm: 0.012 },
}
export const SYMBOLS = Object.keys(MARKETS)
export const symbolOf = (id) => SYMBOLS.find((s) => MARKETS[s].id === Number(id))

// base = candele native di Lighter da cui si costruisce il timeframe (3m, 45m e 1w non esistono su Lighter).
// shift = quando iniziano le candele rispetto al 1970: la settimana parte di lunedì.
export const TFS = [
  { id: '1m', sec: 60, base: '1m' },
  { id: '3m', sec: 180, base: '1m' },
  { id: '5m', sec: 300, base: '5m' },
  { id: '15m', sec: 900, base: '15m' },
  { id: '45m', sec: 2700, base: '15m' },
  { id: '1h', sec: 3600, base: '1h' },
  { id: '4h', sec: 14400, base: '4h' },
  { id: '1d', sec: 86400, base: '1d' },
  { id: '1w', sec: 604800, base: '1d', shift: 345600 },
]
export const BASES = [...new Set(TFS.map((t) => t.base))]
export const BASE_SEC = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400 }

export const STOCH = { rsi: 14, stoch: 14, k: 3, d: 3, high: 80, low: 20 }

export const REST_URL = import.meta.env.VITE_LIGHTER_REST || 'https://mainnet.zklighter.elliot.ai'
export const WS_URL = import.meta.env.VITE_LIGHTER_WS || 'wss://mainnet.zklighter.elliot.ai/stream'
export const PAPER_START = 5000
export const PAPER_DELAY_MS = 300 // ritardo degli ordini a mercato sull'account gratuito di Lighter
