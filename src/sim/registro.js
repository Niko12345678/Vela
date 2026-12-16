/* Il registro dei comandi: la parte che non tocca il gioco.

   Un registro è una fotografia di partenza più l'elenco di quello che il
   timoniere ha cambiato, passo per passo. Col seme, il passo fisso e le
   raffiche legate alla barca, basta questo a rifare la stessa navigazione
   cifra per cifra. Qui ci sono i due pezzi che si possono scrivere senza
   sapere niente di `boat` e `game`: come si scrivono i tasti tenuti in un
   numero solo, e cosa è cambiato fra due istantanee dei controlli.
   Il resto — cosa sono i controlli, la fotografia, il rigioco — sta in
   src/legacy/game.js, sezione «registro dei comandi».                    */

/* I tasti che il passo logico legge **mentre** sono tenuti giù: barra,
   scotte, e Maiusc che lega le due scotte (`,` e `.` muovevano il
   fermabarra, che a mano non si sposta più: restano per tenere l'ordine
   dei bit dei registri già salvati). Gli altri tasti
   agiscono al colpo e lasciano il segno nei controlli, quindi il registro
   li vede lì. L'ordine è il formato: aggiungere in coda, mai in mezzo. */
export const TASTI_REGISTRATI = Object.freeze([
  "arrowleft", "arrowright", "arrowup", "arrowdown",
  "a", "d", "w", "s", "q", "e", ",", ".", "shift"
]);

/* Da un oggetto di tasti (`keys` del gioco) a un numero: un bit per tasto. */
export function mascheraTasti(tasti){
  let m = 0;
  for (let i = 0; i < TASTI_REGISTRATI.length; i++)
    if (tasti[TASTI_REGISTRATI[i]]) m |= 1 << i;
  return m;
}

/* E ritorno: un oggetto con 1 sui tasti tenuti, come quello vero. */
export function tastiDaMaschera(m){
  const t = Object.create(null);
  for (let i = 0; i < TASTI_REGISTRATI.length; i++)
    t[TASTI_REGISTRATI[i]] = (m >> i) & 1;
  return t;
}

/* Cosa è cambiato fra due istantanee dei controlli: un oggetto con i soli
   campi diversi e il loro valore nuovo, oppure null se niente. I numeri si
   confrontano esatti (`Object.is`: anche lo zero col segno conta, perché
   il rigioco deve rifare *quel* numero); gli oggetti, come la manovra in
   corso, per valore. */
export function differenze(prima, ora){
  let d = null;
  for (const k in ora){
    const a = prima ? prima[k] : undefined, b = ora[k];
    const uguali = (b !== null && typeof b === "object")
      ? JSON.stringify(a) === JSON.stringify(b)
      : Object.is(a, b);
    if (!uguali){ (d || (d = {}))[k] = b; }
  }
  return d;
}
