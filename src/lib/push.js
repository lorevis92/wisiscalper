import { alertsApi } from './cloud.js'
import { createStore, settings } from './store.js'

// Notifiche del telefono (Web Push), come in RSI ALGO SYSTEM ma con chiavi e dati propri.
// Il permesso si chiede solo dal pulsante nel menu.
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
export const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
// active = questo dispositivo riceve gli avvisi dal server
export const push = createStore({ active: false })

export function deviceId() {
  if (!settings.get().device) settings.set({ device: crypto.randomUUID() })
  return settings.get().device
}
function label() {
  const ua = navigator.userAgent
  const os = /iPhone/.test(ua) ? 'iPhone' : isIOS() ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : 'Dispositivo'
  return os + (matchMedia('(display-mode: standalone)').matches ? ', app' : '')
}
const current = async () => (await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription()) || null
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const bytes = (s) => Uint8Array.from(atob((s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

export async function enablePush(publicKey) {
  const p = await Notification.requestPermission()
  if (p !== 'granted') throw new Error(p === 'denied' ? 'Notifiche bloccate: riattivale dalle impostazioni del telefono o del browser' : 'Permesso non dato')
  await navigator.serviceWorker.register('/sw.js')
  const reg = await navigator.serviceWorker.ready
  let sub = await reg.pushManager.getSubscription()
  // Chiave del server cambiata: si rifà l'abbonamento.
  if (sub?.options?.applicationServerKey && b64(sub.options.applicationServerKey) !== publicKey) { await sub.unsubscribe(); sub = null }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(publicKey) })
  await alertsApi('subscribe', { id: deviceId(), subscription: sub.toJSON(), label: label() })
  push.set({ active: true })
}
export async function disablePush() {
  await alertsApi('unsubscribe', { id: deviceId() })
  await (await current())?.unsubscribe().catch(() => {})
  push.set({ active: false })
}
export async function startPush() {
  if (!('serviceWorker' in navigator)) return
  try {
    await navigator.serviceWorker.register('/sw.js')
    const sub = pushSupported() && settings.get().code && Notification.permission === 'granted' ? await current() : null
    if (!sub) return
    push.set({ active: true })
    await alertsApi('subscribe', { id: deviceId(), subscription: sub.toJSON(), label: label() })
  } catch (e) { if (e.status === 401 || e.status === 503) push.set({ active: false }) }
}
