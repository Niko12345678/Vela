/* Polare teorico della barca: risolve l'equilibrio fra spinta velica e
   resistenza dello scafo senza far girare la simulazione. Serve come
   metro di paragone per il polare personale del giornale di bordo, e come
   base di bordi e rotta consigliata.

   Restituisce due cose, e tenerle distinte è tutto il punto: la velocità
   sull'acqua e lo **scarroccio**, cioè di quanto la scia esce di lato
   rispetto alla prua. La barca non va dove ha la prua: la deriva regge la
   forza laterale delle vele solo scivolando un po', e alle andature
   strette quello scarto vale una decina di gradi. Chi disegna una rotta
   deve usare la scia; la prua serve solo a chi sta alla barra.

   Costa ~0,8 ms a chiamata (cinquanta iterazioni): chi la usa nel disegno
   deve passare da una memoria, come fanno `polarMemo1` e `andature` in
   src/legacy/game.js.                                                    */
import { D2R, clamp, lerp } from "./matematica.js";
import { aeroC, bestTrim } from "./vele.js";

export function polarSolve(k, twaDeg, wind){
  const twa = Math.abs(twaDeg) * D2R;
  let vf = 1.5, vl = 0;
  for (let it = 0; it < 50; it++){
    const fx = wind * Math.cos(twa) + vf, fy = wind * Math.sin(twa) + vl;   // da dove viene, assi barca
    const As = Math.hypot(fx, fy);
    const beta = Math.atan2(fy, fx), ab = Math.abs(beta), sg = beta >= 0 ? 1 : -1;
    const wm = bestTrim(k, beta, 90 * D2R, false), wj = bestTrim(k, beta, 80 * D2R, true);
    const cm = aeroC(k, ab - wm.opt, false), cj = aeroC(k, ab - wj.opt, true);
    let je = ab < 105 * D2R ? 1 : lerp(1, 0.34, clamp((ab - 105 * D2R) / (70 * D2R), 0, 1));
    if (ab > 145 * D2R && wj.opt > 62 * D2R) je = 0.95;                          // fiocco a farfalla
    const q = As * As;
    const drv = c => c.CL * Math.sin(ab) - c.CD * Math.cos(ab);
    const lat = c => c.CL * Math.cos(ab) + c.CD * Math.sin(ab);
    let Ff = q * (k.SAIL_MAIN * drv(cm) + k.SAIL_JIB * je * drv(cj));
    let Fl = -sg * q * (k.SAIL_MAIN * lat(cm) + k.SAIL_JIB * je * lat(cj));
    const spill = 1 - 0.35 * Math.pow(clamp(Math.abs(Fl) / k.STIFF, 0, 1), 2);   // sbandamento che sfoga
    Ff *= spill; Fl *= spill;
    let lo = 0, hi = 9;
    for (let n = 0; n < 34; n++){
      const m = (lo + hi) / 2, x = Math.pow(m / k.VHULL, 12), wv = 1 + k.WAVE * x / (1 + x);
      if (k.HULL_F * m * m * wv + k.LIN_F * m < Ff) lo = m; else hi = m;
    }
    let l2 = 0, h2 = 4, aF = Math.abs(Fl);
    for (let n = 0; n < 28; n++){ const m = (l2 + h2) / 2; if (k.HULL_L * m * m + k.LIN_L * m < aF) l2 = m; else h2 = m; }
    vf += ((lo + hi) / 2 - vf) * 0.5;
    vl += (Math.sign(Fl) * (l2 + h2) / 2 - vl) * 0.5;                          // scarroccio
  }
  const v = Math.hypot(vf, vl);
  return { v: Math.max(0, v),
           sco: vf > 1e-6 ? Math.abs(Math.atan2(vl, vf)) : 0 };   // sempre sottovento, quindi in valore assoluto
}
