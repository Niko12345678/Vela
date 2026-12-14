# Diario delle modifiche

Una voce per ogni modifica, aggiunta **prima** del commit, sotto
`## Non rilasciato`. In italiano, e dica il perché, non solo il cosa.
Categorie: `Aggiunto`, `Cambiato`, `Corretto`, `Rimosso`.

Quando questo file supera le 50 righe, sposta le voci più vecchie in
`docs/changelog/AAAA-MM.md` e lascia qui solo le recenti.

## Non rilasciato

### Cambiato
- **Nasce `src/sim/`: vele, polare e angoli escono da `game.js`.** È il
  primo passo del piano in `docs/refactoring.md`, rimandato per mesi per
  un nodo solo: `game.js` non può avere `import`, perché la harness lo
  esegue dentro una `new Function`. Il nodo si scioglie come già per carte
  e flotta: `src/sim/` è fatto di moduli veri, l'host li mette su
  `globalThis.VELA_SIM` — nel browser `src/legacy/ponte-sim.js`, nei test
  la harness — e `game.js` ci avvolge sopra involucri con i nomi di
  sempre. Così nessun chiamante e nessuna sonda dei test ha dovuto
  cambiare.
  Sono uscite le funzioni che erano già pure: `aeroC`, `sailAero`,
  `bestTrim`, `trimState`, `sailAback`, `polarSolve` e le utilità
  angolari. L'unica differenza è che la barca ora è un **argomento** (`k`)
  invece del `K` globale: il polare di due scafi si può chiedere nello
  stesso istante, senza cambiare barca al gioco — è quello che servirà a
  confrontare le barche in carriera o a mettere in mare un fantasma con uno
  scafo diverso.
  Nessun numero si è mosso: un'impronta di circa 110 kB (polari, finestre
  di regolazione, stati delle vele e regimi delle quattro barche) è
  identica byte per byte prima e dopo, e i tempi della suite non cambiano.
- **`test/sim.test.js`, tre collaudi nuovi.** `src/sim/` resta puro
  (legge i sorgenti: niente DOM, orologio, `Math.random`, `globalThis` né
  import da fuori — provato a romperlo, se ne accorge); la barca è
  davvero un argomento (gozzo e sloop insieme, con le costanti congelate);
  e gioco e modulo danno gli stessi numeri per ogni barca. È il primo
  collaudo che importa la simulazione come modulo, senza harness.

Le voci precedenti stanno in [`docs/changelog/2026-12.md`](docs/changelog/2026-12.md).
