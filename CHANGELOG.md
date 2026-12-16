# Diario delle modifiche

Una voce per ogni modifica, aggiunta **prima** del commit, sotto
`## Non rilasciato`. In italiano, e dica il perché, non solo il cosa.
Categorie: `Aggiunto`, `Cambiato`, `Corretto`, `Rimosso`.

Quando questo file supera le 50 righe, sposta le voci più vecchie in
`docs/changelog/AAAA-MM.md` e lascia qui solo le recenti.

## Non rilasciato

### Aggiunto
- **Il fantasma naviga davvero.** Era una linea — la traccia del record,
  centosessanta punti — con un triangolo che ci scivolava sopra. Ora il
  record si porta dietro il registro dei comandi della traversata, e
  sfidandolo una seconda barca la rifà passo per passo accanto alla tua:
  stessa fisica, con la sua barca, il suo vento, le sue raffiche e le sue
  scotte, disegnata velata con vele, sbandamento e scia. Si vede dove ha
  virato, dove ha preso la raffica, quando fileggiava: è il motivo per
  cui si sfida un record. Parte quando la tua barca prende l'abbrivio,
  così si confrontano i tempi di navigazione e non l'attesa in porto.
  Invece di riscrivere la fisica per due barche, prima del passo del
  fantasma si scambia lo stato che il passo legge e dopo lo si rimette:
  è un ponte finché il passo non prenderà la barca come argomento.
  Due collaudi in `test/fantasma.test.js` lo tengono onesto: il fantasma
  rifà il record fino all'ultima cifra accanto a un gozzo, con un altro
  vento e un'altra parola, e la barca vera naviga identica con e senza
  fantasma. Rompendo lo scambio delle raffiche o della corrente diventano
  rossi. Il registro di un record pesa pochi kB (4,4 kB per quasi sette
  minuti simulati); oltre 150 kB non si tiene e resta la linea, come per i
  record vecchi, quelli di una traversata ripresa e quelli arrivati da un
  codice leggero, che i registri li butta via come le tracce.
  La fotografia del registro tiene ora anche l'ora di partenza, che la
  giornata di vento legge.

Le voci precedenti stanno in [`docs/changelog/2026-12.md`](docs/changelog/2026-12.md).
