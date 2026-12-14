# Diario delle modifiche

Una voce per ogni modifica, aggiunta **prima** del commit, sotto
`## Non rilasciato`. In italiano, e dica il perché, non solo il cosa.
Categorie: `Aggiunto`, `Cambiato`, `Corretto`, `Rimosso`.

Quando questo file supera le 50 righe, sposta le voci più vecchie in
`docs/changelog/AAAA-MM.md` e lascia qui solo le recenti.

## Non rilasciato

### Cambiato
- **Vite passa dalla 5 alla 8, Node dalla 22 alla 24.** Il progetto era
  fermo da agosto, e nel frattempo Vite era avanzato di tre versioni
  maggiori e Node 24 era diventato la versione LTS: più si aspetta, più
  il salto diventa un trasloco. Il gioco non ha dipendenze a runtime, quindi
  il rischio stava tutto nella build: verificato confrontando nel browser
  la build della 5 con quella della 8, identiche a parte cronometro e
  tratteggi casuali, senza errori in console; i 123 test passano con
  Node 22 e con Node 24. `package.json` ora dichiara `engines` (Node ≥
  22.12, il minimo di Vite 8), e la CI aggiorna le action di GitHub alle
  versioni maggiori correnti, che girano su Node 24 — gli input che usiamo
  sono rimasti gli stessi.
- **`CHANGELOG.md` torna sotto la sua regola delle 50 righe.** Era arrivato
  a 640: le voci di agosto sono passate tutte in testa a
  `docs/changelog/2026-08.md`, che ora racconta due cicli di lavoro invece
  di uno. Nessuna voce è stata riscritta, solo spostata.
- **Le istruzioni per Claude dicevano numeri di quattro mesi fa.** 85 test
  invece di 123, un `game.js` da 3700 righe invece di 5300, "tutti e 8 i
  test" e una mappa delle sezioni senza i comandi a dito. Sono numeri che
  orientano chi lavora sul codice: sbagliati, mandano a cercare cose che
  non ci sono.

### Corretto
- **`npm run preview` non faceva partire il gioco.** `vite.config.js`
  metteva la base `/nome-repo/` solo in build; la preview, che serve la
  build già fatta, restava su `/` e il bundle rispondeva 404 — menù
  visibile, tendine vuote, lo stesso sintomo descritto in
  `docs/deploy.md` per il deploy sbagliato. Ora la preview usa la stessa
  base della build: il gioco si prova in locale su
  `http://localhost:4173/vela/`. Sul sito pubblicato non cambia niente.

Le voci precedenti stanno in [`docs/changelog/2026-08.md`](docs/changelog/2026-08.md).
