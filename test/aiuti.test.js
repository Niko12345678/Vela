/* Gli aiuti al timoniere: partenza assistita, barra che tiene la rotta,
 * avviso della vela in stallo (src/legacy/game.js, accanto al fermabarra).
 *
 * Nascono da due note di chi gioca: partire era difficilissimo, e senza
 * autotimoniere la barca non teneva la rotta. Nessuno dei tre tocca la
 * fisica — la golden test non se ne accorge — ma tutti e tre cambiano
 * quello che succede in mare, ed è questo che si collauda: quanto va la
 * barca al via, quanto gira la prua con la barra mollata.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { runInGame } from "./harness.js";

const BASE = `
  helpEl.classList.remove("on"); tut.on = false;
  mapMode = "ionio"; meteoDin = false;
  const passi = n => { for (let i = 0; i < n; i++) passoLogico(PASSO_LOGICO); };
  const nodi = () => Math.hypot(boat.vx, boat.vy) * 1.94384;
`;

test("al via le scotte sono sulla fascia verde, e in mare facile la barca ha già abbrivio", async () => {
  const r = await runInGame(`${BASE}
    windBase = 7; assist = 0.55; newWorld("aiuti");
    const w = windAt(boat.x, boat.y), twa = Math.abs(norm(boat.h - w.from)) * R2D;
    const facile = { nodi: nodi(), polare: polarSpeed(twa, w.spd) * 1.94384,
                     randa: boat.trim - boat.wM.opt, fiocco: boat.jib - boat.wJ.opt,
                     moto: Math.abs(norm(angOf(boat.vx, boat.vy) - boat.h)) };
    passi(240);
    facile.stato = boat.stM;
    assist = 1; newWorld("aiuti");
    const vero = { nodi: nodi(), randa: boat.trim - boat.wM.opt };
    report({ facile, vero });
  `);
  assert.ok(Math.abs(r.facile.nodi - r.facile.polare / 2) < 1e-9,
            `metà della velocità di polare: ${r.facile.nodi} contro ${r.facile.polare}`);
  assert.ok(r.facile.moto < 1e-9, "e nella direzione della prua");
  assert.equal(r.facile.randa, 0); assert.equal(r.facile.fiocco, 0);
  assert.equal(r.facile.stato, "ottima", "e dopo due secondi la randa porta ancora");
  assert.equal(r.vero.nodi, 0, "in mare vero si parte da fermi, come prima");
  assert.equal(r.vero.randa, 0, "ma con le scotte giuste");
});

/* Un colpo di barra e la si molla: quanto gira ancora la prua in trenta
   secondi. Con la barra libera la barra resta dov'era e la barca fa il
   giro; con la barra che tiene la rotta si ferma lì. */
const GIRO = aiuto => runInGame(`${BASE}
  windBase = 9; game.auto = true; newWorld("aiuti"); barraAiuto = ${aiuto};
  passi(120 * 10);
  keys.arrowright = 1; passi(60); keys.arrowright = 0;
  const h0 = boat.h; passi(120 * 30);
  report({ giro: Math.abs(norm(boat.h - h0)) * R2D, nodi: nodi(), barra: boat.rudderCmd,
           cav: boat.rudderTrim, pilota: game.pilot });
`);

test("la barra mollata torna al cavallino, lo trova da sola, e la prua resta dov'era", async () => {
  const [con, senza] = await Promise.all([GIRO(true), GIRO(false)]);
  assert.ok(senza.giro > 60, `con la barra libera la barca continua a girare (${senza.giro.toFixed(0)}°)`);
  assert.ok(con.giro < 10, `con la barra che tiene la rotta si ferma (${con.giro.toFixed(0)}°)`);
  assert.ok(Math.abs(con.barra - con.cav) < 0.02, "la barra è tornata al cavallino");
  assert.ok(con.cav !== 0, "che si è spostato da solo per compensare l'orzata");
  assert.equal(con.pilota, 0, "e non ha acceso nessun autotimoniere");
});

test("chi tiene la barra comanda; da fermi e col pilota la barra assistita non fa niente", async () => {
  const r = await runInGame(`${BASE}
    windBase = 9; game.auto = true; newWorld("aiuti"); barraAiuto = true;
    passi(120 * 5);
    // tenendo la freccia la barra corre come sempre, 1,15 al secondo
    const b0 = boat.rudderCmd; keys.arrowleft = 1; passi(60); keys.arrowleft = 0;
    const corsa = b0 - boat.rudderCmd;
    // col pilota su rotta la barra è sua
    comando("z"); passi(120 * 3);
    const mollataColPilota = boat.mollata;
    comando("z"); comando("z");
    // da ferma: il cavallino non deve scappare a una banda
    boat.vx = 0; boat.vy = 0; windBase = 0.01; boat.rudderTrim = 0.1; boat.rudderCmd = 0.1;
    boat.yawRate = 0.2; passi(120 * 2);
    report({ corsa, mollataColPilota, cavFermo: boat.rudderTrim });
  `);
  assert.ok(Math.abs(r.corsa - 1.15 * 0.5) < 1e-9, `corsa della barra: ${r.corsa}`);
  assert.equal(r.mollataColPilota, 0);
  assert.equal(r.cavFermo, 0.1);
});

test("una vela in stallo lo si dice a voce, una volta, e solo a vele a mano", async () => {
  const r = await runInGame(`${BASE}
    windBase = 8; newWorld("aiuti"); game.auto = false; passi(120 * 3);
    game.msg = ""; boat.trim = 0; passi(120 * 1);
    const presto = game.msg;
    passi(120 * 3);
    const detto = game.msg;
    game.msg = ""; passi(120 * 5);
    const ridetto = game.msg;
    // a vele automatiche le scotte non sono affar tuo
    game.auto = true; game.msg = ""; passi(120 * 6);
    const auto = game.msg;
    report({ presto, detto, ridetto, auto });
  `);
  assert.equal(r.presto, "", "non subito: una vela passa anche dallo stallo mentre la regoli");
  assert.match(r.detto, /^Randa in stallo — lasca/);
  assert.equal(r.ridetto, "", "una volta sola finché non torna a posto");
  assert.doesNotMatch(r.auto, /stallo|cazzata/);
});

test("un solo selettore comanda gli aiuti: pieni, pochi, nessuno", async () => {
  const r = await runInGame(`${BASE}
    const leggi = () => ({ assist, barraAiuto, avvisiAiuto });
    impostaAiuti("nessuno"); const nessuno = leggi();
    // senza aiuti la vela in stallo non si dice a voce
    game.auto = false; manovra = null; boat.stM = "stallo"; game.msg = "";
    for (let i = 0; i < 600; i++) avvisoVele(1 / 120);
    const zitto = !/scotta|lasca/i.test(game.msg);
    impostaAiuti("pochi"); const pochi = leggi();
    impostaAiuti("7"); const ignoto = leggi();         // il DOM finto risponde "7" a tutto
    report({ nessuno, zitto, pochi, ignoto });
  `);
  assert.deepEqual(r.nessuno, { assist: 1, barraAiuto: false, avvisiAiuto: false });
  assert.ok(r.zitto, "con nessun aiuto l'avviso della vela in stallo tace");
  assert.deepEqual(r.pochi, { assist: 1, barraAiuto: true, avvisiAiuto: true });
  assert.deepEqual(r.ignoto, { assist: 0.55, barraAiuto: true, avvisiAiuto: true },
    "un valore che non si conosce vale come aiuti pieni");
});
