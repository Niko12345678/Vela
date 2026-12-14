/* Un passo di fisica della barca: vele, scafo, timone, corrente, fondo.

   È il corpo di `physics()` di src/legacy/game.js, spostato qui riga per
   riga: stessa aritmetica, stesso ordine, perché la golden test e
   l'impronta della fisica non si muovano di un bit. Cambiano solo i nomi
   con cui arrivano le cose. La barca è `k` (le costanti di una voce di
   src/data/barche.json), lo stato è `b` (l'oggetto `boat` del gioco, che
   il passo aggiorna sul posto) e tutto quello che sta fuori dalla barca
   arriva in `ing`:

     vento        {from, spd} già campionato dove sta la barca
     corrente     {x, y} in m/s, già campionata lì
     fondo        (x, y) → profondità (negativa in mare), per l'incaglio
     versoMare    (x, y) → versore verso l'acqua libera
     raggio       oltre questa distanza dal centro si è fuori carta
     auto         regolazione automatica delle vele
     assist       0,55 mare facile, 1 pieno
     avvisa       (testo) → mostra un avviso a chi governa
     puoAvvisare  () → vero se non c'è già un avviso in corso

   Vento e corrente sono valori e non funzioni perché la barca non si
   sposta prima del punto in cui servono: chiederli all'inizio o a metà
   del passo dà lo stesso numero. Il fondo invece si guarda dopo lo
   spostamento, quindi è una funzione.

   Gli avvisi restano funzioni del chiamante perché si intrecciano con il
   passo: un avviso dato a metà (il fiocco che si libera) zittisce quelli
   che vengono dopo nello stesso passo. Il passo non tiene orologi né
   messaggi suoi: chiede e dice, il resto è del gioco.

   Gli smorzamenti sono espressi per unità di tempo, mai per passo
   (`1-Math.exp(-c*dt)`): il passo è 1/120 s oggi, ma `steady()` dei
   collaudi usa 1/50 e deve dare la stessa barca a regime.            */
import { D2R, R2D, clamp, lerp, norm, dv, angOf } from "./matematica.js";
import { sailAero, sailAback, trimState } from "./vele.js";

export function passo(k, b, ing, dt){
  const w=ing.vento;
  const wv=dv(w.from+Math.PI);
  const Ax=wv.x*w.spd-b.vx, Ay=wv.y*w.spd-b.vy;     // vento apparente (verso cui soffia)
  const As=Math.hypot(Ax,Ay);
  const flow=angOf(Ax,Ay);
  const beta=norm(norm(flow+Math.PI)-b.h);             // angolo vento apparente / prua
  const sgn=beta>=0?1:-1, ab=Math.abs(beta);
  b.beta=beta;
  if(ing.auto){
    b.trim=b.wM.opt;
    if(!b.jibBack) b.jib=b.wJ.opt;
  }

  const m=sailAero(k,beta,b.trim,false);
  const jibUp=b.spi||!b.jibFurled;
  const backed=b.jibBack&&jibUp&&!b.spi;
  const headArea=b.spi?k.SAIL_SPI:k.SAIL_JIB;
  const j = backed ? sailAback(k,beta,b.jib) : sailAero(k,beta,b.jib,true);
  b.aoa=m.alpha; b.aoaJ=j.alpha;
  b.stM=trimState(beta,b.trim,b.wM,false);
  b.stJ=b.spi?(b.spiLimp?"sventato":trimState(beta,b.jib,b.wJ,false))
           :(b.jibFurled?"avvolto":trimState(beta,b.jib,b.wJ,backed));
  b.luff=1-m.luff; b.luffJ=jibUp?1-j.luff:0;

  // il fiocco resta coperto dalla randa alle andature portanti,
  // a meno che non lo si porti dall'altro lato: a farfalla
  b.butterfly = jibUp && !b.spi && !backed && ab>145*D2R && b.jib>62*D2R;
  let jibEff;
  if(b.spi){
    // lo spinnaker si gonfia solo con il vento abbastanza aperto, e resta
    // molto meno coperto dalla randa perché lavora proiettato fuori bordo
    jibEff=clamp((ab-60*D2R)/(26*D2R),0,1);
    jibEff*=ab<115*D2R?1:lerp(1,0.78,clamp((ab-115*D2R)/(65*D2R),0,1));
    b.spiLimp=ab<66*D2R;
  }else{
    jibEff = ab<105*D2R ? 1 : lerp(1,0.34,clamp((ab-105*D2R)/(70*D2R),0,1));
    if(b.butterfly) jibEff=0.95;
    if(backed) jibEff=1;
    if(!jibUp) jibEff=0;
    b.spiLimp=false;
  }
  // effetto solco: le due vele ben regolate insieme rendono più della somma
  const inGroove=x=>x>7*D2R&&x<26*D2R;
  const slot=(jibUp&&!backed&&!b.spi&&inGroove(m.alpha)&&inGroove(j.alpha))?1.08:1;

  const q=As*As;
  const mainArea=k.SAIL_MAIN*k.REEF[b.reef];
  const Lm=q*mainArea*m.CL*slot, Dm=q*mainArea*m.CD;
  const Lj=q*headArea*j.CL*jibEff, Dj=q*headArea*j.CD*jibEff;
  const ld=dv(flow+sgn*Math.PI/2), fd=dv(flow);
  const fwd=dv(b.h), lat=dv(b.h+Math.PI/2);
  const proj=(L,D)=>{
    const Fx=L*ld.x+D*fd.x, Fy=L*ld.y+D*fd.y;
    return {f:Fx*fwd.x+Fy*fwd.y, l:Fx*lat.x+Fy*lat.y};
  };
  const Fm=proj(Lm,Dm), Fj=proj(Lj,Dj);
  let Ff=Fm.f+Fj.f, Fl=Fm.l+Fj.l;

  // momento di imbardata: la randa tira a poppavia del centro di deriva
  // (fa orzare), il fiocco a proravia (fa puggiare)
  const Tm=Fm.l*k.ARM_M, Tj=Fj.l*k.ARM_J;
  b.balance=clamp((Tj-Tm)*sgn/(Math.abs(Tm)+Math.abs(Tj)+40),-1,1);

  const heelT=clamp(Math.abs(Fl)/k.STIFF,0,1);
  b.heel=lerp(b.heel,clamp(Fl/k.STIFF,-1,1),1-Math.exp(-3*dt));
  const spill=1-0.35*heelT*heelT;                            // troppo sbandata = vento sfogato
  Ff*=spill; Fl*=spill;

  let vf=b.vx*fwd.x+b.vy*fwd.y, vl=b.vx*lat.x+b.vy*lat.y;
  const x=Math.pow(Math.abs(vf)/k.VHULL,12), wave=1+k.WAVE*x/(1+x);   // muro dell'onda
  const Hf=-Math.sign(vf)*k.HULL_F*vf*vf*wave-k.LIN_F*vf;
  const Hl=-Math.sign(vl)*k.HULL_L*vl*vl-k.LIN_L*vl;
  const drag=b.grounded>0?0.55:1;                          // incagliato: si striscia
  vf+=(Ff*drag+Hf)/k.MASS*dt;
  vl+=(Fl*drag+Hl)/k.MASS*dt;
  b.vx=vf*fwd.x+vl*lat.x; b.vy=vf*fwd.y+vl*lat.y;

  // ─ barra: la pala insegue il comando con la sua inerzia
  b.rudder+=(b.rudderCmd-b.rudder)*(1-Math.exp(-dt/0.30));
  /* Le vele imbardano; alle andature veloci lo scafo tiene la rotta molto
     meglio. Senza abbrivio la deriva non ha presa: la barca scarroccia
     invece di ruotare. Il fiocco a collo fa eccezione, perché spinge la
     prua di forza anche da fermo.

     Il secondo fattore ripara una sproporzione. Rallentando, il timone
     perdeva presa molto più in fretta delle vele — `rEff` qui sotto è
     lineare in `vf` a partire da zero, mentre questo pavimento a 0,20 e il
     denominatore di `yawSail` rendevano l'orza velica *relativamente più
     forte* man mano che la barca si fermava. Dimezzando l'andatura il
     timone perdeva un fattore sei e le vele uno e mezzo: sotto i due
     decimi di metro al secondo la barra a tutta banda non pareggiava
     nemmeno l'orza, e la panne diventava una buca da cui non si risaliva
     perché ogni tentativo di governare era già perso in partenza.
     Ora anche le vele mollano la presa quando la barca si ferma. Sopra i
     0,9 m/s vale esattamente 1, e lì sta tutto quello che il collaudo
     misura: il minimo in ogni scenario della golden è 1,007. */
  const yawSpd=backed?1:clamp(0.20+Math.abs(vf)*0.55,0,1)*clamp(Math.abs(vf)/0.9,0,1);
  const yawSail=(Tj-Tm)*k.YAW*ing.assist*yawSpd/(1+Math.abs(vf)*0.35);
  b.yawSail=yawSail*R2D;   // °/s dovuti alle sole vele
  // La pala morde in proporzione all'acqua che le scorre sopra: con abbrivio
  // la barca risponde bene, quasi ferma non risponde quasi per niente.
  const av=Math.abs(vf), sv=Math.sign(vf);
  const rEff=sv*(Math.min(av,3.6)+1.0*clamp((av-0.7)/0.5,0,1));
  const yawTgt=b.rudder*rEff*k.RUDDER+yawSail;
  b.yawRate+=(yawTgt-b.yawRate)*(1-Math.exp(-dt/k.YAWTAU));   // massa che ruota
  b.h=norm(b.h+b.yawRate*dt);

  // il fiocco a collo si libera da solo quando la prua è caduta
  if(backed && ab>65*D2R && Math.hypot(b.vx,b.vy)>1.0){
    b.jibBack=false; ing.avvisa("Prua caduta — fiocco liberato");
  }
  /* Riconosce la panne e suggerisce la manovra. Due strette rispetto a prima,
     entrambe per lo stesso motivo: «lento» non è «in panne». I 52° erano
     larghissimi — a mezza bolina, con una raffica caduta, ci si finiva dentro
     senza esserci — e soprattutto la barca che *sta accelerando* non è ferma,
     è solo partita da poco. Da qui il confronto con la velocità del passo
     prima: se sta guadagnando, il cronometro della panne non parte. */
  /* Troppa tela. Il gioco lo sapeva già — la barca si corica, straorza e
     smette di virare — ma non lo diceva a nessuno, e chi non conosce le
     barche legge quel comportamento come «la barca non funziona» invece
     che come «riduci». Da quando il vento rinforza col pomeriggio la
     differenza si sente eccome: la stessa uscita che al mattino era
     tranquilla, alle tre non vira più.
     La soglia è misurata, non scelta: lo sbandamento dello sloop passa
     0,62 di bolina intorno ai 13 m/s a tutto ferro, che è esattamente il
     vento a cui la virata comincia a non riuscire; con due mani a 16 m/s
     resta sotto, quindi l'avviso tace appena hai fatto quello che dice. */
  if(Math.abs(b.heel)>0.62 && b.reef<k.REEF.length-1) b.sbanda+=dt;
  else b.sbanda=0;
  if(b.sbanda>4 && ing.puoAvvisare()){
    b.sbanda=0;                                   // e non lo ripete di continuo
    ing.avvisa("Troppa tela per questo vento — X per terzarolare: si va più forte e si torna a virare");
  }
  const spNow=Math.hypot(b.vx,b.vy);
  const accelera=spNow>b.spPrec+1e-4;
  b.spPrec=spNow;
  if(spNow<0.35 && ab<40*D2R && !accelera){
    b.stuck+=dt;
    if(b.stuck>3 && ing.puoAvvisare())
      ing.avvisa(jibUp?"In panne — premi B: fiocco a collo per far cadere la prua":"In panne — issa il fiocco (F) e mettilo a collo (B)");
  } else b.stuck=0;
  /* ─ velocità sull'acqua e velocità sul fondo ─
     Questa è l'unica riga che la corrente tocca, e non è una scorciatoia:
     è dove sta davvero la differenza. `b.vx/vy` è la velocità **rispetto
     all'acqua**, ed è la grandezza giusta ovunque venga usata sopra — il
     vento apparente si calcola su di lei, le resistenze dello scafo pure
     perché è l'acqua che frena, e la presa del timone anche, perché è
     l'acqua che scorre sulla pala. Metterci dentro la corrente vorrebbe
     dire contarla due volte, e la barca sentirebbe un vento che non c'è.
     Quello che la corrente sposta è **dove finisci**: l'acqua intera si
     muove, e con lei la barca. Da qui la scia che esce diversa dalla prua
     molto più di quanto faccia lo scarroccio, e i due numeri distinti
     sugli strumenti. */
  const cu=ing.corrente;
  b.cx=cu.x; b.cy=cu.y;                 // per gli strumenti e la carta
  b.x+=(b.vx+cu.x)*dt; b.y+=(b.vy+cu.y)*dt;

  // boma e fiocco sul lato sottovento (a farfalla, o a collo sopravvento)
  if(ab>4*D2R) b.boomSide=sgn;
  b.jibSide=(b.butterfly||backed)?-b.boomSide:b.boomSide;
  const tgtM=Math.PI+b.trim*b.boomSide, tgtJ=Math.PI+b.jib*b.jibSide;
  b.boomDraw+=norm(tgtM-b.boomDraw)*(1-Math.exp(-9*dt));
  b.jibDraw +=norm(tgtJ-b.jibDraw )*(1-Math.exp(-7*dt));

  // ─ collisione con la terra
  const dep=ing.fondo(b.x,b.y);
  if(dep>-k.PESCAGGIO){
    const nv=ing.versoMare(b.x,b.y);
    const nx=nv.x, ny=nv.y;
    b.x+=nx*(dep+k.PESCAGGIO)*Math.min(1,dt*10); b.y+=ny*(dep+k.PESCAGGIO)*Math.min(1,dt*10);
    const into=b.vx*nx+b.vy*ny;
    if(into<0){b.vx-=into*nx*1.6;b.vy-=into*ny*1.6;}
    const kd=Math.exp(-2.2*dt); b.vx*=kd; b.vy*=kd;   // attrito sul fondo, indipendente dal passo
    if(b.grounded<=0) ing.avvisa("Incagliato! Lasca le vele e vira per liberarti");
    b.grounded=0.8;
    b.gtime+=dt;
  } else {b.grounded=Math.max(0,b.grounded-dt); b.gtime=Math.max(0,b.gtime-dt*2);}

  // ─ limite del mondo
  const R=ing.raggio, d0=Math.hypot(b.x,b.y);
  if(d0>R){const kr=(d0-R)/220;
    b.vx-=b.x/d0*kr*dt*30; b.vy-=b.y/d0*kr*dt*30;
    if(ing.puoAvvisare()) ing.avvisa("Fuori dalle acque della carta — rientra");}
}
