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

### Rimosso
- **Le correnti di marea.** Nel Mediterraneo la marea è di dieci-trenta
  centimetri e le correnti quasi non ci sono: già ridotte a 0,2 nodi al
  largo, spostavano la velocità sul fondo del 3–6% e solo col mare vivo
  acceso. In cambio pesavano circa trecento righe fra fisica, strumenti,
  carta, previsione, rosa e consiglio di rotta, più undici collaudi.
  Nicola ha scelto di toglierle dopo l'analisi sul feature creep. Il
  passo di fisica non riceve più `corrente`, la riga «sul fondo» sparisce
  dagli strumenti, la previsione mostra solo il vento e il consiglio di
  rotta torna a contare il tempo sull'acqua. Il mare vivo resta: il vento
  continua a girare con le ore. La golden test non si è mossa: senza mare
  vivo la corrente era già zero.
- **Il «richiamo al centro» del pilota.** Con la barra che tiene la rotta
  accesa di serie era un doppione peggiore: riportava la barra al
  cavallino ma non lo spostava, e siccome il pilota spegne la barra
  assistita, chi premeva Z una volta si ritrovava con meno aiuto di prima.
  Ora Z gira su tre passi: rotta, vento, spento. I numeri del pilota
  restano 2 e 3, perché li portano i registri e i record già salvati; un
  1 che arriva da un registro vecchio diventa barra libera. Anche il testo
  d'aiuto sul governo, che diceva ancora che la barra resta dove la metti,
  ora racconta la barra assistita.

### Cambiato
- **Un solo selettore per gli aiuti: pieni, pochi, nessuno.** Le caselle
  «Mare facile» e «Barra che tiene la rotta» erano sparse, e partenza
  assistita e avvisi non avevano un interruttore. Ora il selettore
  «Aiuti» li comanda insieme. Pieni: mare facile (con lui la partenza
  assistita), barra che tiene la rotta, avvisi. Pochi: mare vero, ma barra
  e avvisi restano. Nessuno: tutto a mano. T, Z e O restano tasti, perché
  sono azioni. Nato dall'analisi sul feature creep: nove aiuti, troppi
  interruttori.
- **Il fermabarra si sposta da solo, a mano solo K.** `,` `.` e
  Alt+Maiusc+rotella spostavano il neutro della barra a mano, ma da quando
  la barra che tiene la rotta lo sposta da sé erano tre comandi in più per
  la stessa cosa. Restano K (fissalo qui) e Maiusc+Spazio (azzeralo). Le
  due lettere restano nella maschera del registro perché l'ordine dei bit
  è quello dei registri salvati; un record vecchio che le usava può dare
  un fantasma un po' diverso.
- **Termini nautici corretti.** Nicola ha chiesto di verificarli.
  «Cavallino» nella vela è la curvatura del ponte, non il punto a cui
  torna la barra: nel testo del gioco diventa **fermabarra**, come il
  blocca-barra che in barca la tiene ferma con una cima di traverso al
  pozzetto (nel codice `rudderTrim` e `setCavallino` restano). La barca
  ferma con la prua nel vento non è «in panne», che è la cappa voluta, ma
  **nei ferri**. «Puggiare» diventa **poggiare**, la forma corrente.
  Riscritti anche l'aiuto «Tenere la rotta» e il passo «La barra» del
  tutorial, che descrivevano ancora la barra che resta dove la lasci.

Le voci precedenti stanno in [`docs/changelog/2026-12.md`](docs/changelog/2026-12.md).
