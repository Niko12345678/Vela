/* Le raffiche: chiazze di vento più forte e girato, che vanno alla deriva
   sottovento. Qui nascono, vanno alla deriva e rinascono; il loro effetto
   sul vento sta ancora in src/legacy/game.js (`windAt`).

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

/* Oltre questa distanza dalla barca (m) una raffica non conta più e ne
   nasce una nuova sopravvento. È fissa apposta: prima era misurata dalla
   **telecamera**, oltre `viewRadius()+2200`, e dipendeva da zoom e
   finestra — cioè dal disegno — quindi lo stesso seme con un altro zoom
   dava, su una partita lunga, un altro vento. 2600 è quanto valeva quella
   distanza su un desktop allo zoom iniziale (circa 2500), arrotondato in
   su; lo zoom più largo mostra un chilometro attorno alla barca, poco più
   su uno schermo molto grande, quindi nessuna raffica sparisce mai sotto
   gli occhi. */
export const RAFFICHE_RAGGIO = 2600;

/* Un passo di vita delle raffiche: vanno alla deriva sottovento al 55%
   del vento di fondo, e quelle uscite dal raggio attorno alla barca (`x`,
   `y`) sono sostituite da una nuova, pescata da `rng`. Lavora **sul posto**
   sull'array che riceve, come la fisica sullo stato della barca: è un
   passo di simulazione, non un calcolo da ricordare. */
export function derivaRaffiche(raffiche, rng, x, y, from, base, assist, dt){
  const gd = dv(from + Math.PI);
  for (let i = 0; i < raffiche.length; i++){
    const g = raffiche[i];
    g.x += gd.x * base * 0.55 * dt; g.y += gd.y * base * 0.55 * dt; g.life += dt;
    if (Math.hypot(g.x - x, g.y - y) > RAFFICHE_RAGGIO)
      raffiche[i] = nuovaRaffica(rng, x, y, from, assist, false);
  }
}
