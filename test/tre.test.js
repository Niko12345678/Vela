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
