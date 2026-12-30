# WisiScalper: regole del progetto

- App personale di Lorenzo per scalping su BTC ed ETH su Lighter. Testi in italiano, numeri all'italiana. Telefono prima di tutto (390 px).
- Colori: bg #FFFFFF, surface #F8F8F8, border #E8E8E8, text #111111, secondario #666666, rosso #E8352A, verde #00996A. Font: Syne per testi e pulsanti, DM Mono per tutti i numeri. Raggi 3-6 px. Il tema scuro è in `src/styles.css`.
- Percorso da tenere velocissimo: LONG o SHORT, margine, CONFERMA. Ogni campo resta com'era l'ultima volta.
- La chiave Lighter vive solo nelle variabili di Vercel: mai nel codice, nel browser o nei log.
- Un ordine non va mai rimandato in automatico se la risposta è incerta: potrebbe essere già partito.
- SL e TP su Lighter scattano sul mark price, sono in sola riduzione e con quantità 0 (tutta la posizione).
- Prova e Reale usano la stessa interfaccia: ogni modifica deve funzionare in entrambe.
- Una posizione per coin. Account Standard: 60 richieste al minuto, quindi i dati in tempo reale passano dal WebSocket.
