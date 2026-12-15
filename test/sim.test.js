/* src/sim/ — la simulazione pura.
 *
 * Tre cose da difendere. Che si possa importare da sola, come modulo vero,
 * senza harness né DOM finto: è il nodo che teneva tutto dentro game.js.
 * Che resti pura (CLAUDE.md, regola 3): niente DOM, niente Date, niente
 * Math.random, nessun import da render/ o ui/. E che dica esattamente le
 * stesse cose che il gioco vede attraverso i suoi involucri, barca per
 * barca: se le due strade si separano, una delle due ha smesso di essere
 * la simulazione.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import * as SIM from "../src/sim/index.js";
import { runInGame } from "./harness.js";

const here = dirname(fileURLToPath(import.meta.url));
const DIR = join(here, "..", "src", "sim");
const FLOTTA = JSON.parse(readFileSync(join(here, "..", "src", "data", "barche.json"), "utf8"));

test("src/sim resta puro: niente DOM, orologio, caso né import da fuori", () => {
  const vietati = [
    [/\bdocument\b|\bwindow\b|\blocalStorage\b|\bgetComputedStyle\b/, "DOM"],
    [/\bDate\b|\bperformance\b|\brequestAnimationFrame\b/, "orologio"],
    [/Math\.random/, "Math.random"],
    [/\bglobalThis\b/, "globalThis"]
  ];
  const file = readdirSync(DIR).filter(f => f.endsWith(".js"));
  assert.ok(file.length >= 3, "src/sim/ deve contenere i moduli estratti");
  for (const f of file) {
    // i commenti possono parlare di ciò che il codice non deve fare
    const codice = readFileSync(join(DIR, f), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    for (const [re, cosa] of vietati)
      assert.ok(!re.test(codice), `${f} usa ${cosa}`);
    for (const [, da] of codice.matchAll(/\bfrom\s+["']([^"']+)["']/g))
      assert.ok(da.startsWith("./"), `${f} importa ${da}: src/sim importa solo da sé`);
    assert.ok(!/\bimport\s*\(/.test(codice), `${f} usa un import dinamico`);
  }
});

test("la barca è un argomento: due scafi nello stesso istante, senza toccarli", () => {
  const kG = Object.freeze({ ...FLOTTA.barche.gozzo.k });
  const kC = Object.freeze({ ...FLOTTA.barche.crociera11.k });
  const g = SIM.polarSolve(kG, 90, 7), c = SIM.polarSolve(kC, 90, 7);
  assert.ok(c.v > g.v, `lo sloop deve battere il gozzo al traverso (${c.v} contro ${g.v})`);
  assert.ok(g.sco > c.sco, "il gozzo scarroccia più dello sloop");
  // chiamato di nuovo dopo l'altro scafo, il primo risultato non cambia
  assert.deepEqual(SIM.polarSolve(kG, 90, 7), g);
});

test("il gioco e src/sim dicono gli stessi numeri, per ogni barca", async () => {
  const r = await runInGame(`
    const out = {};
    for (const id of Object.keys(FLOTTA.barche)) {
      setBarca(id);
      out[id] = { p: [polarSolve(45, 7), polarSolve(150, 11)],
                  t: [bestTrim(0.7, 90*D2R, false), bestTrim(-2.4, 80*D2R, true)],
                  a: [aeroC(0.4, false), sailAback(1.1, 0.3)] };
    }
    report(out);
  `);
  for (const [id, b] of Object.entries(FLOTTA.barche)) {
    const k = b.k;
    assert.deepEqual(r[id], {
      p: [SIM.polarSolve(k, 45, 7), SIM.polarSolve(k, 150, 11)],
      t: [SIM.bestTrim(k, 0.7, 90 * SIM.D2R, false), SIM.bestTrim(k, -2.4, 80 * SIM.D2R, true)],
      a: [SIM.aeroC(k, 0.4, false), SIM.sailAback(k, 1.1, 0.3)]
    }, `la barca ${id} vede numeri diversi nel gioco e in src/sim`);
  }
});

/* La fisica (`passo`, src/sim/fisica.js) gira da sola: niente gioco, niente
   carta, niente orologio. Il vento, il fondo e gli avvisi glieli passa chi
   la chiama. Qui la si fa andare a fianco del gioco, sulla stessa barca e
   con gli stessi ingressi, e si pretende la stessa barca bit per bit:
   l'involucro `physics()` di game.js non deve aggiungere né togliere
   niente a quello che fa il modulo. */
const NAVIGA = (k, barca, sec) => {
  const avvisi = [];
  const ing = {
    vento: { from: 0, spd: 7 }, corrente: { x: 0, y: 0 },
    fondo: () => -1000, versoMare: () => ({ x: 0, y: -1 }),
    raggio: 1e9, auto: true, assist: 0.55,
    avvisa: t => avvisi.push(t), puoAvvisare: () => true
  };
  for (let i = 0; i < sec * 120; i++) {
    const h = barca.h;
    barca.wM = SIM.bestTrim(k, barca.beta, 90 * SIM.D2R, false);
    barca.wJ = SIM.bestTrim(k, barca.beta, 80 * SIM.D2R, true);
    SIM.passo(k, barca, ing, 1 / 120);
    barca.h = h;                       // rotta bloccata, come steady()
  }
  return avvisi;
};

test("la fisica gira da sola e fa la stessa barca del gioco", async () => {
  const r = await runInGame(`
    world = { islands: [], marks: [{x:1e9,y:1e9}], ports: [], shade: [],
              size: 1e9, start: {x:0,y:0}, name: "test" };
    windBase = 7; windDirBase = 0; gusts = []; streaks = []; assist = 0.55;
    // vento fermo: niente meteo che gira col pomeriggio, niente raffiche
    windAt = () => ({ from: 0, spd: 7 });
    const out = {};
    for (const id of ["gozzo", "crociera11"]) {
      setBarca(id);
      boat.x=0; boat.y=0; boat.vx=0; boat.vy=0; boat.h=90*D2R; boat.heel=0;
      boat.yawRate=0; boat.rudder=0; boat.rudderCmd=0; boat.beta=0; boat.wake=[];
      game.auto = true; game.msgT = 99;
      for (let i = 0; i < 60*120; i++) {
        const h = boat.h; trimWindows(); physics(1/120); boat.h = h;
      }
      out[id] = { x: boat.x, y: boat.y, vx: boat.vx, vy: boat.vy, heel: boat.heel };
    }
    report(out);
  `);
  const kn = {};
  for (const id of ["gozzo", "crociera11"]) {
    const k = FLOTTA.barche[id].k;
    const b = { x: 0, y: 0, vx: 0, vy: 0, h: 90 * SIM.D2R, trim: 45 * SIM.D2R, jib: 35 * SIM.D2R,
                rudder: 0, rudderCmd: 0, rudderTrim: 0, yawRate: 0, boomSide: 1,
                boomDraw: Math.PI, jibDraw: Math.PI, jibSide: 1, butterfly: false,
                jibFurled: false, jibBack: false, spi: false, spiLimp: false, reef: 0,
                stuck: 0, spPrec: 0, sbanda: 0, gtime: 0, heel: 0, beta: 0, grounded: 0 };
    NAVIGA(k, b, 60);
    assert.deepEqual({ x: b.x, y: b.y, vx: b.vx, vy: b.vy, heel: b.heel }, r[id],
      `la barca ${id} va diversamente nel gioco e in src/sim/fisica.js`);
    kn[id] = Math.hypot(b.vx, b.vy) * 1.94384;
  }
  assert.ok(kn.crociera11 > kn.gozzo,
    `al traverso lo sloop deve battere il gozzo (${kn.crociera11.toFixed(2)} contro ${kn.gozzo.toFixed(2)} kn)`);
});

/* Il vento (src/sim/vento.js) e la costa (src/sim/costa.js) girano da soli:
   le isole, le raffiche e l'ombra arrivano come argomenti. Sulla carta vera,
   col meteo acceso, il gioco e il modulo devono dire lo stesso vento in
   ogni punto, e la stessa ombra costruita dalle stesse isole. */
test("vento e ombra: il gioco e src/sim dicono lo stesso vento", async () => {
  const r = await runInGame(`
    newWorld("vento"); meteoDin = true; game.t = 7777.5;
    const punti = [];
    for (let i = 0; i < 300; i++)
      punti.push([world.start.x + (i % 20 - 10) * 400, world.start.y + ((i / 20 | 0) - 7) * 400]);
    report({ islands: world.islands, shade: world.shade, gusts, shadeDir,
             fondo: ventoAl(game.t), meteo: { ora: oraHDi(game.t), fasi: meteoFasi, giorno: GIORNO },
             base: [windBase, windDirBase], punti, venti: punti.map(([x, y]) => windAt(x, y)) });
  `);
  assert.deepEqual(SIM.buildShade(r.islands), r.shade, "l'ombra della carta non è quella del gioco");
  const f = SIM.ventoDiFondo(7777.5, r.base[0], r.base[1], r.meteo);
  assert.deepEqual(f, r.fondo, "il vento di fondo non è quello del gioco");
  const venti = r.punti.map(([x, y]) => SIM.ventoLocale(f.from, f.spd, r.gusts, r.shade, r.shadeDir, x, y));
  assert.deepEqual(venti, r.venti, "il vento in qualche punto non è quello del gioco");
  // e l'ombra c'è davvero: almeno un punto sottovento a una terra ha meno vento
  assert.ok(venti.some(v => v.spd < f.spd * 0.7), "nessun punto in ombra: la prova non prova niente");
});

/* Bordi e consiglio di rotta (src/sim/bordi.js, src/sim/consiglio.js)
   girano da soli: la barca arriva come polare memorizzato, la carta come
   isole, vento e corrente come funzioni. */
test("bordi e consiglio girano da soli, e il gioco dice le stesse andature", async () => {
  const r = await runInGame(`
    const out = {};
    for (const id of ["gozzo", "cutter15"]) { setBarca(id); out[id] = andature(7); }
    report(out);
  `);
  for (const id of ["gozzo", "cutter15"]) {
    const P = SIM.polareMemo(FLOTTA.barche[id].k);
    assert.deepEqual(P.andature(7), r[id], `la barca ${id} ha andature diverse nel gioco e in src/sim`);
  }
  // un'isola quadrata fra partenza e arrivo, vento da nord: il consiglio la
  // gira, e ogni tratta che propone sta in acqua
  const lato = 600, p = [-lato, -lato, lato, -lato, lato, lato, -lato, lato];
  const isola = { n: "", l: null, p, x0: -lato, y0: -lato, x1: lato, y1: lato, hw: 60 };
  const amb = { P: SIM.polareMemo(FLOTTA.barche.crociera11.k), isole: [isola],
                vento: () => ({ from: 0, spd: 7 }), corrente: () => ({ x: 0, y: 0 }), t0: 0 };
  const c = SIM.consigliaRotta(amb, -3000, 0, 3000, 0);
  assert.ok(c && c.punti.length >= 2, "attorno a un'isola serve almeno un punto in più dell'arrivo");
  let da = c.da;
  for (const q of c.punti) {
    assert.ok(SIM.consMareLibero(amb, da, q, false, false), "una tratta del consiglio passa sull'isola");
    da = q;
  }
  assert.ok(c.totale > 6000, "girare l'isola deve costare più della linea dritta");
});
