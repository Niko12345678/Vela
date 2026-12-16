/* Il rilievo delle isole per la vista 3D.

   Le carte hanno solo la linea di costa: poligoni piatti, senza quote.
   Qui il rilievo si inventa una volta al caricamento, ed è inventato in
   modo onesto: la quota sale con la distanza dalla costa verso l'interno
   (la stessa `landDepth` con cui la fisica decide l'incaglio), fino a un
   massimo che cresce con la grandezza dell'isola, con un rumore fisso che
   fa creste e valli. Cefalonia esce sui 290 m, Itaca sui 110, uno
   scoglio sui 10: altezze vere divise per la scala della carta, a occhio.

   Il risultato è una griglia di quote per isola. Sotto il livello del
   mare la quota scende ripida, così la costa disegnata è dove la griglia
   taglia l'acqua, cioè quasi esattamente il poligono che usa la fisica.

   Modulo puro, senza three.js: lo legge il collaudo in Node.           */
import { landDepth } from "../sim/costa.js";
import { clamp } from "../sim/matematica.js";

/* Riquadro di un poligono piatto [x0,y0,x1,y1,…] della carta. */
export function riquadro(p){
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (let i = 0; i < p.length; i += 2){
    if (p[i] < x0) x0 = p[i]; if (p[i] > x1) x1 = p[i];
    if (p[i + 1] < y0) y0 = p[i + 1]; if (p[i + 1] > y1) y1 = p[i + 1];
  }
  return { x0, y0, x1, y1 };
}

/* Quota massima di un'isola (m): cresce con la radice dell'area del
   riquadro. 0,04 dà a Cefalonia il suo Ainos diviso per sei. */
export function quotaMassima(is){
  return clamp(0.04 * Math.sqrt((is.x1 - is.x0) * (is.y1 - is.y0)), 10, 300);
}

/* Rumore a valori, deterministico: niente caso, stessa isola stesso monte. */
function hash(ix, iy){
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function rumore(x, y){
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
export function rumoreFrattale(x, y){
  return (rumore(x, y) * 0.55 + rumore(x * 2.1 + 17, y * 2.1 - 5) * 0.3
        + rumore(x * 4.3 - 9, y * 4.3 + 31) * 0.15);
}

/* Quota a distanza `d` dalla costa (positiva a terra). `H` quota massima,
   `L` quanto ci mette a salire, `n` il rumore in [0,1]. */
export function quota(d, H, L, n){
  if (d <= 0) return Math.max(d, -20);               // sott'acqua: giù ripido
  const s = 1 - Math.exp(-d / L);
  return H * Math.pow(s, 1.15) * (0.45 + 0.75 * n);
}

/* La griglia di un'isola. Restituisce le quote ai nodi e i quadrati da
   disegnare (solo quelli che arrivano vicino all'acqua o sopra: il resto
   del mare non serve). Il passo della griglia segue la grandezza
   dell'isola: fine per gli scogli, largo per Cefalonia. */
export function grigliaIsola(is){
  const mn = Math.min(is.x1 - is.x0, is.y1 - is.y0);
  const cell = clamp(mn / 45, 5, 45);
  const marg = cell * 3;
  const x0 = is.x0 - marg, y0 = is.y0 - marg;
  const nx = Math.ceil((is.x1 - is.x0 + 2 * marg) / cell) + 1;
  const ny = Math.ceil((is.y1 - is.y0 + 2 * marg) / cell) + 1;
  const H = quotaMassima(is), L = Math.max(mn * 0.16, 12);
  const scalaRumore = 1 / Math.max(mn * 0.18, 40);
  const solo = [is];
  const h = new Float32Array(nx * ny), d = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++){
      const x = x0 + i * cell, y = y0 + j * cell, k = j * nx + i;
      const dd = landDepth(solo, x, y);
      d[k] = dd;
      h[k] = quota(dd, H, L, rumoreFrattale(x * scalaRumore, y * scalaRumore));
    }
  const quadri = [];
  for (let j = 0; j < ny - 1; j++)
    for (let i = 0; i < nx - 1; i++){
      const k = j * nx + i;
      if (Math.max(d[k], d[k + 1], d[k + nx], d[k + nx + 1]) > -cell) quadri.push(k);
    }
  return { x0, y0, nx, ny, cell, H, h, d, quadri: Uint32Array.from(quadri) };
}
