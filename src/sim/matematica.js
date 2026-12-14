/* Utilità di geometria e angoli, in convenzione bussola.

   Spostate da src/legacy/game.js così come erano: ci dipende tutto, dalla
   fisica alla carta nautica. Le convenzioni sono in
   .claude/rules/simulazione.md — in breve, 0 = Nord = su, 90 = Est =
   destra, e `norm` riporta un angolo in [-π, π).                        */

export const TAU = Math.PI * 2, D2R = Math.PI / 180, R2D = 180 / Math.PI;
export const clamp = (v, a, b) => v < a ? a : (v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;

// angolo normalizzato in [-π, π)
export function norm(a){ a = (a + Math.PI) % TAU; if (a < 0) a += TAU; return a - Math.PI; }
// convenzione bussola: 0 = Nord (su), 90 = Est (destra)
export function dv(a){ return { x: Math.sin(a), y: -Math.cos(a) }; }
export function angOf(x, y){ return Math.atan2(x, -y); }
