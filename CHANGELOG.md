# Diario delle modifiche

Una voce per ogni modifica, aggiunta **prima** del commit, sotto
`## Non rilasciato`. In italiano, e dica il perché, non solo il cosa.
Categorie: `Aggiunto`, `Cambiato`, `Corretto`, `Rimosso`.

Quando questo file supera le 50 righe, sposta le voci più vecchie in
`docs/changelog/AAAA-MM.md` e lascia qui solo le recenti.

## Non rilasciato

### Cambiato
- **Bordi e consiglio di rotta escono da `game.js`.** Il polare
  memorizzato, le andature di massima VMG e il piano dei bordi stanno in
  `src/sim/bordi.js`; la griglia, il Dijkstra e il bordeggio del
  consiglio in `src/sim/consiglio.js`, con un ambiente (`amb`: polare,
  isole, vento, corrente, cronometro) come primo argomento al posto di
  `world`, `barcaId` e `windAt` globali. Era l'ultimo pezzo di conti del
  piano: ora tutto quello che decide come va la barca e dove conviene
  andare sta in `src/sim/`, e si può chiedere per uno scafo che non è
  quello in acqua.
  Nessun numero si è mosso: l'impronta del consiglio (tre barche, 150
  piani di bordi, otto traversate col meteo spento e acceso) è identica
  byte per byte, e così quelle di vento e fisica. Per tenerla identica le
  memorie del polare restano condivise fra le barche: non sono
  trasparenti — tengono il primo vento caduto in un mezzo m/s — e
  separarle spostava di mezzo secondo il tempo di una traversata. È
  scritto in `src/sim/bordi.js`; correggerlo è un cambio di gioco, non di
  struttura.
- **`test/sim.test.js`, un collaudo in più.** Le andature del gioco e del
  modulo coincidono, e il consiglio chiamato da solo gira attorno a
  un'isola restando in acqua.

Le voci precedenti stanno in [`docs/changelog/2026-12.md`](docs/changelog/2026-12.md).
