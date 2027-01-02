import { createHash, timingSafeEqual } from 'node:crypto'
import { authToken, close, config, equity, history, initSigner, isConfigured, levels, open, TradeError, txStatus } from '../server/lighter.js'

const hash = (s) => createHash('sha256').update(String(s)).digest()

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') return res.status(405).json({ error: 'Metodo non ammesso' })
  const code = process.env.APP_CODE || ''
  if (code.length < 8) return res.status(503).json({ error: 'Su Vercel manca APP_CODE (almeno 8 caratteri)' })
  if (!timingSafeEqual(hash(req.headers['x-app-code'] || ''), hash(code))) {
    await new Promise((r) => setTimeout(r, 1200))
    return res.status(401).json({ error: 'Codice errato' })
  }
  if (!isConfigured()) return res.status(503).json({ error: 'Su Vercel mancano i dati di Lighter' })

  const { action, ...body } = req.body || {}
  const t0 = Date.now()
  try {
    let out
    if (action === 'status') out = { account: config().account, token: await authToken(), maxUsd: config().maxUsd }
    else if (action === 'warm') { await initSigner(); out = {} }
    else if (action === 'open') out = await open(body)
    else if (action === 'close') out = await close(body)
    else if (action === 'levels') out = await levels(body)
    else if (action === 'history') out = await history(body)
    else if (action === 'equity') out = await equity()
    else if (action === 'tx') out = await txStatus(body.hash)
    else return res.status(400).json({ error: 'Azione sconosciuta' })
    return res.status(200).json({ ok: true, ms: Date.now() - t0, ...out })
  } catch (e) {
    const known = e instanceof TradeError
    if (!known) console.error('trade', action, e?.name, e?.message)
    // "unsure": la richiesta può essere arrivata a Lighter anche se qui non c'è risposta.
    const unsure = !known || !!e.unsure
    return res.status(unsure ? 502 : 400).json({ error: known ? e.message : 'Lighter non risponde', unsure })
  }
}
