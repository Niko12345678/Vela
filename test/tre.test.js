/* La vista 3D (3d.html, src/3d/): i pezzi che non disegnano.
 *
 * Tre cose da difendere. Che la partita 3D sia la simulazione del gioco
 * e non un'altra fisica: stessa barca, stesso vento, stessa velocità a
 * regime. Che i comandi "da barca vera" facciano quello che dicono —
 * barra a velocità finita, winch più lento col vento, scotte nei limiti.
 * E che il rilievo inventato rispetti la costa della carta: terra sopra
 * l'acqua, mare sotto, così la costa disegnata è quella dell'incaglio.
 *
 * Niente three.js qui: partita.js e terreno.js sono puri apposta.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import * as SIM from "../src/sim/index.js";
import { nuovaPartita, passo, comandi, avanza, PASSO, WINCH_VEL, BARRA_VEL } from "../src/3d/partita.js";
import { grigliaIsola, quotaMassima } from "../src/3d/terreno.js";
import { FLOTTA3D } from "../src/3d/flotta3d.js";

const here = dirname(fileURLToPath(import.meta.url));
const leggi = f => JSON.parse(readFileSync(join(here, "..", "src", "data", f), "utf8"));
const IONIO = leggi("ionian.json"), K = leggi("barche.json").barche.crociera11.k;
const D2R = Math.PI / 180;

/* Tiene la prua di partenza con un timoniere semplice, vele automatiche. */
function navigaDritto(P, secondi){
  const h0 = P.b.h;
  for (let i = 0; i < secondi * 120; i++){
    const err = SIM.norm(h0 - P.b.h);
    P.b.rudderCmd = SIM.clamp(err * 3.4 - P.b.yawRate * 6.5, -1, 1);
    passo(P, {});
  }
}

/* Mare aperto: niente terre e quindi niente ombre di vento, boa lontana. */
const APERTO = { name: "test", isl: [], marks: [{ x: 1e9, y: 1e9 }], ports: [], size: 90000, start: { x: 0, y: 0 } };

test("la partita 3D è la stessa fisica: a regime va alla velocità del polare", () => {
  const P = nuovaPartita({ carta: APERTO, k: K, windBase: 7 });
  P.auto = true;
  navigaDritto(P, 90);
  const v = Math.hypot(P.b.vx, P.b.vy);
  // le raffiche spostano un po' il vento vero: da qui la tolleranza
  const vp = SIM.polarSolve(K, Math.abs(SIM.norm(P.b.h - P.windDirBase)) / D2R, 7).v;
  assert.ok(v > vp * 0.8 && v < vp * 1.25, `velocità ${v.toFixed(2)} contro polare ${vp.toFixed(2)}`);
});

test("si parte come nel 2D: al lasco, con le vele sulla fascia verde", () => {
  const P = nuovaPartita({ carta: IONIO, k: K });
  const twa = Math.abs(SIM.norm(P.b.h - P.windDirBase)) / D2R;
  assert.ok(Math.abs(twa - 0.62 * 180) < 1, `angolo dal vento ${twa}`);
  assert.equal(P.b.trim, P.b.wM.opt);
  assert.equal(P.b.jib, P.b.wJ.opt);
});

test("la barra si muove a velocità finita e resta dove la lasci", () => {
  const P = nuovaPartita({ carta: IONIO, k: K });
  for (let i = 0; i < 60; i++) comandi(P, { barra: 1 }, PASSO);          // mezzo secondo
  assert.ok(Math.abs(P.b.rudderCmd - BARRA_VEL * 0.5) < 1e-9, `barra ${P.b.rudderCmd}`);
  for (let i = 0; i < 600; i++) comandi(P, {}, PASSO);
  assert.ok(Math.abs(P.b.rudderCmd - BARRA_VEL * 0.5) < 1e-9, "mollato il tasto, la barra non torna da sé");
  for (let i = 0; i < 600; i++) comandi(P, { barra: 1 }, PASSO);
  assert.equal(P.b.rudderCmd, 1, "fine corsa");
  comandi(P, { centra: true }, PASSO);
  assert.equal(P.b.rudderCmd, 0);
});

test("il winch cazza più lento quando c'è più vento nella vela, e le scotte restano nei limiti", () => {
  const cazzaUnSecondo = vento => {
    const P = nuovaPartita({ carta: IONIO, k: K, windBase: vento });
    const t0 = P.b.trim;
    for (let i = 0; i < 120; i++) comandi(P, { randa: 1 }, PASSO);
    return t0 - P.b.trim;
  };
  const piano = cazzaUnSecondo(3), forte = cazzaUnSecondo(14);
  assert.ok(piano > 0 && piano <= WINCH_VEL + 1e-9);
  assert.ok(forte < piano * 0.5, `col vento forte ${forte / D2R}° contro ${piano / D2R}°`);
  const P = nuovaPartita({ carta: IONIO, k: K });
  for (let i = 0; i < 2000; i++) comandi(P, { randa: 1, fiocco: 1 }, PASSO);
  assert.equal(P.b.trim, 0); assert.equal(P.b.jib, 0);
  for (let i = 0; i < 2000; i++) comandi(P, { randa: -1, fiocco: -1 }, PASSO);
  assert.equal(P.b.trim, 90 * D2R); assert.equal(P.b.jib, 80 * D2R);
});

test("il tempo vero decide quanti passi: fotogrammi diversi, stessa barca", () => {
  const a = nuovaPartita({ carta: IONIO, k: K }), b = nuovaPartita({ carta: IONIO, k: K });
  for (let i = 0; i < 600; i++) avanza(a, {}, 1 / 60);
  for (let i = 0; i < 400; i++) avanza(b, {}, 1 / 40);
  assert.equal(a.passi, b.passi);
  assert.deepEqual([a.b.x, a.b.y, a.b.h], [b.b.x, b.b.y, b.b.h]);
});

test("il rilievo inventato rispetta la costa: terra sopra l'acqua, mare sotto", () => {
  const isole = nuovaPartita({ carta: IONIO, k: K }).world.islands;
  for (const nome of ["Itaca", "Kastos", "Skorpios"]){
    const is = isole.find(i => i.n === nome);
    const G = grigliaIsola(is);
    let max = -1e9;
    for (let k = 0; k < G.h.length; k++){
      if (G.d[k] > 0) assert.ok(G.h[k] > 0, `${nome}: un punto a terra sta sott'acqua`);
      if (G.d[k] < 0) assert.ok(G.h[k] < 0, `${nome}: un punto in mare sta sopra l'acqua`);
      if (G.h[k] > max) max = G.h[k];
    }
    assert.ok(max <= quotaMassima(is) * 1.2 && max > quotaMassima(is) * 0.3, `${nome}: cima a ${max}`);
  }
});

test("il gioco 2D non carica three.js", () => {
  const leggiSrc = f => readFileSync(join(here, "..", f), "utf8");
  for (const f of ["src/main.js", "src/legacy/game.js", "index.html"])
    assert.ok(!/from\s+["']three["']|src\/3d\//.test(leggiSrc(f)), `${f} tira dentro la vista 3D`);
});

/* La deriva a una vela: stessa fisica, altro carattere. Come in
   test/barche.test.js, niente numeri assoluti: solo il rapporto con lo
   sloop, che è la barca della golden test. */
const DERIVA = FLOTTA3D.deriva.k;

function prova(k, twaDeg, vento, secondi){
  const P = nuovaPartita({ carta: APERTO, k, windBase: vento, windDirBase: 0 });
  P.gusts.length = 0; P.auto = true; P.b.h = twaDeg * D2R;
  const v = [];
  navigaDrittoCon(P, secondi, v);
  return { P, v };
}
function navigaDrittoCon(P, secondi, v){
  const h0 = P.b.h;
  for (let i = 0; i < secondi * 120; i++){
    const err = SIM.norm(h0 - P.b.h);
    P.b.rudderCmd = SIM.clamp(err * 3.4 - P.b.yawRate * 6.5, -1, 1);
    passo(P, {});
    if (i % 120 === 119) v.push(Math.hypot(P.b.vx, P.b.vy));
  }
}

test("la deriva ha tutte le costanti della flotta e naviga senza NaN", () => {
  for (const c of Object.keys(K)) assert.ok(c in DERIVA, `manca ${c}`);
  const { P } = prova(DERIVA, 90, 7, 30);
  assert.ok([P.b.x, P.b.y, P.b.h, P.b.vx, P.b.vy, P.b.heel].every(Number.isFinite));
});

test("la deriva ha una vela sola: il fiocco resta avvolto e non spinge", () => {
  const { P } = prova(DERIVA, 60, 7, 10);
  assert.equal(P.b.jibFurled, true);
  assert.equal(P.b.stJ, "avvolto");
  assert.equal(P.b.luffJ, 0);
});

test("la deriva è pronta: a regime in pochi secondi, molto prima dello sloop", () => {
  const frazione = k => { const { v } = prova(k, 90, 7, 60); return v[4] / v[v.length - 1]; };
  const d = frazione(DERIVA), s = frazione(K);
  assert.ok(d > 0.9, `dopo 5 s la deriva è al ${(d * 100).toFixed(0)}%`);
  assert.ok(s < 0.75, `dopo 5 s lo sloop è al ${(s * 100).toFixed(0)}%`);
});

test("la deriva sbanda prima dello sloop, e con vento fresco vuole la mano di terzaroli", () => {
  const d = prova(DERIVA, 60, 7, 40).P.b.heel, s = prova(K, 60, 7, 40).P.b.heel;
  assert.ok(Math.abs(d) > 1.5 * Math.abs(s), `deriva ${d.toFixed(2)}, sloop ${s.toFixed(2)}`);
  assert.ok(Math.abs(prova(DERIVA, 60, 11, 40).P.b.heel) > 0.62, "a 11 m/s, tutta randa è troppa tela");
});

test("la deriva gira più stretta dello sloop", () => {
  const virata = k => {
    const { P } = prova(k, 90, 7, 30);
    const h0 = P.b.h;
    for (let i = 0; i < 4 * 120; i++){ P.b.rudderCmd = -1; passo(P, {}); }
    return Math.abs(SIM.norm(P.b.h - h0));
  };
  const d = virata(DERIVA), s = virata(K);
  assert.ok(d > s * 1.3, `in 4 s la deriva gira di ${(d / D2R).toFixed(0)}°, lo sloop di ${(s / D2R).toFixed(0)}°`);
});

test("la deriva non è più veloce dello sloop al lasco, ma lo tiene con poco vento", () => {
  const vel = (k, twa, w) => { const { v } = prova(k, twa, w, 60); return v[v.length - 1]; };
  assert.ok(vel(DERIVA, 90, 7) < vel(K, 90, 7), "al traverso con 7 m/s vince lo sloop");
  assert.ok(vel(DERIVA, 90, 4) > vel(K, 90, 4) * 0.85, "con 4 m/s la deriva gli sta vicino");
});
