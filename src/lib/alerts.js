import { COINS, scan, track, withAlert, wording } from './alertRules.js'
import { alertsApi, startCloud } from './cloud.js'
import { drawings } from './drawings.js'
import { minuteCandles } from './feed.js'
import { deviceId, push, startPush } from './push.js'
import { createStore, live, settings } from './store.js'

// Avvisi ad app aperta: immediati, con suono e vibrazione. Ad app chiusa ci pensa il server (`server/watch.js`).
// Non toccano mai gli ordini.
export const alarms = createStore({ list: [] })
// Grafico da aprire quando si tocca una notifica.
export const opening = createStore({ tf: null })

let states = {}, seen = {}
const shown = () => document.visibilityState === 'visible'

function check(symbol) {
  const px = live.get().px[symbol]?.last
  if (!(px > 0)) return
  const now = Date.now() / 1000, minute = Math.floor(now / 60) * 60, old = seen[symbol], bar = minuteCandles(symbol).at(-1)
  // Le candele arrivano solo per la coin aperta: per l'altra basta il prezzo.
  const b = bar?.time === minute ? { ...bar, high: Math.max(bar.high, px), low: Math.min(bar.low, px), close: px } : { time: minute, high: px, low: px, close: px }
  if (old && old.px === px && old.time === b.time && old.high >= b.high && old.low <= b.low) return
  const r = track(old, [b], now)
  seen[symbol] = r.seen
  const lines = withAlert(drawings.get()[symbol])
  for (const step of r.steps) for (const f of scan(lines, states, step, settings.get().alertNear).fires) tell(f.kind, f.d.id, wording(symbol, f))
}

let audio = null
// I browser lasciano suonare solo dopo un tocco: ogni tocco tiene pronto l'audio, se c'è almeno un avviso acceso.
const anyAlert = () => COINS.some((s) => withAlert(drawings.get()[s]).length)
function unlock(force) {
  if (force !== true && !anyAlert()) return
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)()
    if (audio.state !== 'running') audio.resume().catch(() => {})
  } catch { /* audio non disponibile */ }
}
function ring(kind) {
  if (!audio) return
  const play = () => (kind === 'touch' ? [[880, 0], [1175, 0.16], [1568, 0.32], [1568, 0.56]] : [[784, 0], [988, 0.18]]).forEach(([f, t]) => {
    const o = audio.createOscillator(), g = audio.createGain(), at = audio.currentTime + 0.02 + t
    o.type = 'triangle'; o.frequency.value = f
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(kind === 'touch' ? 0.5 : 0.3, at + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.3)
    o.connect(g).connect(audio.destination); o.start(at); o.stop(at + 0.32)
  })
  if (audio.state === 'running') play()
  else { const asked = Date.now(); audio.resume().then(() => { if (Date.now() - asked < 3000) play() }).catch(() => {}) }
}
function tell(kind, id, { title, body }) {
  const key = `${id}:${Date.now()}`
  alarms.set((s) => ({ list: [...s.list.filter((a) => a.id !== id).slice(-1), { key, id, kind, title, body }] }))
  setTimeout(() => alarms.set((s) => ({ list: s.list.filter((a) => a.key !== key) })), kind === 'touch' ? 10000 : 7000)
  ring(kind)
  try { navigator.vibrate?.(kind === 'touch' ? [200, 90, 200, 90, 350] : [140, 90, 140]) } catch { /* senza vibrazione */ }
}
export function tryRing() { unlock(true); tell('touch', 'prova', { title: 'Avviso di prova', body: 'Così ti avviso ad app aperta' }) }

/* ---------- niente doppioni con il server ---------- */
// Mentre l'app è sullo schermo e riceve i prezzi lo dice al server, che su questo dispositivo allora non manda nulla.
const here = (action, opts) => { if (push.get().active && settings.get().code) alertsApi(action, { id: deviceId() }, opts).catch(() => {}) }
const beat = () => { if (shown() && live.get().conn === 'open' && anyAlert()) here('here') }

function openFrom(url) {
  const q = new URL(url, location.origin).searchParams, s = q.get('s')
  if (!COINS.includes(s)) return
  settings.set({ symbol: s })
  opening.set({ tf: q.get('tf') })
}
export function startAlerts() {
  if (location.search) { openFrom(location.href); history.replaceState(null, '', location.pathname) }
  navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.wisi === 'open') openFrom(e.data.url) })
  for (const e of ['pointerup', 'touchend', 'keydown']) addEventListener(e, unlock, { passive: true, capture: true })
  // In secondo piano, se le notifiche sono attive avvisa il server; al ritorno si riparte dal prezzo di adesso.
  live.sub(() => { if (shown() || !push.get().active) COINS.forEach(check) })
  document.addEventListener('visibilitychange', () => {
    if (!shown()) return here('away', { keepalive: true })
    if (push.get().active) { states = {}; seen = {} }
    beat()
  })
  let conn = null, active = false
  const now = () => { const c = live.get().conn, a = push.get().active; if (c !== conn || a !== active) { conn = c; active = a; beat() } }
  live.sub(now); push.sub(now)
  setInterval(beat, 25000)
  startCloud()
  startPush()
}
