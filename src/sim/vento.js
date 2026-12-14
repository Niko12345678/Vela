/* Il vento: quello di fondo, che dipende solo dal tempo, e quello in un
   punto, che ci aggiunge raffiche e ombra delle terre.

   Spostato da src/legacy/game.js così com'era, aritmetica e ordine delle
   operazioni compresi: il vento entra in ogni passo di fisica, e un bit
   diverso qui sposta la barca. Lì restano `ventoAl` e `windAt`, che
   passano quello che il gioco tiene in variabili sue (vento impostato,
   meteo, raffiche, ombre della carta).

   La meteo arriva già "tradotta": `meteo` è `null` col meteo spento,
   altrimenti `{ora, fasi, giorno}` — l'ora di bordo in quell'istante (la
   calcola il gioco, che sa a che ora si è partiti), le due fasi del regime
   ricavate dal seme e la durata di un giorno in secondi di cronometro.  */
import { D2R, TAU, norm } from "./matematica.js";

/* Quanto resta del vento di riferimento nel cuore della notte, e quanto
   ne fa la brezza al culmine del pomeriggio. Sono più vicini a 1 di quanto
   verrebbe da scrivere, e il motivo è che **si moltiplicano con le
   raffiche**: col cursore su 7 m/s una raffica piena vale già il 45% in
   più, e un culmine a 1,40 portava il pomeriggio a 27 nodi da un cursore
   che ne dichiarava 13. A quel punto la barca a tutto ferro non vira più —
   provato, 37 secondi o la panne — e chi aveva impostato «7» non capiva
   perché. A 1,26 il peggio che può capitare sono 25 nodi, che è una brezza
   forte ma governabile, e con una mano di terzaroli si vira in nove
   secondi. La media della giornata resta quella del cursore. */
export const METEO_MIN=0.78;
export const METEO_MAX=1.26;
export const METEO_ROT=20*D2R;        // di quanto gira la brezza fra la notte e il pomeriggio
export const METEO_REGIME=15*D2R;     // e di quanto la fa girare il regime, in giorni

/* La brezza del momento: 0 nel cuore della notte, 1 al culmine. Sale col
   sole a partire dalle otto e si spegne verso le dieci di sera — non è
   astronomia, è la forma che ha una giornata di vento in Mediterraneo. */
export const brezza=h=>Math.max(0,Math.sin(Math.PI*(h-8)/14));

/* Il vento di fondo all'istante `t` del cronometro. Funzione pura del
   tempo: è questo che rende esatta la previsione, che è la stessa formula
   valutata più avanti. */
export function ventoDiFondo(t, windBase, windDirBase, meteo){
  let from=windDirBase+Math.sin(t*0.07)*6*D2R+Math.sin(t*0.021+1.7)*4*D2R;
  let spd=windBase*(1+0.07*Math.sin(t*0.12+0.6));
  if(meteo){
    const h=meteo.ora, br=brezza(h), GIORNO=meteo.giorno, meteoFasi=meteo.fasi;
    spd*=METEO_MIN+(METEO_MAX-METEO_MIN)*br;
    // la brezza ruota col sole; il regime la porta a spasso in giorni
    from+=METEO_ROT*Math.sin((h-14)/24*TAU)
         +METEO_REGIME*Math.sin(t/(GIORNO*3)*TAU+meteoFasi[0])
         +METEO_REGIME*0.55*Math.sin(t/(GIORNO*7)*TAU+meteoFasi[1]);
  }
  return {from:norm(from),spd};
}

/* Il vento nel punto (x, y), partendo da quello di fondo già calcolato
   (`ventoFrom`, `ventoSpd`). `gusts` sono le raffiche (raffiche.js),
   `shade` i dischi d'ombra della carta (costa.js, `buildShade`) o niente,
   `shadeDir` il versore verso cui soffia il vento.

   È chiamata centinaia di migliaia di volte per fotogramma fra fisica e
   tratteggi, e un collaudo ne misura il costo: niente allocazioni oltre
   al risultato. */
export function ventoLocale(ventoFrom, ventoSpd, gusts, shade, shadeDir, x, y){
  let from=ventoFrom, spd=ventoSpd;
  for(const g of gusts){
    const d=Math.hypot(x-g.x,y-g.y);
    if(d<g.r){const k=Math.cos(d/g.r*Math.PI/2); spd*=1+g.s*k; from+=g.sh*k;}
  }
  if(shade){
    const dx0=shadeDir.x, dy0=shadeDir.y;
    let sh=0, lift=0;
    for(const c of shade){
      const dx=x-c.x, dy=y-c.y;
      const along=dx*dx0+dy*dy0;
      if(along<=0||along>c.L) continue;
      const across=Math.abs(-dx*dy0+dy*dx0);
      const w=c.r+along*0.22;
      if(across>w*1.35) continue;
      if(across<w){
        const v=(1-across/w)*(1-along/c.L);
        if(v>sh) sh=v;
      }else{
        const v=(1-(across-w)/(w*0.35))*(1-along/c.L);   // ai bordi il vento accelera
        if(v>lift) lift=v;
      }
    }
    if(sh>0) spd*=1-0.80*Math.pow(sh,0.75);
    else if(lift>0) spd*=1+0.14*lift;
  }
  return {from:norm(from),spd};
}
