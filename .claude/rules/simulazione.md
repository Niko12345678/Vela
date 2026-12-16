---
paths:
  - "src/**/*.js"
---

# Convenzioni della simulazione

- Angoli in **convenzione bussola**: 0 = Nord = su, 90 = Est = destra.
  `dv(a)` dà il versore, `angOf(x,y)` l'inverso, `norm(a)` normalizza in
  ±π. Un errore di segno in `norm` è già costato mezza giornata.
- `beta` è l'angolo del **vento apparente rispetto alla prua**, positivo se
  il vento viene da dritta.
- L'angolo d'attacco ottimo **non è costante**: ~27° di bolina, sale a 90°
  in poppa. La fascia verde degli strumenti è calcolata da `bestTrim()`,
  che massimizza la spinta in avanti sul modello vero. Non reintrodurre
  finestre a incidenza fissa.
- **La barca non va dove ha la prua.** Fra prua e scia c'è lo scarroccio:
  due gradi al traverso, dieci di bolina stretta, venti sul gozzo.
  `polarSolve` restituisce tutti e due (`v` e `sco`) e `andature()` li
  tiene distinti (`prua` e `twa`). Tutto quello che è geometria sulla carta
  — bordi, punti di rotta, laylines — va sulla **scia**; la prua serve solo
  a scrivere una rotta bussola a chi sta al timone. Confonderli disegna
  rotte che non si possono navigare, ed è già successo.
- In `src/sim/` la barca è sempre il **primo argomento `k`** (le costanti
  di una voce di `src/data/barche.json`), mai una variabile globale: è
  quello che permette di chiedere il polare di due scafi insieme. Il `K`
  globale esiste solo in `game.js`, negli involucri.
- `game.pilot`: 0 spento, 2 rotta bussola, 3 angolo del vento. L'1 era il
  richiamo al centro, tolto: i numeri restano perché li portano registri e
  record salvati, e un 1 che arriva da lì diventa 0. Z gira 0 → 2 → 3 → 0.
- Scala geografica **1:6** (`SCALE_GEO`): le miglia mostrate sono quelle
  vere, il tempo reale sarebbe sei volte il cronometro, la velocità in nodi
  è invece quella effettiva della barca. Mescolare le unità ha già prodotto
  una media di 21 nodi.
- `world` ha sempre `{islands, marks, ports, shade, size, start, name}`,
  più `geo` sulle carte georeferenziate. Se aggiungi un campo, i mondi
  finti dei test vanno aggiornati o falliscono con `undefined`.
