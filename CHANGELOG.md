# Diario delle modifiche

Una voce per ogni modifica, aggiunta **prima** del commit, sotto
`## Non rilasciato`. In italiano, e dica il perché, non solo il cosa.
Categorie: `Aggiunto`, `Cambiato`, `Corretto`, `Rimosso`.

Quando questo file supera le 50 righe, sposta le voci più vecchie in
`docs/changelog/AAAA-MM.md` e lascia qui solo le recenti.

## Non rilasciato

### Cambiato
- **Grafica più rifinita, senza costare di più.** Nicola ha scelto la
  strada del 2D rifinito invece di three.js, per restare semplici e per
  la lentezza già segnalata. La barca ha un'ombra sull'acqua, e anche le
  vele ne hanno una, più lontana perché sono alte; lo scafo è chiaro dal
  lato del sole, con falchetta e tuga; le vele hanno la pancia in ombra.
  Dietro la poppa si apre la scia a V, oltre alla schiuma al centro. Le
  coste hanno la risacca bianca e la battigia bagnata, e i bassifondi
  sono un po' più chiari. Il sole è fisso a nord-ovest: un'ombra che gira
  con l'ora distrarrebbe dalle vele.
  Provate e scartate due cose, che pesavano più di quanto davano:
  disegnare coste e fondale una volta in un'immagine e ricopiarla (su un
  browser senza scheda video la copia costa più delle coste: a 4K da 75 a
  35 fotogrammi) e una terza fascia di fondale più al largo (da 70 a 40).
  Misurato su build di produzione, in Chromium senza scheda video: stessi
  fotogrammi di prima entro il rumore della misura. Non tocca la
  simulazione: golden test ferma.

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
