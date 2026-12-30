import { account, settings, toast } from './store.js'
import { paperBroker } from './paper.js'
import { realBroker } from './real.js'

const broker = () => (settings.get().mode === 'real' ? realBroker : paperBroker)
export const warmUp = () => broker().warm?.()

// Un'operazione alla volta: un doppio tocco non può mandare due ordini.
async function run(name, fn) {
  if (account.get().busy) return false
  account.set({ busy: name })
  try { return (await fn()) || true } catch (e) {
    toast(e.unsure ? `${e.message}. L'ordine potrebbe essere partito: controlla la posizione prima di riprovare.` : e.message, 'loss', 9000)
    return false
  } finally { account.set({ busy: null }) }
}
export const openPosition = (o) => run('open', () => broker().open(o))
export const closePosition = (p) => run('close', () => broker().close(p))
export const setLevels = (p, ch) => run('levels', () => broker().levels(p, ch))
