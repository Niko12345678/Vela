# Stato e prossimi passi

Il gioco è quasi tutto in `src/legacy/game.js`. In ordine di convenienza:

## 1. `src/sim/` — cominciato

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

Prossimi pezzi, in ordine:

- **`physics()`**, il pezzo difficile: legge `world`, `game.t`, `windAt`
  e scrive su `boat`. La strada che segue questo schema è una
  `passo(stato, ingressi, dt, k)` in `src/sim/` che riceve il vento già
  campionato e la profondità del fondo come funzioni, e un involucro in
  `game.js` che gliele passa.
- **Il vento** (`windAt`, raffiche, ombra): prima va il passo 2 qui
  sotto, perché le raffiche usano ancora `Math.random`.
- **Bordi e consiglio di rotta**, che sono conti sul polare: `andature`,
  `polarMemo1` e il Dijkstra possono seguire `polarSolve` quando
  smetteranno di leggere `world` direttamente.

## 2. Passo fisso e PRNG seminato

Accumulatore a 60 Hz logici. `game.js` ha già `mulberry32` e `hashStr` —
pure, da spostare in `src/sim/` con questo passo — ma
il mondo procedurale usa ancora `Math.random()` in `newGust` e
`spawnStreak`. Un replay diventa seme + log degli input, e il fantasma una
rigiocata vera invece di un'interpolazione di posizioni.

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
