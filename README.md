# WisiScalper

Scalping su BTC ed ETH con Lighter: grafici con Stoch RSI su più timeframe, ordini LONG/SHORT in due tocchi, SL e TP trascinabili sul grafico.

- **Prova**: soldi finti (5.000 $), prezzi e book veri. Funziona subito, senza chiavi. SL e TP scattano solo mentre l'app è aperta; alla riapertura si recupera dalle candele da 1 minuto. Il funding non è calcolato.
- **Reale**: ordini veri su Lighter. SL e TP stanno su Lighter, quindi valgono anche a telefono spento.

React + Vite, funzioni su Vercel, nessun database: le preferenze restano nel browser.

## Immagini
`public/art/`: logo in testata, foto di Whiskey (`mood-*.jpg`) e `tex-sky.jpg`, il cielo dell'Urlo, sfondo della testata su tutti gli schermi e in entrambi i temi (`tex-swirl.jpg` non è usata).

## Variabili su Vercel (servono solo per Reale)
| Nome | Cosa mettere |
|---|---|
| `APP_CODE` | un codice scelto da te, almeno 8 caratteri: senza, nessuno può mandare ordini |
| `LIGHTER_ACCOUNT_INDEX` | il numero del tuo conto Lighter |
| `LIGHTER_API_KEY_INDEX` | il numero della chiave API (da 4 a 254: 0–3 sono di Lighter) |
| `LIGHTER_API_PRIVATE_KEY` | la chiave privata API (non quella del wallet) |
| `MAX_POSITION_USD` | facoltativa: tetto margine × leva, di base 20000 |

Dopo averle aggiunte serve un **Redeploy**.

## Com'è fatta
- `server/lighter.js` prepara, firma e invia gli ordini. `server/signer/` è il firmatario ufficiale di Lighter (pacchetto `lighter-ts` 1.1.3 di elliottech, Apache 2.0), controllato con la sua impronta a ogni avvio.
- `src/lib/feed.js` riceve prezzi, book e candele in WebSocket: non consumano le 60 richieste al minuto.
- `src/lib/orderBlocks.js` è l'OBD (Order Block Detector): stesse regole di RSI ALGO SYSTEM sulle candele e i volumi di Lighter. Le candele più vecchie si chiedono solo se mancano zone.
- `src/lib/paper.js` è la Prova, `src/lib/real.js` il Reale. L'interfaccia è identica.
- Le funzioni girano a Tokyo (`hnd1` in `vercel.json`), dove sta Lighter: meno attesa tra firma e invio.
