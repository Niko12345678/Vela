/* Le barche della vista 3D. Lo sloop è quello della flotta del gioco
   (`crociera11` di src/data/barche.json, la barca della golden test). La
   deriva è solo di questa vista, per ora: Nicola l'ha chiesta "più
   semplice, magari con una sola vela, tipo cruising dinghy", e una barca
   nuova nella flotta del 2D comparirebbe anche in carriera e nei menù,
   che è un'altra decisione.

   Stessa fisica (src/sim/), altre costanti. Il glossario è in
   src/data/barche.js. Il carattere, sempre in rapporto allo sloop, lo
   fissa test/tre.test.js: leggera e pronta (arriva a regime in pochi
   secondi), una vela sola, sbanda presto, gira stretta.

   - SAIL_JIB e SAIL_SPI a 0, e il fiocco resta avvolto (partita.js):
     la randa è l'unica vela.
   - ARM_M basso: con l'albero molto a prua (cat-boat) la randa sola fa
     orzare meno di quanto farebbe su uno sloop senza fiocco.
   - STIFF basso: 4,6 m e un equipaggio a far contrappeso. Oltre i
     10 m/s va presa la mano di terzaroli.
   - VHULL 2,9 m/s, WAVE 6: dislocante corta, ma il muro dell'onda è
     morbido, così con vento fresco passa un po' oltre.                 */
import barche from "../data/barche.json" with { type: "json" };

export const FLOTTA3D = {
  crociera11: { nome: "Sloop 11 m", k: barche.barche.crociera11.k },
  deriva: { nome: "Deriva 4,6 m", k: {
    SAIL_MAIN: 5, REEF: [1, 0.75], SAIL_JIB: 0, SAIL_SPI: 0,
    CLmax: 1.4, CD0: 0.12, CDmax: 1.3, MASS: 260,
    HULL_F: 20, LIN_F: 12, HULL_L: 420, LIN_L: 220,
    RUDDER: 0.16, VHULL: 2.9, WAVE: 6, YAWTAU: 0.45, YAW: 0.0011,
    ARM_M: 0.45, ARM_J: 1, STIFF: 850, PESCAGGIO: 0.9, LOA: 4.6 } }
};
