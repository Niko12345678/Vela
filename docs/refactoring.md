# Stato e prossimi passi

Il gioco è quasi tutto in `src/legacy/game.js`. In ordine di convenienza:

## 1. `src/sim/` — fatto

Fatto il primo pezzo: le funzioni che in `game.js` erano già pure stanno
in `src/sim/` — utilità angolari in `matematica.js`, `aeroC`, `sailAero`,
`bestTrim`, `trimState`, `sailAback` in `vele.js`, `polarSolve` in
`polare.js`. La barca è il primo argomento `k`, non più il `K` globale.

Il nodo degli `import` si è sciolto senza toccare il modo in cui la
harness esegue `game.js`: `src/sim/` è fatto di moduli veri, l'host li
mette su `globalThis.VELA_SIM` (nel browser `src/legacy/ponte-sim.js`,
nei test la harness, che li importa) e `game.js` ci avvolge sopra
involucri con i nomi di sempre, legati a `K`. Così le sonde dei test e
tutti i chiamanti dentro il gioco non hanno dovuto cambiare. Verificato
con un'impronta di ~110 kB di numeri (polari, finestre, regimi, per tutte
e quattro le barche): identica byte per byte prima e dopo.
`test/sim.test.js` tiene `src/sim/` puro e allineato al gioco.

**La fisica è uscita.** Il corpo di `physics()` sta in
`src/sim/fisica.js` come `passo(k, b, ing, dt)`: `k` la barca, `b` lo
stato (l'oggetto `boat`, aggiornato sul posto), `ing` tutto quello che sta
fuori dalla barca — vento e corrente già campionati dove si trova, fondo e
verso del mare come funzioni, raggio della carta, `auto`, `assist`, e due
funzioni per gli avvisi. In `game.js` è rimasto un involucro che riempie
`ing` e poi fa le due cose che sono del gioco: la scia e il percorso fra
le boe. Verificato con un'impronta di 7,1 MB (quattro barche, sei scenari
ciascuna: rotta, spinnaker, terzaroli, incaglio, panne con fiocco a collo,
troppa tela, fuori carta, giro di boe), identica byte per byte prima e
dopo; `test/sim.test.js` fa girare `passo` da solo accanto al gioco e
pretende la stessa barca.

Gli avvisi sono funzioni del chiamante e non valori restituiti perché si
intrecciano col passo: uno dato a metà zittisce quelli dopo. Se un giorno
`passo` dovrà girare per un fantasma o un replay senza parlare, basta
passargli `avvisa: () => {}`.

**Il vento è uscito anche lui.** In `src/sim/vento.js` stanno il vento
di fondo (`ventoDiFondo`, con la meteo che arriva già tradotta in
`{ora, fasi, giorno}` oppure `null`), la forma della giornata (`brezza`,
le costanti `METEO_*`) e il vento in un punto (`ventoLocale`: raffiche e
ombra). In `src/sim/costa.js` la costa: `landDepth`, `seaward` e la
costruzione dei dischi d'ombra (`buildShade`). In `game.js` `ventoAl` e
`windAt` sono involucri che passano vento impostato, meteo, raffiche e
ombre della carta; la cache per fotogramma (`ventoBase`) resta lì, perché
è stato del gioco. Impronta del vento — ombre di tre carte, profondità e
verso del largo su una griglia, vento su 900 punti a cinque istanti col
meteo spento e acceso, dieci minuti di navigazione — identica byte per
byte, e anche quella della fisica.

**Bordi e consiglio di rotta sono usciti.** In `src/sim/bordi.js` il
polare memorizzato di una barca (`polareMemo(k, id, memorie)`: `memo1`,
`v`, `twa`, `prua`, `scia`, `vmgMax`, `andature`), `bordoSullaTerra` e
`bordiPer`; in `src/sim/consiglio.js` tutta la catena del consiglio,
dalla griglia al Dijkstra al bordeggio, con un `amb` come primo argomento
(polare, isole, vento medio, corrente, cronometro). In `game.js` restano
involucri con i nomi di sempre e `consigliaRotta`, che spegne le raffiche
e orienta l'ombra prima di chiamare il modulo. Impronta del consiglio —
tre barche, andature, velocità utile, 150 piani di bordi, otto
traversate col meteo spento e acceso, la rotta applicata — identica byte
per byte, e quelle di vento e fisica pure.

Una cosa scoperta strada facendo, **lasciata com'era di proposito**: la
memoria del polare non è trasparente. Tiene il risultato del primo vento
caduto in un mezzo m/s, non del mezzo m/s tondo, quindi i numeri del
consiglio dipendono un poco da chi ha chiesto prima e da quando la
memoria si è svuotata. Separare le memorie per barca spostava
`tDiretta` di mezzo secondo su una traversata: per questo il gioco le
passa condivise. Renderla trasparente è un cambio di comportamento, da
fare in un commit suo.

Con questo `src/sim/` contiene tutto quello che decide come va la barca e
dove conviene andare. Quello che resta in `game.js` è stato del gioco
(`boat`, `game`, `world`, carriera, giornale), interfaccia e disegno.

## 2. Passo fisso, PRNG seminato, registro dei comandi, fantasma — fatti

**Il seme.** `hashStr`, `mulberry32` e `flusso(seme, canale)` stanno in
`src/sim/caso.js`; raffiche e tratteggi pescano da due flussi del seme
della carta, separati perché i tratteggi — grafica, quanti ne chiede la
finestra — non possano cambiare il vento. La nascita di una raffica è in
`src/sim/raffiche.js`. L'unico `Math.random` rimasto è `semeCasuale()`,
che pesca la parola quando il campo è vuoto.

**Il passo fisso.** `frame(now)` versa il tempo vero in un accumulatore e
ne fa uscire passi logici da 1/120 s simulato (`passoLogico`); il tempo
vero decide quanti passi, mai cosa fa un passo. A 1×, 2×, 6× e 16×, e con
fotogrammi irregolari, la barca è nello stesso punto allo stesso passo
bit per bit (`test/passo.test.js`); prima il 16× andava a 5,9016 nodi
contro 5,8934 dell'1× sulla stessa prova.

**Le raffiche rinascono attorno alla barca.** Prima rinascevano oltre
`viewRadius()+2200` dalla telecamera, cioè secondo zoom e finestra; ora
oltre una distanza fissa dalla barca, `RAFFICHE_RAGGIO` = 2600 m, con
deriva e rinascita in `src/sim/raffiche.js` (`derivaRaffiche`).
`test/raffiche.test.js` naviga dieci minuti a zoom 9 e a zoom 1,1 e
pretende la stessa barca e le stesse raffiche.

**Il registro dei comandi.** Una partenza più quello che ha fatto il
timoniere rifà la navigazione cifra per cifra (sezione «registro dei
comandi» di `game.js`, parte pura in `src/sim/registro.js`). Non registra i
gesti ma i controlli che i gesti cambiano — barra, scotte, pilota, vento,
barca, manovra… — guardando cosa è cambiato fra la fine di un passo e
l'inizio del successivo, più i tasti tenuti che il passo legge mentre gira.
Comincia a ogni partenza con una fotografia di tutto quello che la
simulazione legge, generatori del caso compresi. `registroCorrente()` lo
dà in JSON, `rigioca(reg)` lo rifà; `test/registro.test.js` registra una
partita che passa da tutte le strade di comando e la rigioca identica a un
altro ritmo, con la tastiera vera che prova a interferire.

**Il fantasma.** Il record di una traversata si porta dietro il registro
dei comandi da quando la barca ha preso l'abbrivio fino all'arrivo
(`LOG.best[…].reg`), e sfidandolo una seconda barca lo rigioca accanto a
quella vera con lo stesso `simPasso`, scambiando lo stato che il passo
legge (sezione «il fantasma» di `game.js`). Non è la simulazione a due
barche pulita — `physics()` scrive ancora su `boat`, e lo scambio è il
ponte — ma ha i suoi due collaudi in `test/fantasma.test.js`: la barca
vera identica con e senza fantasma, il fantasma identico al record.
Restano senza registro, e col fantasma-linea di prima, i record vecchi,
quelli di una traversata ripresa da una sessione salvata e quelli arrivati
da un codice leggero, che i registri li butta via come le tracce.

**Quello che manca:** guardare un registro per conto suo (rivedere una
traversata, non solo sfidarla), e togliere lo scambio quando il passo di
una barca prenderà la barca come argomento, come fa già `SIM.passo`.

## 3. HUD in DOM

Gli strumenti disegnati con `fillText` a coordinate calcolate a mano sono
la parte più sgradevole da modificare. Sul canvas resta solo la grafica.

## 4. Barca come dati — fatto

`K` non è più un letterale: la flotta sta in `src/data/barche.json`,
`setBarca(id)` scambia lo scafo e il menù ha il selettore. Quattro barche
(gozzo, sloop 11 m, dodici da regata, cutter 15 m).

Tre costanti che erano scritte a mano dentro `physics()` sono diventate
parametri della barca, tutte a comportamento identico per lo sloop: la
rigidezza `STIFF` (il `9000` che compariva sia in `physics` sia in
`polarSpeed`), il `PESCAGGIO` (la soglia di incaglio, prima `-2` fissa) e
il numero di mani di terzaroli, che ora è `K.REEF.length` invece di `3`.

Resta da fare: il pescaggio distingue le barche solo all'incaglio, ma la
carta non lo mostra da nessuna parte — chi governa il cutter scopre di non
poter entrare in una cala solo toccando il fondo. Servirebbe un accenno di
batimetrica sulla carta nautica.

## Fragilità nota: la partenza è al pelo

Da quando la carta viene dal JSON, il punto di partenza ha **170 unità**
di acqua libera attorno contro le 921 del vecchio letterale, perché
`build.py` garantisce solo il `min_clearance: 170` dello YAML. La golden
test pretende `< -150`: il margine è sceso da 6× a 1,13×, quindi una
rigenerazione delle carte che sposti di poco la partenza può far diventare
rosso quel test. Se succede, la correzione è alzare il franco richiesto
alla partenza in `build.py`, **non** allargare la tolleranza del test.
