import { mergeDocs } from './alertRules.js'
import { drawings } from './drawings.js'
import { createStore, settings } from './store.js'

// Copia online di disegni e impostazioni degli avvisi, protetta dal codice dell'app. Senza codice tutto resta sul dispositivo.
// state: 'off' (senza codice), 'ok', 'err'
export const cloud = createStore({ state: 'off', error: null })

export async function alertsApi(action, body = {}, { code = settings.get().code, keepalive } = {}) {
  let r
  try {
    r = await fetch('/api/alerts', { method: 'POST', keepalive, headers: { 'content-type': 'application/json', 'x-app-code': encodeURIComponent(code) }, body: JSON.stringify({ action, ...body }), signal: AbortSignal.timeout(12000) })
  } catch { throw new Error('Server non raggiungibile') }
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(j.error || `Errore ${r.status}`), { status: r.status })
  return j
}

const local = () => ({ ...drawings.get(), near: settings.get().alertNear, brk: settings.get().breakMin, nearAt: settings.get().nearAt })
let applying = false, timer = null, running = false, again = false, dirty = false
function apply(remote) {
  const now = mergeDocs(local(), remote)
  applying = true
  try {
    const { BTC, ETH, gone } = drawings.get()
    if (JSON.stringify([BTC, ETH, gone]) !== JSON.stringify([now.BTC, now.ETH, now.gone])) drawings.set({ BTC: now.BTC, ETH: now.ETH, gone: now.gone })
    if (now.near !== settings.get().alertNear || now.brk !== settings.get().breakMin) settings.set({ alertNear: now.near, breakMin: now.brk, nearAt: now.nearAt })
  } finally { applying = false }
}
export async function sync(opts) {
  clearTimeout(timer)
  if (!settings.get().code) return cloud.set({ state: 'off', error: null })
  if (running) { again = true; return }
  running = true; dirty = false
  try {
    apply((await alertsApi('sync', { doc: local() }, opts)).doc)
    cloud.set({ state: 'ok', error: null })
  } catch (e) {
    dirty = true
    cloud.set({ state: 'err', error: e.message })
    if (!e.status) timer = setTimeout(sync, 30000) // rete assente: si riprova da soli
  }
  running = false
  if (again) { again = false; sync() }
}
const soon = () => { dirty = true; clearTimeout(timer); timer = setTimeout(sync, 700) }

export function startCloud() {
  let { alertNear, breakMin, code } = settings.get()
  drawings.sub(() => { if (!applying) soon() })
  settings.sub(() => {
    const s = settings.get(), near = s.alertNear !== alertNear || s.breakMin !== breakMin
    if (!near && s.code === code) return
    alertNear = s.alertNear; breakMin = s.breakMin; code = s.code
    if (applying) return
    if (near) settings.set({ nearAt: Date.now() })
    soon()
  })
  // Un altro dispositivo può aver cambiato qualcosa; andando via si salva subito quello che manca.
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); else if (dirty) sync({ keepalive: true }) })
  sync()
}
