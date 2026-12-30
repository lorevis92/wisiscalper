import { WS_URL } from './config.js'

// Una sola connessione con Lighter: gli aggiornamenti arrivano da soli e non consumano richieste.
export class LighterWS {
  subs = new Map() // canale -> auth
  handlers = new Set()
  onStatus = () => {}
  tries = 0
  lastMsg = 0

  start() {
    if (this.started) return
    this.started = true
    this.connect()
    setInterval(() => {
      if (this.ws?.readyState === 1) this.ws.send('{"type":"ping"}')
      if (this.ws?.readyState === 1 && Date.now() - this.lastMsg > 45000) this.ws.close()
    }, 20000)
    // Il telefono congela le connessioni in background: al ritorno si riparte subito.
    const wake = () => {
      if (document.visibilityState !== 'visible') return
      if (this.ws?.readyState !== 1 || Date.now() - this.lastMsg > 8000) this.connect()
    }
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
  }
  connect() {
    clearTimeout(this.timer)
    if (this.ws) { this.ws.onclose = this.ws.onmessage = this.ws.onopen = null; try { this.ws.close() } catch { /* già chiusa */ } }
    this.onStatus('connecting')
    const ws = (this.ws = new WebSocket(WS_URL))
    ws.onopen = () => {
      this.tries = 0
      this.lastMsg = Date.now()
      for (const [ch, auth] of this.subs) this.raw(ch, auth)
      this.onStatus('open')
    }
    ws.onmessage = (e) => {
      this.lastMsg = Date.now()
      let m
      try { m = JSON.parse(e.data) } catch { return }
      if (m.type === 'ping') return ws.send('{"type":"pong"}')
      if (m.channel) this.handlers.forEach((h) => h(m))
    }
    ws.onclose = () => {
      this.onStatus('off')
      this.timer = setTimeout(() => this.connect(), Math.min(500 * 2 ** this.tries++, 10000))
    }
  }
  raw(channel, auth) { this.ws.send(JSON.stringify({ type: 'subscribe', channel, ...(auth && { auth }) })) }
  subscribe(channel, auth) {
    this.subs.set(channel, auth)
    if (this.ws?.readyState === 1) this.raw(channel, auth)
  }
  unsubscribe(channel) {
    if (this.subs.delete(channel) && this.ws?.readyState === 1) this.ws.send(JSON.stringify({ type: 'unsubscribe', channel }))
  }
  resubscribe(channel) {
    const auth = this.subs.get(channel)
    this.unsubscribe(channel)
    this.subscribe(channel, auth)
  }
}
export const ws = new LighterWS()
