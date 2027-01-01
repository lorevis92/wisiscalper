// Archivio degli avvisi: Upstash Redis via REST, senza librerie. Su Vercel le variabili arrivano collegando il database.
// Solo disegni, impostazioni degli avvisi e dispositivi: mai chiavi di Lighter né ordini.
const url = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL
const token = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN
export const hasStore = () => !!(url() && token())

export async function redis(...cmd) {
  const r = await fetch(url(), { method: 'POST', headers: { authorization: `Bearer ${token()}` }, body: JSON.stringify(cmd), signal: AbortSignal.timeout(6000) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || j.error) throw new Error(`Archivio: ${j.error || r.status}`)
  return j.result
}
const P = 'wisiscalper:'
export const KEY = { doc: `${P}doc`, subs: `${P}subs`, states: `${P}states`, leader: `${P}leader`, beat: `${P}beat`, here: (id) => `${P}here:${id}`, fired: (id, kind) => `${P}fired:${id}:${kind}` }
export const parse = (v, def = null) => { try { return v ? JSON.parse(v) : def } catch { return def } }
