# Diario delle modifiche

Una voce per ogni modifica, aggiunta **prima** del commit, sotto
`## Non rilasciato`. In italiano, e dica il perché, non solo il cosa.
Categorie: `Aggiunto`, `Cambiato`, `Corretto`, `Rimosso`.

Quando questo file supera le 50 righe, sposta le voci più vecchie in
`docs/changelog/AAAA-MM.md` e lascia qui solo le recenti.

## Non rilasciato

### Aggiunto
Tre aiuti nati da due note di chi gioca: partire era difficilissimo, si
andava in stallo subito, e senza autotimoniere la barca non teneva la
rotta. Nessuno tocca la fisica — la golden test non si è mossa — e
`test/aiuti.test.js` (quattro collaudi) fissa quello che cambiano in mare.
- **Partenza assistita.** Da ferma la barca ha il vento apparente uguale
  al vero, e le scotte di partenza fisse (45° e 35°) con 7 m/s erano già
  troppo cazzate: 1,9 nodi dopo dieci secondi, e con 4 m/s 1,4 nodi dopo
  trenta. Ora al via le scotte nascono sulla fascia verde del vento
  apparente di quel momento, e in mare facile la barca esce con metà della
  velocità che il polare le dà a quell'andatura, come chi spegne il motore
  fuori dall'imboccatura: 1,8 nodi subito con 4 m/s, 2,7 dopo dieci
  secondi con 7. In mare vero si parte ancora da fermi.
- **La barra che tiene la rotta.** La barca è orziera: con la barra dritta
  e mollata la prua girava di 38° in trenta secondi, e dopo un colpo di
  barra la barca faceva il giro. Ora, mollata da un terzo di secondo, la
  barra torna al cavallino e il cavallino si sposta da solo fin dove la
  prua smette di girare: trenta secondi dopo lo stesso colpo di barra la
  prua ha girato di 1–4°, contro 107–163° di prima. Non è un autotimoniere — non conosce
  una rotta, guarda solo quanto gira la prua — e chi tocca la barra
  comanda. Si spegne dal menù («Barra che tiene la rotta») e da sé con
  pilota e manovra; è nel registro dei comandi e nello stato del
  fantasma, che la rigioca com'era.
- **Strumenti che avvisano prima.** Un arco davanti alla prua arriva dove
  la prua sarà fra tre secondi, se continua a girare così: si corregge
  prima che la barca abbia già girato. E una vela oltre la finestra buona
  — due secondi in stallo, quattro appena troppo cazzata — lo si dice a
  voce, una volta, con quale scotta lascare; solo a vele a mano.

### Cambiato
- **`test/rotta.test.js` confronta la barca con sé stessa.** Dava per
  scontato che all'avvio fosse ferma; con la partenza assistita ha
  abbrivio. **`test/registro.test.js`** spegne la barra assistita per la
  prima parte della sua partita (senza, la virata assistita non trovava
  abbastanza velocità per partire) e la riaccende alla fine, così il
  registro la vede cambiare e il rigioco la esercita.

Le voci precedenti stanno in [`docs/changelog/2026-12.md`](docs/changelog/2026-12.md).
