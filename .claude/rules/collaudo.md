---
paths:
  - "test/**/*.js"
---

# Collaudo

`test/harness.js` esegue il file di gioco **vero** dentro Node contro un
canvas e un DOM finti: esercita anche disegno e interfaccia, non solo la
fisica. Da qui sono usciti tre bug che a leggere il codice non si vedevano
— lo smorzamento dell'incaglio applicato per sottopasso invece che per
unità di tempo, il `dt` negativo che mandava tutto in NaN in silenzio, un
ascoltatore registrato su una `const` prima della sua dichiarazione.

`runInGame(codice)` concatena stub del DOM + carte + `game.js` + driver +
il tuo codice dentro una `new Function`: la sonda vede **tutte le variabili
di modulo del gioco** (`boat`, `game`, `world`, `windBase`, `physics`,
`windAt`, …) come se fosse scritta in fondo al file. Si chiude chiamando
`report({...})`.

Da qui discende un vincolo: **`game.js` non può contenere `import`**, che
in una `new Function` è errore di sintassi. Le carte gliele passa la
harness su `globalThis.VELA_CARTE`, come fa `src/data/carte.js` nel
browser; la simulazione pura su `globalThis.VELA_SIM`, dopo averla
importata da `src/sim/index.js` come modulo vero.

`src/sim/` si collauda anche da solo, senza harness: `test/sim.test.js`
lo importa dritto, ne verifica la purezza leggendone i sorgenti e
controlla che gioco e modulo diano gli stessi numeri per ogni barca. Un
test su una funzione di `src/sim/` che non ha bisogno del gioco va scritto
così, non dentro `runInGame`.

Tre modi di far avanzare il tempo, da tenere distinti:

- `tick(n)` / `seconds(s)` — fotogrammi veri via `requestAnimationFrame`
  finto: passa dal ciclo `frame()`, quindi risente di `timeScale`, pause e
  pannelli aperti. È l'unico che esercita anche il disegno, e va sbloccato
  a mano: `helpEl.classList.remove("on"); tut.on = false;`.
- `steady(twaDeg, {...})` (dalla stringa `STEADY`) — porta la barca a
  regime a rotta bloccata con `physics(0.02)` in un ciclo e restituisce i
  nodi. È la base dei test sul polare.
- `passoLogico(PASSO_LOGICO)` — esattamente un passo del ciclo vero,
  senza disegno: comandi, autotimoniere, raffiche, fisica, traversata. È
  il modo giusto quando serve controllo fine. Le vecchie sonde che
  chiamano `physics(1/120)` in coppia con `autopilot(1/60)` replicano il
  ciclo di **prima** del passo fisso: funzionano, ma non sono più il ciclo.

Il ciclo conta i passi in `passiFatti`. Un collaudo che confronta due
partite le confronta **al passo N, non al fotogramma N**: il primo
fotogramma dura quanto il tempo reale passato fra il caricamento e la
sonda, quindi il numero di passi per fotogramma cambia da una volta
all'altra, mentre quello che fa un passo no. Per fotografare la barca a
un passo preciso si avvolge `passoLogico` (è una dichiarazione di
funzione, si può riassegnare dalla sonda): vedi `test/passo.test.js`.

Quasi tutti i test si costruiscono un `world` finto invece di caricare la
carta, con una boa a `1e9` per tenerla fuori dai piedi.
