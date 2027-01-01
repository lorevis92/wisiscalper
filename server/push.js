import webpush from 'web-push'
import { KEY, parse, redis } from './store.js'

// Web Push come in RSI ALGO SYSTEM, con chiavi proprie, solo nelle variabili di Vercel:
// VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY e, facoltativa, VAPID_SUBJECT (mailto: o https:).
const env = (n) => (process.env[n] || '').trim()
export const hasPush = () => !!(env('VAPID_PUBLIC_KEY') && env('VAPID_PRIVATE_KEY'))
export const publicKey = () => env('VAPID_PUBLIC_KEY')
const subject = () => env('VAPID_SUBJECT') || `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || 'wisiscalper.vercel.app'}`

export function cleanSub(s) {
  const endpoint = String(s?.endpoint || ''), p256dh = String(s?.keys?.p256dh || ''), auth = String(s?.keys?.auth || '')
  if (!/^https:\/\//.test(endpoint) || endpoint.length > 1000 || !p256dh || p256dh.length > 200 || !auth || auth.length > 100) return null
  return { endpoint, keys: { p256dh, auth } }
}
export const readSubs = async () => parse(await redis('GET', KEY.subs), [])
export const saveSubs = (list) => redis('SET', KEY.subs, JSON.stringify(list.slice(-10)))

// Manda a tutti i dispositivi dati. Quelli scaduti (404, 410) si tolgono. Restituisce quanti l'hanno ricevuta.
export async function sendTo(subs, payload) {
  const gone = []
  const done = await Promise.all(subs.map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify(payload), {
        TTL: 600, urgency: 'high', timeout: 8000, vapidDetails: { subject: subject(), publicKey: publicKey(), privateKey: env('VAPID_PRIVATE_KEY') },
      })
      return true
    } catch (e) {
      console.error('push', e.statusCode || e.code || e.name, new URL(s.endpoint).host)
      if (e.statusCode === 404 || e.statusCode === 410) gone.push(s.endpoint)
      return false
    }
  }))
  if (gone.length) await saveSubs((await readSubs()).filter((s) => !gone.includes(s.endpoint))).catch(() => {})
  return done.filter(Boolean).length
}
