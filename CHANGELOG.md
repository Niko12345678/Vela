# Diario delle modifiche

Una voce per ogni modifica, aggiunta **prima** del commit, sotto
`## Non rilasciato`. In italiano, e dica il perché, non solo il cosa.
Categorie: `Aggiunto`, `Cambiato`, `Corretto`, `Rimosso`.

Quando questo file supera le 50 righe, sposta le voci più vecchie in
`docs/changelog/AAAA-MM.md` e lascia qui solo le recenti.

## Non rilasciato

### Cambiato
- **Il vento e la costa escono da `game.js`.** Il vento di fondo, la forma
  della giornata col meteo acceso e il vento in un punto (raffiche più
  ombra delle terre) stanno in `src/sim/vento.js`; profondità, verso del
  largo e dischi d'ombra in `src/sim/costa.js`. È il pezzo che il piano
  metteva dopo la fisica, e serve per lo stesso motivo: un fantasma o un
  replay devono poter chiedere il vento senza passare da `world` e dalle
  variabili del gioco. La meteo arriva già tradotta, `{ora, fasi, giorno}`
  oppure `null`, perché l'ora di bordo dipende da quando si è partiti e
  quella è roba del gioco; anche la cache per fotogramma resta in
  `game.js`, che è l'unico ad avere un fotogramma.
  Nessun numero si è mosso: l'impronta del vento (ombre di tre carte,
  profondità su una griglia, vento su 900 punti a cinque istanti col
  meteo spento e acceso, dieci minuti di navigazione) e quella della
  fisica sono identiche byte per byte prima e dopo.
- **`test/sim.test.js`, un collaudo in più.** Sulla carta vera col meteo
  acceso, gioco e modulo devono dare la stessa ombra, lo stesso vento di
  fondo e lo stesso vento in 300 punti, e almeno uno di quei punti deve
  stare davvero in ombra.

Le voci precedenti stanno in [`docs/changelog/2026-12.md`](docs/changelog/2026-12.md).
