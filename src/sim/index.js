/* La simulazione pura: niente DOM, niente Date, niente Math.random, e
   nessun import da render/ o ui/ (CLAUDE.md, regola 3; un collaudo lo
   verifica in test/sim.test.js).

   Per ora contiene i pezzi che in src/legacy/game.js erano già puri.
   game.js li riceve dall'host su globalThis.VELA_SIM — non può importarli
   da sé, vedi src/legacy/ponte-sim.js — e li avvolge passando la barca
   corrente, così il resto del gioco li chiama come prima.              */
export * from "./matematica.js";
export * from "./vele.js";
export * from "./polare.js";
export * from "./caso.js";
export * from "./raffiche.js";
export * from "./fisica.js";
export * from "./costa.js";
export * from "./vento.js";
export * from "./bordi.js";
export * from "./consiglio.js";
export * from "./registro.js";
