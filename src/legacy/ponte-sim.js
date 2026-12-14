/* Mette la simulazione pura (src/sim/) su globalThis, dove game.js la trova.

   Stesso motivo di carte e flotta (vedi src/data/carte.js): game.js non
   può avere import propri, perché la harness lo esegue dentro una
   `new Function`. Va quindi importato PRIMA di game.js.

   Sta in legacy/ e non in sim/ perché è un ponte verso il vecchio file, e
   sim/ resta senza effetti collaterali: quando game.js non ci sarà più,
   questo file sparisce con lui.                                          */
import * as SIM from "../sim/index.js";

globalThis.VELA_SIM = SIM;
