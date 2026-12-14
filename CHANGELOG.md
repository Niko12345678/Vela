# Diario delle modifiche

Una voce per ogni modifica, aggiunta **prima** del commit, sotto
`## Non rilasciato`. In italiano, e dica il perché, non solo il cosa.
Categorie: `Aggiunto`, `Cambiato`, `Corretto`, `Rimosso`.

Quando questo file supera le 50 righe, sposta le voci più vecchie in
`docs/changelog/AAAA-MM.md` e lascia qui solo le recenti.

## Non rilasciato

### Cambiato
- **La simulazione avanza a passi fissi.** Fino a qui avanzava di quanto
  diceva l'orologio del computer, tagliato in sottopassi che cambiavano
  col ritmo: a 1× la fisica faceva passi da 1/120 di secondo, a 16× da
  quasi 1/50. Due conseguenze. Il ritmo cambiava la barca: sulla stessa
  prova il 16× andava a **5,9016 nodi** contro i 5,8934 dell'1× — poco,
  ma non zero. E la stessa partita su due computer, o con un fotogramma
  perso, non era la stessa partita: un replay non si poteva fare.
  Ora il tempo vero va in un accumulatore e ne escono passi logici tutti
  da **1/120 di secondo simulato** (`passoLogico`): il tempo vero decide
  quanti passi, mai cosa fa un passo. 1/120 è il sottopasso che l'1× a
  60 Hz usava già, quindi lì la fisica è la stessa; cambiano appena
  autotimoniere e comandi, che girano ora a ogni passo invece che a ogni
  fotogramma (5,8934 → 5,8933 nodi). Agli altri ritmi il passo è più fine
  di prima, mai più grosso, e a 1×, 2×, 6× e 16× la barca è nello stesso
  punto allo stesso passo **bit per bit**.
  Nel passo è andato tutto quello che decide come va la barca; nel
  fotogramma è rimasto quello che si guarda. Per questo `updateWind` si è
  diviso in `ventoPasso` (raffiche) e `trattiAggiorna` (tratteggi).
  Il disegno non è interpolato fra un passo e l'altro, di proposito: un
  passo sposta la barca di qualche centimetro, sotto il pixel. Il costo
  non si vede: a 16× una trentina di passi per fotogramma, e nel browser
  lo script costa 2,1–2,2 ms per fotogramma contro i 2,2–2,5 di prima,
  disegno compreso. La golden test resta verde senza toccare un valore
  atteso; in quella sulla scala temporale 1×, 2× e 6× ora coincidono, e
  il 16× si scosta di 0,004 nodi solo perché il collaudo si ferma a un
  numero arrotondato di fotogrammi, cioè a un altro istante.
  Resta una cosa prima di un replay vero: le raffiche rinascono attorno
  alla **telecamera** e non alla barca, quindi dipendono da zoom e
  finestra. Scritto in `docs/refactoring.md`.
- **`test/passo.test.js`, tre collaudi.** Il ritmo non cambia la partita
  (1×, 2× e 16× identici al passo 6000); fotogrammi irregolari — da 7 e
  da 41 ms alternati, con un salto ogni tanto — non la cambiano nemmeno;
  e il passo è sempre 1/120, col resto che aspetta il fotogramma dopo.
  Il replay di `test/seme.test.js` non deve più azzerare l'orologio: le
  due partite si confrontano al passo 7200, non al fotogramma 1800, ed è
  più severo di prima.

Le voci precedenti stanno in [`docs/changelog/2026-12.md`](docs/changelog/2026-12.md).
