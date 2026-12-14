/* Le raffiche rinascono attorno alla barca, non attorno alla telecamera.
 *
 * Una raffica che si allontana troppo viene sostituita da una nuova,
 * sopravvento. Prima "troppo" voleva dire oltre `viewRadius()+2200` dalla
 * telecamera: dipendeva da zoom e finestra, cioè dal disegno, e su una
 * partita lunga lo stesso seme con uno zoom diverso dava un altro vento.
 * Ora è una distanza fissa dalla barca (`RAFFICHE_RAGGIO`), e questi
 * collaudi pretendono che lo zoom non conti più niente.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as SIM from "../src/sim/index.js";
import { runInGame } from "./harness.js";

/* Dieci minuti simulati a 16×, mare aperto e vento forte: abbastanza
   perché le raffiche facciano in tempo a uscire e rinascere. */
const navigaConZoom = zoom => runInGame(`
  helpEl.classList.remove("on"); tut.on = false;
  newWorld("raffiche");                          // pianta i flussi del seme
  world = { islands: [], marks: [{x:1e9,y:1e9}], ports: [], shade: [], size: 90000,
            start: {x:0,y:0}, name: "mare aperto" };
  windBase = 12; windDirBase = 0; meteoDin = false;
  boat.x=0;boat.y=0;boat.vx=0;boat.vy=0;boat.h=100*D2R;boat.heel=0;boat.yawRate=0;
  game.auto=true;game.pilot=2;game.pilotTgt=boat.h;game.t=0;game.msgT=99;
  cam.x=0;cam.y=0;
  gusts=[];for(let i=0;i<14;i++)gusts.push(newGust(true));
  game.zoom = ${zoom}; timeScale = 16; passiFatti = 0; passoAcc = 0;
  let rinate = 0, prima = gusts.slice();
  const passo = passoLogico; let foto = null;
  passoLogico = dt => { passo(dt);
    for (let i = 0; i < gusts.length; i++) if (gusts[i] !== prima[i]) rinate++;
    prima = gusts.slice();
    if (passiFatti === 72000) foto = {
    x: boat.x, y: boat.y, vx: boat.vx, raffiche: gusts.map(g => [g.x, g.y, g.r]) }; };
  while (!foto) tick(1);
  report({ foto, rinate });
`);

test("lo zoom non cambia il vento: le raffiche rinascono attorno alla barca", async () => {
  const vicino = await navigaConZoom(9), lontano = await navigaConZoom(1.1);
  assert.ok(vicino.rinate > 5, `in dieci minuti qualche raffica deve rinascere (${vicino.rinate})`);
  assert.deepEqual(lontano.foto, vicino.foto);
});

test("una raffica rinasce solo oltre il raggio, e rinasce sopravvento", () => {
  const rng = SIM.flusso("prova", "raffiche");
  const R = SIM.RAFFICHE_RAGGIO;
  // vento da nord: le raffiche scendono verso sud, la barca è all'origine
  const dentro = { x: 0, y: R - 10, r: 300, s: 0.2, sh: 0, life: 5 };
  const fuori  = { x: 0, y: R + 10, r: 300, s: 0.2, sh: 0, life: 5 };
  const raffiche = [dentro, fuori];
  SIM.derivaRaffiche(raffiche, rng, 0, 0, 0, 7, 1, 0);   // dt = 0: niente deriva
  assert.equal(raffiche[0], dentro, "dentro il raggio resta la stessa");
  assert.notEqual(raffiche[1], fuori, "fuori dal raggio è sostituita");
  assert.equal(raffiche[1].life, 0);
  assert.ok(raffiche[1].y < 0, "la nuova nasce sopravvento, cioè a nord");
  assert.ok(Math.hypot(raffiche[1].x, raffiche[1].y) < R, "e dentro il raggio");
});

test("le raffiche vanno alla deriva col vento, al 55% della sua velocità", () => {
  const g = { x: 0, y: 0, r: 300, s: 0.2, sh: 0, life: 0 };
  SIM.derivaRaffiche([g], SIM.flusso("x", "raffiche"), 0, 0, 0, 10, 1, 2);
  assert.ok(Math.abs(g.x) < 1e-9);
  assert.ok(Math.abs(g.y - 11) < 1e-9, `vento da nord a 10 m/s per 2 s: 11 m verso sud (${g.y})`);
  assert.equal(g.life, 2);
});
