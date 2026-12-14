# Diario delle modifiche

Una voce per ogni modifica, aggiunta **prima** del commit, sotto
`## Non rilasciato`. In italiano, e dica il perché, non solo il cosa.
Categorie: `Aggiunto`, `Cambiato`, `Corretto`, `Rimosso`.

Quando questo file supera le 50 righe, sposta le voci più vecchie in
`docs/changelog/AAAA-MM.md` e lascia qui solo le recenti.

## Non rilasciato

### Cambiato
- **Le raffiche rinascono attorno alla barca, non alla telecamera.** Una
  raffica che si allontana viene sostituita da una nuova sopravvento, e
  "si allontana" voleva dire oltre `viewRadius()+2200` dalla telecamera:
  dipendeva da zoom e finestra. Era l'ultima cosa dentro il passo logico
  che leggesse il disegno, e su una partita lunga bastava cambiare zoom
  per avere un altro vento con lo stesso seme — provato: dieci minuti a
  zoom 9 e a zoom 1,1 finivano con raffiche in posti diversi.
  Ora il raggio è fisso, **2600 m dalla barca** (`RAFFICHE_RAGGIO`):
  quanto valeva quella distanza su un desktop allo zoom iniziale (circa
  2500), arrotondato in su. Su uno schermo normale il vento resta quello
  di prima; cambia appena sui telefoni, dove le raffiche vivevano un po'
  meno (circa 2370 m), e sugli schermi grandi a zoom largo, dove vivevano
  di più (fino a circa 3400). Lo zoom più largo mostra un chilometro
  attorno alla barca, poco più su uno schermo molto grande: nessuna
  raffica sparisce sotto gli occhi. Deriva e rinascita stanno in `src/sim/raffiche.js`
  (`derivaRaffiche`).
  Con questo nulla dentro `passoLogico` legge più telecamera, zoom o
  finestra: per un replay manca solo registrare i comandi.
- **`test/raffiche.test.js`, tre collaudi.** Dieci minuti a 16×, a zoom
  9 e a zoom 1,1, con 14 raffiche rinate: stessa barca e stesse raffiche
  bit per bit (sul codice di prima falliva). Poi la regola del raggio — si
  rinasce solo fuori, e sopravvento — e la deriva al 55% del vento.

Le voci precedenti stanno in [`docs/changelog/2026-12.md`](docs/changelog/2026-12.md).
