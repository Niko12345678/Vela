/* Aerodinamica di una vela: coefficienti, regolazione ottima, stato.

   Funzioni pure. La barca arriva come primo argomento `k` — le costanti
   `k` di una voce di src/data/barche.json, glossario in
   src/data/barche.js — invece di essere letta da una variabile globale:
   così lo stesso calcolo si può chiedere per due scafi diversi nello
   stesso istante, e un collaudo può farlo senza cambiare barca al gioco.

   I corpi sono quelli di src/legacy/game.js, aritmetica compresa:
   l'estrazione non ha spostato nessun numero.                           */
import { D2R, clamp } from "./matematica.js";

/* Coefficienti di una vela in funzione dell'angolo d'attacco. Il fiocco
   (`narrow`) ha un "solco" più stretto: stalla e fileggia prima, come un
   genoa vero. */
export function aeroC(k, alpha, narrow){
  if (alpha <= 0) return { CL: 0, CD: k.CD0 * 0.5, luff: 0 };
  const a = Math.min(alpha, Math.PI / 2), stall = (narrow ? 25 : 30) * D2R;   // oltre i 90° è una lastra piatta
  let CL = k.CLmax * Math.sin(2 * a);
  if (a > stall) CL *= Math.max(narrow ? 0.36 : 0.5, 1 - (a - stall) / ((narrow ? 105 : 150) * D2R));
  let CD = k.CD0 + k.CDmax * (1 - Math.cos(2 * a)) / 2;
  const luff = clamp(a / ((narrow ? 9 : 7) * D2R), 0, 1);
  return { CL: CL * luff, CD: k.CD0 + (CD - k.CD0) * luff, luff };
}

/* Modello aerodinamico di una vela: identico per randa e fiocco, cambia
   solo il solco. `beta` è il vento apparente rispetto alla prua, `trim`
   l'angolo di scotta. */
export function sailAero(k, beta, trim, narrow){
  const alpha = Math.abs(beta) - trim;
  const c = aeroC(k, alpha, narrow);
  return { alpha, CL: c.CL, CD: c.CD, luff: c.luff };
}

/* Spinta in avanti data dalla vela: CL·sin(beta) − CD·cos(beta).
   Cercando il massimo si scopre che l'angolo d'attacco migliore NON è fisso:
   vale ~27° di bolina e cresce fino a 90° in poppa, cioè la vela va tenuta
   via via più perpendicolare al vento man mano che si poggia.            */
export function bestTrim(k, beta, maxT, narrow){
  const ab = Math.abs(beta), sb = Math.sin(ab), cb = Math.cos(ab), STEP = 1.5 * D2R;
  let best = -1e9, opt = 0;
  for (let t = 0; t <= maxT + 1e-9; t += STEP){
    const c = aeroC(k, ab - t, narrow), d = c.CL * sb - c.CD * cb;
    if (d > best){ best = d; opt = t; }
  }
  const thr = best - Math.abs(best) * 0.03;          // finestra al 97% della spinta
  let lo = maxT, hi = 0;
  for (let t = 0; t <= maxT + 1e-9; t += STEP){
    const c = aeroC(k, ab - t, narrow);
    if (c.CL * sb - c.CD * cb >= thr){ if (t < lo) lo = t; if (t > hi) hi = t; }
  }
  if (hi < lo){ lo = opt; hi = opt; }
  return { opt, lo, hi, maxT };
}

/* Stato di regolazione di una vela. Tiene conto dei limiti della scotta:
   se sei già tutto lascato e il vento è in poppa non c'è nulla da correggere,
   la spinta per resistenza è il massimo ottenibile a quell'andatura.
   Non dipende dalla barca: la finestra `W` viene già da bestTrim.        */
export function trimState(beta, trim, W, aback){
  if (aback) return "collo";
  const ab = Math.abs(beta), a = ab - trim, m = 2 * D2R;
  if (trim <= 0.6 * D2R && ab < 22 * D2R) return "stretta";     // prua troppo al vento: la scotta non basta
  if (a < 7 * D2R)          return "fileggia";                  // vela che sbatte
  if (trim > W.hi + m)      return "lasca";                     // oltre la finestra: poca spinta
  if (trim < W.lo - m)      return trim < W.lo - 14 * D2R ? "stallo" : "cazzata";
  if (W.hi >= W.maxT - 1 * D2R && trim >= W.maxT - 1 * D2R) return "aperta";
  return "ottima";
}

/* Vela messa a collo: tenuta dal lato sopravvento. L'angolo d'attacco
   diventa |beta| + angolo di scotta, quindi tanta resistenza: spinge la
   prua sottovento e la barca all'indietro. È il modo di uscire dalla panne. */
export function sailAback(k, beta, trim){
  const a = Math.min(Math.abs(beta) + trim, Math.PI / 2);
  return { alpha: a, CL: k.CLmax * Math.sin(2 * a) * 0.85,
           CD: k.CD0 + k.CDmax * (1 - Math.cos(2 * a)) / 2, luff: 1, aback: true };
}
