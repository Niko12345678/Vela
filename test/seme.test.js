/* Il seme: la stessa parola rifà la stessa navigazione.
 *
 * Fino a qui le raffiche e i tratteggi pescavano da Math.random, quindi due
 * partite con la stessa carta non erano mai la stessa partita: il vento
 * cambiava sotto la barca. Ora pescano da due flussi ricavati dal seme
 * (src/sim/caso.js), e questi collaudi difendono tre cose: che lo stesso
 * seme dia le stesse raffiche, che i tratteggi — grafica — non possano
 * cambiare il vento, e che una navigazione intera, fotogramma per
 * fotogramma, si rifaccia identica fino all'ultima cifra.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as SIM from "../src/sim/index.js";
import { runInGame } from "./harness.js";

test("hashStr e mulberry32 non cambiano: firmano i salvataggi e fanno le carte", () => {
  // FNV-1a: valori noti. Se si muovono, ogni codice di salvataggio già
  // copiato da qualcuno smette di passare la verifica della firma.
  assert.equal(SIM.hashStr(""), 2166136261);
  assert.equal(SIM.hashStr("a"), 0xe40c292c);
  const r = SIM.mulberry32(1);
  // presi dalla versione di game.js prima dell'estrazione
  assert.deepEqual([r(), r(), r()],
                   [0.6270739405881613, 0.002735721180215478, 0.5274470399599522]);
});

test("un flusso per canale: stesso seme, stessi numeri; altro canale, altri", () => {
  const pesca = (s, c) => { const r = SIM.flusso(s, c); return [r(), r(), r(), r()]; };
  assert.deepEqual(pesca("mantova", "raffiche"), pesca("mantova", "raffiche"));
  assert.notDeepEqual(pesca("mantova", "raffiche"), pesca("mantova", "tratteggi"));
  assert.notDeepEqual(pesca("mantova", "raffiche"), pesca("verona", "raffiche"));
  // la forma è quella che meteo e marea usavano già: "seme|canale"
  assert.deepEqual(pesca("x", "meteo"),
    (() => { const r = SIM.mulberry32(SIM.hashStr("x|meteo")); return [r(), r(), r(), r()]; })());
});

test("una raffica pesca cinque numeri, sempre nello stesso ordine", () => {
  let n = 0;
  const contatore = () => { n++; return 0.5; };
  const g = SIM.nuovaRaffica(contatore, 100, 200, 0, 1, true);
  assert.equal(n, 5, "x, y, raggio, forza, rotazione");
  assert.deepEqual(g, { x: 100, y: 200, r: 370, s: (0.14 + 0.5 * 0.32) * 1, sh: 0, life: 0 });
});

test("stesso seme, stesse raffiche; e i tratteggi non toccano il vento", async () => {
  const r = await runInGame(`
    const foto = () => gusts.map(g => [g.x, g.y, g.r, g.s, g.sh]);
    newWorld("prova"); const a = foto(), nuovaA = newGust(false);
    newWorld("altra"); const b = foto();
    newWorld("prova"); const c = foto();
    // una finestra più grande fa nascere più tratteggi: il vento non deve accorgersene
    for (let i = 0; i < 500; i++) spawnStreak(false);
    const nuovaC = newGust(false);
    report({ a, b, c, nuovaA, nuovaC });
  `);
  assert.deepEqual(r.a, r.c, "la stessa parola deve rifare le stesse raffiche");
  assert.notDeepEqual(r.a, r.b, "una parola diversa deve dare raffiche diverse");
  assert.deepEqual(r.nuovaA, r.nuovaC, "i tratteggi hanno cambiato la raffica successiva");
});

test("la stessa navigazione, rifatta, è identica fino all'ultima cifra", async () => {
  // Due partite separate, stesso seme e stessi comandi, col vento vivo e le
  // raffiche accese: un minuto di gioco vero, disegno compreso.
  //
  // L'orologio non si tocca: il primo fotogramma dura quanto il tempo
  // **vero** passato fra il caricamento e la sonda, quindi le due partite
  // fanno un numero di passi diverso a ogni fotogramma. Col passo fisso non
  // importa — si confrontano al passo 7200, non al fotogramma 1800 — ed è
  // proprio quello che questo collaudo vuole vedere. Prima del passo fisso
  // le due partite si separavano alla quinta cifra.
  const naviga = () => runInGame(`
    helpEl.classList.remove("on"); tut.on = false;
    meteoDin = true; newWorld("replay");
    game.auto = true; game.pilot = 2;
    passiFatti = 0; passoAcc = 0;
    const passo = passoLogico; let foto = null;
    passoLogico = dt => { passo(dt); if (passiFatti === 7200) foto = {
      x: boat.x, y: boat.y, h: boat.h, vx: boat.vx, vy: boat.vy, t: game.t,
      raffiche: gusts.map(g => [g.x, g.y]) }; };
    while (!foto) tick(1);
    report(foto);
  `);
  const [uno, due] = [await naviga(), await naviga()];
  assert.ok(uno.t > 50, `il tempo deve essere passato davvero (t = ${uno.t})`);
  assert.ok(Math.hypot(uno.vx, uno.vy) > 0.5, "la barca deve essersi mossa");
  assert.deepEqual(uno, due);
});
