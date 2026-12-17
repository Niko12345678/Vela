# Diario delle modifiche

Una voce per ogni modifica, aggiunta **prima** del commit, sotto
`## Non rilasciato`. In italiano, e dica il perché, non solo il cosa.
Categorie: `Aggiunto`, `Cambiato`, `Corretto`, `Rimosso`.

Quando questo file supera le 50 righe, sposta le voci più vecchie in
`docs/changelog/AAAA-MM.md` e lascia qui solo le recenti.

## Non rilasciato

### Corretto

- Vista 3D: il mare adesso è **fermo**, con ondine e creste di schiuma
  ancorate all'acqua, così chi è al timone le vede scorrere verso poppa e
  capisce come si muove. La causa vera dell'«acqua velocissima e al
  contrario» non era la velocità delle onde: il loro verso seguiva il vento
  del momento, che oscilla di qualche grado, e con la barca a chilometri
  dall'origine della carta un millesimo di radiante spostava il disegno di
  metri, fino a ~29 m/s. Ora il verso è quello del vento impostato. Le
  raffiche non si disegnano più sull'acqua (si muovevano anche loro). Il
  rumore dello shader riporta le celle vicino all'origine prima di `sin()`,
  che in float32 su numeri grandi dava chiazze lisce. Sulla deriva la vista
  dal timone è più larga (90°) e più bassa: si vedono insieme la barra con
  la prolunga e i tre filetti della randa.
- **Vista 3D: niente più moiré che corre sull'acqua.** Rallentare le
  onde non era bastato: Nicola vedeva ancora l'acqua «velocissima e al
  contrario», anche su Chrome. La causa vera era il campionamento:
  guardando radente dal timone, a qualche decina di metri un pixel copre
  già un metro o più di mare, e le onde corte (4–8 m) disegnate lì
  diventano un moiré che scorre veloce e all'indietro, come le ruote dei
  carri nei film. Prima le si spegneva con la distanza, troppo tardi; ora
  ogni onda, e le creste di schiuma, si spengono quando un pixel ne copre
  più di un quarto (lo dicono le derivate sullo schermo, `fwidth`). Il
  mare lontano resta più liscio, ma non si muove più per conto suo.
- **Vista 3D: l'acqua non va più "al contrario".** Nicola la vedeva
  correre velocissima nel verso sbagliato. Le onde si muovevano a metà
  della loro celerità vera, cioè 3 m/s per quelle lunghe, più della
  barca: al lasco e in poppa il disegno dell'acqua superava la barca e
  sembrava che fosse lei ad andare indietro. Ora le onde vanno a un
  ottavo della celerità (sotto 1 m/s) e le creste di schiuma al 3% del
  vento, così il moto che si vede è quello della barca sull'acqua.

### Cambiato

- Vista 3D sul telefono: al posto dei pulsanti ◀ ▶ ▲ ▼ ci sono gli
  stessi comandi a dito del 2D, chiesti da Nicola: il pad del timone
  (dove sta il pomo sta la barra, doppio tocco la raddrizza) e le
  manopole delle scotte da girare (orario cazza, due giri per tutta la
  corsa, anello con la fascia buona). Il riquadro d'aiuto ha un ✕ per
  chiuderlo e un «?» per riaprirlo: col dito il tasto H non c'era, e
  Nicola non riusciva a chiuderlo.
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

- Vista 3D: comandi a dito per il telefono, accesi da soli dove non c'è
  una tastiera (come nel 2D). Barra ◀ ▶ e «centro» a sinistra, randa e
  fiocco ▲ ▼ a destra (tieni premuto), in alto vista, vele automatiche,
  terzaroli, pausa e ⚙ per le impostazioni; doppio tocco per tornare a
  guardare a prua. I pulsanti mandano gli stessi eventi dei tasti, così
  i comandi stanno in un posto solo. Su schermi piccoli strumenti e
  carta si rimpiccioliscono e la pagina non si lascia zoomare col dito.

- Vista 3D: la scotta della randa si regola anche con la rotella del
  mouse (verso di sé cazza, via da sé lasca, 3° a scatto), come chiesto
  da Nicola. Lo scatto si accumula e la scotta corre alla velocità solita,
  così il winch resta lento sotto carico. Da fuori lo zoom della
  telecamera passa a Maiusc + rotella; sopra la carta piccola la rotella
  resta il suo zoom.
- Vista 3D, deriva: aveva un'aria strana (scafo tutto crema, vela a
  triangolo piatto, niente timone). Ora scafo blu con l'interno chiaro e
  una riga sotto il bordo, specchio di poppa chiuso, pala del timone che
  gira con la barra, randa con allunamento, ferzi e stecche, scotta e
  vang in vista. La scia è più leggera e stretta: da fuori sembrava un
  nastro grigio.

- Vista 3D: riferimenti per capire come ci si muove e da dove viene il
  vento, perché anche col mare fermo dal timone si faticava. Chiazze di
  schiuma e qualche gavitello arancione fermi sull'acqua, che passano
  accanto allo scafo con la parallasse delle cose vere; righe chiare
  nell'aria che volano col vento reale e dalla barca si vedono arrivare
  col vento apparente. La carta piccola si ingrandisce (rotella, + e −,
  M per farla grande il doppio), con la scala in miglia vere, la traccia
  percorsa e una riga verde lunga quanto la strada di un minuto, che
  mostra dove si va davvero, scarroccio compreso.
- **Vista 3D: si vede che la barca si muove sull'acqua.** Anche con le
  onde allineate al vento Nicola non capiva il movimento. Il motivo: un
  mare fatto solo di onde regolari è uguale in ogni punto, e non c'è
  niente di fermo rispetto a cui vedersi andare. Ora ci sono tre
  riferimenti ancorati al mare: creste di schiuma sparse, che vanno alla
  deriva lente col vento (più fitte con più vento e nelle raffiche),
  chiazze di mare più e meno mosso, e la scia a V che parte dalla poppa e
  resta dove la barca è passata. Costano qualche fotogramma su un
  browser senza scheda video; la qualità automatica compensa.
- **Vista 3D: una deriva a una vela, e un mare che si legge.** Provata
  la prima versione, Nicola ha chiesto una barca più semplice, «tipo
  cruising dinghy», e ha detto che l'acqua si muoveva velocissima e non
  si capiva la direzione. Nel menù «Barca» c'è ora una deriva da 4,6 m
  con la sola randa: stessa fisica, costanti sue in `src/3d/flotta3d.js`
  (solo per la vista 3D, per non aggiungere una barca a carriera e menù
  del 2D senza deciderlo), e un collaudo che ne fissa il carattere
  rispetto allo sloop: pronta, sbanda presto, gira stretta. Il modello
  3D è aperto, con l'albero a prua, il boma basso e i filetti sulla
  randa. Le onde ora vanno tutte col vento (al più 20° di lato, prima
  fino a 70°) e alla metà della velocità, e in basso a sinistra c'è un
  quadrante con la barca vista dall'alto, il vento reale, quello
  apparente e il settore dove non si naviga.
- **Vista 3D dal timone, versione di prova** (`3d.html`, link «Vista 3D»
  nel menù). Nicola voleva tantissimo una versione in prima persona, in
  3D vero con three.js e con comandi realistici. È una pagina a parte
  nello stesso repository, non un rifacimento: il gioco 2D resta com'è
  e three.js lo carica solo la pagina 3D. La fisica è la stessa
  (`src/sim/`, stesso passo fisso), quindi la golden test protegge anche
  questa vista.
  Comandi da barca vera: la barra si sposta a velocità finita e resta
  dove la lasci, le scotte di randa e fiocco si cazzano a scatti come su
  un winch, più lente col vento nella vela, niente barra che tiene la
  rotta né autotimoniere. Il vento si legge dove lo legge un velista:
  segnavento in testa d'albero, filetti sul fiocco e sulla balumina
  della randa, raffiche come chiazze scure e più mosse sull'acqua.
  Le carte non hanno quote, quindi il rilievo delle isole è inventato dai
  poligoni (sale verso l'interno, più alto per le isole grandi): la costa
  disegnata è quella dell'incaglio, e un collaudo lo verifica.
  Prestazioni: in un browser senza scheda video ogni strato a tutto
  schermo costa molto, quindi il cielo si disegna per ultimo solo dove
  non c'è altro, le raffiche si calcolano ai vertici del mare e non ai
  pixel, e la risoluzione interna ha un tetto che scende da sé se i
  fotogrammi non reggono (si può anche scegliere a mano).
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
