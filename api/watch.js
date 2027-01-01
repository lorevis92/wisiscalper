import { createHash, timingSafeEqual } from 'node:crypto'
import { hasPush } from '../server/push.js'
import { hasStore, KEY, redis } from '../server/store.js'
import { watch } from '../server/watch.js'

const hash = (s) => createHash('sha256').update(String(s)).digest()

// Chiamata dal cron di Vercel ogni minuto: Vercel aggiunge da solo `Authorization: Bearer <CRON_SECRET>`.
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  const secret = process.env.CRON_SECRET || ''
  if (secret.length < 16 || !timingSafeEqual(hash(req.headers.authorization || ''), hash(`Bearer ${secret}`))) return res.status(403).json({ error: 'Non autorizzato' })
  if (!hasStore() || !hasPush()) return res.status(200).json({ configured: false })
  try {
    await redis('SET', KEY.beat, String(Date.now()), 'EX', 300)
    return res.status(200).json(await watch())
  } catch (e) {
    console.error('watch', e?.name, e?.message)
    return res.status(502).json({ error: 'Controllo non riuscito' })
  }
}
