# Diario delle modifiche

Una voce per ogni modifica, aggiunta **prima** del commit, sotto
`## Non rilasciato`. In italiano, e dica il perché, non solo il cosa.
Categorie: `Aggiunto`, `Cambiato`, `Corretto`, `Rimosso`.

Quando questo file supera le 50 righe, sposta le voci più vecchie in
`docs/changelog/AAAA-MM.md` e lascia qui solo le recenti.

## Non rilasciato

### Aggiunto
- **Il registro dei comandi: la stessa partita, rifatta.** Col seme, il
  passo fisso e le raffiche legate alla barca, una partenza più quello che
  ha fatto il timoniere basta a rifare la navigazione cifra per cifra.
  Ora quel "quello che ha fatto" viene scritto: è la base per un fantasma
  che sia una rigiocata vera, e per rivedere una traversata.
  Non si registrano i gesti — tastiera, rotella, dita, menù, consiglio di
  rotta sono troppe strade, e dimenticarne una vorrebbe dire un rigioco che
  diverge in silenzio — ma i **controlli** che i gesti cambiano: barra,
  cavallino, scotte, terzaroli, vele, pilota, rotta impostata, regolazione
  automatica, vento, mare facile, meteo, barca, la manovra in corso, il pad
  del timone. All'inizio di ogni passo si guarda cosa è cambiato dalla fine
  di quello prima: lì in mezzo la simulazione non gira, quindi l'ha fatto
  il timoniere, da qualunque strada. Si scrive il valore esatto. In più i
  tasti **tenuti**, che il passo legge mentre gira.
  Un registro comincia a ogni partenza con una fotografia di tutto quello
  che la simulazione legge — per questo `mulberry32` sa ora dire a che
  punto è, senza cambiare un numero della sequenza. Pesa poco: quasi quattro
  minuti simulati di comandi fitti stanno in 4 kB. Il costo non si misura
  (0,447 ms per fotogramma a 16× nella harness contro 0,438).
  `registroCorrente()` e `rigioca(reg)` per ora non hanno un pulsante:
  dove tenerli e come guardarli viene dopo, insieme al fantasma.
- **`test/registro.test.js`, sei collaudi.** Il più grosso registra una
  partita che passa da tutte le strade di comando di oggi, cominciata a
  metà, e la rigioca a 16× invece che a 4× con la tastiera vera che prova a
  governare: identica fino all'ultima cifra, raffiche comprese. Provato a
  rompere — una scotta tolta dai controlli, o la tastiera lasciata passare
  durante il rigioco — e diventa rosso.

Le voci precedenti stanno in [`docs/changelog/2026-12.md`](docs/changelog/2026-12.md).
