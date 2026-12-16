/* Il fantasma: la seconda barca che rigioca il registro di un record.
 *
 * Due promesse (src/legacy/game.js, «il fantasma»), e un collaudo ciascuna.
 * Il fantasma rifà il record fino all'ultima cifra, anche se la barca vera
 * è un altro scafo, con un altro vento, su una giornata nata da un'altra
 * parola. E la barca vera, col fantasma accanto, naviga esattamente come
 * senza: il passo di tutte e due gira sullo stesso codice e sugli stessi
 * nomi di variabile, e basta dimenticarne una nello scambio perché il vento
 * dell'una entri nelle vele dell'altra.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { runInGame } from "./harness.js";

/* Lo stato di una barca, abbastanza per dire «è la stessa». */
const FOTO = `const foto = (b, g, gu, id) => [b.x, b.y, b.h, b.vx, b.vy, b.heel, b.trim, b.jib,
  b.rudder, b.rudderCmd, b.reef, b.spi, g.t, g.pilot, g.pilotTgt, id, gu.map(r => [r.x, r.y, r.s])];`;

/* Il record: a meteo vivo, con barra, scotte, autotimoniere, manovra e un
   cambio di vento, fino a un arrivo. */
const RECORD = `
  helpEl.classList.remove("on"); tut.on = false; ${FOTO}
  mapMode = "ionio"; meteoDin = true; newWorld("fantasma-a"); windBase = 11;
  timeScale = 8;
  const premi = (k, n) => { keys[k] = 1; tick(n); keys[k] = 0; };
  comando("t");                              // vele automatiche
  tick(150);
  premi("arrowleft", 12);
  tick(200);
  comando("t");                              // a mano: scotte con la rotella e coi tasti
  rotella({ deltaY: -60, deltaX: 40, deltaMode: 0, offsetX: 700, offsetY: 400 });
  premi("q", 6);
  tick(150);
  comando("t");
  comando("z"); comando("z");                // autotimoniere su rotta
  premi("arrowright", 15);
  tick(300);
  windBase = 13;
  comando("z"); comando("z");                // barra libera
  comando("o");                              // la manovra assistita
  tick(400);
  comando(" ");
  game.pilot = 3; game.pilotTgt = 100 * D2R;   // pilota a vento, al traverso: verso l'arrivo
  for (let i = 0; i < 400 && (voy.dist < 600 || voy.t < 40); i++) tick(20);
  const da = voy.from, a = world.ports.find(o => o.n !== da).n, key = da + " → " + a;
  const fine = foto(boat, game, gusts, barcaId);
  const t0 = voy.t, d0 = voy.dist;
  arrive(a);
  report({ key, da, t0, d0, fine, rec: JSON.stringify(LOG.best[key] || null),
           leggero: decodificaStato(codificaStato(true)).log.best[key] });
`;

/* Un'altra partita che sfida il record: altra parola, meteo spento, un
   gozzo al posto dello sloop, e un timoniere che fa tutt'altro. Con
   `fantasmi` falso il giornale è vuoto: è la stessa partita senza nessuno
   accanto. Va a passi e non a fotogrammi (vedi .claude/rules/collaudo.md):
   il primo fotogramma dura quanto il tempo vero dall'avvio, e due partite
   a fotogrammi uguali non fanno gli stessi passi. */
const SFIDA = (rec, key, da, fantasmi) => runInGame(`
  helpEl.classList.remove("on"); tut.on = false; ${FOTO}
  mapMode = "ionio"; meteoDin = false; newWorld("fantasma-b");
  setBarca("gozzo"); windBase = 9;
  const rec = ${rec};
  LOG.best = ${fantasmi ? `{ ${JSON.stringify(key)}: rec }` : "{}"};
  challenge = ${fantasmi ? JSON.stringify(key) : "null"};
  startFrom(world.ports.findIndex(o => o.n === ${JSON.stringify(da)}));
  const passi = n => { for (let i = 0; i < n; i++) passoLogico(PASSO_LOGICO); };
  const premi = (k, n) => { keys[k] = 1; passi(n); keys[k] = 0; };
  let fin = null;
  const passo = passoLogico;
  passoLogico = dt => { passo(dt);
    if (fantasma && fantasma.finito && !fin) fin = foto(fantasma.st.boat, fantasma.st.game,
                                                       fantasma.st.gusts, fantasma.st.barca); };
  for (let i = 0; i < 400 && !voy.moving; i++) passi(12);   // l'abbrivio: da qui partono traversata e fantasma
  passi(1); premi("arrowright", 50); comando("x");
  const partito = !!fantasma, conReg = !!(voy.ghost && voy.ghost.reg);
  const fine = passiFatti + rec.reg.n + 600;
  for (let g = 1; passiFatti < fine; g++) {
    passi(240);
    if (g % 37 === 0) premi(g % 2 ? "arrowleft" : "arrowright", 72);
  }
  draw();                                    // il fantasma si disegna, finito o no
  report({ partito, conReg, fin, vera: foto(boat, game, gusts, barcaId),
           rng: rngRaffiche.stato(), passi: passiFatti, fantasma: !!fantasma });
`);

test("il record si porta dietro il suo registro, ma il codice leggero no", async () => {
  const r = await runInGame(RECORD);
  const rec = JSON.parse(r.rec);
  assert.ok(rec, "l'arrivo deve aver scritto un record");
  assert.ok(rec.reg && rec.reg.n > 1000, "con il registro della traversata");
  assert.equal(rec.reg.foto.barca, "crociera11");
  assert.ok(Math.abs(rec.reg.n / 120 - r.t0) < 0.05,
            `il registro copre la traversata: ${rec.reg.n / 120} s contro ${r.t0}`);
  assert.equal(r.leggero.reg, undefined, "nel codice da incollare il registro non entra");
  assert.equal(r.leggero.track, undefined);
});

test("il fantasma rifà il record fino all'ultima cifra, accanto a un'altra barca", async () => {
  const r = await runInGame(RECORD);
  const s = await SFIDA(r.rec, r.key, r.da, true);
  assert.ok(s.conReg && s.partito, "il fantasma che rigioca deve essere partito");
  assert.ok(s.fin, "e deve aver finito la traversata");
  assert.deepEqual(s.fin, r.fine);
});

test("la barca vera col fantasma accanto naviga esattamente come senza", async () => {
  const r = await runInGame(RECORD);
  const con = await SFIDA(r.rec, r.key, r.da, true);
  const senza = await SFIDA(r.rec, r.key, r.da, false);
  assert.ok(con.fantasma && !senza.fantasma, "in una c'è il fantasma, nell'altra no");
  assert.equal(senza.passi, con.passi, "stessi passi");
  assert.deepEqual(senza.vera, con.vera);
  assert.equal(senza.rng, con.rng, "e le raffiche della barca vera hanno pescato gli stessi numeri");
});

test("un registro di un'altra carta, o storto, lascia il fantasma di prima", async () => {
  const r = await runInGame(`
    helpEl.classList.remove("on"); tut.on = false;
    mapMode = "rnd"; newWorld("isole-x");
    const da = world.ports[0].n, key = da + " → " + world.ports[1].n;
    const track = [[world.ports[0].x, world.ports[0].y, 0], [world.ports[1].x, world.ports[1].y, 60]];
    const prova = reg => {
      LOG.best = { [key]: { t: 60, dist: 900, when: 1, track, reg } };
      challenge = key; startFrom(0); tick(200);
      return { linea: !!voy.ghost, rigioca: !!fantasma, x: Number.isFinite(boat.x) };
    };
    report({
      altraParola: prova({ v: 1, modo: "rnd", seme: "isole-y", n: 100, eventi: [],
                           foto: { boat: {}, game: {}, c: {}, gusts: [], rngR: 1, meteoFasi: [0, 0], barca: "crociera11" } }),
      storto: prova({ v: 1, modo: "rnd", seme: "isole-x", n: 100, eventi: "no", foto: null }),
      vuoto: prova(undefined)
    });
  `);
  for (const k of ["altraParola", "storto", "vuoto"])
    assert.deepEqual(r[k], { linea: true, rigioca: false, x: true }, k);
});
