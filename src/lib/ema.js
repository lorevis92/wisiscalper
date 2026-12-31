import { TFS } from './config.js'
import { loadOlder, longCandles } from './feed.js'

// EMA 200, stesse regole di RSI ALGO SYSTEM: alla prima lettura si prendono le ultime 600 candele chiuse, la partenza è la media
// semplice delle prime 200, poi si va avanti con la formula. La partenza resta quella finché l'app è aperta.
export const EMA = { length: 200, history: 600, trendTf: '4h' }
const A = 2 / (EMA.length + 1)
const starts = {}, cache = {} // chiave `${symbol}:${tf}`

// list: candele del timeframe, l'ultima è in corso. Restituisce { key, at: Map(tempo -> valore), last: valore all'ultima chiusa },
// null se lo storico non è ancora arrivato (lo chiede). Si ricalcola solo quando chiude una candela.
export function emaLine(symbol, tfId, list) {
  const c = list.at(-2)
  if (!c) return null
  const id = `${symbol}:${tfId}`, key = `${c.time}:${c.close}`
  if (cache[id]?.key === key) return cache[id]
  const long = longCandles(symbol, tfId), closed = long.list.slice(0, -1)
  let i = closed.findIndex((x) => x.time === starts[id])
  if (i < 0) {
    if (closed.length < EMA.history && !long.start) { loadOlder(symbol, TFS.find((t) => t.id === tfId).base); return null }
    if (closed.length <= EMA.length) return null
    i = Math.max(0, closed.length - EMA.history)
    starts[id] = closed[i].time
  }
  const first = i + EMA.length - 1
  if (first >= closed.length) return null
  let v = 0
  for (let j = i; j <= first; j++) v += closed[j].close / EMA.length
  const at = new Map([[closed[first].time, v]])
  for (let j = first + 1; j < closed.length; j++) { v += A * (closed[j].close - v); at.set(closed[j].time, v) }
  return (cache[id] = { key, at, last: v })
}
// Valore con la candela in corso.
export const emaNow = (e, close) => e.last + A * (close - e.last)
// 1 = ultima chiusura sopra la EMA 200, -1 = sotto, null = storico non ancora disponibile.
export function trendOf(symbol, list) {
  const e = emaLine(symbol, EMA.trendTf, list)
  return e && Math.sign(list.at(-2).close - e.last)
}
