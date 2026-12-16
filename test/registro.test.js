/* Il registro dei comandi: una partenza più quello che ha fatto il timoniere
 * rifà la stessa navigazione, cifra per cifra.
 *
 * Il registro non guarda i gesti ma i controlli che i gesti cambiano
 * (src/legacy/game.js, «registro dei comandi»). Il collaudo grosso passa
 * quindi da tutte le strade di comando che il gioco ha oggi — tasti tenuti,
 * comandi al colpo, rotella, cursore del vento, cambio di barca, pad del
 * timone, manovra assistita — registra, e rigioca in un'altra partita a un
 * altro ritmo, con la tastiera vera che prova a mettersi in mezzo. Se un
 * giorno nasce un comando nuovo che il registro non vede, è qui che deve
 * comparire, prima che lo scopra un fantasma che va a sbattere.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as SIM from "../src/sim/index.js";
import { runInGame } from "./harness.js";

test("tasti tenuti: da oggetto a numero e ritorno", () => {
  const m = SIM.mascheraTasti({ arrowleft: 1, q: 1, shift: 1, z: 1 });
  const t = SIM.tastiDaMaschera(m);
  assert.equal(t.arrowleft, 1); assert.equal(t.q, 1); assert.equal(t.shift, 1);
  assert.equal(t.arrowright, 0);
  assert.equal(t.z, undefined, "Z agisce al colpo: non è un tasto tenuto");
  assert.equal(SIM.mascheraTasti(t), m);
});

test("le differenze sono esatte: un valore uguale non si scrive, uno diverso sì", () => {
  assert.equal(SIM.differenze({ a: 1, m: null }, { a: 1, m: null }), null);
  assert.deepEqual(SIM.differenze({ a: 1, b: 2 }, { a: 1, b: 3 }), { b: 3 });
  assert.deepEqual(SIM.differenze({ m: { t: 1 } }, { m: { t: 2 } }), { m: { t: 2 } });
  assert.deepEqual(SIM.differenze({ a: 0 }, { a: -0 }), { a: -0 }, "anche lo zero col segno");
});

test("un generatore si riprende da dove era: le raffiche dopo una fotografia", () => {
  const f = SIM.flusso("vela", "raffiche");
  for (let i = 0; i < 1000; i++) f();
  const g = SIM.mulberry32(f.stato());
  for (let i = 0; i < 50; i++) assert.equal(g(), f());
});

/* La partita registrata. Comincia a metà — il registro nasce da
   resetBoat() dopo cinque secondi di raffiche già pescate — e poi prova
   ogni strada di comando, a vento vivo, al ritmo 4×. */
const REGISTRA = `
  helpEl.classList.remove("on"); tut.on = false;
  mapMode = "ionio"; meteoDin = true; newWorld("registro");
  timeScale = 4; tick(80);
  resetBoat();                                       // il registro comincia qui
  barraAiuto = false;                                // barra libera: la tiene il timoniere (casella del menù)
  const premi = (k, n) => { keys[k] = 1; tick(n); keys[k] = 0; };
  tick(120);
  premi("arrowleft", 40);                            // barra con le frecce
  // le vele partono a mano (game.auto è falso di serie): scotte con la rotella e coi tasti
  rotella({ deltaY: 300, deltaX: -200, deltaMode: 0, offsetX: 700, offsetY: 400 });  // randa e fiocco con la rotella
  premi("q", 30);                                    // fiocco
  keys.shift = 1; premi("arrowdown", 20); keys.shift = 0;   // le due scotte insieme
  comando("x");                                      // una mano di terzaroli
  tick(200);
  windBase = 9;                                      // il cursore del vento scrive questo
  comando("t");                                      // vele di nuovo automatiche
  comando("z");                                      // autotimoniere su rotta
  premi("arrowright", 50);                           // che sposta la rotta impostata
  tick(300);
  comando("z"); comando("z");                        // a vento, poi barra libera
  comando("o");                                      // la manovra assistita
  tick(600);
  setBarca("gozzo");                                 // cambio di barca
  joy.on = true; timoneBarra(0.4); tick(100); joy.on = false;   // il pad del timone
  comando(" ");                                      // barra dritta
  premi(",", 40);                                    // il cavallino
  barraAiuto = true;                                 // e di nuovo la barra che tiene la rotta
  premi("arrowleft", 20); tick(200);
  const reg = registroCorrente();
  report({ reg: JSON.stringify(reg),
           foto: [boat.x, boat.y, boat.h, boat.vx, boat.vy, boat.trim, boat.jib,
                  boat.rudderCmd, boat.rudderTrim, boat.reef, game.pilot, game.t, barcaId,
                  gusts.map(g => [g.x, g.y])] });
`;

const rigiocaE = (reg, ritmo, dopo = "") => runInGame(`
  helpEl.classList.remove("on"); tut.on = false;
  timeScale = ${ritmo};
  const reg = ${reg};
  const ok = rigioca(reg);
  // la tastiera vera prova a governare: durante il rigioco non deve contare
  keys["arrowleft"] = 1; comando("z"); comando("x");
  const p0 = passiFatti; let foto = null;
  const passo = passoLogico;
  passoLogico = dt => { passo(dt);
    if (passiFatti - p0 === reg.n && !foto) foto = [boat.x, boat.y, boat.h, boat.vx, boat.vy,
      boat.trim, boat.jib, boat.rudderCmd, boat.rudderTrim, boat.reef, game.pilot, game.t, barcaId,
      gusts.map(g => [g.x, g.y])]; };
  while (!foto) tick(1);
  keys["arrowleft"] = 0;
  ${dopo}
  report({ ok, foto, finito: rigioco === null, tastiVeri: tasti === keys, registra: !!registro });
`);

test("una partita registrata, rigiocata a un altro ritmo, è identica fino all'ultima cifra", async () => {
  const a = await runInGame(REGISTRA);
  const reg = JSON.parse(a.reg);
  assert.ok(reg.n > 10000, `il registro deve coprire la partita (${reg.n} passi)`);
  // ogni controllo toccato dalla partita deve comparire nel registro almeno una volta
  const visti = new Set(reg.eventi.flatMap(e => Object.keys(e.c || {})));
  for (const c of ["rudderCmd", "trim", "jib", "reef", "auto", "pilot", "pilotTgt",
                   "windBase", "manovra", "barca", "joyOn", "barraAiuto"])
    assert.ok(visti.has(c), `il registro non ha visto cambiare ${c}`);
  assert.ok(reg.eventi.some(e => "k" in e), "e deve aver visto i tasti tenuti");
  assert.ok(a.reg.length < 60000, `e restare piccolo: ${a.reg.length} byte`);
  const b = await rigiocaE(a.reg, 16);
  assert.ok(b.ok, "il registro deve essere accettato");
  assert.deepEqual(b.foto, a.foto);
});

test("finito il registro la barca torna a chi sta alla tastiera, e si registra di nuovo", async () => {
  const a = await runInGame(REGISTRA);
  const b = await rigiocaE(a.reg, 2, "tick(3);");
  assert.ok(b.finito, "il rigioco deve chiudersi da solo");
  assert.ok(b.tastiVeri, "la tastiera vera deve tornare a governare");
  assert.ok(b.registra, "e da lì ricomincia un registro nuovo");
});

test("un registro storto viene rifiutato senza toccare la partita", async () => {
  const r = await runInGame(`
    const x = boat.x;
    report({ nulla: rigioca(null), versione: rigioca({ v: 99, foto: {}, eventi: [] }),
             senzaEventi: rigioca({ v: 1, foto: {} }), ferma: boat.x === x, rigioco });
  `);
  assert.deepEqual(r, { nulla: false, versione: false, senzaEventi: false, ferma: true, rigioco: null });
});
