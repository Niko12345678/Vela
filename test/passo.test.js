/* Il passo fisso: il tempo vero decide quanti passi, mai cosa fa un passo.
 *
 * Prima la simulazione avanzava di quanto diceva l'orologio, tagliato in
 * sottopassi diversi a seconda del ritmo: il 16× navigava con un passo più
 * grosso dell'1× (5,9016 nodi contro 5,8934 sulla stessa prova), e due
 * computer con fotogrammi diversi giocavano due partite diverse. Ora ogni
 * passo logico vale 1/120 di secondo simulato (`passoLogico`), e questi
 * collaudi pretendono l'identità bit per bit, contando i passi.
 *
 * Il confronto si fa **al passo N**, non al fotogramma N: è il passo
 * l'unità del replay. Ogni prova gira in una partita sua, perché una barca
 * riposizionata a mano si porta dietro barra e cavallino della prova prima.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { runInGame } from "./harness.js";

/* Una partita che si ferma al passo `meta` e ne fotografa la barca.
   `fotogrammi` è il codice che fa avanzare l'orologio finto di un giro. */
const fotoAlPasso = (meta, preparazione, fotogrammi) => runInGame(`
  world = { islands: [], marks: [{x:1e9,y:1e9}], ports: [], shade: [], size: 9000,
            start: {x:0,y:0}, name: "test" };
  windBase = 7; windDirBase = 0; gusts = []; streaks = [];
  helpEl.classList.remove("on"); tut.on = false; game.paused = false;
  boat.x=0;boat.y=0;boat.vx=0;boat.vy=0;boat.h=60*D2R;boat.heel=0;boat.yawRate=0;
  boat.stuck=0;boat.gtime=0;boat.jibBack=false;boat.jibFurled=false;boat.spi=false;boat.reef=0;
  game.auto=true;game.pilot=2;game.pilotTgt=boat.h;game.t=0;game.msgT=99;
  passiFatti = 0; passoAcc = 0;
  ${preparazione}
  const passo = passoLogico; let foto = null;
  passoLogico = dt => { passo(dt);
    if (passiFatti === ${meta}) foto = [boat.x, boat.y, boat.h, boat.vx, boat.vy, boat.heel, game.t]; };
  let giri = 0;
  while (!foto && giri++ < 1e6) { ${fotogrammi} }
  report({ foto, giri });
`);

const regolare = "tick(1);";

test("il ritmo non cambia la partita: 1×, 2× e 16× arrivano allo stesso punto", async () => {
  const meta = 6000;                                      // 50 secondi simulati
  const [x1, x2, x16] = [
    await fotoAlPasso(meta, "timeScale = 1;", regolare),
    await fotoAlPasso(meta, "timeScale = 2;", regolare),
    await fotoAlPasso(meta, "timeScale = 16;", regolare)
  ];
  assert.ok(Math.hypot(x1.foto[3], x1.foto[4]) > 1, "la barca deve essere partita");
  assert.ok(x16.giri < x1.giri / 10, "a 16× servono molti meno fotogrammi");
  assert.deepEqual(x2.foto, x1.foto, "2× contro 1×");
  assert.deepEqual(x16.foto, x1.foto, "16× contro 1×");
});

test("fotogrammi irregolari non cambiano la partita", async () => {
  // Un computer lento e incostante: fotogrammi da 7 e da 41 ms alternati,
  // e ogni tanto uno perso del tutto (più dei 50 ms che il ciclo accetta).
  const balbettante = `
    __now += (giri % 2 ? 41 : 7) + (giri % 37 === 0 ? 120 : 0); __raf(__now);`;
  const meta = 4800;
  const liscio = await fotoAlPasso(meta, "timeScale = 2;", regolare);
  const storto = await fotoAlPasso(meta, "timeScale = 2;", balbettante);
  assert.notEqual(storto.giri, liscio.giri, "le due partite devono aver visto fotogrammi diversi");
  assert.deepEqual(storto.foto, liscio.foto);
});

test("un passo è sempre lo stesso: 1/120 di secondo simulato", async () => {
  const r = await runInGame(`
    helpEl.classList.remove("on"); tut.on = false;
    timeScale = 2; passiFatti = 0; passoAcc = 0;
    const t0 = game.t; tick(60);                        // un secondo vero a 2×
    report({ passo: PASSO_LOGICO, passi: passiFatti, dt: game.t - t0, resto: passoAcc });
  `);
  assert.equal(r.passo, 1 / 120);
  // 60 fotogrammi da 16,7 ms a 2× sono 2,004 s simulati: 240 passi e mezzo
  assert.ok(Math.abs(r.passi - 240.48) < 1, `passi fatti: ${r.passi}`);
  assert.ok(Math.abs(r.dt - r.passi / 120) < 1e-9, "il cronometro avanza solo a passi interi");
  assert.ok(r.resto > -1e-9 && r.resto < 1 / 120, "quello che avanza resta per il fotogramma dopo");
});
