/* Le raffiche: chiazze di vento più forte e girato, che vanno alla deriva
   sottovento. Qui nasce una raffica nuova; il loro effetto sul vento e la
   deriva stanno ancora in src/legacy/game.js (`windAt`, `updateWind`).

   Pura: il caso arriva come `rng` (un flusso di caso.js), il resto come
   argomenti. L'ordine in cui si pesca è quello di sempre — x, y, raggio,
   forza, rotazione — e va tenuto: cambiarlo cambia le raffiche di ogni
   seme. */
import { D2R, dv } from "./matematica.js";

/* `x`, `y`: attorno a cosa (la barca). `from`: da dove viene il vento di
   fondo. `assist`: 0,55 mare facile, 1 pieno — raffiche più miti col mare
   facile. `ovunque`: tutt'intorno (a inizio carta) oppure sopravvento, da
   dove arrivano quando una vecchia si è allontanata. */
export function nuovaRaffica(rng, x, y, from, assist, ovunque){
  const d = dv(from + Math.PI);
  const cx = ovunque ? x + (rng() - .5) * 2600 : x - d.x * 1600 + (rng() - .5) * 1800;
  const cy = ovunque ? y + (rng() - .5) * 2600 : y - d.y * 1600 + (rng() - .5) * 1800;
  return { x: cx, y: cy, r: 180 + rng() * 380,
           s: (0.14 + rng() * 0.32) * (0.5 + assist * 0.5),
           sh: (rng() - .5) * 14 * D2R * (0.5 + assist * 0.5), life: 0 };
}
