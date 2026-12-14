/* I bordi: le andature di massima VMG di uno scafo e il piano per andare
   da A a B quando il vento non lascia andare dritti.

   Spostato da src/legacy/game.js così com'era (il commento lungo che
   spiega il perché dei bordi è rimasto là, in testa alla sezione): stessa
   aritmetica, stesso ordine. Cambia solo come arrivano barca e carta — il
   polare memorizzato `P` (da `polareMemo(k)`) e le isole `isole` sono
   argomenti, non più `barcaId` e `world` globali.                       */
import { D2R, R2D, clamp, norm, dv, angOf } from "./matematica.js";
import { polarSolve } from "./polare.js";
import { landDepth } from "./costa.js";

/* Dove il vento non lascia andare dritti si va a bordi: due tratte in
   diagonale al posto di una linea che la barca non può tenere. Questa
   parte risponde sulla carta alla domanda che ci si fa col compasso in
   mano — *voglio andare lì, il vento viene di là: come ci arrivo, e quanto
   ci metto?* — e come la rotta a matita non governa niente.

   Le due andature buone non sono scelte a mano: si trovano massimizzando
   la **VMG**, la componente della velocità nella direzione utile, sul
   polare teorico della barca — lo stesso `polarSolve` del giornale. Sono
   quindi le andature di *quello* scafo con *quel* vento: il gozzo stringe
   meno del cutter e si vede nel disegno, e con poco vento si poggia.

   Ogni andatura porta **due** angoli e vanno tenuti separati, perché la
   barca non va dove ha la prua: `prua` è quello che si tiene alla barra,
   `twa` è quello della scia, più aperto di tutto lo scarroccio — al
   traverso due gradi, di bolina stretta anche quindici. Il disegno sulla
   carta è fatto di strada percorsa, quindi la geometria dei bordi usa
   sempre la scia; la prua compare solo dove si scrive un numero di
   bussola a chi sta al timone. Confonderli disegna boline più strette di
   quelle che la barca sa davvero percorrere — che è esattamente il modo
   in cui una rotta consigliata diventa impossibile da seguire.

   Il polare costa: risolvere l'equilibrio velico è ~0,8 ms e la ricerca ne
   chiede una settantina. Per questo i risultati stanno in due memorie a
   chiave (barca + vento arrotondato a mezzo m/s) e la ricerca è in due
   passate — grossolana a 3°, fine a mezzo grado attorno al massimo. La
   carta si ridisegna a ogni fotogramma e non può rifare quei conti ogni
   volta; col pannello aperto il tempo è fermo, quindi la chiave non si
   muove e la memoria risponde sempre.

   Il colore è il magenta delle carte vere, dove indica le informazioni
   consigliate e non la costa rilevata: qui è un suggerimento, non un
   fondale.                                                             */
export const BORDI_ACQUA=60;      // margine dalla costa sotto cui un bordo è "sulla terra"

/* Il polare di una barca con la sua memoria: la soluzione a una prua, la
   scia, la prua per una scia, la velocità per una scia, le andature di
   massima VMG. Le memorie hanno chiave `id|vento arrotondato a mezzo m/s`.

   Attenzione: la memoria **non è trasparente**. Tiene il risultato del
   primo vento che è caduto in quel mezzo m/s, non quello del mezzo m/s
   tondo: chiedere 7,1 dopo 6,9 dà la risposta di 6,9. Quindi i numeri
   dipendono da chi ha chiesto prima, e da quando la memoria si è svuotata
   (oltre 4000 voci). Per questo il gioco passa `memorie` condivise fra
   tutte le barche, con `id` = la barca, come quando erano tre `Map`
   globali: separarle per barca cambierebbe quando si svuotano, e con
   questo qualche decimale di secondo nel consiglio di rotta. Renderla
   trasparente — risolvere al vento tondo — è una modifica del gioco, non
   del refactoring, e va fatta a parte. */
export function nuoveMemorie(){
  return { polarMemo: new Map(), andatureMemo: new Map(), polarSciaMemo: new Map() };
}
export function polareMemo(barca,id="",memorie=nuoveMemorie()){
  const {polarMemo,andatureMemo,polarSciaMemo}=memorie;
  const bordiChiave=vento=>id+"|"+(Math.round(vento*2)/2);
  /* La soluzione del polare a una prua, tenuta in memoria: `{v, sco}`. */
  function polarMemo1(twaDeg,vento){
    const k=bordiChiave(vento)+"|"+(Math.round(twaDeg*2)/2);
    let v=polarMemo.get(k);
    if(v===undefined){
      if(polarMemo.size>4000)polarMemo.clear();
      v=polarSolve(barca,twaDeg,vento);polarMemo.set(k,v);
    }
    return v;
  }
  const polarV=(twaDeg,vento)=>polarMemo1(twaDeg,vento).v;
  /* L'angolo della scia con la prua a `twaDeg`: sempre più aperto, perché
     scarrocciare allontana dal vento. Sopra i 180° non si va: lì la scia è
     sull'asse del vento e lo scarroccio è nullo comunque.               */
  function polarTwa(twaDeg,vento){
    return Math.min(180,Math.abs(twaDeg)+polarMemo1(twaDeg,vento).sco*R2D);
  }
  /* Il contrario: la prua da tenere perché la scia esca a `twaDeg`. Lo
     scarroccio dipende dalla prua e non dalla scia, quindi si gira due
     volte sul posto — converge subito, perché su qualche grado di prua
     cambia di pochi decimi.                                             */
  function polarPrua(twaDeg,vento){
    const t=Math.abs(twaDeg);
    let p=t;
    for(let i=0;i<3;i++) p=clamp(t-polarMemo1(p,vento).sco*R2D,1,180);
    return p;
  }
  /* La velocità di una tratta di cui si conosce la scia e non la prua. È la
     stessa cosa di `polarV` presa dall'altro capo, ma ha una memoria sua
     perché la griglia del consiglio ne chiede decine di migliaia e ognuna
     costerebbe le tre passate di `polarPrua`.                            */
  function polarScia(twaDeg,vento){
    const k=bordiChiave(vento)+"|"+(Math.round(Math.abs(twaDeg)*2)/2);
    let v=polarSciaMemo.get(k);
    if(v===undefined){
      if(polarSciaMemo.size>4000)polarSciaMemo.clear();
      v=polarV(polarPrua(twaDeg,vento),vento);polarSciaMemo.set(k,v);
    }
    return v;
  }
  /* L'andatura di massima VMG dentro un settore: `verso` +1 guadagna al
     vento, −1 sottovento. Le curve di VMG hanno un massimo solo in questi
     settori, quindi la passata grossolana non può perderlo di vista.

     Si cerca sulle prue, ma il guadagno si misura sulla scia: è la VMG che
     la barca fa davvero, non quella che farebbe se la deriva non
     scivolasse. Il massimo si sposta di conseguenza — con la prua un po'
     più poggiata, che è poi quello che fa un timoniere quando la barca non
     avanza.                                                             */
  function vmgMax(vento,a0,a1,verso){
    let best=-1e9, ang=a0;
    const prova=a=>{
      const g=polarV(a,vento)*verso*Math.cos(polarTwa(a,vento)*D2R);
      if(g>best){best=g;ang=a;}
    };
    for(let a=a0;a<=a1+1e-9;a+=3) prova(a);
    const c=ang;
    for(let a=Math.max(a0,c-3);a<=Math.min(a1,c+3)+1e-9;a+=0.5) prova(a);
    return {prua:ang*D2R, twa:polarTwa(ang,vento)*D2R,
            v:polarV(ang,vento), vmg:Math.abs(best)};
  }
  function andature(vento){
    const k=bordiChiave(vento);
    let a=andatureMemo.get(k);
    if(!a){
      if(andatureMemo.size>200)andatureMemo.clear();
      a={bolina:vmgMax(vento,26,88,1), poppa:vmgMax(vento,92,180,-1)};
      andatureMemo.set(k,a);
    }
    return a;
  }

  return { memo1: polarMemo1, v: polarV, twa: polarTwa, prua: polarPrua,
           scia: polarScia, vmgMax, andature };
}

/* La prua da tenere su un bordo la cui scia è `rotta`, col vento da `da`:
   si punta più su della strada che si fa, dalla parte da cui soffia. */
export const bordiPrua=(rotta,twa,sco)=>norm(rotta+(twa>=0?sco:-sco));
/* Un bordo che sfiora la costa non è un bordo: si campiona ogni 100 m e si
   guarda la profondità, con lo stesso metro dell'incaglio ma un margine
   largo, perché qui si sta decidendo dove passare, non si sta passando. */
export function bordoSullaTerra(isole,ax,ay,bx,by){
  if(!isole||!isole.length)return false;
  const n=Math.max(2,Math.ceil(Math.hypot(bx-ax,by-ay)/100));
  for(let i=0;i<=n;i++){
    const t=i/n;
    if(landDepth(isole,ax+(bx-ax)*t,ay+(by-ay)*t)>-BORDI_ACQUA)return true;
  }
  return false;
}
/* Il piano per andare da A a B con il vento che viene da `da`.

   `twa` è l'angolo al vento della rotta diretta, positivo se il vento
   verrebbe da dritta: la stessa convenzione di `beta`. Se sta fra la
   bolina buona e la poppa buona la linea si tiene e non c'è niente da
   pianificare. Altrimenti servono due tratte, una per mure, e le loro
   lunghezze escono da un sistema di due equazioni: `a·u_dritta +
   b·u_sinistra = B−A`. La somma non dipende dall'ordine — è lo stesso
   parallelogramma — quindi le due opzioni costano uguale e cambia solo
   dove cade il vertice, cioè dove si vira. Per questo si può scegliere il
   bordo lungo per primo senza pagare nulla: tiene la barca vicino alla
   congiungente e lascia aperte le porte se il vento gira.

   Le due strette sono però diverse. **Al vento** la linea diretta non si
   tiene proprio: sotto l'angolo di bolina le vele non tirano più e i
   bordi sono l'unico modo di arrivarci. **Sottovento** invece la linea si
   tiene benissimo, si va solo più piano: strambare paga solo se il tempo
   guadagnato è tempo vero. Per questo il piano confronta sempre le due
   durate e, quando il guadagno è sotto l'1%, dice di tenere la diretta —
   in poppa piena, con randa e fiocco, quel guadagno è quasi sempre nulla,
   e consigliare uno zigzag inutile sarebbe un cattivo consiglio.      */
export const BORDI_PAGA=0.01;             // sotto questo guadagno di tempo, zigzagare non paga
export function bordiPer(P,isole,ax,ay,bx,by,da,spd){
  const dx=bx-ax, dy=by-ay, dist=Math.hypot(dx,dy);
  if(!(dist>1)||!(spd>0.2))return null;
  const ril=angOf(dx,dy), twa=norm(da-ril), at=Math.abs(twa);
  const A=P.andature(spd);
  const stretta=at<A.bolina.twa, larga=at>A.poppa.twa;
  const out={fonte:"punto",bersaglio:{x:bx,y:by},ril,dist,twa,vento:{da,spd}};
  // sulla linea diretta la SCIA è il rilevamento: la prua da tenere è più
  // stretta di tutto lo scarroccio, ed è quella che rende `vDir`
  const pDir=P.prua(at*R2D,spd), scoDir=at-pDir*D2R;
  const vDir=P.v(pDir,spd);                       // quanto rende la linea diretta
  out.vDiretta=vDir; out.tDiretta=vDir>0.02?dist/vDir:Infinity;
  const diretta=()=>{
    // `twaOtt` è l'angolo al vento della PRUA: è quello che si legge a
    // bordo sugli strumenti, e sta insieme alla rotta scritta nei rami
    out.tipo="diretta"; out.twaOtt=pDir*D2R; out.twaScia=at;
    out.v=vDir; out.guadagno=0;
    out.hD=out.hS=ril; out.totale=dist; out.t=out.tDiretta; out.allunga=1;
    out.altra=null;
    const m=twa>=0?"dritta":"sinistra";
    out.scelta={mure:m,vertice:null,
                rami:[{rotta:bordiPrua(ril,twa,scoDir),scia:ril,lung:dist,
                       mure:m,twa:at,v:vDir}],
                terra:bordoSullaTerra(isole,ax,ay,bx,by)};
    return out;
  };
  if(!stretta&&!larga)return diretta();
  const A2=stretta?A.bolina:A.poppa, opt=A2.twa, v=A2.v, sco=opt-A2.prua;
  const hD=norm(da-opt), hS=norm(da+opt);      // mure a dritta: il vento da dritta, cioè twa>0
  const uD=dv(hD), uS=dv(hS);
  const det=uD.x*uS.y-uD.y*uS.x;
  if(Math.abs(det)<1e-9)return null;           // le due mure parallele: non capita con opt in ]0,90[∪]90,180[
  const lD=(dx*uS.y-dy*uS.x)/det, lS=(uD.x*dy-uD.y*dx)/det;
  if(!(lD>=0)||!(lS>=0))return null;
  const totale=lD+lS, t=totale/Math.max(v,0.05);
  // sottovento la diretta è una scelta, non un ripiego: se i bordi non
  // guadagnano tempo vero, il piano è non farli
  if(larga&&!(t<out.tDiretta*(1-BORDI_PAGA))){const d=diretta();d.pari=true;return d;}
  out.tipo=stretta?"bolina":"poppa";
  out.twaOtt=A2.prua; out.twaScia=opt; out.v=v; out.vmg=A2.vmg;
  out.hD=hD; out.hS=hS;
  out.totale=totale; out.t=t; out.allunga=totale/dist;
  out.guadagno=out.tDiretta-t;
  const opzione=mure=>{
    const p=mure==="dritta"?[{u:uD,l:lD,h:hD,m:"dritta"},{u:uS,l:lS,h:hS,m:"sinistra"}]
                           :[{u:uS,l:lS,h:hS,m:"sinistra"},{u:uD,l:lD,h:hD,m:"dritta"}];
    const vx=ax+p[0].u.x*p[0].l, vy=ay+p[0].u.y*p[0].l;
    return {mure,vertice:{x:vx,y:vy},
            rami:p.map(q=>({rotta:bordiPrua(q.h,q.m==="dritta"?1:-1,sco),
                            scia:q.h,lung:q.l,mure:q.m,twa:opt,v})),
            terra:bordoSullaTerra(isole,ax,ay,vx,vy)||bordoSullaTerra(isole,vx,vy,bx,by)};
  };
  const opz=[opzione("dritta"),opzione("sinistra")];
  const pulite=opz.filter(o=>!o.terra);
  const buone=(pulite.length?pulite:opz).slice().sort((p,q)=>q.rami[0].lung-p.rami[0].lung);
  out.scelta=buone[0];
  out.altra=opz.find(o=>o!==out.scelta)||null;
  return out;
}

