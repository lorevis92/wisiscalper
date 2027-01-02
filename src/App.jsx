import { useEffect, useLayoutEffect, useState } from 'react'
import { startFeed, watch } from './lib/feed.js'
import { alarms, startAlerts } from './lib/alerts.js'
import { startPaper, syncPaper } from './lib/paper.js'
import { connectReal, disconnectReal } from './lib/real.js'
import { account, settings, toast, toasts, useStore } from './lib/store.js'
import Header, { Compact, Markets } from './ui/Header.jsx'
import Trade from './ui/Trade.jsx'
import Charts from './ui/Charts.jsx'
import Menu from './ui/Menu.jsx'

let booted = false

export default function App() {
  const theme = useStore(settings, (s) => s.theme)
  const symbol = useStore(settings, (s) => s.symbol)
  const mode = useStore(settings, (s) => s.mode)
  const colorLow = useStore(settings, (s) => s.colorLow)
  const colorHigh = useStore(settings, (s) => s.colorHigh)
  const [menu, setMenu] = useState(false)
  const inTrade = useStore(account, (a) => Object.keys(a.positions).length > 0)

  useEffect(() => {
    if (!booted) { booted = true; startFeed(settings.get().symbol); startPaper(); startAlerts() } else watch(symbol)
  }, [symbol])

  useEffect(() => {
    account.set({ positions: {}, balance: null, equity: null, calm: null })
    if (mode === 'paper') { disconnectReal(); syncPaper(); return }
    connectReal().catch((e) => {
      settings.set({ mode: 'paper' })
      toast(`Reale non disponibile: ${e.message}`, 'loss', 9000)
    })
  }, [mode])

  // Prima dei grafici, che leggono i colori dal tema.
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    document.querySelector('meta[name=theme-color]').content = theme === 'dark' ? '#111111' : '#FFFFFF'
  }, [theme])

  // Colori scelti nel menu, per lista dei timeframe e bordi luminosi. Senza scelta valgono quelli del tema.
  useLayoutEffect(() => {
    const { style } = document.documentElement
    for (const [name, v] of [['--low', colorLow], ['--high', colorHigh]]) {
      // on-low e on-high: scritta leggibile sopra il colore pieno.
      const light = v && [1, 3, 5].reduce((a, i, n) => a + parseInt(v.slice(i, i + 2), 16) * [0.3, 0.59, 0.11][n], 0) > 150
      const on = name.replace('--', '--on-')
      v ? style.setProperty(name, v) : style.removeProperty(name)
      light ? style.setProperty(on, '#111111') : style.removeProperty(on)
    }
  }, [colorLow, colorHigh])

  return (
    <>
      <Header onMenu={() => setMenu(true)} />
      {inTrade && <Compact onMenu={() => setMenu(true)} />}
      <div className={inTrade ? 'top with-bar' : 'top'}>
        <Markets />
        <Trade key={`${symbol}:${mode}`} symbol={symbol} />
      </div>
      <main><Charts symbol={symbol} theme={theme} /></main>
      {menu && <Menu onClose={() => setMenu(false)} />}
      <Toasts />
    </>
  )
}

function Toasts() {
  const list = useStore(toasts, (s) => s.list)
  const rings = useStore(alarms, (s) => s.list)
  return <div className="toasts" role="status">{rings.map((a) => <div key={a.key} className={`alarm ${a.kind}`}><b>{a.title}</b><span>{a.body}</span></div>)}{list.map((t) => <div key={t.id} className={`toast sk ${t.kind}`}>{t.text}</div>)}</div>
}
