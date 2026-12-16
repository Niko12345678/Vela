# `game.js` — il gioco ancora in un pezzo solo

~5200 righe, sezioni separate da righe `══════`, nell'ordine: utilità →
costanti `K` → mondo (`mkIsland`, `landDepth`, `buildShade`, `genWorld`) →
stato (`boat`, `game`, vento) → fisica (`trimWindows`, `physics`,
`autopilot`, più gli involucri di `src/sim/`) → tratteggi del vento →
input → comandi a dito → disegno → strumenti → interfaccia → rotta
pianificata → pianificazione dei bordi → consiglio di rotta → carta
nautica → giornale di bordo → carriera → salvataggio portatile → ripresa
della sessione → interfaccia della carriera → tutorial → registro dei
comandi → fantasma → ciclo.

Nove cose da sapere prima di toccarlo:

- **Il tempo avanza a passi fissi.** `frame(now)`, in fondo al file,
  ritaglia il `dt` vero in `[0, 0.05]` (il commento sul negativo è la
  cicatrice di un bug vero), lo moltiplica per `timeScale` e lo versa in
  un accumulatore; da lì escono passi logici tutti uguali da
  `PASSO_LOGICO` = 1/120 s simulato, e ognuno è una chiamata a
  `passoLogico(dt)`. Tutto quello che decide come va la barca — comandi,
  manovra, autotimoniere, raffiche, fisica, traversata, punti di rotta —
  sta **lì dentro**; nel fotogramma resta solo quello che si guarda
  (tratteggi, tutorial, avvisi, disegno). Qualcosa di nuovo che cambia lo
  stato del gioco va in `passoLogico`, o il replay smette di tornare; e
  lì dentro non si leggono telecamera, zoom o finestra, che sono disegno
  (è per questo che le raffiche rinascono attorno alla barca).
  Gli smorzamenti della fisica (`src/sim/fisica.js`) restano espressi **per unità di
  tempo**, mai per passo: è l'errore che ha bloccato la barca sugli
  scogli, e il passo potrebbe cambiare ancora.
- **Il registro dei comandi** (sezione sua, prima del ciclo) scrive a ogni
  passo i **controlli** cambiati dal timoniere fra un passo e l'altro, più
  i tasti tenuti. Un comando nuovo che cambia qualcosa che il passo legge
  va aggiunto a `controlli()` e `applicaControlli()`; un tasto nuovo da
  tenere premuto va in coda a `TASTI_REGISTRATI` (`src/sim/registro.js`)
  e letto da `tasti`, non da `keys`. Altrimenti il rigioco diverge, e
  `test/registro.test.js` lo deve vedere: aggiungigli la strada nuova.
- **Il fantasma è una seconda barca** che rigioca il registro di un
  record accanto a quella vera, con lo stesso `simPasso`: prima del suo
  passo `statoPrendi`/`statoMetti` scambiano tutto quello che il passo
  legge (barca, cronometro, vento, raffiche col loro generatore, meteo,
  manovra, tasti), e dopo lo rimettono. Una variabile nuova che
  `simPasso` legge va in quelle due funzioni, o il vento di una barca
  entra nelle vele dell'altra; `test/fantasma.test.js` pretende che la
  barca vera navighi identica con e senza fantasma, e che il fantasma
  rifaccia il record fino all'ultima cifra.
- **La barra non resta più dove la lasci**, di serie: con la «barra che
  tiene la rotta» (`barraAiuto`, `barraAiutoPasso` dentro `simPasso`),
  mollata da un terzo di secondo torna al fermabarra (`rudderTrim`, nel codice ancora «cavallino») e lo sposta
  fin dove la prua smette di girare. Un collaudo che governa a passi col
  pilota spento e vuole la barra ferma dove l'ha messa deve dire
  `barraAiuto = false`. La golden test non se ne accorge: chiama
  `physics` e `autopilot`, non `simPasso`.
- **Il ciclo si ferma da solo** quando c'è un pannello aperto (aiuto,
  carta, giornale, conferma) o `game.paused`.
- **`windAt(x,y)`** è chiamata centinaia di migliaia di volte per
  fotogramma fra fisica e tratteggi, e un test ne misura il costo (< 900 ms
  per 200 k campioni). Non metterci dentro allocazioni.
- **`polarSolve` costa ~0,8 ms a chiamata** — risolve un equilibrio con
  cinquanta iterazioni — e la pianificazione dei bordi ne chiede una
  settantina per trovare gli angoli di massima VMG. Va sempre attraverso
  `polarMemo1` / `andature`, che tengono i risultati per barca e vento
  arrotondato: chiamarla dritta dentro il disegno vuol dire un fotogramma
  da mezzo secondo.
- **Niente `Math.random`.** Raffiche e tratteggi pescano da due flussi
  del seme della carta (`rngRaffiche`, `rngTratti`), ripiantati da
  `newWorld`; meteo e incarichi fanno lo stesso con `flusso` o
  `mulberry32`. Qualcosa di nuovo che ha bisogno del caso si prende **un
  canale suo** — pescare da un flusso altrui sposta tutto quello che viene
  dopo. L'unica eccezione è `semeCasuale()`.
- **Il salvataggio è a strati** (`store`): archivio degli artefatti se
  esiste, altrimenti `localStorage`, altrimenti memoria di sessione.
  Nessuno dei tre è garantito: non dare per scontato che `LOG` o `CARRIERA`
  sopravvivano. Nessuno dei tre attraversa i dispositivi, ed è il motivo
  per cui esiste il codice di salvataggio portatile (`codificaStato` /
  `decodificaStato`): tutto quello che aggiungi allo stato persistente deve
  essere serializzabile in JSON e passare da `carrieraSana()` in entrata,
  perché quel testo lo può aver scritto chiunque. Le chiavi sono tre —
  `vela:log`, `vela:carriera`, `vela:sessione` — e la terza è la fotografia
  della partita in corso (carta, barca, posizione, traversata, rotta): la
  scrive `salvaSessione()` ogni tre secondi e alla chiusura della pagina,
  la rilegge `riprendiSessione()`, e nel codice portatile **non entra**,
  perché una posizione in mare non vuol dire niente su un'altra carta.

**Niente `import` qui dentro.** La harness esegue questo file dentro una
`new Function`, dove una dichiarazione `import` è un errore di sintassi:
tutti i file di test diventerebbero rossi in un colpo. Quello che serve da
fuori lo passa l'host su `globalThis`: la carta (`VELA_CARTE`), la flotta
(`VELA_BARCHE`) e la simulazione pura (`VELA_SIM`, da `src/sim/`). Nel
browser le mettono `src/data/carte.js`, `src/data/barche.js` e
`ponte-sim.js` qui accanto; nei test la harness.

**Cosa sta già in `src/sim/`.** Utilità angolari (`norm`, `dv`, `angOf`,
`clamp`, `lerp`, `D2R`…), `aeroC`, `sailAero`, `bestTrim`, `trimState`,
`sailAback`, `polarSolve`, la fisica della barca (`passo`, il corpo
di `physics()`), il vento (`ventoDiFondo`, `ventoLocale`, `brezza`),
la costa e l'ombra (`landDepth`, `seaward`, `buildShade`), il polare
memorizzato e i bordi (`polareMemo`, `bordiPer`), il consiglio di rotta
(`consigliaRotta` e la sua catena), il caso con seme (`hashStr`, `mulberry32`,
`flusso`), nascita, deriva e rinascita delle raffiche (`nuovaRaffica`,
`derivaRaffiche`), e la parte pura del registro dei comandi
(`mascheraTasti`, `tastiDaMaschera`, `differenze`). Qui ne restano gli
involucri, che passano la barca corrente `K`, il flusso giusto o le
variabili del gioco (raffiche, ombre, meteo): chi le
chiama non cambia. Una correzione al modello va fatta **là**, non qui; e
qualunque funzione nuova che non tocca `boat`, `game`, `world`, DOM,
orologio o caso ha il suo posto in `src/sim/`, non in questo file.
