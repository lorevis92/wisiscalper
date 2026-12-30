// Riserva: usata solo se il browser non riesce a leggere le candele direttamente da Lighter.
const RES = new Set(['1m', '5m', '15m', '1h', '4h', '1d'])

export default async function handler(req, res) {
  const { market_id, resolution, end_timestamp } = req.query
  if (!['0', '1'].includes(market_id) || !RES.has(resolution) || !/^\d{13}$/.test(end_timestamp || ''))
    return res.status(400).json({ error: 'Parametri non validi' })
  const base = process.env.LIGHTER_URL || 'https://mainnet.zklighter.elliot.ai'
  try {
    const r = await fetch(`${base}/api/v1/candles?market_id=${market_id}&resolution=${resolution}&start_timestamp=0&end_timestamp=${end_timestamp}&count_back=500`, { signal: AbortSignal.timeout(9000) })
    res.setHeader('Cache-Control', 's-maxage=5')
    return res.status(r.status).json(await r.json())
  } catch {
    return res.status(502).json({ error: 'Lighter non risponde' })
  }
}
