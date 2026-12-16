---
paths:
  - "tools/build-charts/**"
  - "src/data/**"
---

# Pipeline delle carte

`npm run charts` esegue `tools/build-charts/build.py` su ogni configurazione
(`ionian.yaml`, `sporadi.yaml`): riquadro geografico, scala, porti, nomi delle terre. Scarica
Natural Earth 10m (serve rete la prima volta, poi resta in
`tools/build-charts/.cache/`), ritaglia le coste, le ammorbidisce con
spline Catmull-Rom, garantisce i porti in acqua navigabile connessa e
scrive `src/data/ionian.json` (e `sporadi.json`).

L'output **va committato** e deve rigenerarsi identico: dopo `npm run
charts`, `git diff src/data/ionian.json` deve risultare vuoto. Se non lo è,
fermati e mostra la differenza invece di committarla.

Non modificare a mano i JSON **generati** da questa pipeline
(`src/data/ionian.json` e le carte che verranno): la modifica sparisce alla
prima rigenerazione. `src/data/barche.json` non c'entra — quello è scritto
a mano ed è la sua fonte di verità.

Per aggiungere un'area di navigazione: copia lo YAML, cambia riquadro e
porti, aggiungilo allo script `charts`, a `src/data/carte.js`, alla
harness dei test e alla tendina «Mappa» in `index.html`. La chiave in
`VELA_CARTE` è il valore della tendina.

Il gioco legge questo JSON, ma non lo importa da sé: `game.js` non può
avere `import` propri (la harness lo esegue in una `new Function`), quindi
la carta gliela mette su `globalThis` l'host — `src/data/carte.js` nel
browser, la harness nei test. Chi carica `game.js` deve caricare prima le
carte, o il gioco si ferma con "carta del Ionio non caricata".

Il punto di partenza generato ha poco margine rispetto a quanto pretende
la golden test: vedi la fragilità nota in `docs/refactoring.md` prima di
rigenerare.
