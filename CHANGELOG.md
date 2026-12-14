# Diario delle modifiche

Una voce per ogni modifica, aggiunta **prima** del commit, sotto
`## Non rilasciato`. In italiano, e dica il perché, non solo il cosa.
Categorie: `Aggiunto`, `Cambiato`, `Corretto`, `Rimosso`.

Quando questo file supera le 50 righe, sposta le voci più vecchie in
`docs/changelog/AAAA-MM.md` e lascia qui solo le recenti.

## Non rilasciato

### Cambiato
- **La fisica della barca esce da `game.js`.** Il corpo di `physics()` —
  vele, scafo, timone, corrente, incaglio, limite della carta — sta ora in
  `src/sim/fisica.js` come `passo(k, b, ing, dt)`, e nel gioco resta un
  involucro che gli passa il vento e la corrente già campionati, il fondo,
  gli avvisi, e poi tiene per sé scia e giro di boe. Era il pezzo grosso
  del piano in `docs/refactoring.md`, e quello che serve a un fantasma o a
  un replay veri: una seconda barca che naviga con le stesse regole senza
  toccare `boat`, `game` o `world`. Si può già chiamare da solo, senza
  harness né carta.
  Nessun numero si è mosso: un'impronta di 7,1 MB (quattro barche, sei
  scenari ciascuna, dall'incaglio allo spinnaker, dalla panne al fuori
  carta) è identica byte per byte prima e dopo, e la golden test resta
  verde senza toccare un valore atteso. Unica modifica di forma: dentro il
  limite della carta una variabile locale `k` diventa `kr`, perché ora `k`
  è la barca.
- **`test/sim.test.js`, un collaudo in più.** Fa navigare gozzo e sloop un
  minuto al traverso con `passo` da solo e col gioco, e pretende la stessa
  barca bit per bit: l'involucro non deve aggiungere né togliere niente.

Le voci precedenti stanno in [`docs/changelog/2026-12.md`](docs/changelog/2026-12.md).
