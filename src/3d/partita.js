/* La partita della vista 3D: la stessa simulazione del gioco 2D
   (src/sim/), guidata con comandi "da barca vera" invece che dai tasti
   del gioco.

   Non è una seconda fisica. Ogni passo fa quello che fa `simPasso` in
   src/legacy/game.js — vento di fondo, raffiche alla deriva, finestre di
   regolazione, `passo` — con lo stesso passo fisso di 1/120 s. Cambiano
   solo i comandi:

   - la barra si sposta a velocità finita finché tieni il tasto, e resta
     dove la lasci (la stai tenendo in mano); Spazio la riporta al centro;
   - le scotte si cazzano a scatti come su un winch, più lente quanto più
     vento apparente c'è nella vela, e si lascano svelte;
   - niente barra che tiene la rotta né autotimoniere: se vuoi andare
     dritto la barca orziera va tenuta.

   Modulo puro, senza three.js né DOM: lo prova il collaudo in Node.      */
import * as SIM from "../sim/index.js";
import { riquadro } from "./terreno.js";

const { D2R, clamp, norm, dv, angOf } = SIM;
export const PASSO = 1 / 120;

/* Ritmo dei comandi. La barra va da un fine corsa all'altro in poco più
   di due secondi; il winch cazza 14°/s a vela scarica e la metà con
   6 m/s di vento apparente; lascare è sempre svelto. */
export const BARRA_VEL = 0.9;
export const WINCH_VEL = 14 * D2R;
export const LASCA_VEL = 26 * D2R;
export const RANDA_MAX = 90 * D2R, FIOCCO_MAX = 80 * D2R;

/* Il mondo di una carta vera, con la stessa forma che ha in game.js
   (`realWorld`): isole con riquadro e ampiezza delle secche, ombre. */
export function mondoDaCarta(C){
  const islands = C.isl.map(o => {
    const p = o.p.slice(), r = riquadro(p);
    const hw = clamp(Math.min(r.x1 - r.x0, r.y1 - r.y0) * 0.13, 18, 150);
    return { n: o.n || "", l: o.l || null, p, ...r, hw };
  });
  return { islands, marks: C.marks.map(m => ({ x: m.x, y: m.y, n: m.n })),
           ports: C.ports.map(o => ({ n: o.n, x: o.x, y: o.y })),
           shade: SIM.buildShade(islands), geo: C.geo,
           size: C.size, start: C.start, name: C.name };
}

export function barcaNuova(){
  return { x: 0, y: 0, vx: 0, vy: 0, h: 0,
    trim: 45 * D2R, jib: 35 * D2R, rudder: 0, rudderCmd: 0, rudderTrim: 0, yawRate: 0,
    boomSide: 1, boomDraw: Math.PI, jibDraw: Math.PI, jibSide: 1, butterfly: false,
    jibFurled: false, jibBack: false, spi: false, spiLimp: false, reef: 0,
    stuck: 0, spPrec: 0, sbanda: 0, gtime: 0,
    wM: { opt: 0, lo: 0, hi: 90 * D2R, maxT: 90 * D2R },
    wJ: { opt: 0, lo: 0, hi: 80 * D2R, maxT: 80 * D2R },
    heel: 0, luff: 0, luffJ: 0, aoa: 0, aoaJ: 0, balance: 0, beta: 0, grounded: 0,
    stM: "", stJ: "" };
}

function finestre(P){
  const b = P.b;
  b.wM = SIM.bestTrim(P.k, b.beta, RANDA_MAX, false);
  b.wJ = SIM.bestTrim(P.k, b.beta, FIOCCO_MAX, true);
}

export function ventoQui(P){
  const v = SIM.ventoDiFondo(P.t, P.windBase, P.windDirBase, null);
  return SIM.ventoLocale(v.from, v.spd, P.gusts, P.world.shade,
                         dv(P.windDirBase + Math.PI), P.b.x, P.b.y);
}

/* Vento apparente nel sistema della barca: velocità e angolo dalla prua
   (positivo da dritta), come `beta` della fisica. */
export function apparente(P, w = ventoQui(P)){
  const b = P.b, wv = dv(w.from + Math.PI);
  const Ax = wv.x * w.spd - b.vx, Ay = wv.y * w.spd - b.vy;
  return { spd: Math.hypot(Ax, Ay), beta: norm(norm(angOf(Ax, Ay) + Math.PI) - b.h) };
}

/* Una partita nuova sulla carta `C` (il JSON di src/data), con la barca
   `k`. Si parte come nel 2D: al lasco, dal lato con più acqua davanti,
   con le scotte già sulla fascia verde. */
export function nuovaPartita({ carta, k, windBase = 7, windDirBase = 200 * D2R, seme = "vela3d" }){
  const world = mondoDaCarta(carta);
  const P = { k, world, b: barcaNuova(), gusts: [], rng: SIM.flusso(seme, "raffiche"),
              t: 0, acc: 0, windBase, windDirBase, auto: false, next: 0,
              msg: "", msgT: 0, passi: 0 };
  const b = P.b;
  b.x = world.start.x; b.y = world.start.y;
  b.jibFurled = !k.SAIL_JIB;                 // la deriva ha una vela sola
  for (let i = 0; i < 14; i++)
    P.gusts.push(SIM.nuovaRaffica(P.rng, b.x, b.y, windDirBase, 1, true));
  const cand = [norm(windDirBase + Math.PI * 0.62), norm(windDirBase - Math.PI * 0.62)];
  let bs = -1e9;
  for (const h of cand){
    const d = dv(h);
    let worst = 1e9;
    for (const r of [200, 400, 700])
      worst = Math.min(worst, -SIM.landDepth(world.islands, b.x + d.x * r, b.y + d.y * r));
    if (worst > bs){ bs = worst; b.h = h; }
  }
  b.beta = apparente(P).beta;
  finestre(P);
  b.trim = b.wM.opt; b.jib = b.wJ.opt;
  return P;
}

export function avvisa(P, t){ P.msg = t; P.msgT = 3.5; }

/* I comandi di un passo. `inp`: barra -1/0/+1 (verso dove giri), randa e
   fiocco +1 cazza / -1 lasca, centra (barra al centro). */
export function comandi(P, inp, dt){
  const b = P.b;
  if (inp.centra) b.rudderCmd = 0;
  else if (inp.barra) b.rudderCmd = clamp(b.rudderCmd + inp.barra * BARRA_VEL * dt, -1, 1);
  if (P.auto) return;
  const As = apparente(P).spd;
  const winch = WINCH_VEL / (1 + (As / 6) ** 2);   // più vento nella vela, più fatica
  const scotta = (v, dir, max) => clamp(v - (dir > 0 ? winch : -LASCA_VEL) * dt * Math.abs(dir), 0, max);
  if (inp.randa) b.trim = scotta(b.trim, inp.randa, RANDA_MAX);
  if (inp.fiocco) b.jib = scotta(b.jib, inp.fiocco, FIOCCO_MAX);
}

/* Un passo logico: stesso ordine di `simPasso` nel gioco 2D. */
export function passo(P, inp, dt = PASSO){
  P.t += dt;
  comandi(P, inp, dt);
  SIM.derivaRaffiche(P.gusts, P.rng, P.b.x, P.b.y, P.windDirBase, P.windBase, 1, dt);
  finestre(P);
  const isl = P.world.islands;
  SIM.passo(P.k, P.b, {
    vento: ventoQui(P),
    fondo: (x, y) => SIM.landDepth(isl, x, y),
    versoMare: (x, y) => SIM.seaward(isl, x, y),
    raggio: P.world.size * 0.52,
    auto: P.auto, assist: 1,
    avvisa: t => avvisa(P, t), puoAvvisare: () => P.msgT <= 0
  }, dt);
  // le boe del percorso, in ordine, come nel 2D
  const mk = P.world.marks[P.next];
  if (mk && Math.hypot(P.b.x - mk.x, P.b.y - mk.y) < boaRaggio(P)){
    P.next++;
    avvisa(P, P.next >= P.world.marks.length ? "Percorso completato"
      : (mk.n ? mk.n + " girata" : "Boa " + P.next + " girata") + " — avanti alla prossima");
  }
  if (P.msgT > 0) P.msgT -= dt;
  P.passi++;
}
export const boaRaggio = P => clamp(P.world.size / 130, 45, 150);

/* Il tempo vero decide quanti passi, mai cosa fa un passo. */
export function avanza(P, inp, dtVero){
  P.acc += Math.min(dtVero, 0.05);
  while (P.acc >= PASSO - 1e-9){ P.acc -= PASSO; passo(P, inp); }
}
