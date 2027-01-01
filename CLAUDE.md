# WisiScalper: regole del progetto

- App personale di Lorenzo per scalping su BTC ed ETH su Lighter. Testi in italiano, numeri all'italiana. Telefono prima di tutto (390 px).
- Stile WiSiVERSE (`src/styles.css`, chiaro e scuro): carta #FFFFFF, inchiostro #111111, rosso #E8352A, verde #00996A, oro #F4BA24. Permanent Marker per titoli e guadagno attuale, Barlow Condensed per testi e pulsanti, DM Mono per gli altri numeri. Gerarchia dei tratti: bordo a mano pieno solo su titolo, LONG/SHORT e posizione aperta; il resto (`sk`) ha un bordo appena accennato e la profondità viene da pieni trasparenti e ombre morbide (`--edge`, `--fill`, `--card`, `--lift`). Sui grafici i dati sono linee sottili; entrata, SL e TP restano le più evidenti. Nastro (`tape`), polaroid. Immagini in `public/art`.
- Il saldo in testata è oro in Prova e rosso in Reale: devono restare ben diversi.
- Le linee di posizione sui grafici non hanno scritte né numeri: i valori stanno nel riquadro in alto. Solo mentre si trascina SL o TP il valore compare accanto al dito.
- Storico del Reale: `history` in `server/lighter.js` legge da Lighter, `src/lib/history.js` ricostruisce le operazioni. Un dato che manca è "—", mai stimato.
- PAREGGIO, PAREGGIO+, STRETTO e LARGO (`src/ui/Stops.jsx`, conti in `stopAt`) spostano lo stop con un tocco, senza conferma.
- Stoch RSI dei timeframe: un solo calcolo al secondo in `src/lib/glow.js`, letto da lista, striscia (`src/ui/Timeframes.jsx`) e bordi luminosi (`src/ui/Glow.jsx`). I bordi animano solo l'opacità, per non pesare su prezzi e trascinamento.
- Indicatori identici a RSI ALGO SYSTEM (`cryptonian-rsi`, in sola lettura), sui prezzi di Lighter: Stoch RSI e incrocio K/D in `src/lib/indicators.js`, EMA 200 e trend 4h in `src/lib/ema.js`. Stoch RSI a candela chiusa di partenza, o in tempo reale dal menu (`rsiMode`); il trend 4h è sempre a candela chiusa.
- Segnali di RSI ALGO SYSTEM (`src/lib/signals.js` le regole, `src/ui/Signals.jsx` la grafica): confluenza parziale e zona di attenzione Long/Short, zona di attenzione su 1h, 4h e 1d, allineamento 0-100, bordi che si accendono all'ingresso in zona. Solo indicazioni, mai ordini; pesi e soglie non si cambiano da soli. L'1w si costruisce dall'1d (settimana da lunedì): Lighter non ce l'ha.
- Pallini di entrata sui grafici (verde long, rosso short): `src/lib/entries.js`. In Reale orario e prezzo vengono dalle esecuzioni di Lighter (`history` con `only: 'fills'`).
- OBD e POSITION (pulsanti sul grafico) e LIQUIDITY (On/Off nel menu, sezione "Liquidità", mai un pulsante sul grafico) valgono per tutti i timeframe. Regole e disegno di LIQUIDITY in `src/lib/liquidity.js`.
- Percorso da tenere velocissimo: LONG o SHORT, margine, CONFERMA. Ogni campo resta com'era l'ultima volta.
- La chiave Lighter vive solo nelle variabili di Vercel: mai nel codice, nel browser o nei log.
- Un ordine non va mai rimandato in automatico se la risposta è incerta: potrebbe essere già partito.
- Le operazioni si inviano una alla volta con `sendTx`, mai con `sendTxBatch`: Lighter non accetta in batch tutti i tipi.
- SL e TP su Lighter scattano sul mark price, sono in sola riduzione e con quantità 0 (tutta la posizione).
- Prova e Reale usano la stessa interfaccia: ogni modifica deve funzionare in entrambe.
- Una posizione per coin. Account Standard: 60 richieste al minuto, quindi i dati in tempo reale passano dal WebSocket.
