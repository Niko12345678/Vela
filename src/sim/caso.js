/* Il caso, ma ripetibile: un generatore con seme al posto di Math.random.

   Tutto quello che nel gioco sembra casuale — la forma di un arcipelago, la
   giornata di vento, la marea, le raffiche, gli incarichi di un porto —
   viene da qui, da una parola. La stessa parola rifà la stessa cosa: è
   quello che permette a un collaudo di verificarla, e un giorno a un
   replay di essere seme più comandi invece di una registrazione.

   Le due funzioni erano già in src/legacy/game.js, identiche.            */

/* FNV-1a a 32 bit: da una parola a un numero. Serve anche da firma del
   codice di salvataggio portatile, quindi il risultato non può cambiare. */
export function hashStr(s){
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/* Mulberry32: un generatore piccolo e veloce, più che sufficiente per un
   gioco. Restituisce una funzione che a ogni chiamata dà un numero in
   [0, 1), come Math.random.

   `.stato()` dice a che punto è: `mulberry32(f.stato())` riprende la
   sequenza esattamente da lì. Serve al registro dei comandi, che fotografa
   la partita a metà e deve poterla rifare — raffiche comprese. */
export function mulberry32(a){
  const f = function(){
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  f.stato = () => a;
  return f;
}

/* Un flusso di numeri per un uso solo, ricavato dal seme della carta.
   Il `canale` tiene separati gli usi: se le raffiche e i tratteggi
   pescassero dallo stesso flusso, allargare la finestra del browser —
   che fa nascere più tratteggi — cambierebbe le raffiche, cioè il vento.
   È la stessa forma che usavano già meteo e marea ("seme|meteo"). */
export function flusso(seme, canale){
  return mulberry32(hashStr(String(seme) + "|" + canale));
}
