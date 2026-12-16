# Diario delle modifiche

Una voce per ogni modifica, aggiunta **prima** del commit, sotto
`## Non rilasciato`. In italiano, e dica il perché, non solo il cosa.
Categorie: `Aggiunto`, `Cambiato`, `Corretto`, `Rimosso`.

Quando questo file supera le 50 righe, sposta le voci più vecchie in
`docs/changelog/AAAA-MM.md` e lascia qui solo le recenti.

## Non rilasciato

### Aggiunto
- **Le Sporadi, seconda carta vera.** Nicola le ha chieste tenendo la
  mappa casuale: si scelgono dalla tendina «Mappa». Skiathos, Skopelos,
  Alonissos, Peristera, Kyra Panagia, Gioura e Skantzoura, con la punta
  del Pelio e il nord dell'Eubea, dieci porti e un giro di sei boe che
  parte da Skiathos e torna a Koukounaries. Nessuna meccanica nuova: la
  carta esce dalla stessa pipeline del Ionio (`sporadi.yaml`), e il gioco
  tratta ogni carta vera allo stesso modo invece di conoscere solo
  "ionio". Peristera non c'è nel dato Natural Earth ed è ricostruita come
  Skorpios. La pipeline ora scarta le isole che compaiono due volte nelle
  due sorgenti (Gioura e Skantzoura); `ionian.json` si rigenera identico.
  `test/sporadi.test.js` controlla porti e boe in acqua e la ripresa della
  sessione sulla carta giusta.

Le voci precedenti stanno in [`docs/changelog/2026-12.md`](docs/changelog/2026-12.md).
