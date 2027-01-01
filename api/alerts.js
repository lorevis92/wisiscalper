import { createHash, timingSafeEqual } from 'node:crypto'
import { mergeDocs } from '../src/lib/alertRules.js'
import { cleanSub, hasPush, publicKey, readSubs, saveSubs, sendTo } from '../server/push.js'
import { hasStore, KEY, parse, redis } from '../server/store.js'

const hash = (s) => createHash('sha256').update(String(s)).digest()
const plain = (s) => { try { return decodeURIComponent(s) } catch { return s } }

// Disegni, impostazioni degli avvisi e dispositivi, protetti dal codice dell'app. Nessuna azione sugli ordini.
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'POST') return res.status(405).json({ error: 'Metodo non ammesso' })
  const code = process.env.APP_CODE || ''
  if (code.length < 8) return res.status(503).json({ error: 'Su Vercel manca APP_CODE (almeno 8 caratteri)' })
  if (!timingSafeEqual(hash(plain(req.headers['x-app-code'] || '')), hash(code))) {
    await new Promise((r) => setTimeout(r, 1200))
    return res.status(401).json({ error: 'Codice errato' })
  }
  const { action, id, ...body } = req.body || {}
  const missing = [!hasStore() && 'il database Upstash', !hasPush() && 'le chiavi VAPID', (process.env.CRON_SECRET || '').length < 16 && 'CRON_SECRET'].filter(Boolean)
  try {
    if (action === 'status') {
      const [subs, beat] = hasStore() ? await redis('MGET', KEY.subs, KEY.beat) : []
      return res.status(200).json({ missing, publicKey: publicKey(), devices: parse(subs, []).map((s) => ({ id: s.id, label: s.label })), watching: !!beat })
    }
    if (!hasStore()) return res.status(503).json({ error: 'Su Vercel manca il database Upstash' })
    if (action === 'sync') {
      const old = await redis('GET', KEY.doc), doc = mergeDocs(parse(old), body.doc), text = JSON.stringify(doc)
      if (text !== old) await redis('SET', KEY.doc, text)
      return res.status(200).json({ doc })
    }
    if (!/^[\w-]{8,64}$/.test(id || '')) return res.status(400).json({ error: 'Dispositivo non valido' })
    if (action === 'here') { await redis('SET', KEY.here(id), '1', 'EX', 50); return res.status(200).json({ ok: true }) }
    if (action === 'away') { await redis('DEL', KEY.here(id)); return res.status(200).json({ ok: true }) }
    const subs = await readSubs()
    if (action === 'subscribe') {
      if (!hasPush()) return res.status(503).json({ error: 'Su Vercel mancano le chiavi VAPID' })
      const sub = cleanSub(body.subscription)
      if (!sub) return res.status(400).json({ error: 'Abbonamento non valido' })
      const next = { id, ...sub, label: String(body.label || '').replace(/[^\w ,-]/g, '').slice(0, 40) || 'Dispositivo' }
      if (!subs.some((s) => JSON.stringify(s) === JSON.stringify(next))) await saveSubs([...subs.filter((s) => s.id !== id && s.endpoint !== sub.endpoint), next])
      return res.status(200).json({ ok: true })
    }
    if (action === 'unsubscribe') { await saveSubs(subs.filter((s) => s.id !== id)); return res.status(200).json({ ok: true }) }
    if (action === 'test') {
      const mine = subs.filter((s) => s.id === id)
      if (!mine.length) return res.status(400).json({ error: 'Attiva prima le notifiche su questo dispositivo' })
      if (!(await sendTo(mine, { title: 'WisiScalper, prova', body: 'Le notifiche funzionano su questo dispositivo.', url: '/', tag: 'wisi-prova' }))) return res.status(502).json({ error: 'Notifica non consegnata: disattiva e riattiva le notifiche' })
      return res.status(200).json({ ok: true })
    }
    return res.status(400).json({ error: 'Azione sconosciuta' })
  } catch (e) {
    console.error('alerts', action, e?.name, e?.message)
    return res.status(502).json({ error: 'Archivio non raggiungibile' })
  }
}
