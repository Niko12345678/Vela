# Diario delle modifiche

Una voce per ogni modifica, aggiunta **prima** del commit, sotto
`## Non rilasciato`. In italiano, e dica il perché, non solo il cosa.
Categorie: `Aggiunto`, `Cambiato`, `Corretto`, `Rimosso`.

Quando questo file supera le 50 righe, sposta le voci più vecchie in
`docs/changelog/AAAA-MM.md` e lascia qui solo le recenti.

## Non rilasciato

### Cambiato
- **Le raffiche vengono dal seme, non più da `Math.random`.** La stessa
  parola rifaceva già la stessa carta, la stessa giornata di vento e la
  stessa marea, ma non le stesse raffiche: due partite con lo stesso seme
  e gli stessi comandi finivano in posti diversi, perché il vento cambiava
  sotto la barca. È il primo dei due pezzi che mancano a un replay fatto
  di seme più comandi, e a un fantasma che sia una rigiocata vera.
  Raffiche e tratteggi pescano ora da due flussi ricavati dal seme
  (`flusso(seme, canale)` in `src/sim/caso.js`, con la stessa forma
  "seme|canale" che meteo e marea usavano già). Separati apposta: i
  tratteggi sono grafica, ne nascono quanti ne chiede la finestra, e se
  pescassero dallo stesso flusso allargare il browser cambierebbe il vento.
  `hashStr` e `mulberry32` passano in `src/sim/` identici, e la nascita di
  una raffica in `src/sim/raffiche.js`, con l'ordine delle estrazioni di
  sempre.
  Resta un solo `Math.random`, `semeCasuale()`, che pesca la parola quando
  il campo è vuoto: lì il caso è il punto. Il carattere delle raffiche non
  cambia — stesse distribuzioni, stessi numeri pescati — cambia solo da
  dove vengono.
- **`test/seme.test.js`, cinque collaudi.** I valori di `hashStr` e
  `mulberry32`, che firmano i codici di salvataggio già in giro; i flussi
  per canale; le cinque estrazioni di una raffica; lo stesso seme che rifà
  le stesse raffiche mentre i tratteggi non le toccano; e un minuto di
  navigazione col vento vivo, rifatto due volte, **identico fino
  all'ultima cifra**. Provati a rompere rimettendo `Math.random` sotto le
  raffiche: diventano rossi.
  Quel minuto è identico solo dopo aver azzerato l'orologio del gioco e
  quello finto della harness: con l'orologio vero il primo fotogramma
  cambia da una volta all'altra, e le due partite si separano alla quinta
  cifra. È l'altro pezzo che manca, il passo fisso — scritto in
  `docs/refactoring.md` insieme alle raffiche che rinascono attorno alla
  telecamera, che sono il terzo.

Le voci precedenti stanno in [`docs/changelog/2026-12.md`](docs/changelog/2026-12.md).
