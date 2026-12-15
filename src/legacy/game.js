/* Il gioco originale, spostato qui integro.
   Da qui si estrae un pezzo alla volta verso src/sim e src/render,
   con la golden test a fare da rete di sicurezza a ogni passo. */

"use strict";
/* ══════════════════ utilità ══════════════════ */
/* La simulazione pura sta in src/sim/ e arriva dall'host su globalThis,
   come carte e flotta: qui non si può importare (vedi src/legacy/CLAUDE.md).
   Nel browser la mette src/legacy/ponte-sim.js, nei test la harness. */
const SIM=globalThis.VELA_SIM;
if(!SIM) throw new Error("simulazione non caricata: manca globalThis.VELA_SIM");
const {TAU,D2R,R2D,clamp,lerp,norm,dv,angOf,hashStr,mulberry32,flusso}=SIM;

/* ══════════════════ costanti fisiche ══════════════════ */
/* `K` sono i parametri di UNA barca, e si scambiano con setBarca(): la
   flotta sta in src/data/barche.json, che l'host carica prima del gioco —
   src/main.js nel browser, la harness nei test. Il glossario delle
   costanti è in src/data/barche.js.

   `crociera11` è la barca di riferimento: è quella che la golden test
   collauda, ed è il valore di partenza. Cambiare i suoi numeri significa
   cambiare il contratto della simulazione.                              */
const FLOTTA=globalThis.VELA_BARCHE;
if(!FLOTTA||!FLOTTA.barche) throw new Error("flotta non caricata: manca globalThis.VELA_BARCHE");
const BARCA_BASE="crociera11";
let barcaId=BARCA_BASE;
let K=FLOTTA.barche[BARCA_BASE].k;
let MARK_R=45;

/* Scambia la barca. Il corredo cambia con lo scafo, quindi lo stato che
   non ha più senso va riportato a posto: i terzaroli oltre le mani
   disponibili, e lo spinnaker su una barca che non ce l'ha.            */
function setBarca(id){
  if(!FLOTTA.barche[id]) return false;
  barcaId=id; K=FLOTTA.barche[id].k;
  boat.reef=Math.min(boat.reef,K.REEF.length-1);
  if(!K.SAIL_SPI&&boat.spi){boat.spi=false;boat.jibFurled=false;}
  boat.jib=clamp(boat.jib,0,boat.spi?90*D2R:80*D2R);
  return true;
}
function barcaCorrente(){ return FLOTTA.barche[barcaId]; }

/* ══════════════════ mondo procedurale ══════════════════ */
/* Coste reali del Mar Ionio (Natural Earth 10m, interpolate con spline).
   Comprende la costa della Grecia continentale, ritagliata sul bordo della carta.
   Skorpios, troppo piccola per quel dato, è ricostruita alla sua posizione.
   Forme e posizioni relative sono vere; le distanze sono ridotte 1:6,
   altrimenti una traversata durerebbe ore.                              */
/* La carta arriva da src/data/ionian.json, che l'host carica prima del
   gioco: in browser lo fa src/main.js, nei test la harness. Qui non si
   può usare import — la harness esegue questo file dentro una
   new Function, dove una dichiarazione import è un errore di sintassi. */
const IONIO=globalThis.VELA_CARTE&&globalThis.VELA_CARTE.ionio;
if(!IONIO) throw new Error("carta del Ionio non caricata: manca globalThis.VELA_CARTE.ionio");

let world=null;

function mkIsland(pts,name){
  let x0=1e9,y0=1e9,x1=-1e9,y1=-1e9;
  for(let i=0;i<pts.length;i+=2){
    if(pts[i]<x0)x0=pts[i]; if(pts[i]>x1)x1=pts[i];
    if(pts[i+1]<y0)y0=pts[i+1]; if(pts[i+1]>y1)y1=pts[i+1];
  }
  const hw=clamp(Math.min(x1-x0,y1-y0)*0.13,18,150);   // ampiezza delle secche
  return {n:name||"",l:null,p:pts,x0,y0,x1,y1,hw};
}

/* Distanza con segno dalla costa: positiva a terra, negativa in mare.
   Serve sia per l'incaglio sia per posizionare le boe.

   Un'isola oltre `LAND_VISTA` dal proprio riquadro non viene nemmeno
   guardata, e questo rende il numero **esatto solo da vicino**: sotto i
   400 m nessuna costa può sfuggire, sopra il valore è quello dell'isola
   che si è vista, non della più vicina in assoluto. Chi lo usa come
   distanza vera — e non solo per dire "qui c'è terra" — deve fermarsi lì:
   fidarsene alla larga ha già fatto passare una rotta consigliata sopra
   uno scoglio.                                                          */
const LAND_VISTA=400;
function landDepth(islands,x,y){
  let best=-1e9;
  for(const is of islands){
    if(x<is.x0-LAND_VISTA||x>is.x1+LAND_VISTA||
       y<is.y0-LAND_VISTA||y>is.y1+LAND_VISTA) continue;
    const p=is.p, n=p.length>>1;
    let d2=1e18, inside=false;
    for(let i=0,j=n-1;i<n;j=i++){
      const xi=p[2*i],yi=p[2*i+1],xj=p[2*j],yj=p[2*j+1];
      if((yi>y)!==(yj>y) && x<(xj-xi)*(y-yi)/(yj-yi)+xi) inside=!inside;
      const dx=xj-xi, dy=yj-yi;
      let t=((x-xi)*dx+(y-yi)*dy)/(dx*dx+dy*dy||1);
      t=t<0?0:(t>1?1:t);
      const ax=x-(xi+t*dx), ay=y-(yi+t*dy), dd=ax*ax+ay*ay;
      if(dd<d2) d2=dd;
    }
    const v=(inside?1:-1)*Math.sqrt(d2);
    if(v>best) best=v;
  }
  return best;
}
/* Direzione del mare aperto: gradiente della distanza dalla costa. */
function seaward(islands,x,y,e){
  e=e||4;
  const gx=landDepth(islands,x+e,y)-landDepth(islands,x-e,y);
  const gy=landDepth(islands,x,y+e)-landDepth(islands,x,y-e);
  const L=Math.hypot(gx,gy)||1;
  return {x:-gx/L,y:-gy/L};
}

/* Ombra di vento. Una costa alta ferma il vento per chilometri sottovento:
   nel Ionio vero è la cosa che decide una traversata. Per poterlo calcolare
   centinaia di volte per fotogramma approssimo ogni terra con pochi dischi,
   e proietto da ciascuno un cono che si allarga e si esaurisce col tempo.  */
function buildShade(islands){
  const shade=[];
  for(const is of islands){
    const mn=Math.min(is.x1-is.x0,is.y1-is.y0);
    const step=Math.max(80,mn/5);
    let got=0;
    for(let x=is.x0;x<=is.x1;x+=step)
      for(let y=is.y0;y<=is.y1;y+=step){
        const d=landDepth([is],x,y);
        if(d>step*0.35){
          const r=Math.min(d,step*1.5);
          shade.push({x,y,r,L:r*6.5+420});
          got++;
        }
      }
    if(!got){                                   // isolotti: un disco solo
      const r=Math.max(45,mn/2);
      shade.push({x:(is.x0+is.x1)/2,y:(is.y0+is.y1)/2,r,L:r*6.5+420});
    }
  }
  return shade;
}

/* ── le correnti di marea ──
   Una corrente non è vento: non ti spinge, ti **porta**. La barca continua
   a fare i suoi nodi sull'acqua e a sentire lo stesso vento apparente, ma
   l'acqua sotto di lei si sposta, e sul fondo la scia esce diversa dalla
   prua molto più di quanto faccia lo scarroccio. È per questo che gli
   strumenti veri hanno due velocità, il solcometro e quella sul fondo, e
   da qui in poi le ha anche questo.

   Il campo si precalcola una volta per carta. Due cose per cella:
   **dove scorre** e **quanto stringe**. La marea poi lo fa respirare
   avanti e indietro con le ore, che è quello che fa una marea.

   Il conto dello stringimento è la continuità, cioè la ragione fisica per
   cui una corrente accelera in un canale: la stessa acqua che passa deve
   passare da meno spazio. Per ogni punto misuro la **larghezza del
   passaggio** in quattro direzioni — quanto mare libero c'è da una parte
   più quanto ce n'è dall'altra — e prendo la più stretta: in mare aperto
   sono tutte larghe, sottocosta la traversa è larga da un lato solo, ma in
   un canale la traversa è corta da tutti e due. Lì la corrente stringe e
   scorre **per il lungo**, non di traverso: la direzione è quella della
   coppia più larga, cioè l'asse del canale.

   Si fa su una griglia booleana di terra invece che sui poligoni: la
   marcia costa una lettura d'array per passo, e l'intero campo si
   costruisce in un battito. */
const CORR_N=64;              // lato della griglia
/* Quanto forte scorre. I numeri sono piccoli apposta: il **Mediterraneo è
   quasi senza maree** — nello Ionio l'escursione è di dieci-trenta
   centimetri — e le correnti di marea sono trascurabili ovunque tranne
   che nei passaggi stretti, dove l'acqua costretta accelera. Al largo
   valgono due decimi di nodo, cioè niente; nei canali arrivano a sei
   decimi, che su una barca che di bolina ne fa tre si sentono eccome ma
   non la fermano.
   La prima taratura dava sette decimi al largo e un nodo e mezzo nei
   canali: era un mare del Nord, e con la bolina notturna a tre nodi
   significava andare sul fondo a un nodo e sei — cioè non andare. */
const CORR_MAX=0.10;          // m/s al culmine della marea, in mare aperto (0,2 nodi)
const CORR_AMP=3.0;           // quanto può stringere in un canale (fino a 0,6 nodi)
const CORR_LARGO=1600;        // oltre questa larghezza il passaggio è "aperto"
const CORR_MAREA=12.42;       // ore fra un flusso e il successivo, come la vera semidiurna
function buildCorrente(islands,size,seedStr){
  const n=CORR_N, lato=size*1.06, passo=lato/n, x0=-lato/2, y0=-lato/2;
  const terra=new Uint8Array(n*n);
  for(let j=0;j<n;j++)for(let i=0;i<n;i++)
    terra[j*n+i]=landDepth(islands,x0+(i+0.5)*passo,y0+(j+0.5)*passo)>0?1:0;
  // quante celle di mare libero da (i,j) andando in (di,dj), fino a un tetto
  const MAXP=Math.ceil(CORR_LARGO/passo);
  const libero=(i,j,di,dj)=>{
    let k=0,x=i,y=j;
    while(k<MAXP){
      x+=di;y+=dj;
      if(x<0||y<0||x>=n||y>=n) return MAXP;      // fuori carta: mare aperto
      if(terra[y*n+x]) return k;
      k++;
    }
    return MAXP;
  };
  const ASSI=[[1,0],[1,1],[0,1],[-1,1]];
  const u=new Float32Array(n*n), v=new Float32Array(n*n);
  // l'asse della marea al largo: una direzione per carta, dal seme
  const rng=mulberry32(hashStr(String(seedStr)+"|marea"));
  const aperto=rng()*TAU, ax=Math.cos(aperto), ay=Math.sin(aperto);
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const c=j*n+i;
    if(terra[c]) continue;                       // a terra non scorre niente
    let stretta=1e9, kStretta=0, larga=-1, kLarga=0;
    for(let k=0;k<4;k++){
      const [di,dj]=ASSI[k];
      const w=(libero(i,j,di,dj)+libero(i,j,-di,-dj))*passo;
      if(w<stretta){stretta=w;kStretta=k;}
      if(w>larga){larga=w;kLarga=k;}
    }
    let dx,dy,amp;
    if(stretta<CORR_LARGO*0.75){
      // canale: scorre per il lungo, e stringe quanto il passaggio è stretto
      const [di,dj]=ASSI[kLarga], L=Math.hypot(di,dj);
      dx=di/L; dy=dj/L;
      amp=clamp(CORR_LARGO/Math.max(stretta,passo),1,CORR_AMP);
      // il verso segue l'asse della marea, per non avere canali che si contraddicono
      if(dx*ax+dy*ay<0){dx=-dx;dy=-dy;}
    }else{ dx=ax; dy=ay; amp=1; }
    u[c]=dx*amp; v[c]=dy*amp;
  }
  return {n,passo,x0,y0,u,v};
}
/* La fase della marea: ±1, un ciclo ogni 12h24 di orologio. Come il vento,
   è una funzione **pura del tempo** e non uno stato che si integra — ed è
   per questo che la carta può dire con esattezza a che ora girerà, invece
   di stimarlo. */
const mareaA=t=>Math.sin(TAU*oraHDi(t)/CORR_MAREA);
const marea=()=>mareaA(game.t);
/* Quando la marea si ferma, cioè quando cambia verso: i secondi di
   cronometro da qui alla prossima stanca. Si risolve, non si cerca — il
   seno si annulla ogni mezzo periodo. */
function prossimaStanca(){
  const h=oraHDi(game.t), mezzo=CORR_MAREA/2;
  const resta=mezzo-(h%mezzo+mezzo)%mezzo;
  return resta*3600/SCALE_GEO;
}
/* La corrente in un punto, in m/s, a un istante qualunque del cronometro.
   Scrive in un oggetto riusato: la chiama la fisica a ogni sottopasso, e
   non deve lasciare spazzatura per strada. */
const corr={x:0,y:0};
function correnteAlT(x,y,t){
  corr.x=0;corr.y=0;
  if(!meteoDin||!world||!world.corrente) return corr;
  const c=world.corrente, n=c.n;
  const fx=(x-c.x0)/c.passo-0.5, fy=(y-c.y0)/c.passo-0.5;
  const i=Math.floor(fx), j=Math.floor(fy);
  if(i<0||j<0||i>=n-1||j>=n-1) return corr;
  const sx=fx-i, sy=fy-j;
  const a=j*n+i, b=a+1, d=a+n, e=d+1;
  const ux=(c.u[a]*(1-sx)+c.u[b]*sx)*(1-sy)+(c.u[d]*(1-sx)+c.u[e]*sx)*sy;
  const uy=(c.v[a]*(1-sx)+c.v[b]*sx)*(1-sy)+(c.v[d]*(1-sx)+c.v[e]*sx)*sy;
  const m=CORR_MAX*mareaA(t);
  corr.x=ux*m; corr.y=uy*m;
  return corr;
}
const correnteAt=(x,y)=>correnteAlT(x,y,game.t);

function genWorld(seedStr){
  const rng=mulberry32(hashStr(seedStr));
  const SIZE=6000, islands=[], seeds=[];
  const target=13+Math.floor(rng()*7);
  let guard=0;
  while(islands.length<target && guard++<3000){
    const base=70+rng()*180;
    const x=(rng()-0.5)*(SIZE-base*3), y=(rng()-0.5)*(SIZE-base*3);
    if(Math.hypot(x,y)<520+base) continue;
    let ok=true;
    for(const sd of seeds){ if(Math.hypot(x-sd.x,y-sd.y)<sd.r+base+260){ok=false;break;} }
    if(!ok) continue;
    const N=46,p1=rng()*TAU,p2=rng()*TAU,p3=rng()*TAU;
    const a1=.20+rng()*.22, a2=.10+rng()*.16, a3=.05+rng()*.10;
    const pts=[];
    for(let i=0;i<N;i++){
      const t=i/N*TAU;
      const r=base*(1+a1*Math.sin(3*t+p1)+a2*Math.sin(5*t+p2)+a3*Math.sin(7*t+p3));
      const d=dv(t); pts.push(x+d.x*r, y+d.y*r);
    }
    seeds.push({x,y,r:base*1.55});
    islands.push(mkIsland(pts));
  }
  // ancoraggi: un punto al largo di ogni costa generata
  const ports=[{n:"Mare aperto",x:0,y:0}];
  islands.slice(0,8).forEach((is,k)=>{
    const n=is.p.length>>1, i=Math.floor(rng()*n);
    const vx=is.p[2*i], vy=is.p[2*i+1];
    const cx0=(is.x0+is.x1)/2, cy0=(is.y0+is.y1)/2;
    const dx=vx-cx0, dy=vy-cy0, L=Math.hypot(dx,dy)||1;
    ports.push({n:"Cala "+String.fromCharCode(65+k),x:Math.round(vx+dx/L*190),y:Math.round(vy+dy/L*190)});
  });
  const marks=[]; guard=0;
  while(marks.length<6 && guard++<5000){
    const a=(marks.length/6)*TAU+(rng()-0.5)*0.7, d=900+rng()*1700;
    const x=Math.sin(a)*d, y=-Math.cos(a)*d;
    if(landDepth(islands,x,y)>-140) continue;
    marks.push({x,y});
  }
  return {islands,marks,ports,shade:buildShade(islands),size:SIZE,start:{x:0,y:0},name:"Arcipelago \u201C"+seedStr+"\u201D"};
}

function ionianWorld(){
  const islands=IONIO.isl.map(o=>{const is=mkIsland(o.p.slice(),o.n);is.l=o.l||null;return is;});
  return {islands,marks:IONIO.marks.map(m=>({x:m.x,y:m.y,n:m.n})),
          ports:IONIO.ports.map(o=>({n:o.n,x:o.x,y:o.y})),shade:buildShade(islands),geo:IONIO.geo,
          size:IONIO.size,start:IONIO.start,name:"Mar Ionio"};
}

/* ══════════════════ stato ══════════════════ */
const boat={x:0,y:0,vx:0,vy:0,h:0,
  trim:45*D2R, jib:35*D2R,                      // scotte: randa e fiocco
  rudder:0, rudderCmd:0, rudderTrim:0, yawRate:0,   // barra: comando, cavallino (il neutro) e pala (con inerzia)
  boomSide:1, boomDraw:Math.PI, jibDraw:Math.PI, jibSide:1, butterfly:false,
  jibFurled:false, jibBack:false, spi:false, spiLimp:false, reef:0, stuck:0, spPrec:0, sbanda:0, gtime:0,
  wM:{opt:0,lo:0,hi:90*D2R,maxT:90*D2R}, wJ:{opt:0,lo:0,hi:80*D2R,maxT:80*D2R},
  heel:0, luff:0, luffJ:0, aoa:0, aoaJ:0, balance:0, beta:0, grounded:0,
  cx:0, cy:0,                                   // la corrente qui, m/s (0 senza meteo vivo)
  wake:[]};
const game={paused:false,auto:false,zoom:3.4,t:0,started:false,clock:0,next:0,done:null,
            msg:"",msgT:0, pilot:0, pilotTgt:0};

/* ── quali strumenti si vedono ──
   Gli strumenti coprono i quattro angoli dello schermo, e non tutti servono
   sempre: chi si allena a regolare le vele vuole il mare libero, chi fa una
   traversata lunga tiene la carta ridotta e butta via la regata. Ognuno si
   spegne per conto suo, dalla tendina «Strumenti a schermo» del menù.
   L'ordine è quello dei riquadri nel menù; le chiavi le usa anche drawHUD
   per decidere cosa disegnare e, soprattutto, per non lasciare il buco di
   quello che ha spento (la colonna di sinistra si ricompatta).            */
const HUD_VOCI=[
  ["strumenti","Velocità e vento"],
  ["rosa","Rosa dei venti"],
  ["scotte","Scotte e timone"],
  ["cartina","Carta ridotta"],
  ["regata","Regata"],
  ["traversata","Traversata"],
  ["incarico","Incarico"],
  ["rotta","Rotta"]
];
const hud=Object.create(null);
for(const [k] of HUD_VOCI) hud[k]=true;

/* Zoom della carta ridotta in basso a destra: 1 è tutta la carta, come è
   sempre stata; da lì in su si stringe attorno alla barca. Serve perché a
   tutta carta lo Ionio sta in 168 px e le cale in cui si naviga davvero
   sono grandi come la punta di uno spillo. */
const mini={z:1};
const MINI_LATO=168, MINI_ZMAX=12;
let windBase=7, windDirBase=200*D2R, gusts=[], streaks=[];
/* Il caso delle raffiche e quello dei tratteggi: due flussi col seme della
   carta, ripiantati da newWorld. Separati apposta — i tratteggi sono
   grafica e ne nascono tanti quanti ne chiede la finestra; se pescassero
   dallo stesso flusso delle raffiche, allargare il browser cambierebbe il
   vento. Vedi src/sim/caso.js. */
let rngRaffiche=flusso("","raffiche"), rngTratti=flusso("","tratteggi");
let assist=0.55;   // 0.55 = mare facile, 1 = pieno
let streakVis=1;   // visibilità dei tratteggi del vento

/* ── il vento che gira con le ore ──
   Spento di serie, si accende dalla casella «Meteo vivo» del menù. Il
   valore predefinito è scritto **qui** e non letto dalla casella apposta:
   il DOM finto del collaudo risponde `checked = true` a qualunque
   elemento, e un default preso di lì tornerebbe acceso in tutti i test.
   Spento, tutta la catena qui sotto è l'identità e il vento è quello di
   sempre, bit per bit.

   Tre strati, tutti funzione del cronometro e del seme — nessun
   `Math.random`, quindi la stessa parola rifà la stessa giornata e un
   collaudo può verificarla:

   1. il **regime**, che gira lentamente in giorni, e viene dal seme;
   2. la **brezza termica**, che si alza col sole, culmina nel primo
      pomeriggio e ruota con lui: è l'effetto che si sente davvero
      navigando sottocosta d'estate;
   3. la **calma della notte**, che è la stessa brezza al minimo.

   Il cursore «Vento» smette quindi di essere *il* vento e diventa il vento
   di riferimento della giornata: il pomeriggio si va sopra, la notte
   sotto. */
let meteoDin=false;
let meteoFasi=[0,0];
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
const METEO_MIN=0.78;
const METEO_MAX=1.26;
const METEO_ROT=20*D2R;        // di quanto gira la brezza fra la notte e il pomeriggio
const METEO_REGIME=15*D2R;     // e di quanto la fa girare il regime, in giorni
function meteoSemina(seedStr){
  const rng=mulberry32(hashStr(String(seedStr)+"|meteo"));
  meteoFasi=[rng()*TAU,rng()*TAU];
}
/* La brezza del momento: 0 nel cuore della notte, 1 al culmine. Sale col
   sole a partire dalle otto e si spegne verso le dieci di sera — non è
   astronomia, è la forma che ha una giornata di vento in Mediterraneo. */
const meteoBrezza=h=>Math.max(0,Math.sin(Math.PI*(h-8)/14));
/* Scala del tempo: tutto accelera insieme, le proporzioni restano. La
   scaletta è la stessa della tendina «Ritmo» del menù e dei tasti + e −,
   così i due comandi non si contraddicono; `0` riporta al tempo reale.
   Il 16× regge perché `frame` sotto-passa la fisica sul tempo simulato e
   non sul fotogramma: a 16× di un dt già tagliato a 0,05 s vengono
   quaranta sottopassi da 20 ms, gli stessi di sempre.                    */
const RITMI=[1,1.5,2,3,4,6,8,12,16];
let timeScale=2;
let mapMode="ionio";

function resetBoat(){
  boat.x=world.start.x;boat.y=world.start.y;boat.vx=0;boat.vy=0;
  // parte al lasco, ma dal lato con più acqua libera davanti
  const cand=[norm(windDirBase+Math.PI*0.62),norm(windDirBase-Math.PI*0.62)];
  let bh=cand[0], bs=-1e9;
  for(const h of cand){
    const d=dv(h);
    let worst=1e9;
    for(const r of [200,400,700]) worst=Math.min(worst,-landDepth(world.islands,boat.x+d.x*r,boat.y+d.y*r));
    if(worst>bs){bs=worst;bh=h;}
  }
  boat.h=bh;
  boat.trim=45*D2R;boat.jib=35*D2R;boat.rudder=0;boat.rudderCmd=0;boat.rudderTrim=0;boat.yawRate=0;
  boat.jibFurled=false;boat.jibBack=false;boat.spi=false;boat.reef=0;boat.stuck=0;boat.spPrec=0;boat.sbanda=0;boat.gtime=0;
  game.pilot=0;boat.wake.length=0;boat.grounded=0;
  game.clock=0;game.next=0;game.started=false;game.done=null;
  // la rotta pianificata resta — è un disegno del marinaio, non uno stato
  // della barca — ma riparte dal primo punto, come si riparte dal porto
  piano.i=0;piano.da={x:boat.x,y:boat.y};
  if(world.ports) startVoyage(nearestPort(boat.x,boat.y));
  say("Al via da "+(voy?voy.from:"—"));
  registroInizia();                     // ogni partenza è un registro nuovo
}
/* Il seme è una parola qualunque: la stessa parola rifà la stessa carta.
   Di default non ne fissiamo una — se ne pesca una a caso e la si scrive
   nel campo, così la prima mappa casuale non è sempre quella e chi vuole
   ritrovarla ha comunque sotto gli occhi la parola da riusare. */
/* È l'unico Math.random rimasto che decide qualcosa, ed è giusto così:
   pescare una parola nuova **è** il caso, tutto il resto discende da lei. */
function semeCasuale(){ return Math.random().toString(36).slice(2,8); }
function semeCorrente(){
  const el=document.getElementById("seed");
  if(!el) return semeCasuale();
  if(!el.value.trim()) el.value=semeCasuale();
  return el.value.trim();
}
function semeNuovo(){
  const el=document.getElementById("seed"), s=semeCasuale();
  if(el) el.value=s;
  return s;
}
let semeMondo="";      // la parola della carta in uso: il registro dei comandi la porta con sé
function newWorld(seedStr){
  semeMondo=String(seedStr);
  world=mapMode==="ionio"?ionianWorld():genWorld(seedStr);
  meteoSemina(seedStr);                 // stessa parola, stessa giornata di vento
  world.corrente=buildCorrente(world.islands,world.size,seedStr);
  MARK_R=clamp(world.size/130,45,150);
  pianoAzzera(true);                    // altra carta, altri punti: la rotta vecchia non vuol dire niente
  fillPorts();
  rngRaffiche=flusso(seedStr,"raffiche"); rngTratti=flusso(seedStr,"tratteggi");
  gusts=[];for(let i=0;i<14;i++)gusts.push(newGust(true));
  cam.x=boat.x;cam.y=boat.y;streaks=[];for(let i=0;i<160;i++)streaks.push(spawnStreak(true));
  resetBoat();
  carrieraVerificaCarta();          // altri porti: un incarico può non avere più un dove
}
function newGust(anywhere){
  return SIM.nuovaRaffica(rngRaffiche,boat.x,boat.y,windDirBase,assist,anywhere);
}
function say(t){game.msg=t;game.msgT=3.2;}

/* campo di vento locale: base oscillante + raffiche */
let shadeDir={x:0,y:1};     // direzione in cui soffia, aggiornata una volta per fotogramma

/* ─ il vento di fondo ─
   Due sinusoidi lente sulla direzione (±6° e ±4°, periodi di un minuto e
   mezzo e di cinque) e una sulla velocità (±7%). Non dipendono da dove sei:
   dipendono **solo** dal tempo. Stavano dentro `windAt`, che è chiamata
   centinaia di migliaia di volte per fotogramma fra fisica e tratteggi, e
   quindi ricalcolavano tre seni identici a ogni campione — mezzo milione di
   volte per fotogramma per ottenere sempre lo stesso numero.
   Qui si calcolano una volta sola e si tengono, finché il tempo o le
   manopole del vento non si muovono. La condizione è tre confronti al posto
   di tre `Math.sin`, ed è tenuta qui invece che in `updateWind` apposta:
   `windAt` va chiamata anche da chi il ciclo non lo fa girare — il
   consiglio di rotta, il collaudo — e deve dare la risposta giusta lo
   stesso, senza che nessuno si ricordi di aggiornare prima qualcosa. */
/* Il vento di fondo a un istante qualunque del cronometro — **non**
   necessariamente adesso. Che sia una funzione pura del tempo non è un
   vezzo: è quello che rende possibile la previsione, che non è una stima
   ma la stessa formula valutata più avanti, ed è esatta. */
function ventoAl(t){
  let from=windDirBase+Math.sin(t*0.07)*6*D2R+Math.sin(t*0.021+1.7)*4*D2R;
  let spd=windBase*(1+0.07*Math.sin(t*0.12+0.6));
  if(meteoDin){
    const h=oraHDi(t), br=meteoBrezza(h);
    spd*=METEO_MIN+(METEO_MAX-METEO_MIN)*br;
    // la brezza ruota col sole; il regime la porta a spasso in giorni
    from+=METEO_ROT*Math.sin((h-14)/24*TAU)
         +METEO_REGIME*Math.sin(t/(GIORNO*3)*TAU+meteoFasi[0])
         +METEO_REGIME*0.55*Math.sin(t/(GIORNO*7)*TAU+meteoFasi[1]);
  }
  return {from:norm(from),spd};
}
let ventoT=NaN, ventoB=NaN, ventoD=NaN, ventoM=null, ventoFrom=0, ventoSpd=0;
function ventoBase(){
  if(game.t===ventoT&&windBase===ventoB&&windDirBase===ventoD&&meteoDin===ventoM) return;
  ventoT=game.t; ventoB=windBase; ventoD=windDirBase; ventoM=meteoDin;
  const v=ventoAl(game.t);                 // una volta per fotogramma, non per campione
  ventoFrom=v.from; ventoSpd=v.spd;
}
function windAt(x,y){
  ventoBase();
  let from=ventoFrom, spd=ventoSpd;
  for(const g of gusts){
    const d=Math.hypot(x-g.x,y-g.y);
    if(d<g.r){const k=Math.cos(d/g.r*Math.PI/2); spd*=1+g.s*k; from+=g.sh*k;}
  }
  if(world&&world.shade){
    const dx0=shadeDir.x, dy0=shadeDir.y;
    let sh=0, lift=0;
    for(const c of world.shade){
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

/* ══════════════════ fisica ══════════════════ */
/* L'aerodinamica delle vele e il polare stanno in src/sim/vele.js e
   src/sim/polare.js, dove prendono la barca come argomento. Qui restano
   con i loro nomi di sempre, legati alla barca corrente `K`: chi le chiama
   — fisica, strumenti, bordi, consiglio, collaudi — non si accorge di
   niente. Guarda là per il modello e i commenti. */
function aeroC(alpha,narrow){ return SIM.aeroC(K,alpha,narrow); }
function sailAero(beta,trim,narrow){ return SIM.sailAero(K,beta,trim,narrow); }
function bestTrim(beta,maxT,narrow){ return SIM.bestTrim(K,beta,maxT,narrow); }
function polarSolve(twaDeg,wind){ return SIM.polarSolve(K,twaDeg,wind); }
function polarSpeed(twaDeg,wind){ return polarSolve(twaDeg,wind).v; }

function trimWindows(){
  boat.wM=bestTrim(boat.beta,90*D2R,false);
  boat.wJ=bestTrim(boat.beta,boat.spi?90*D2R:80*D2R,true);
}

const trimState=SIM.trimState;   // non dipende dalla barca
function sailAback(beta,trim){ return SIM.sailAback(K,beta,trim); }

function physics(dt){
  const w=windAt(boat.x,boat.y);
  const wv=dv(w.from+Math.PI);
  const Ax=wv.x*w.spd-boat.vx, Ay=wv.y*w.spd-boat.vy;     // vento apparente (verso cui soffia)
  const As=Math.hypot(Ax,Ay);
  const flow=angOf(Ax,Ay);
  const beta=norm(norm(flow+Math.PI)-boat.h);             // angolo vento apparente / prua
  const sgn=beta>=0?1:-1, ab=Math.abs(beta);
  boat.beta=beta;
  if(game.auto){
    boat.trim=boat.wM.opt;
    if(!boat.jibBack) boat.jib=boat.wJ.opt;
  }

  const m=sailAero(beta,boat.trim,false);
  const jibUp=boat.spi||!boat.jibFurled;
  const backed=boat.jibBack&&jibUp&&!boat.spi;
  const headArea=boat.spi?K.SAIL_SPI:K.SAIL_JIB;
  const j = backed ? sailAback(beta,boat.jib) : sailAero(beta,boat.jib,true);
  boat.aoa=m.alpha; boat.aoaJ=j.alpha;
  boat.stM=trimState(beta,boat.trim,boat.wM,false);
  boat.stJ=boat.spi?(boat.spiLimp?"sventato":trimState(beta,boat.jib,boat.wJ,false))
           :(boat.jibFurled?"avvolto":trimState(beta,boat.jib,boat.wJ,backed));
  boat.luff=1-m.luff; boat.luffJ=jibUp?1-j.luff:0;

  // il fiocco resta coperto dalla randa alle andature portanti,
  // a meno che non lo si porti dall'altro lato: a farfalla
  boat.butterfly = jibUp && !boat.spi && !backed && ab>145*D2R && boat.jib>62*D2R;
  let jibEff;
  if(boat.spi){
    // lo spinnaker si gonfia solo con il vento abbastanza aperto, e resta
    // molto meno coperto dalla randa perché lavora proiettato fuori bordo
    jibEff=clamp((ab-60*D2R)/(26*D2R),0,1);
    jibEff*=ab<115*D2R?1:lerp(1,0.78,clamp((ab-115*D2R)/(65*D2R),0,1));
    boat.spiLimp=ab<66*D2R;
  }else{
    jibEff = ab<105*D2R ? 1 : lerp(1,0.34,clamp((ab-105*D2R)/(70*D2R),0,1));
    if(boat.butterfly) jibEff=0.95;
    if(backed) jibEff=1;
    if(!jibUp) jibEff=0;
    boat.spiLimp=false;
  }
  // effetto solco: le due vele ben regolate insieme rendono più della somma
  const inGroove=x=>x>7*D2R&&x<26*D2R;
  const slot=(jibUp&&!backed&&!boat.spi&&inGroove(m.alpha)&&inGroove(j.alpha))?1.08:1;

  const q=As*As;
  const mainArea=K.SAIL_MAIN*K.REEF[boat.reef];
  const Lm=q*mainArea*m.CL*slot, Dm=q*mainArea*m.CD;
  const Lj=q*headArea*j.CL*jibEff, Dj=q*headArea*j.CD*jibEff;
  const ld=dv(flow+sgn*Math.PI/2), fd=dv(flow);
  const fwd=dv(boat.h), lat=dv(boat.h+Math.PI/2);
  const proj=(L,D)=>{
    const Fx=L*ld.x+D*fd.x, Fy=L*ld.y+D*fd.y;
    return {f:Fx*fwd.x+Fy*fwd.y, l:Fx*lat.x+Fy*lat.y};
  };
  const Fm=proj(Lm,Dm), Fj=proj(Lj,Dj);
  let Ff=Fm.f+Fj.f, Fl=Fm.l+Fj.l;

  // momento di imbardata: la randa tira a poppavia del centro di deriva
  // (fa orzare), il fiocco a proravia (fa puggiare)
  const Tm=Fm.l*K.ARM_M, Tj=Fj.l*K.ARM_J;
  boat.balance=clamp((Tj-Tm)*sgn/(Math.abs(Tm)+Math.abs(Tj)+40),-1,1);

  const heelT=clamp(Math.abs(Fl)/K.STIFF,0,1);
  boat.heel=lerp(boat.heel,clamp(Fl/K.STIFF,-1,1),1-Math.exp(-3*dt));
  const spill=1-0.35*heelT*heelT;                            // troppo sbandata = vento sfogato
  Ff*=spill; Fl*=spill;

  let vf=boat.vx*fwd.x+boat.vy*fwd.y, vl=boat.vx*lat.x+boat.vy*lat.y;
  const x=Math.pow(Math.abs(vf)/K.VHULL,12), wave=1+K.WAVE*x/(1+x);   // muro dell'onda
  const Hf=-Math.sign(vf)*K.HULL_F*vf*vf*wave-K.LIN_F*vf;
  const Hl=-Math.sign(vl)*K.HULL_L*vl*vl-K.LIN_L*vl;
  const drag=boat.grounded>0?0.55:1;                          // incagliato: si striscia
  vf+=(Ff*drag+Hf)/K.MASS*dt;
  vl+=(Fl*drag+Hl)/K.MASS*dt;
  boat.vx=vf*fwd.x+vl*lat.x; boat.vy=vf*fwd.y+vl*lat.y;

  // ─ barra: la pala insegue il comando con la sua inerzia
  boat.rudder+=(boat.rudderCmd-boat.rudder)*(1-Math.exp(-dt/0.30));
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
  const yawSail=(Tj-Tm)*K.YAW*assist*yawSpd/(1+Math.abs(vf)*0.35);
  boat.yawSail=yawSail*R2D;   // °/s dovuti alle sole vele
  // La pala morde in proporzione all'acqua che le scorre sopra: con abbrivio
  // la barca risponde bene, quasi ferma non risponde quasi per niente.
  const av=Math.abs(vf), sv=Math.sign(vf);
  const rEff=sv*(Math.min(av,3.6)+1.0*clamp((av-0.7)/0.5,0,1));
  const yawTgt=boat.rudder*rEff*K.RUDDER+yawSail;
  boat.yawRate+=(yawTgt-boat.yawRate)*(1-Math.exp(-dt/K.YAWTAU));   // massa che ruota
  boat.h=norm(boat.h+boat.yawRate*dt);

  // il fiocco a collo si libera da solo quando la prua è caduta
  if(backed && ab>65*D2R && Math.hypot(boat.vx,boat.vy)>1.0){
    boat.jibBack=false; say("Prua caduta — fiocco liberato");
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
  if(Math.abs(boat.heel)>0.62 && boat.reef<K.REEF.length-1) boat.sbanda+=dt;
  else boat.sbanda=0;
  if(boat.sbanda>4 && game.msgT<=0){
    boat.sbanda=0;                                   // e non lo ripete di continuo
    say("Troppa tela per questo vento — X per terzarolare: si va più forte e si torna a virare");
  }
  const spNow=Math.hypot(boat.vx,boat.vy);
  const accelera=spNow>boat.spPrec+1e-4;
  boat.spPrec=spNow;
  if(spNow<0.35 && ab<40*D2R && !accelera){
    boat.stuck+=dt;
    if(boat.stuck>3 && game.msgT<=0)
      say(jibUp?"In panne — premi B: fiocco a collo per far cadere la prua":"In panne — issa il fiocco (F) e mettilo a collo (B)");
  } else boat.stuck=0;
  /* ─ velocità sull'acqua e velocità sul fondo ─
     Questa è l'unica riga che la corrente tocca, e non è una scorciatoia:
     è dove sta davvero la differenza. `boat.vx/vy` è la velocità **rispetto
     all'acqua**, ed è la grandezza giusta ovunque venga usata sopra — il
     vento apparente si calcola su di lei, le resistenze dello scafo pure
     perché è l'acqua che frena, e la presa del timone anche, perché è
     l'acqua che scorre sulla pala. Metterci dentro la corrente vorrebbe
     dire contarla due volte, e la barca sentirebbe un vento che non c'è.
     Quello che la corrente sposta è **dove finisci**: l'acqua intera si
     muove, e con lei la barca. Da qui la scia che esce diversa dalla prua
     molto più di quanto faccia lo scarroccio, e i due numeri distinti
     sugli strumenti. */
  const cu=correnteAt(boat.x,boat.y);
  boat.cx=cu.x; boat.cy=cu.y;                 // per gli strumenti e la carta
  boat.x+=(boat.vx+cu.x)*dt; boat.y+=(boat.vy+cu.y)*dt;

  // boma e fiocco sul lato sottovento (a farfalla, o a collo sopravvento)
  if(ab>4*D2R) boat.boomSide=sgn;
  boat.jibSide=(boat.butterfly||backed)?-boat.boomSide:boat.boomSide;
  const tgtM=Math.PI+boat.trim*boat.boomSide, tgtJ=Math.PI+boat.jib*boat.jibSide;
  boat.boomDraw+=norm(tgtM-boat.boomDraw)*(1-Math.exp(-9*dt));
  boat.jibDraw +=norm(tgtJ-boat.jibDraw )*(1-Math.exp(-7*dt));

  // ─ collisione con la terra
  const dep=landDepth(world.islands,boat.x,boat.y);
  if(dep>-K.PESCAGGIO){
    const nv=seaward(world.islands,boat.x,boat.y);
    const nx=nv.x, ny=nv.y;
    boat.x+=nx*(dep+K.PESCAGGIO)*Math.min(1,dt*10); boat.y+=ny*(dep+K.PESCAGGIO)*Math.min(1,dt*10);
    const into=boat.vx*nx+boat.vy*ny;
    if(into<0){boat.vx-=into*nx*1.6;boat.vy-=into*ny*1.6;}
    const kd=Math.exp(-2.2*dt); boat.vx*=kd; boat.vy*=kd;   // attrito sul fondo, indipendente dal passo
    if(boat.grounded<=0) say("Incagliato! Lasca le vele e vira per liberarti");
    boat.grounded=0.8;
    boat.gtime+=dt;
  } else {boat.grounded=Math.max(0,boat.grounded-dt); boat.gtime=Math.max(0,boat.gtime-dt*2);}

  // ─ limite del mondo
  const R=world.size*0.52, d0=Math.hypot(boat.x,boat.y);
  if(d0>R){const k=(d0-R)/220;
    boat.vx-=boat.x/d0*k*dt*30; boat.vy-=boat.y/d0*k*dt*30;
    if(game.msgT<=0) say("Fuori dalle acque della carta — rientra");}

  // ─ scia
  const sp=Math.hypot(boat.vx,boat.vy);
  if(sp>0.25 && (boat.wake.length===0 || Math.hypot(boat.x-boat.wake[0].x,boat.y-boat.wake[0].y)>3.5))
    boat.wake.unshift({x:boat.x,y:boat.y,s:sp});
  if(boat.wake.length>90) boat.wake.pop();

  // ─ regata
  if(!game.started && sp>0.6){game.started=true;}
  if(game.started && !game.done) game.clock+=dt;
  if(!game.done && world.marks[game.next]){
    const mk=world.marks[game.next];
    if(Math.hypot(boat.x-mk.x,boat.y-mk.y)<MARK_R){
      game.next++;
      if(game.next>=world.marks.length){game.done=game.clock; say("Percorso completato in "+fmtT(game.clock));}
      else say((mk.n?mk.n+" girata":"Boa "+game.next+" girata")+" — avanti a "+(world.marks[game.next].n||("n° "+(game.next+1))));
    }
  }
}

/* Autotimoniere: 1 = mantiene la rotta bussola, 2 = mantiene l'angolo
   col vento apparente, come un autotimoniere a vento vero.            */
function autopilot(dt){
  if(!game.pilot)return;
  if(game.pilot===1){
    // richiamo elastico: la barra torna piano al centro se non la tieni
    const L=tasti["arrowleft"]||tasti["a"], R=tasti["arrowright"]||tasti["d"];
    if(!L&&!R) boat.rudderCmd-=(boat.rudderCmd-boat.rudderTrim)*Math.min(1,1.9*dt);   // torna al cavallino, non al centro
    return;
  }
  /* Un pilota che continua a governare con la barca in panne ti impedisce di
     ripartire: la barra tenuta a una banda non fa che tenerti dentro il vento.
     Ma «in panne» non è «lenta». Partendo da fermo di bolina la barca resta
     sotto il mezzo nodo per qualche secondo *mentre accelera*, e mollare lì —
     per giunta azzerando la barra — voleva dire che sotto i 6 m/s la bolina
     non partiva affatto: il pilota si sfilava a due secondi e la barca se ne
     andava a quaranta gradi dalla rotta a un terzo di nodo, contro il nodo e
     mezzo che il polare le dà. Quindi si molla solo con la prua davvero dentro
     il vento e dopo un tempo lungo, e la barra resta dov'è: la riprende
     l'uomo, non la azzera il pilota. */
  if(boat.stuck>8 && Math.abs(boat.beta)<30*D2R){
    game.pilot=0;
    say("Autotimoniere disinserito: la barca è in panne, riprendi tu la barra");return;}
  let err;
  if(game.pilot===2) err=norm(game.pilotTgt-boat.h);
  else err=norm(boat.beta-game.pilotTgt);
  boat.rudderCmd=clamp(err*3.4-boat.yawRate*6.5,-1,1);
}
/* ── la manovra assistita ──
   Un tasto solo, `O`, che porta la barca dall'altro bordo: vira se si sta
   stringendo il vento, stramba se si sta scendendo. Non è un aiuto magico
   e non è un secondo autotimoniere: scrive **soltanto** su barra e scotte,
   cioè esattamente le stesse quattro cose che ha sotto mano chi governa, e
   la fisica non sa nemmeno che esiste. Chiunque può fare la stessa manovra
   a mano, come prima; questo è il timoniere esperto che ti fa vedere come.

   Tre regole che la tengono onesta.

   **Rifiuta quando non si passa.** Sotto una certa velocità la virata non
   riesce e si finisce in panne, e un aiuto che ti ci porta dentro è
   peggio di nessun aiuto. La soglia non è un numero scritto a mano: è il
   60% della velocità di bolina che il polare dà con questo vento e questa
   barca. Misurato sullo sloop: con 7 m/s si passa anche a un nodo ma ci
   vogliono 36 secondi, mentre con 14 m/s a tutto ferro sotto i 3 nodi non
   si passa affatto — e quella frazione separa i due casi lungo tutta la
   scala del vento.

   **Sa rimediare.** Se la prua si pianta nel vento, dopo un po' mette il
   fiocco a collo da sola e lo libera quando la prua è caduta: è la stessa
   manovra che il messaggio della panne suggerisce a parole.

   **Molla appena tocchi qualcosa.** Barra, scotte, autotimoniere: al primo
   comando umano la manovra si annulla e la barca è di nuovo tua, a metà
   virata come in mare quando qualcuno mette una mano sulla ruota.       */
let manovra=null;
const MAN_SOGLIA=0.60;        // frazione della velocità di bolina sotto cui si rifiuta

function manovraAvvia(){
  if(manovra){manovraFine("Manovra annullata");return;}
  if(game.pilot>=2){say("Governa l'autotimoniere: Z per riprendere la barra");return;}
  const w=windAt(boat.x,boat.y);
  const twa=norm(boat.h-w.from);                 // >0 = vento sulla sinistra della prua
  const stramba=Math.abs(twa)>100*D2R;
  const kn=Math.hypot(boat.vx,boat.vy);
  if(!stramba){
    const serve=andature(w.spd).bolina.v*MAN_SOGLIA;
    if(kn<serve){
      say("Troppo poco abbrivio per virare ("+(kn*1.94384).toFixed(1)+" nodi, ne servono "+
          (serve*1.94384).toFixed(1)+") — poggia, prendi velocità e riprova");
      return;
    }
  }
  manovra={stramba, t:0, fase:"entra", collo:false,
           // il bordo nuovo è speculare rispetto all'asse del vento
           tgt:norm(w.from-twa), verso:stramba?Math.sign(twa||1):-Math.sign(twa||1),
           trim0:boat.trim, jib0:boat.jib, auto0:game.auto};
  game.auto=true;                                 // le vele le regola lei, finché dura
  say(stramba?"Strambata in corso — sta' pronto al boma":"Virata in corso");
}
function manovraFine(msg){
  if(!manovra)return;
  if(manovra.collo)boat.jibBack=false;
  game.auto=manovra.auto0;
  if(!game.auto){boat.trim=manovra.trim0;boat.jib=manovra.jib0;}
  boat.rudderCmd=boat.rudderTrim;                 // barra al cavallino, com'è la regola di tutta la barca
  manovra=null;
  if(msg)say(msg);
}
function manovraUpdate(dt){
  if(!manovra)return;
  manovra.t+=dt;
  const w=windAt(boat.x,boat.y);
  const twa=norm(boat.h-w.from), at=Math.abs(twa);
  const kn=Math.hypot(boat.vx,boat.vy);
  const err=norm(manovra.tgt-boat.h);
  // arrivati: la prua è sul bordo nuovo e la barca ci sta sopra
  if(Math.abs(err)<8*D2R && manovra.fase!=="entra"){
    manovraFine(manovra.stramba?"Strambata fatta":"Virata fatta");return;
  }
  // passata dall'altra parte: da qui si governa sull'errore, non a barra dura
  if(manovra.fase==="entra" && Math.sign(twa)===Math.sign(norm(manovra.tgt-w.from)) &&
     at>12*D2R) manovra.fase="esce";
  if(manovra.fase==="esce"){
    boat.rudderCmd=clamp(err*3.4-boat.yawRate*6.5,-1,1);
  }else{
    boat.rudderCmd=manovra.verso;                 // tutta a una banda: si entra decisi
    /* Piantata nel vento. Non basta un cronometro: in aria leggera una
       virata onesta ne prende anche quaranta, di secondi. Serve che sia
       ferma **e** ancora dentro il vento. */
    if(!manovra.stramba && !manovra.collo && manovra.t>12 && kn<0.26 && at<30*D2R){
      manovra.collo=true; boat.jibBack=true;
      say("La prua non passa — fiocco a collo per farla cadere");
    }
    if(manovra.collo && at>60*D2R){ manovra.collo=false; boat.jibBack=false; }
  }
  if(manovra.t>180) manovraFine("Manovra abbandonata: non si passa, riprendi tu");
}
/* Se l'abbrivio di adesso basta a passare il vento. Lo sa il polare, e
   finora non lo diceva a nessuno: è la stessa soglia che usa `O`, mostrata
   prima di provarci invece che dopo aver fallito. */
function virataPronta(){
  const w=windAt(boat.x,boat.y);
  const a=andature(w.spd);
  if(!a||!a.bolina)return true;
  return Math.hypot(boat.vx,boat.vy)>=a.bolina.v*MAN_SOGLIA;
}

function fmtT(s){const m=Math.floor(s/60);return String(m).padStart(2,"0")+":"+String(Math.floor(s%60)).padStart(2,"0")+"."+String(Math.floor(s*10%10));}

/* ─ cavallino ─
   Per non cambiare rotta serve tenere la barra ferma FUORI dal centro: di
   bolina un quarto di barra, con vento fresco quasi metà. Con le sole
   frecce (1,15 per secondo) quel valore non si riesce né a centrare né a
   ritrovare dopo una correzione, e sembra che la barca non tenga la rotta.
   Il cavallino è il neutro della barra: `,` e `.` lo spostano fine, la
   barra ci va insieme, e da lì in poi i comandi tornano lì invece che al
   centro. Non è una forza in più — la fisica non lo vede nemmeno. */
const barraDesc=v=>Math.round(Math.abs(v)*100)+"% a "+(v>0?"dritta":"sinistra");
function setCavallino(v){
  const nv=clamp(v,-1,1);
  boat.rudderCmd=clamp(boat.rudderCmd+(nv-boat.rudderTrim),-1,1);
  boat.rudderTrim=nv;
}
/* Rimettere dritta la barra: la chiamano Spazio (tastiera) e il doppio
   click del tasto destro (mouse), che devono fare la stessa identica cosa.
   Con `azzera` (Maiusc+Spazio) sparisce anche il cavallino; senza, la barra
   torna al cavallino e non al centro geometrico — è la regola di tutta la
   barca, altrimenti ogni raddrizzata cancellerebbe la regolazione. */
function centraBarra(azzera){
  if(manovra)manovraFine("Manovra interrotta — barra ripresa");
  if(azzera){boat.rudderTrim=0;boat.rudderCmd=0;}
  else boat.rudderCmd=boat.rudderTrim;
  if(game.pilot){game.pilot=0;say("Autotimoniere disinserito — "+(boat.rudderTrim?"barra al cavallino":"barra dritta"));}
  else if(azzera) say("Barra dritta e cavallino azzerato");
  else if(boat.rudderTrim) say("Barra riportata al cavallino — "+barraDesc(boat.rudderTrim));
}

/* ══════════════════ tratteggi del vento ══════════════════ */
/* Ogni tratteggio segue il vento LOCALE: dentro una raffica si allunga,
   si schiarisce, si ispessisce e accelera. Sono il modo principale per
   leggere forza e direzione senza guardare gli strumenti.            */
const SEG=3;
function viewRadius(){return Math.max(VW,VH)/2/game.zoom*1.35;}
function spawnStreak(anywhere){
  const R=viewRadius(), d=dv(windDirBase+Math.PI), n=dv(windDirBase+Math.PI/2);
  let x,y;
  if(anywhere){
    const a=rngTratti()*TAU, r=Math.sqrt(rngTratti())*R;
    x=cam.x+Math.cos(a)*r; y=cam.y+Math.sin(a)*r;
  }else{                                   // rientra dal bordo sopravvento
    const u=(rngTratti()*2-1)*R*1.15;
    x=cam.x-d.x*R+n.x*u; y=cam.y-d.y*R+n.y*u;
  }
  return {x,y,dx:d.x,dy:d.y,len:20,b:0,spd:windBase,ph:rngTratti()};
}
/* Il vento che si muove è diviso in due, perché vive in due tempi diversi.
   Le raffiche sono simulazione: vanno alla deriva a ogni passo logico,
   dentro `passoLogico`. I tratteggi sono disegno: si muovono una volta per
   fotogramma, e quanti sono lo decide la finestra. */
function ventoPasso(dt){
  shadeDir=dv(windDirBase+Math.PI);
  // raffiche alla deriva sottovento, e rinascita attorno alla BARCA: la
  // telecamera è disegno, e non deve decidere il vento (src/sim/raffiche.js)
  SIM.derivaRaffiche(gusts,rngRaffiche,boat.x,boat.y,windDirBase,windBase,assist,dt);
}
function trattiAggiorna(dt){
  // densità adattata all'inquadratura
  const R=viewRadius();
  const target=clamp(Math.round(R*R*0.0027*(0.55+streakVis*0.45)),80,460);
  while(streaks.length<target) streaks.push(spawnStreak(streaks.length>0?false:true));
  while(streaks.length>target) streaks.pop();

  for(let i=0;i<streaks.length;i++){
    const s=streaks[i];
    const w=windAt(s.x,s.y);
    const d=dv(w.from+Math.PI);
    s.dx=d.x; s.dy=d.y;
    s.len=6+w.spd*2.5;                              // più vento = tratto più lungo
    const r=w.spd/windBase;                          // fascia relativa: 0 calma, 2 raffica piena
    s.b=r<1.06?0:(r<1.24?1:2);
    s.spd=w.spd;
    s.x+=d.x*w.spd*0.95*dt; s.y+=d.y*w.spd*0.95*dt; // e scorre più in fretta
    if(Math.hypot(s.x-cam.x,s.y-cam.y)>R*1.12) streaks[i]=spawnStreak(false);
  }
}

/* ══════════════════ input ══════════════════ */
const keys=Object.create(null);
function cyclePilot(){
  if(manovra)manovraFine(null);     // il pilota e la manovra non governano insieme
  game.pilot=(game.pilot+1)%4;
  if(game.pilot===1) say("Barra con richiamo al centro — torna dritta se la molli");
  else if(game.pilot===2){game.pilotTgt=boat.h;say("Autotimoniere su ROTTA "+String(Math.round((boat.h*R2D+360)%360)).padStart(3,"0")+"°");}
  else if(game.pilot===3){
    const sg=boat.beta>=0?1:-1;
    let t=boat.beta;
    if(Math.abs(t)<38*D2R){t=sg*38*D2R;say("Autotimoniere a VENTO — 30° è dentro la zona morta, imposto 38°");}
    else say("Autotimoniere a VENTO — mantiene "+Math.round(Math.abs(t*R2D))+"° apparenti");
    game.pilotTgt=t;
  }
  else say("Autotimoniere disinserito — barra libera");
}
/* Quando il fuoco è in un campo da scrivere, la tastiera è per scrivere e
   basta: senza questo, digitare un seme faceva sparire il menù sulla M,
   issare lo spi sulla G e rigenerare la carta sulla N. Caselle, rotelle e
   cursori restano fuori: lì non si scrive, e il gioco continua a
   rispondere ai tasti anche col fuoco sopra. */
function scrivendo(el){
  if(!el) return false;
  if(el.isContentEditable) return true;
  if(el.tagName==="TEXTAREA"||el.tagName==="SELECT") return true;
  if(el.tagName!=="INPUT") return false;
  const t=(el.type||"text").toLowerCase();
  return !["checkbox","radio","range","button","submit","reset","color","file"].includes(t);
}
addEventListener("keydown",e=>{
  if(scrivendo(e.target))return;
  const k=e.key.toLowerCase();
  if(["arrowleft","arrowright","arrowup","arrowdown"," "].includes(k))e.preventDefault();
  if(askEl.classList.contains("on")){
    if(k==="enter"||k==="y"||k==="s")askClose(true);
    else if(k==="escape"||k==="n")askClose(false);
    return;
  }
  if(e.repeat)return;
  keys[k]=1;
  comando(k,e.shiftKey);
});
addEventListener("keyup",e=>{keys[e.key.toLowerCase()]=0;});
addEventListener("blur",()=>{for(const k in keys)keys[k]=0;});

/* I comandi a colpo singolo, staccati dall'ascoltatore della tastiera
   perché non è più lei sola a darli: la pulsantiera dei joystick manda qui
   le stesse lettere, e un collaudo può chiamarli senza recapitare eventi.
   Quello che si tiene premuto — frecce, Q/E, virgola e punto — sta invece
   in input(), che lo legge fotogramma per fotogramma. */
function comando(k,shift){
  if(k==="p")game.paused=!game.paused;
  if(k==="m")toggleMenu();
  if(k==="l")toggleLog();
  if(k==="i")toggleCar();
  if(k==="c")toggleChart();
  // sulla carta lo zero inquadra tutto; sul mare riporta al tempo reale,
  // che è l'unico ritmo con un nome e quindi merita un tasto suo
  if(k==="0"){ if(chart.on)chartFit(); else setRitmo(1); }
  // sulla carta si cancella la rotta: Canc toglie l'ultimo punto,
  // Maiusc+Canc l'intera linea. Fuori dalla carta non c'è niente da segnare
  if(chart.on&&(k==="backspace"||k==="delete")){
    if(shift||!piano.pts.length)pianoAzzera();
    else{pianoTogli(piano.pts.length-1);
         say(piano.pts.length?"Ultimo punto tolto — ne restano "+piano.pts.length:"Rotta cancellata");}
  }
  if(k==="v")toggleBordi();
  if(k==="u")consiglioApplica();
  if(k==="h")toggleHelp();
  if(k==="r")askConfirm("Riportare la barca al via? La regata in corso e il cronometro ripartono da zero.",resetBoat);
  if(k==="z")cyclePilot();
  if(k==="x"){
    boat.reef=(boat.reef+1)%K.REEF.length;
    say(boat.reef?("Randa terzarolata: "+boat.reef+"ª mano, superficie al "+Math.round(K.REEF[boat.reef]*100)+"%")
                 :"Randa a tutto ferro");
  }
  if(k==="g"){
    if(!K.SAIL_SPI){say(barcaCorrente().nome+": niente spinnaker a bordo");return;}
    boat.spi=!boat.spi;boat.jibBack=false;
    if(boat.spi){boat.jibFurled=true;boat.jib=clamp(boat.jib,30*D2R,90*D2R);
      say("Spinnaker a riva — vale solo alle andature portanti");}
    else{boat.jibFurled=false;boat.jib=clamp(boat.jib,0,80*D2R);say("Spinnaker ammainato, fiocco issato");}
  }
  if(k==="f"){boat.jibFurled=!boat.jibFurled;if(boat.jibFurled)boat.jibBack=false;
    say(boat.jibFurled?"Fiocco avvolto — la barca orza di più, lasca la randa":"Fiocco issato");}
  if(k==="b"){
    if(boat.jibFurled)say("Il fiocco è avvolto — premi F per issarlo");
    else{boat.jibBack=!boat.jibBack;say(boat.jibBack?"Fiocco a collo — la prua cade sottovento":"Fiocco liberato");}
  }
  if(k==="o")manovraAvvia();
  if(k==="n")newWorld(semeNuovo());
  if(k==="t"){game.auto=!game.auto;say(game.auto?"Regolazione vele AUTOMATICA":"Regolazione vele manuale");}
  // + e − sono il ritmo di gioco: è quello che si cambia in continuazione —
  // realtime per una manovra stretta, 12× per attraversare un canale vuoto —
  // mentre lo zoom si sistema una volta e resta lì. Lo zoom della vista è
  // rimasto su Pag↑ Pag↓ e su Ctrl+rotella, che non dipendono dalla
  // disposizione della tastiera come fa il segno più.
  if(k==="+"||k==="=")ritmoPasso(1);
  if(k==="-"||k==="_")ritmoPasso(-1);
  if(k==="pageup")game.zoom=clamp(game.zoom*1.25,1.1,9);
  if(k==="pagedown")game.zoom=clamp(game.zoom/1.25,1.1,9);
  if(k==="k"){
    if(game.pilot>=2) say("Governa l'autotimoniere: Z per riprendere la barra");
    else{
      boat.rudderTrim=boat.rudderCmd;
      say(Math.abs(boat.rudderTrim)<0.02?"Cavallino azzerato — la barra è dritta"
          :"Cavallino preso a "+barraDesc(boat.rudderTrim)+" — la barra torna qui, non al centro");
    }
  }
  if(k===" ") centraBarra(shift);
}

/* Legge `tasti`, non `keys`: di solito sono la stessa cosa, ma quando si
   rigioca un registro `tasti` sono quelli registrati (vedi «registro dei
   comandi»), e la tastiera vera non deve poter governare la barca. */
function input(dt){
  const L=tasti["arrowleft"]||tasti["a"], R=tasti["arrowright"]||tasti["d"];
  /* Una mano sulla barra o sulle scotte annulla la manovra assistita, anche
     a metà virata: chi tocca comanda. */
  if(manovra&&(L||R||tasti["arrowup"]||tasti["arrowdown"]||tasti["w"]||tasti["s"]||
               tasti["q"]||tasti["e"]||tasti[","]||tasti["."]))
    manovraFine("Manovra interrotta — hai la barra");
  if(game.pilot>=2){
    // con l'autotimoniere inserito il timone corregge la ROTTA IMPOSTATA
    const r=26*D2R*dt;
    if(L&&!R) game.pilotTgt=norm(game.pilotTgt-r);
    if(R&&!L) game.pilotTgt=norm(game.pilotTgt+r);
  }else{
    // la barra resta dove la lasci (frizione inserita) e si muove con inerzia
    if(L&&!R) boat.rudderCmd=clamp(boat.rudderCmd-1.15*dt,-1,1);
    else if(R&&!L) boat.rudderCmd=clamp(boat.rudderCmd+1.15*dt,-1,1);
  }
  // cavallino: cinque volte più fine delle frecce, e sposta il neutro con sé
  if(game.pilot<2){
    const ct=0.22*dt;
    if(tasti[","]&&!tasti["."]) setCavallino(boat.rudderTrim-ct);
    else if(tasti["."]&&!tasti[","]) setCavallino(boat.rudderTrim+ct);
  }
  if(!game.auto){
    const rate=50*D2R*dt, both=!!tasti["shift"];
    const IN=tasti["arrowup"]||tasti["w"], OUT=tasti["arrowdown"]||tasti["s"];
    if(IN){boat.trim=clamp(boat.trim-rate,0,90*D2R); if(both)boat.jib=clamp(boat.jib-rate,0,80*D2R);}
    if(OUT){boat.trim=clamp(boat.trim+rate,0,90*D2R); if(both)boat.jib=clamp(boat.jib+rate,0,80*D2R);}
    const mx=boat.spi?90*D2R:80*D2R;
    if(tasti["q"])boat.jib=clamp(boat.jib-rate,0,mx);
    if(tasti["e"])boat.jib=clamp(boat.jib+rate,0,mx);
  }
  joyInput(dt);
}

/* Rotelle del mouse: verticale = randa, orizzontale = fiocco.
   Con Alt — o col tasto destro tenuto premuto, per governare con una mano
   sola — si muove invece la barra del timone.
   Funziona anche con lo scorrimento a due dita del trackpad.

   `wheelStep` è il passo di uno scatto, scelto nel menù: 1 è lo scatto
   pieno (~6° di scotta), 0.1 è un decimo. Serve perché la fascia verde
   dell'ottimo è larga pochi gradi e con lo scatto pieno la si scavalca a
   ogni tentativo: per questo il predefinito è 1/5, che è il passo con cui
   si riesce davvero a centrarla. Moltiplica tutto quello che si regola con
   la rotella — scotte, barra, cavallino, rotta impostata — ma NON lo zoom.

   Le costanti per scatto pieno (a 100 px di scatto, il valore usuale):
   scotte 6°, barra 0,25 di corsa, cavallino 0,05 (un quinto della barra,
   come `,` `.` stanno alle frecce), rotta impostata 5°.               */
let wheelInv=false, wheelStep=0.2;   // il predefinito è 1/5: deve stare in accordo con #wstep
const W_SCOTTA=0.06*D2R, W_BARRA=0.0025, W_CAVALLINO=0.0005, W_ROTTA=0.05*D2R;

function rotella(e){
  const u=e.deltaMode===1?16:(e.deltaMode===2?400:1);      // righe o pagine -> pixel
  if(chart.on){                                            // sulla carta: zoom sul cursore
    const p=c2w(e.offsetX!==undefined?e.offsetX:VW/2,e.offsetY!==undefined?e.offsetY:VH/2);
    const f=Math.pow(0.9988,e.deltaY*u);
    chart.z=clamp(chart.z*f,Math.min(VW,VH)*0.30/world.size,0.9);
    const q=c2w(e.offsetX!==undefined?e.offsetX:VW/2,e.offsetY!==undefined?e.offsetY:VH/2);
    chart.x+=p.x-q.x; chart.y+=p.y-q.y;
    return;
  }
  // rotella sopra la carta ridotta: la ingrandisce, e la vista si stringe
  // attorno alla barca. È il gesto che si fa già sulla carta grande, sullo
  // stesso disegno in piccolo, e vale anche in panna e con Ctrl premuto —
  // lì sotto non c'è nessuna scotta da regolare.
  const ox=e.offsetX!==undefined?e.offsetX:-1, oy=e.offsetY!==undefined?e.offsetY:-1;
  if(suCartina(ox,oy)){
    // 0,9985 per pixel: uno scatto da 100 px vale un 16% di ingrandimento,
    // così da tutta la carta al massimo ci vogliono una quindicina di
    // scatti e non tre — sono 168 px, e saltarci dentro fa perdere il segno
    mini.z=clamp(mini.z*Math.pow(0.9985,e.deltaY*u),1,MINI_ZMAX);
    return;
  }
  if(e.ctrlKey){                                           // ctrl+rotella = zoom della carta
    game.zoom=clamp(game.zoom*Math.pow(0.9988,e.deltaY*u),1.1,9);return;
  }
  if(game.paused)return;
  const s=e.deltaY*u*wheelStep*(wheelInv?-1:1);            // scatto normalizzato, in pixel
  // Alt oppure il tasto destro tenuto premuto: `buttons` dice quali bottoni
  // sono giù *durante* lo scatto, quindi non serve ricordarselo da soli
  if(e.altKey||(e.buttons&2)){     // si governa, e vale anche a vele automatiche
    if(!s)return;
    // il timone va al contrario delle scotte: rotella IN SU a dritta, IN GIÙ
    // a sinistra, come la ruota del timone che si gira dalla parte in cui si
    // vuole andare. Vale per tutto quello che governa — barra, cavallino e
    // rotta impostata — perché è lo stesso gesto e deve far accostare la
    // barca sempre dalla stessa parte.
    const g=-s;
    if(game.pilot>=2) game.pilotTgt=norm(game.pilotTgt+g*W_ROTTA);   // sposta la rotta impostata
    else if(e.shiftKey) setCavallino(boat.rudderTrim+g*W_CAVALLINO); // Alt+Maiusc = il neutro
    else boat.rudderCmd=clamp(boat.rudderCmd+g*W_BARRA,-1,1);
    return;
  }
  if(game.auto)return;
  const dy=s*W_SCOTTA, dx=e.deltaX*u*wheelStep*(wheelInv?-1:1)*W_SCOTTA;
  const mx=boat.spi?90*D2R:80*D2R;
  if(dy){
    boat.trim=clamp(boat.trim+dy,0,90*D2R);
    if(e.shiftKey) boat.jib=clamp(boat.jib+dy,0,mx);       // shift: le due scotte insieme
  }
  if(dx) boat.jib=clamp(boat.jib+dx,0,mx);
}
addEventListener("wheel",e=>{
  if(e.target&&e.target.closest&&e.target.closest("#settings,#help,#ask,#tut,#showm"))return;
  if(helpEl.classList.contains("on")||askEl.classList.contains("on"))return;
  e.preventDefault();
  rotella(e);
},{passive:false});
// senza questo, il tasto destro usato come modificatore apre il menù del
// browser sopra il mare; sui pannelli del menù resta invece disponibile
addEventListener("contextmenu",e=>{ if(e.target&&e.target.id==="cv")e.preventDefault(); });

/* Doppio click del tasto destro sul mare: barra dritta, come Spazio.
   Il tasto destro è già il modificatore del timone — tenuto premuto si
   governa con la rotella — quindi chi governa col mouse ha lì sotto il dito
   anche il modo di raddrizzare, senza tornare alla tastiera.
   I due click si contano a mano: `dblclick` il browser lo manda solo per il
   tasto sinistro. La finestra è quella di sistema (~350 ms) e il tempo lo
   dà l'evento, non l'orologio, così la funzione resta collaudabile. */
const DOPPIO_MS=350;
let ultimoDestro=-1e9;
function clickDestro(e){
  if(e.button!==2)return false;
  const doppio=e.timeStamp-ultimoDestro<=DOPPIO_MS;
  ultimoDestro=doppio?-1e9:e.timeStamp;      // il terzo click non fa una seconda coppia
  if(!doppio||chart.on||game.paused)return false;
  const conPilota=game.pilot;
  centraBarra(false);
  // centraBarra tace quando non c'è niente da dire; qui una conferma serve,
  // perché il gesto è del mouse e non si vede se è stato inteso
  if(!conPilota&&!boat.rudderTrim) say("Barra dritta");
  return true;
}
addEventListener("mousedown",e=>{ if(e.target&&e.target.id==="cv") clickDestro(e); });

/* ══════════════════ comandi a dito ══════════════════
   In fondo allo schermo: a sinistra il pad del TIMONE, a destra due
   MANOPOLE, una per scotta. Nascono per il telefono, dove i sei pulsanti
   di prima erano tutto o niente e coprivano mezzo mare, ma si accendono
   anche dal menù: chi ha un mouse senza rotella orizzontale non ha nessun
   altro modo di cazzare il fiocco a dosaggio continuo.

   Sono tutti comandi di POSIZIONE, come le cose vere che imitano.

   Il pad del timone è la barra: dove sta il pomo sta la pala, e il pomo è
   lo stesso segno chiaro che si vede sull'indicatore TIMONE. Mollando il
   dito resta dov'era — non si ricentra da solo, che è la frizione inserita
   che questa barca ha di serie — e un doppio tocco la rimette dritta, come
   Spazio e come il doppio click destro sul mare: il centro esatto, col
   dito, non si trova. Il pomo segue anche quello che fanno tasti, rotella
   e autotimoniere, perché la barra è una sola.

   Le scotte sono manopole: girando, la manopola è un verricello e dove sta
   lei sta la vela. Il primo pad a due assi le dava a velocità come i tasti,
   ma con la fascia verde dell'ottimo larga pochi gradi si finiva sempre per
   scavalcarla; girando, invece, ogni punto della corsa ha il suo posto
   sotto il dito e ci si torna. Due giri interi coprono tutta la corsa —
   720° di dita per 90° di scotta, otto gradi di manopola per uno di vela.
   In senso ORARIO si cazza, come si avvolge una cima sul tamburo.

   La manopola non ha uno stato suo: legge e scrive `boat.trim` e
   `boat.jib`. Così la regolazione automatica (T), i terzaroli e lo
   spinnaker la muovono da soli, e l'anello esterno mostra sempre dove sta
   davvero la vela rispetto alla finestra buona.

   L'unica eccezione è il pad col PILOTA inserito su rotta o vento: lì la
   barra non è più in mano tua, e il pad torna a essere un joystick a
   velocità che gira la rotta impostata e si ricentra mollando il dito. I
   gradi di bussola non hanno un fine corsa su cui appoggiare una
   posizione, e dal telefono è l'unico modo di correggere la rotta. */
const joy={on:false, timone:{x:0,id:null}};
const JOY_MORTA=0.10;              // zona morta: il dito appoggiato non governa
const JOY_SNAP=0.05;               // vicino al centro la barra si incastra sul dritto
const JOY_POMO=22;                 // mezzo pomo: il centro non arriva mai al bordo
const JOY_ALTA=166, JOY_BASSA=128; // altezza della fascia, gemella di #joy in index.html

/* Quanto spazio si prendono i joystick in fondo allo schermo. Gli strumenti
   si alzano di altrettanto: sotto le dita non ci si legge niente. */
function joyInset(){ return joy.on?(VH<520?JOY_BASSA:JOY_ALTA):0; }

/* Zona morta e risposta quadratica, per il pad quando gira la rotta del
   pilota: il dito appoggiato non deve governare, a metà corsa si va a un
   quarto — quindi il primo terzo regola di grado in grado — e il fondo
   corsa vale una freccia tenuta premuta. */
function joyAsse(v){
  const m=Math.abs(clamp(v,-1,1));
  if(m<=JOY_MORTA)return 0;
  const u=(m-JOY_MORTA)/(1-JOY_MORTA);
  return (v<0?-1:1)*u*u;
}

/* Col pilota su ROTTA o VENTO il pad cambia mestiere: vedi in testa alla
   sezione. È l'unico pezzo di input rimasto a velocità, e per questo
   l'unico che ha ancora bisogno di girare dentro `input()`. */
function timonePilota(){ return game.pilot>=2; }

function joyInput(dt){
  if(!joy.on||!timonePilota())return;
  const t=joyAsse(joy.timone.x);
  if(t) game.pilotTgt=norm(game.pilotTgt+26*D2R*dt*t);  // 26°/s, la corsa delle frecce
}

/* Il pad al comando. A barra in mano è posizione piena: lineare, perché il
   pomo dev'essere la barra e non una sua funzione, con un piccolo scatto al
   centro — a mano libera il dritto esatto non si trova, e il timone dritto
   è la posizione che serve più spesso. */
function timoneAsse(v){ const q=clamp(v,-1,1); return Math.abs(q)<=JOY_SNAP?0:q; }
function timoneBarra(q){
  if(!joy.on)return;
  if(timonePilota()) joy.timone.x=clamp(q,-1,1);        // velocità: la rotta gira finché tieni il dito
  else boat.rudderCmd=timoneAsse(q);                    // posizione: dove sta il dito sta la barra
}

/* Doppio tocco sul pad: barra dritta, come Spazio e come il doppio click
   destro sul mare — stesso `centraBarra`, stessa conferma a voce. Su un
   comando di posizione serve più che altrove, ed è il gemello col dito di
   un gesto che col mouse c'era già. I due tocchi si contano a mano come
   là: `dblclick` col dito non arriva, e il tempo lo dà l'evento perché
   così la funzione si può collaudare. */
let ultimoTimone=-1e9;
function timoneDoppio(e){
  const doppio=e.timeStamp-ultimoTimone<=DOPPIO_MS;
  ultimoTimone=doppio?-1e9:e.timeStamp;         // il terzo tocco non fa una seconda coppia
  if(!doppio||!joy.on)return false;
  const conPilota=game.pilot;
  centraBarra(false);
  if(!conPilota&&!boat.rudderTrim) say("Barra dritta");
  return true;
}

function joyMolla(st){
  st.x=0;st.id=null;
  if(st.pad)st.pad.classList.remove("attivo");
  timoneVisto=null;                  // il pomo lo rimette al suo posto timoneVista()
}
function joyPomo(pad,dx){
  const k=pad.querySelector&&pad.querySelector(".jknob");
  if(k)k.style.transform="translate("+dx.toFixed(1)+"px,0)";
}
/* Dal dito al comando: coordinate del pad, centro 0 e bordo ±1. Il pad ha
   un asse solo — il verticale non governa niente. */
function joyVettore(dx,hx){ return clamp(dx/hx,-1,1); }
function joyMezzo(pad){
  const r=pad.getBoundingClientRect&&pad.getBoundingClientRect();
  return r?Math.max(1,r.width/2-JOY_POMO):1;
}
function joyPad(pad,st){
  if(!pad)return;
  st.pad=pad;
  const leggi=e=>{
    const r=pad.getBoundingClientRect();
    timoneBarra(joyVettore(e.clientX-(r.left+r.width/2),joyMezzo(pad)));
    timoneVista();
  };
  pad.addEventListener("pointerdown",e=>{
    e.preventDefault();
    // il secondo tocco raddrizza e basta: se muovesse anche la barra, il
    // gesto finirebbe per rimetterla storta dove è capitato il dito
    if(timoneDoppio(e)){joyMolla(st);return;}
    st.id=e.pointerId;
    if(pad.setPointerCapture)pad.setPointerCapture(e.pointerId);
    pad.classList.add("attivo");leggi(e);
  });
  pad.addEventListener("pointermove",e=>{ if(st.id===e.pointerId){e.preventDefault();leggi(e);} });
  const su=e=>{ if(st.id===null||st.id===e.pointerId) joyMolla(st); };
  pad.addEventListener("pointerup",su);
  pad.addEventListener("pointercancel",su);
  pad.addEventListener("lostpointercapture",su);
}

/* Il pomo è la barra: senza un dito sopra segue i tasti, la rotella, il
   cavallino e l'autotimoniere, che la muovono per conto loro. Col pilota
   inserito segue invece l'asse, che è un joystick e sta al centro da fermo.
   Si guarda una volta per fotogramma e si scrive solo quando cambia. */
let timoneVisto=null;
function timoneVista(){
  const pad=joy.timone.pad; if(!pad)return;
  const q=timonePilota()?joy.timone.x:clamp(boat.rudderCmd,-1,1);
  if(q===timoneVisto)return;
  timoneVisto=q;
  joyPomo(pad,q*joyMezzo(pad));
}

/* ── le manopole delle scotte ──────────────────────────────────────────
   Ognuna è una vista su un campo di `boat`: `leggi`/`scrivi` la scotta,
   `corsa` il suo fine corsa (il fiocco ne ha due, 80° e 90° con lo spi),
   `finestra` e `stato` quelli che gli strumenti disegnano già in basso a
   sinistra, così l'anello racconta la stessa storia della barra. */
const MANO_GIRI=2;                      // giri di manopola per tutta la corsa
const MANO_ARCO=MANO_GIRI*360;          // gradi di dita per l'intera corsa
const MANO_MORTO=13;                    // px: vicino al perno l'angolo è rumore
const MANO_PX=96;                       // lato di ripiego se il DOM non sa dirlo

const manopole=[
  {id:"mranda", cvId:"mrandacv",
   nome:()=>boat.reef?"RANDA "+boat.reef+"ª":"RANDA",
   leggi:()=>boat.trim, scrivi:v=>{boat.trim=v;}, corsa:()=>90*D2R,
   finestra:()=>boat.wM, stato:()=>boat.stM},
  {id:"mfiocco", cvId:"mfioccocv",
   nome:()=>boat.spi?"SPI":"FIOCCO",
   leggi:()=>boat.jib, scrivi:v=>{boat.jib=v;}, corsa:()=>boat.spi?90*D2R:80*D2R,
   finestra:()=>boat.wJ, stato:()=>boat.stJ}
];

/* Gira la manopola di `dg` gradi: in orario si cazza, come sul verricello.
   A vele automatiche non comanda, esattamente come i tasti e le rotelle. */
function manopolaGira(m,dg){
  if(!joy.on||game.auto||!dg)return;
  const corsa=m.corsa();
  m.scrivi(clamp(m.leggi()-dg/MANO_ARCO*corsa,0,corsa));
}
/* Angolo del dito attorno al perno, in gradi orari (sullo schermo la y
   cresce in giù, quindi atan2 gira già nel verso dell'orologio). */
function manoAngolo(dx,dy){ return Math.atan2(dy,dx)*R2D; }
/* Differenza fra due angoli «srotolata»: passando davanti al fondo scala
   il salto di 360° va tolto, se no mezzo grado diventa un giro al
   contrario. Ed è per questo che i giri si possono contare. */
function manoDelta(a,b){ let d=b-a; if(d>180)d-=360; else if(d<-180)d+=360; return d; }

function manopolaMolla(m){
  m.presa=false; m.id=null; m.ang=null;
  if(m.el)m.el.classList.remove("attivo");
}
function manopolaPad(m){
  const el=document.getElementById(m.id);
  m.el=el; m.cv=document.getElementById(m.cvId);
  m.presa=false; m.id=null; m.ang=null;
  if(!el||!el.addEventListener)return;
  const dito=e=>{
    const r=el.getBoundingClientRect();
    return {x:e.clientX-(r.left+r.width/2), y:e.clientY-(r.top+r.height/2)};
  };
  el.addEventListener("pointerdown",e=>{
    e.preventDefault();m.id=e.pointerId;m.presa=true;
    if(el.setPointerCapture)el.setPointerCapture(e.pointerId);
    el.classList.add("attivo");
    const d=dito(e);m.ang=manoAngolo(d.x,d.y);
  });
  el.addEventListener("pointermove",e=>{
    if(m.id!==e.pointerId)return;
    e.preventDefault();
    const d=dito(e), a=manoAngolo(d.x,d.y);
    // il pollice appoggiato sul perno fa angoli a caso: lì non si gira,
    // ma l'angolo si aggiorna lo stesso o uscendo si prende uno scatto
    if(m.ang!==null&&Math.hypot(d.x,d.y)>MANO_MORTO) manopolaGira(m,manoDelta(m.ang,a));
    m.ang=a;
  });
  const su=e=>{ if(m.id===null||m.id===e.pointerId) manopolaMolla(m); };
  el.addEventListener("pointerup",su);
  el.addEventListener("pointercancel",su);
  el.addEventListener("lostpointercapture",su);
}

/* L'anello esterno è la corsa intera della scotta srotolata su 270°, con
   le stesse fasce della barra degli strumenti: da tutta cazzata (in basso
   a sinistra) a tutta lascata (in basso a destra). Il corpo della manopola
   invece gira per davvero, due giri pieni, ed è quello che dà il dosaggio
   fine. Si ridisegna solo quando qualcosa è cambiato: sono due canvas in
   più per fotogramma. */
const MANO_A0=135, MANO_ARC=270;
function manopolaDisegna(m){
  const el=m.cv; if(!el||!el.getContext)return;
  const lato=Math.round(el.clientWidth||MANO_PX);
  if(lato<10)return;
  const v=m.leggi(), corsa=m.corsa(), W=m.finestra(), st=m.stato();
  const u=corsa>0?clamp(v/corsa,0,1):0;
  const spenta=st==="avvolto"||st==="collo"||st==="sventato";
  const firma=[lato,DPR,m.nome(),u.toFixed(5),st,game.auto?1:0,m.presa?1:0,
               W?(W.lo+","+W.hi+","+W.opt+","+W.maxT):""].join("|");
  if(firma===m.firma)return;
  m.firma=firma;
  if(el.width!==Math.round(lato*DPR)){
    el.width=Math.round(lato*DPR);el.height=Math.round(lato*DPR);
    el.style.width=lato+"px";el.style.height=lato+"px";
  }
  const g=el.getContext("2d");
  g.setTransform(DPR,0,0,DPR,0,0);
  g.clearRect(0,0,lato,lato);
  const cx=lato/2, cy=lato/2, R=lato/2-1;
  const A=q=>(MANO_A0+MANO_ARC*clamp(q,0,1))*D2R;
  const arco=(r,q0,q1,col,sp)=>{
    if(q1<=q0)return;
    g.beginPath();g.lineWidth=sp;g.strokeStyle=col;
    g.arc(cx,cy,r,A(q0),A(q1));g.stroke();
  };
  const raggio=(q,r0,r1,col,sp)=>{
    const a=A(q), c=Math.cos(a), s=Math.sin(a);
    g.beginPath();g.lineWidth=sp;g.strokeStyle=col;
    g.moveTo(cx+c*r0,cy+s*r0);g.lineTo(cx+c*r1,cy+s*r1);g.stroke();
  };

  // le tacche, che sono quello che si guarda mentre si gira
  const rt=R-1;
  for(let i=0;i<=36;i++){
    const grossa=i%6===0;
    raggio(i/36,rt-(grossa?8:5),rt,
           grossa?"rgba(243,234,212,.45)":"rgba(243,234,212,.22)",grossa?1.6:1);
  }
  // le fasce: troppo cazzata, finestra buona, troppo lascata
  const ra=R-12;
  if(W&&!spenta){
    const q=x=>W.maxT>0?clamp(x/W.maxT,0,1):0;
    arco(ra,0,q(W.lo),"rgba(226,102,45,.26)",5);
    arco(ra,q(W.lo),q(W.hi),"rgba(127,196,122,.45)",5);
    arco(ra,q(W.hi),1,"rgba(232,177,61,.28)",5);
    raggio(q(W.opt),ra-3,ra+3,"rgba(127,196,122,.95)",1.4);
  }else{
    arco(ra,0,1,"rgba(243,234,212,.09)",5);
  }
  // dove sta la scotta adesso
  raggio(u,ra-6,ra+6,spenta?"rgba(243,234,212,.35)":C("--chart"),2.6);

  // il corpo, che gira due giri interi da tutta cazzata a tutta lascata
  const ri=R*0.56;
  const gr=g.createRadialGradient(cx-ri*0.4,cy-ri*0.5,ri*0.1,cx,cy,ri);
  gr.addColorStop(0,"rgba(30,74,97,.98)");
  gr.addColorStop(1,"rgba(8,32,46,.98)");
  g.beginPath();g.fillStyle=gr;g.arc(cx,cy,ri,0,TAU);g.fill();
  g.beginPath();g.lineWidth=1;
  g.strokeStyle=m.presa?C("--accent"):"rgba(243,234,212,.30)";
  g.arc(cx,cy,ri,0,TAU);g.stroke();
  const fi=(-90-MANO_ARCO*u)*D2R;                     // cazzando gira in orario
  g.beginPath();
  g.fillStyle=game.auto?C("--accent"):(spenta?"rgba(243,234,212,.35)":C("--chart"));
  g.arc(cx+Math.cos(fi)*ri*0.6,cy+Math.sin(fi)*ri*0.6,ri*0.17,0,TAU);g.fill();

  // gradi al centro, nome nello spicchio libero in basso
  g.textAlign="center";g.textBaseline="middle";
  g.fillStyle=spenta?"rgba(243,234,212,.4)":C("--chart");
  g.font=Math.round(lato*0.15)+"px ui-monospace,monospace";
  g.fillText(Math.round(v*R2D)+"°",cx,cy+ri*0.02);
  g.font="8px ui-monospace,monospace";
  g.fillStyle=game.auto?C("--accent"):C("--chart-dim");
  g.fillText(game.auto?"AUTO":m.nome(),cx,cy+R*0.82);
}

const joyEl=document.getElementById("joy"), padsEl=document.getElementById("jpads");
joyPad(document.getElementById("jtimone"),joy.timone);
manopole.forEach(manopolaPad);
// la pulsantiera manda gli stessi comandi della tastiera: sul telefono è
// l'unico modo di dare C, Z, T e compagnia
document.querySelectorAll("#jaz button").forEach(b=>{
  b.addEventListener("click",e=>{e.preventDefault();b.blur&&b.blur();comando(b.dataset.k);});
});

// finestra che perde il fuoco: come per i tasti, niente resta premuto
addEventListener("blur",()=>{joyMolla(joy.timone);manopole.forEach(manopolaMolla);});

function joyAttiva(on){
  joy.on=!!on;
  if(joy.on)document.body.classList.add("joy");
  else document.body.classList.remove("joy");
  joyMolla(joy.timone);manopole.forEach(manopolaMolla);
}
/* Coi pannelli aperti — giornale, aiuto, conferma — il ciclo è fermo e i
   comandi non comanderebbero niente: meglio toglierli di mezzo che
   lasciarli lì a raccogliere dita. La carta è il caso a parte: i pad non
   servono, ma la pulsantiera sì, perché è l'unico modo di richiudere la
   carta su un telefono — non c'è nessun tasto C da premere.
   Si guarda una volta per fotogramma e si scrive nel DOM solo quando
   cambia davvero. */
let joyVisto=null, padVisti=null;
function joyVista(){
  const v=joy.on&&!helpEl.classList.contains("on")
          &&!logEl.classList.contains("on")&&!askEl.classList.contains("on");
  const pad=v&&!chart.on;
  if(v!==joyVisto){
    joyVisto=v;
    if(joyEl)joyEl.style.display=v?"":"none";
  }
  if(pad!==padVisti){
    padVisti=pad;
    if(!pad){joyMolla(joy.timone);manopole.forEach(manopolaMolla);}
    if(padsEl)padsEl.style.display=pad?"":"none";
  }
  if(pad){timoneVista();manopole.forEach(manopolaDisegna);}
}

// di serie accesi dove non c'è una tastiera; altrove si accendono dal menù
const seTocco=(typeof window!=="undefined"&&"ontouchstart" in window)
            ||(typeof matchMedia==="function"&&matchMedia("(pointer:coarse)").matches);
const joyChk=document.getElementById("joyon");
if(joyChk){
  joyChk.checked=seTocco;
  joyChk.onchange=e=>{
    joyAttiva(e.target.checked);e.target.blur();
    say(joy.on?"Comandi a dito accesi — timone a sinistra, manopole delle scotte a destra"
              :"Comandi a dito spenti");
  };
}
joyAttiva(seTocco);

/* ══════════════════ disegno ══════════════════ */
const cv=document.getElementById("cv"), ctx=cv.getContext("2d");
/* Sulla carta il tasto sinistro fa due cose che vanno distinte a mano: se
   trascini sposti la carta, se lasci dov'eri segni un punto di rotta. Il
   confine è 5 px, perché un click non è mai perfettamente fermo. */
let cliccoCarta=null;
/* Pizzico a due dita: sulla carta è l'unico modo di ingrandire senza
   rotella, e senza di lui il telefono resta bloccato all'inquadratura che
   trova. Finché ci sono due dita giù non si trascina con una sola e non si
   segna niente: il punto di rotta lo segnerebbe il dito che si alza per
   primo, dove capita. Le funzioni sono chiamate dagli ascoltatori ma
   restano richiamabili a mano, come `rotella(e)`, perché la harness non
   recapita eventi. */
const tocchi=new Map();
let pizzico=null;
function pizzicoMisura(){
  const d=[...tocchi.values()];
  return {d:Math.hypot(d[0].x-d[1].x,d[0].y-d[1].y),
          cx:(d[0].x+d[1].x)/2, cy:(d[0].y+d[1].y)/2};
}
function pizzicoMuovi(){
  if(tocchi.size<2)return;
  const s=pizzicoMisura();
  if(!pizzico){pizzico=s;return;}
  // il punto di mezzo trascina la carta...
  chart.x-=(s.cx-pizzico.cx)/chart.z;
  chart.y-=(s.cy-pizzico.cy)/chart.z;
  // ...e la distanza fra le dita la ingrandisce, tenendo fermo quel punto
  const p=c2w(s.cx,s.cy);
  chart.z=clamp(chart.z*(s.d/Math.max(1,pizzico.d)),Math.min(VW,VH)*0.30/world.size,0.9);
  const q=c2w(s.cx,s.cy);
  chart.x+=p.x-q.x;chart.y+=p.y-q.y;
  pizzico=s;
}
function cartaGiu(e){
  if(!chart.on)return;
  tocchi.set(e.pointerId,{x:e.offsetX,y:e.offsetY});
  if(tocchi.size>=2){ pizzico=null;chart.drag=null;cliccoCarta=null;return; }
  chart.drag={x:e.offsetX,y:e.offsetY,cx:chart.x,cy:chart.y};
  cliccoCarta=e.button===0?{x:e.offsetX,y:e.offsetY}:null;
}
function cartaMuovi(e){
  if(!chart.on)return;
  chart.mx=e.offsetX;chart.my=e.offsetY;
  if(tocchi.has(e.pointerId))tocchi.set(e.pointerId,{x:e.offsetX,y:e.offsetY});
  if(tocchi.size>=2){pizzicoMuovi();return;}
  if(chart.drag){chart.x=chart.drag.cx-(e.offsetX-chart.drag.x)/chart.z;
                 chart.y=chart.drag.cy-(e.offsetY-chart.drag.y)/chart.z;}
}
function cartaSu(e){
  const eraPizzico=tocchi.size>=2;
  tocchi.delete(e.pointerId);
  if(tocchi.size<2)pizzico=null;
  if(!eraPizzico&&chart.on&&cliccoCarta
     &&Math.hypot(e.offsetX-cliccoCarta.x,e.offsetY-cliccoCarta.y)<5){
    const p=c2w(e.offsetX,e.offsetY);pianoClick(p.x,p.y);
  }
  cliccoCarta=null;chart.drag=null;
}
cv.addEventListener("pointerdown",e=>{ cartaGiu(e); if(chart.on)cv.setPointerCapture(e.pointerId); });
cv.addEventListener("pointermove",cartaMuovi);
cv.addEventListener("pointerup",cartaSu);
cv.addEventListener("pointercancel",cartaSu);
cv.addEventListener("pointerleave",e=>{tocchi.delete(e.pointerId);if(tocchi.size<2)pizzico=null;
  chart.drag=null;cliccoCarta=null;chart.mx=0;});
let VW=0,VH=0,DPR=1;
function resize(){
  DPR=Math.min(devicePixelRatio||1,2);
  VW=innerWidth;VH=innerHeight;
  cv.width=VW*DPR;cv.height=VH*DPR;cv.style.width=VW+"px";cv.style.height=VH+"px";
}
addEventListener("resize",resize);resize();

const CSS=getComputedStyle(document.documentElement);
const C=n=>CSS.getPropertyValue(n).trim();

let cam={x:0,y:0};
function draw(){
  if(chart.on){drawChart();return;}
  const z=game.zoom;
  cam.x=lerp(cam.x,boat.x+boat.vx*8,0.12);
  cam.y=lerp(cam.y,boat.y+boat.vy*8,0.12);

  ctx.setTransform(DPR,0,0,DPR,0,0);
  ctx.fillStyle=C("--sea");ctx.fillRect(0,0,VW,VH);

  ctx.save();
  ctx.translate(VW/2,VH/2);ctx.scale(z,z);ctx.translate(-cam.x,-cam.y);
  const hw=VW/2/z, hh=VH/2/z;
  const view={x0:cam.x-hw,x1:cam.x+hw,y0:cam.y-hh,y1:cam.y+hh};

  drawWater(view,z);
  drawGusts(z);
  drawStreaks(z);
  for(const is of world.islands) drawIsland(is,view,z);
  drawMarks(z);
  drawPiano(z);
  drawGhost();
  drawWake();
  drawBoat();
  ctx.restore();

  /* La luce del giorno, stesa sopra il mare e sotto gli strumenti. Sta
     qui e non dentro `drawWater` perché deve velare anche le terre, i
     tratteggi del vento e la barca — è l'aria fra te e loro — ma **non**
     gli strumenti, che di notte in barca sono l'unica cosa illuminata e
     devono restare leggibili come di giorno.
     Il nero pieno non arriva mai: al culmine della notte resta una
     velatura, perché una schermata nera non è un gioco. */
  const cielo=tintaDelCielo();
  if(cielo){ ctx.fillStyle=cielo; ctx.fillRect(0,0,VW,VH); }

  drawHUD();
  tutHighlight();
}

/* ── il colore dell'aria, ora per ora ──
   Una tabellina di istanti con il loro colore e la loro densità, e in
   mezzo si interpola. Le ore non sono astronomia: sono la forma che ha
   una giornata di luce in Mediterraneo a mezza stagione, scelta perché
   alba e tramonto durino abbastanza da vedersi passare senza che la notte
   si mangi metà della partita.
   Segue l'orologio e non la casella del meteo: il giorno e la notte ci
   sono comunque, anche col vento fermo. */
const CIELO=[
  [ 0.0,  10, 26, 51, 0.38],   // notte fonda
  [ 4.5,  10, 26, 51, 0.38],
  [ 6.0, 217,112, 54, 0.24],   // l'arancio dell'alba
  [ 8.0, 255,214,150, 0.00],   // giorno pieno: nessuna velatura
  [17.0, 255,214,150, 0.00],
  [19.0, 226,102, 45, 0.20],   // il rosso del tramonto
  [20.5, 120, 62,110, 0.28],   // il viola del crepuscolo
  [22.0,  10, 26, 51, 0.38],
  [24.0,  10, 26, 51, 0.38]
];
function tintaDelCielo(){
  const h=oraH();
  let i=0;
  while(i<CIELO.length-2&&CIELO[i+1][0]<=h) i++;
  const a=CIELO[i], b=CIELO[i+1];
  const u=b[0]===a[0]?0:clamp((h-a[0])/(b[0]-a[0]),0,1);
  const al=lerp(a[4],b[4],u);
  if(al<0.004) return null;                    // di giorno non si disegna niente
  return "rgba("+Math.round(lerp(a[1],b[1],u))+","+Math.round(lerp(a[2],b[2],u))+","
        +Math.round(lerp(a[3],b[3],u))+","+al.toFixed(3)+")";
}

function drawWater(v,z){
  // trama d'onda deterministica per tessere
  const T=90;
  ctx.strokeStyle="rgba(255,255,255,.075)";ctx.lineWidth=1.4/z;
  ctx.beginPath();
  const wv=dv(windDirBase+Math.PI+Math.PI/2);
  for(let tx=Math.floor(v.x0/T);tx<=Math.floor(v.x1/T);tx++)
    for(let ty=Math.floor(v.y0/T);ty<=Math.floor(v.y1/T);ty++){
      let h=(Math.imul(tx,374761393)^Math.imul(ty,668265263))>>>0;
      for(let k=0;k<2;k++){
        h=Math.imul(h^h>>>13,1274126177)>>>0;
        const px=tx*T+(h%1000)/1000*T, py=ty*T+((h>>>10)%1000)/1000*T;
        const len=9+((h>>>20)%100)/100*13;
        const ph=Math.sin(game.t*1.6+px*0.05+py*0.03)*0.25;
        ctx.moveTo(px-wv.x*len*(1+ph),py-wv.y*len*(1+ph));
        ctx.lineTo(px+wv.x*len,py+wv.y*len);
      }
    }
  ctx.stroke();
}
function drawGusts(z){
  for(const g of gusts){
    const gr=ctx.createRadialGradient(g.x,g.y,g.r*0.25,g.x,g.y,g.r);
    gr.addColorStop(0,"rgba(4,26,40,.42)");gr.addColorStop(1,"rgba(4,26,40,0)");
    ctx.fillStyle=gr;ctx.beginPath();ctx.arc(g.x,g.y,g.r,0,TAU);ctx.fill();
  }
}
function drawStreaks(z){
  ctx.lineCap="round";
  for(let b=0;b<3;b++){
    const base=(0.175+b*0.115)*(0.72+windBase/16*0.56)*streakVis;  // fascia = raffica, scala = vento assoluto
    for(let seg=0;seg<SEG;seg++){
      let any=false;
      ctx.beginPath();
      for(const s of streaks){
        if(s.b!==b)continue;
        any=true;
        const t0=(seg+s.ph*0.12)/SEG, t1=t0+0.66/SEG;
        ctx.moveTo(s.x+s.dx*s.len*t0,s.y+s.dy*s.len*t0);
        ctx.lineTo(s.x+s.dx*s.len*t1,s.y+s.dy*s.len*t1);
      }
      if(!any)continue;
      ctx.strokeStyle="rgba(246,240,224,"+(base*(0.34+0.66*seg/(SEG-1))).toFixed(3)+")";
      ctx.lineWidth=(1.15+b*0.75)/z;               // il vento forte "pesa" di più
      ctx.stroke();
    }
    // punta chiara in testa: toglie l'ambiguità sul verso
    ctx.beginPath();let any2=false;
    for(const s of streaks){
      if(s.b!==b)continue;any2=true;
      ctx.moveTo(s.x+s.dx*s.len,s.y+s.dy*s.len);
      ctx.arc(s.x+s.dx*s.len,s.y+s.dy*s.len,(1.25+b*0.55)/z,0,TAU);
    }
    if(any2){ctx.fillStyle="rgba(250,246,234,"+Math.min(0.95,base*1.7).toFixed(3)+")";ctx.fill();}
  }
  ctx.lineCap="butt";
}
function islandPath(is){
  const p=is.p;
  ctx.beginPath();ctx.moveTo(p[0],p[1]);
  for(let i=2;i<p.length;i+=2) ctx.lineTo(p[i],p[i+1]);
  ctx.closePath();
}
function drawIsland(is,v,z){
  if(is.x1+is.hw*3<v.x0||is.x0-is.hw*3>v.x1||is.y1+is.hw*3<v.y0||is.y0-is.hw*3>v.y1)return;
  const w=is.hw;
  ctx.lineJoin="round";ctx.lineCap="round";
  islandPath(is);
  ctx.strokeStyle="rgba(61,146,171,.28)";ctx.lineWidth=w*4.4;ctx.stroke();   // secca esterna
  ctx.strokeStyle="rgba(61,146,171,.42)";ctx.lineWidth=w*1.9;ctx.stroke();   // bassofondo
  ctx.fillStyle=C("--land");ctx.fill();
  ctx.save();ctx.clip();
  ctx.strokeStyle=C("--sand");ctx.lineWidth=w*1.5;ctx.stroke();              // spiaggia, solo dentro
  ctx.restore();
  ctx.strokeStyle="rgba(10,36,51,.45)";ctx.lineWidth=2/z;ctx.stroke();
  if(is.n && is.l){                                                           // toponimo
    ctx.fillStyle="rgba(24,54,42,.55)";
    ctx.font=clamp(Math.min(is.x1-is.x0,is.y1-is.y0)*0.09*z,10,22)/z+"px ui-monospace,monospace";
    ctx.textAlign="center";ctx.textBaseline="middle";
    ctx.fillText(is.n.toUpperCase(),is.l[0],is.l[1]);
    ctx.textBaseline="alphabetic";
  }
}
function drawMarks(z){
  world.marks.forEach((m,i)=>{
    const done=i<game.next, nxt=i===game.next;
    ctx.strokeStyle=nxt?"rgba(226,102,45,.55)":"rgba(243,234,212,.18)";
    ctx.lineWidth=2/z;
    ctx.beginPath();ctx.arc(m.x,m.y,MARK_R,0,TAU);ctx.stroke();
    if(nxt){
      const p=1+Math.sin(game.t*3)*0.12;
      ctx.strokeStyle="rgba(226,102,45,.3)";ctx.beginPath();ctx.arc(m.x,m.y,MARK_R*1.5*p,0,TAU);ctx.stroke();
    }
    ctx.fillStyle=done?"rgba(127,196,122,.85)":C("--accent");
    ctx.beginPath();ctx.arc(m.x,m.y,7,0,TAU);ctx.fill();
    ctx.fillRect(m.x-1,m.y-22,2,22);
    ctx.beginPath();ctx.moveTo(m.x+1,m.y-22);ctx.lineTo(m.x+13,m.y-17);ctx.lineTo(m.x+1,m.y-12);ctx.fill();
    ctx.fillStyle="rgba(243,234,212,.9)";ctx.font=(11/z*3).toFixed(1)+"px ui-monospace,monospace";
    ctx.textAlign="center";ctx.fillText(String(i+1),m.x,m.y+26);
  });
}
function drawGhost(){
  if(!voy||!voy.ghost)return;
  const tr=voy.ghost.track;
  ctx.strokeStyle="rgba(243,234,212,.16)";ctx.lineWidth=1.6/game.zoom;ctx.setLineDash([6/game.zoom,6/game.zoom]);
  ctx.beginPath();ctx.moveTo(tr[0][0],tr[0][1]);
  for(let i=1;i<tr.length;i++)ctx.lineTo(tr[i][0],tr[i][1]);
  ctx.stroke();ctx.setLineDash([]);
  if(!voy.moving)return;
  let a=tr[0],b=tr[tr.length-1];
  for(let i=1;i<tr.length;i++){ if(tr[i][2]>=voy.t){a=tr[i-1];b=tr[i];break;} }
  const f=(b[2]-a[2])>0?clamp((voy.t-a[2])/(b[2]-a[2]),0,1):0;
  const gx=lerp(a[0],b[0],f), gy=lerp(a[1],b[1],f);
  const ang=Math.atan2(b[0]-a[0],-(b[1]-a[1]));
  ctx.save();ctx.translate(gx,gy);ctx.rotate(ang);
  ctx.fillStyle="rgba(243,234,212,.30)";ctx.strokeStyle="rgba(243,234,212,.5)";ctx.lineWidth=0.4;
  const L=K.LOA;
  ctx.beginPath();ctx.moveTo(0,-L*0.55);ctx.lineTo(L*0.17,L*0.45);ctx.lineTo(-L*0.17,L*0.45);ctx.closePath();
  ctx.fill();ctx.stroke();ctx.restore();
}
function drawWake(){
  if(boat.wake.length<3)return;
  ctx.lineCap="round";
  for(let i=1;i<boat.wake.length;i++){
    const a=(1-i/boat.wake.length);
    ctx.strokeStyle="rgba(255,255,255,"+(a*0.16*clamp(boat.wake[i].s/3,0,1)).toFixed(3)+")";
    ctx.lineWidth=1+a*3.4;
    ctx.beginPath();ctx.moveTo(boat.wake[i-1].x,boat.wake[i-1].y);ctx.lineTo(boat.wake[i].x,boat.wake[i].y);ctx.stroke();
  }
  ctx.lineCap="butt";
}
function drawBoat(){
  const L=K.LOA, B=L*0.32;
  ctx.save();
  ctx.translate(boat.x,boat.y);ctx.rotate(boat.h);
  const hs=1-Math.abs(boat.heel)*0.28;                 // sbandamento visto dall'alto
  ctx.save();ctx.scale(hs,1);ctx.translate(boat.heel*B*0.5,0);

  // scafo
  ctx.beginPath();
  ctx.moveTo(0,-L*0.55);
  ctx.bezierCurveTo(B*0.62,-L*0.24, B*0.5,L*0.22, B*0.38,L*0.45);
  ctx.lineTo(-B*0.38,L*0.45);
  ctx.bezierCurveTo(-B*0.5,L*0.22,-B*0.62,-L*0.24,0,-L*0.55);
  ctx.closePath();
  ctx.fillStyle="#f4efe2";ctx.fill();
  ctx.strokeStyle="rgba(10,36,51,.55)";ctx.lineWidth=0.35;ctx.stroke();
  // pozzetto
  ctx.fillStyle="#c9b98f";
  ctx.beginPath();ctx.ellipse(0,L*0.22,B*0.24,L*0.16,0,0,TAU);ctx.fill();
  ctx.restore();

  // randa (albero a -0.12L)
  // ── vele: stessa costruzione per randa e fiocco  // ── vele: stessa costruzione per randa e fiocco
  // Il colore della vela dice la regolazione: ambra = fileggia, bianco-verde =
  // ottima, arancio = in stallo, azzurro = a collo (messa lì apposta).
  const SAILCOL={
    collo:   ["rgba(150,196,224,.88)","rgba(96,168,214,1)"],
    lasca:   ["rgba(240,226,190,.62)","rgba(232,177,61,.85)"],
    fileggia:["rgba(232,199,116,.42)","rgba(232,177,61,.95)"],
    stretta: ["rgba(232,199,116,.42)","rgba(232,177,61,.95)"],
    ottima:  ["rgba(238,252,236,.96)","rgba(127,196,122,1)"],
    aperta:  ["rgba(238,252,236,.96)","rgba(127,196,122,1)"],   // in poppa è giusto così
    cazzata: ["rgba(243,238,225,.92)","rgba(196,192,176,.9)"],
    stallo:  ["rgba(226,150,110,.94)","rgba(226,102,45,1)"],
    sventato:["rgba(240,226,190,.45)","rgba(232,177,61,.70)"]   // solo spinnaker
  };
  const trimColor=st=>SAILCOL[st]||SAILCOL.cazzata;
  function sail(ox,oy,ang,len,side,luff,st){
    const col=trimColor(st);
    const d=dv(ang), cx=ox+d.x*len, cy=oy+d.y*len;
    const camber=(1-luff)*0.22+0.05;
    const bulge=dv(ang+side*Math.PI/2);
    const mx=(ox+cx)/2+bulge.x*len*camber, myy=(oy+cy)/2+bulge.y*len*camber;
    ctx.fillStyle=col[0];
    ctx.beginPath();ctx.moveTo(ox,oy);
    if(luff>0.5){                                    // fileggia: il bordo sbatte
      const f=Math.sin(game.t*22+len)*0.16*luff;
      ctx.quadraticCurveTo(mx+f*len,myy+f*len*0.3,cx,cy);
      ctx.quadraticCurveTo(mx-f*len,myy-f*len*0.3,ox,oy);
    }else{
      ctx.quadraticCurveTo(mx,myy,cx,cy);ctx.lineTo(ox,oy);
    }
    ctx.closePath();ctx.fill();
    ctx.strokeStyle=col[1];ctx.lineWidth=0.42;ctx.stroke();   // bordo colorato = spia
    ctx.strokeStyle="rgba(10,36,51,.75)";ctx.lineWidth=0.42;  // boma / punta di scotta
    ctx.beginPath();ctx.moveTo(ox,oy);ctx.lineTo(cx,cy);ctx.stroke();

    // filetti segnavento: sottovento verde, sopravvento rosso.
    // Dritti indietro = flusso attaccato. Sollevati = fileggia. Che vorticano = stallo.
    const bx0=ox+d.x*len*0.42, by0=oy+d.y*len*0.42;
    const per=dv(ang+side*Math.PI/2), tl=len*0.15;
    const jit=Math.sin(game.t*16+len*3);
    for(const lee of [1,-1]){
      let dir=ang+jit*0.05;
      if(luff>0.5 && lee<0) dir=ang+side*(1.55+jit*0.45);       // sopravvento si alza
      else if(st==="stallo" && lee>0) dir=ang-side*(1.9+jit*0.55); // sottovento vortica
      const dd=dv(dir);
      const px=bx0+per.x*0.5*lee, py=by0+per.y*0.5*lee;
      ctx.strokeStyle=lee>0?"rgba(110,224,110,.95)":"rgba(238,88,70,.95)";
      ctx.lineWidth=0.3;
      ctx.beginPath();ctx.moveTo(px,py);ctx.lineTo(px+dd.x*tl,py+dd.y*tl);ctx.stroke();
    }
  }
  const my=-L*0.12;
  if(boat.spi){                                      // spinnaker: grande, tondo, colorato
    const ang=boat.jibDraw, side=boat.boomSide, len=L*0.52;
    const d=dv(ang), cx=d.x*len, cy=-L*0.55+d.y*len;
    const bulge=dv(ang+side*Math.PI/2);
    const f=boat.spiLimp?Math.sin(game.t*14)*0.12:0;
    const c1=(-L*0.55+cy)/2+bulge.x*len*(0.42+f), c2=0;
    // Il corpo resta arancione — è l'identità dello spi — ma il bordo fa da
    // spia della regolazione come sulle altre vele: prima era un filo scuro
    // fisso, e lo spinnaker era l'unica vela il cui colore non diceva niente.
    const molle=boat.stJ==="sventato"||boat.stJ==="fileggia";
    ctx.fillStyle=molle?"rgba(226,140,90,.45)":"rgba(230,126,60,.88)";
    ctx.strokeStyle=trimColor(boat.stJ)[1];ctx.lineWidth=0.55;
    ctx.beginPath();ctx.moveTo(0,-L*0.55);
    ctx.quadraticCurveTo(cx/2+bulge.x*len*(0.55+f),(-L*0.55+cy)/2+bulge.y*len*(0.55+f),cx,cy);
    ctx.quadraticCurveTo(cx/2+bulge.x*len*(0.16+f),(-L*0.55+cy)/2+bulge.y*len*(0.16+f),0,-L*0.55);
    ctx.closePath();ctx.fill();ctx.stroke();
  }else if(boat.jibFurled){                          // fiocco avvolto sullo strallo
    ctx.strokeStyle="rgba(214,205,182,.95)";ctx.lineWidth=1.1;
    ctx.beginPath();ctx.moveTo(0,-L*0.55);ctx.lineTo(0,-L*0.40);ctx.stroke();
  }else{
    sail(0,-L*0.55,boat.jibDraw,L*0.40,boat.jibSide,boat.luffJ,boat.stJ);
  }
  sail(0,my,boat.boomDraw,L*0.44*(0.72+0.28*K.REEF[boat.reef]),boat.boomSide,boat.luff,boat.stM);
  ctx.fillStyle="#3a3a33";ctx.beginPath();ctx.arc(0,my,0.55,0,TAU);ctx.fill();
  // timone: barra a dritta -> la pala devia a dritta, la poppa va a sinistra,
  // la prua accosta a dritta. Prima era disegnata al contrario.
  const rd=dv(Math.PI-boat.rudder*0.55);
  ctx.strokeStyle="rgba(10,36,51,.7)";ctx.lineWidth=0.5;
  ctx.beginPath();ctx.moveTo(0,L*0.45);ctx.lineTo(rd.x*L*0.16,L*0.45+rd.y*L*0.16);ctx.stroke();
  ctx.restore();
}

/* ══════════════════ strumenti ══════════════════ */
function pointOfSail(twa){
  const a=Math.abs(twa*R2D);
  if(a<32)return"NEL VENTO";
  if(a<52)return"BOLINA STRETTA";
  if(a<72)return"BOLINA LARGA";
  if(a<105)return"TRAVERSO";
  if(a<140)return"LASCO";
  if(a<168)return"GRAN LASCO";
  return"POPPA";
}
function panel(x,y,w,h){
  ctx.fillStyle="rgba(8,32,46,.80)";ctx.fillRect(x,y,w,h);
  ctx.strokeStyle="rgba(243,234,212,.22)";ctx.lineWidth=1;ctx.strokeRect(x+.5,y+.5,w-1,h-1);
}
function label(t,x,y){ctx.fillStyle=C("--chart-dim");ctx.font="10px ui-monospace,monospace";
  ctx.textAlign="left";ctx.fillText(t,x,y);}
function value(t,x,y,col,size){ctx.fillStyle=col||C("--chart");
  ctx.font=(size||16)+"px ui-monospace,monospace";ctx.textAlign="left";ctx.fillText(t,x,y);}

/* ── impaginazione degli strumenti ──
   Gli strumenti sono disegnati a coordinate fisse, pensate per la finestra
   di un computer. Su un telefono in verticale quelle stesse coordinate si
   accavallano: la rosa dei venti finisce sopra il pannello della velocità,
   la carta ridotta sotto le scotte, e i pulsanti di comando sopra tutto.

   Invece di ritoccare cento coordinate si stringe il contesto e si finge
   una finestra più larga: `hudScala()` è il fattore, e dentro `drawHUD()`
   VW e VH sono da lì in poi quelle FINTE. Chi disegna in coordinate di
   schermo vere dentro quella scala — la freccia della boa fuori campo —
   deve dividere per la scala, ed è l'unico posto dove serve ricordarsene.

   Il minimo di 0,72 non è arbitrario: sotto quella soglia le scritte da
   10 px diventano illeggibili, quindi da lì in giù non si stringe più ma
   si toglie roba — rosa più piccola e carta ridotta via, che a quelle
   larghezze non ci sta comunque. */
function hudScala(){ return clamp(Math.min(VW/760,VH/560),0.72,1); }
/* La soglia di «schermo stretto» è in pixel VERI e non finti perché la
   divide con il foglio di stile: sotto i 640 px il menù diventa una fascia
   e il pulsante ☰ passa in alto a destra, dove la rosa deve fargli posto.
   Se cambia qui, cambia la @media di index.html. La usa anche la carta
   nautica, che di suo non passa da hudBox(). */
function schermoStretto(){ return VW<640; }
function hudBox(){
  const hs=hudScala();
  const W=VW/hs, H=VH/hs;               // schermo in unità degli strumenti
  const stretto=schermoStretto();
  const rosa=stretto?56:76;
  const bh=178, bw=stretto?clamp(W-28,306,470):306;
  const fondo=H-joyInset()/hs;          // sopra i joystick, dove le dita non arrivano
  const ry=rosa+26+(stretto?42:0);      // la rosa scende sotto il pulsante ☰
  // la carta ridotta si disegna solo se ci sta davvero: nella colonna di
  // destra deve entrare tutta sotto la scritta del vento apparente, e col
  // telefono per il lungo quello spazio non c'è
  const cartina=hud.cartina && !stretto && fondo-(ry+rosa+40) > 196;
  return {hs,W,H,fondo,stretto,
          rosa,rx:W-(rosa+26),ry,
          bx:14,by:fondo-bh-14,bw,bh,              // scotte, bilanciamento e timone
          cartina};
}

/* Dove sta la carta ridotta, in pixel VERI di schermo — dentro drawHUD le
   sue coordinate sono quelle finte di hudBox(), ma la rotella arriva con
   quelle vere e le due si mescolano solo qui. Serve per sapere se lo
   scatto è capitato sopra la cartina, che è il modo in cui la si zooma. */
function cartinaRett(){
  const box=hudBox();
  if(!box.cartina) return null;
  const l=MINI_LATO*box.hs;
  return {x:(box.W-MINI_LATO-14)*box.hs, y:(box.fondo-MINI_LATO-14)*box.hs, l};
}
function suCartina(x,y){
  const r=cartinaRett();
  return !!r && x>=r.x && x<=r.x+r.l && y>=r.y && y<=r.y+r.l;
}
/* La scala della carta ridotta e il punto che ci sta in mezzo. A zoom 1 il
   conto dà esattamente l'inquadratura di sempre — tutta la carta, centrata
   sull'origine — e da lì in su si stringe attorno alla barca senza mai
   uscire dai bordi del mondo. */
function cartinaVista(){
  const semi=world.size*1.06/(2*mini.z), lim=world.size*0.53-semi;
  return {k:MINI_LATO/(2*semi),
          cx:clamp(boat.x,-lim,lim), cy:clamp(boat.y,-lim,lim)};
}

function drawHUD(){
  const box=hudBox();
  ctx.save();ctx.scale(box.hs,box.hs);
  const VW=box.W, VH=box.H;             // finestra finta: vedi hudBox()
  const w=windAt(boat.x,boat.y);
  const sp=Math.hypot(boat.vx,boat.vy), kn=sp*1.94384;
  const twa=norm(norm(w.from)-boat.h);
  const hdg=(norm(boat.h)*R2D+360)%360;

  /* ── strumenti, in alto a sinistra */
  // col mare vivo il riquadro cresce di una riga: quella sul fondo
  const px=14,py=14,pw=196,ph=meteoDin?168:148;
  if(hud.strumenti){
  panel(px,py,pw,ph);
  label("VELOCITÀ",px+12,py+20);
  value(kn.toFixed(1),px+12,py+46,C("--chart"),26);
  label("kn",px+12+ctx.measureText(kn.toFixed(1)).width+6,py+46);
  label("ROTTA",px+112,py+20);
  value(String(Math.round(hdg)).padStart(3,"0")+"°",px+112,py+44,C("--chart"),18);
  ctx.fillStyle="rgba(243,234,212,.15)";ctx.fillRect(px+12,py+58,pw-24,1);
  label("VENTO REALE",px+12,py+76);
  if(w.spd>windBase*1.10||w.spd<windBase*0.72){
    const om=w.spd<windBase*0.72;
    ctx.fillStyle=om?C("--warn"):C("--accent");ctx.font="10px ui-monospace,monospace";
    ctx.textAlign="right";ctx.fillText(om?"IN OMBRA":"RAFFICA",px+pw-12,py+76);ctx.textAlign="left";}
  value(String(Math.round((w.from*R2D+360)%360)).padStart(3,"0")+"°  "+(w.spd*1.94384).toFixed(0)+" kn",px+12,py+94,C("--chart"),13);
  label("ANDATURA",px+12,py+112);
  ctx.fillStyle=Math.abs(twa*R2D)<32?C("--warn"):C("--good");
  ctx.font="12px ui-monospace,monospace";ctx.textAlign="right";
  ctx.fillText(pointOfSail(twa),px+pw-12,py+112);
  /* L'ora di bordo. Sta qui e non altrove perché è un dato di navigazione
     come la rotta: quanta luce resta decide se si entra in quella cala o
     si passa al largo. Il giorno si mostra solo dal secondo in poi, che è
     quando comincia a voler dire qualcosa. */
  ctx.fillStyle="rgba(243,234,212,.15)";ctx.fillRect(px+12,py+124,pw-24,1);
  label("ORA DI BORDO",px+12,py+140);
  const gg=giornoDiBordo(), fase=faseDelCielo();
  ctx.fillStyle=fase==="notte"?C("--chart-dim"):C("--chart");
  ctx.font="12px ui-monospace,monospace";ctx.textAlign="right";
  ctx.fillText(oraHM()+(gg?"  g"+(gg+1):"")+"  "+fase,px+pw-12,py+140);
  ctx.textAlign="left";
  /* ── sul fondo ──
     La riga che rende visibile la corrente. Il numero grande là sopra è la
     velocità **sull'acqua** — il solcometro, quello a cui rispondono le
     vele e a cui è tarato il polare — e non cambia di un decimo perché
     l'acqua si muove. Quella che cambia è dove finisci: qui sotto ci sono
     i nodi fatti sul fondo e la rotta vera, cioè la scia. Quando la
     corrente è di traverso i due numeri divergono, ed è esattamente il
     momento in cui te ne devi accorgere.
     Sono i due numeri che uno strumento vero tiene distinti, e finché il
     mare stava fermo non c'era motivo di mostrarli entrambi. */
  if(meteoDin){
    const gx=boat.vx+boat.cx, gy=boat.vy+boat.cy;
    const sog=Math.hypot(gx,gy)*1.94384;
    const cog=(angOf(gx,gy)*R2D+360)%360;
    const cor=Math.hypot(boat.cx,boat.cy)*1.94384;
    ctx.fillStyle="rgba(243,234,212,.15)";ctx.fillRect(px+12,py+152,pw-24,1);
    label("SUL FONDO",px+12,py+162);
    // in evidenza quando la corrente conta davvero: mezzo nodo in su
    ctx.fillStyle=cor>0.5?C("--accent"):C("--chart");
    ctx.font="12px ui-monospace,monospace";ctx.textAlign="right";
    ctx.fillText(sog.toFixed(1)+" kn  "+String(Math.round(cog)).padStart(3,"0")+"°",px+pw-12,py+162);
    ctx.textAlign="left";
  }
  }

  /* ── rosa dei venti, in alto a destra */
  if(hud.rosa){
  const cxr=box.rx, cyr=box.ry, R=box.rosa;
  ctx.save();ctx.translate(cxr,cyr);
  // rk: la rosa dei venti si rimpicciolisce tutta insieme sugli schermi
  // stretti — tacche, freccia e barchetta in proporzione al raggio
  const rk=R/76;
  ctx.fillStyle="rgba(8,32,46,.80)";ctx.beginPath();ctx.arc(0,0,R+14*rk,0,TAU);ctx.fill();
  ctx.strokeStyle="rgba(243,234,212,.22)";ctx.lineWidth=1;ctx.stroke();
  // corona graduata orientata a prua
  ctx.save();ctx.rotate(-boat.h);
  for(let a=0;a<360;a+=10){
    const p=dv(a*D2R), big=a%90===0;
    ctx.strokeStyle=big?"rgba(243,234,212,.75)":"rgba(243,234,212,.3)";
    ctx.lineWidth=big?1.6:1;
    ctx.beginPath();ctx.moveTo(p.x*R,p.y*R);ctx.lineTo(p.x*(R-(big?11:6)*rk),p.y*(R-(big?11:6)*rk));ctx.stroke();
  }
  ctx.fillStyle="rgba(243,234,212,.8)";ctx.font=(rk<1?9:10)+"px ui-monospace,monospace";
  ctx.textAlign="center";ctx.textBaseline="middle";
  ["N","E","S","W"].forEach((s,i)=>{const p=dv(i*90*D2R);ctx.fillText(s,p.x*(R-22*rk),p.y*(R-22*rk));});
  // freccia vento reale (da dove viene)
  const wp=dv(w.from);
  ctx.strokeStyle=C("--accent");ctx.lineWidth=2.5*rk;
  ctx.beginPath();ctx.moveTo(wp.x*(R-2),wp.y*(R-2));ctx.lineTo(wp.x*22*rk,wp.y*22*rk);ctx.stroke();
  ctx.fillStyle=C("--accent");
  const wn=dv(w.from+Math.PI/2);
  ctx.beginPath();ctx.moveTo(wp.x*20*rk,wp.y*20*rk);
  ctx.lineTo(wp.x*34*rk+wn.x*7*rk,wp.y*34*rk+wn.y*7*rk);
  ctx.lineTo(wp.x*34*rk-wn.x*7*rk,wp.y*34*rk-wn.y*7*rk);ctx.closePath();ctx.fill();
  // settore proibito
  ctx.fillStyle="rgba(232,177,61,.12)";
  ctx.beginPath();ctx.moveTo(0,0);
  ctx.arc(0,0,R,w.from-Math.PI/2-35*D2R,w.from-Math.PI/2+35*D2R);ctx.closePath();ctx.fill();
  ctx.restore();
  // vento apparente (relativo alla prua, quindi fuori dalla rotazione)
  const ap=dv(norm(boat.beta));
  ctx.strokeStyle="rgba(243,234,212,.55)";ctx.lineWidth=1.4;ctx.setLineDash([3,3]);
  ctx.beginPath();ctx.moveTo(ap.x*(R-6),ap.y*(R-6));ctx.lineTo(0,0);ctx.stroke();ctx.setLineDash([]);
  // barchetta al centro con la vela
  const pr=18*rk, pp=10*rk, pl=6*rk;
  ctx.fillStyle="rgba(243,234,212,.9)";
  ctx.beginPath();ctx.moveTo(0,-pr);ctx.lineTo(pl,pp);ctx.lineTo(-pl,pp);ctx.closePath();ctx.fill();
  const bp=dv(boat.boomDraw), jp=dv(boat.jibDraw);
  ctx.lineWidth=2.5*rk;
  ctx.strokeStyle=boat.luff>0.5?C("--warn"):C("--good");
  ctx.beginPath();ctx.moveTo(0,-4*rk);ctx.lineTo(bp.x*17*rk,-4*rk+bp.y*17*rk);ctx.stroke();
  ctx.lineWidth=1.8*rk;
  ctx.strokeStyle=boat.luffJ>0.5?C("--warn"):C("--good");
  ctx.beginPath();ctx.moveTo(0,-pr);ctx.lineTo(jp.x*13*rk,-pr+jp.y*13*rk);ctx.stroke();
  ctx.textBaseline="alphabetic";
  ctx.restore();
  ctx.fillStyle=C("--chart-dim");ctx.font="9px ui-monospace,monospace";ctx.textAlign="center";
  ctx.fillText("VENTO APP "+Math.round(Math.abs(boat.beta*R2D))+"°"+(boat.beta>0?" DRITTA":" SIN"),cxr,cyr+R+22*rk+8);
  /* Se con questo abbrivio si passa il vento. Lo sapeva già il polare e non
     lo diceva a nessuno: la stessa soglia che usa la manovra assistita,
     mostrata *prima* di provarci invece che dopo essere finiti in panne.
     Si accende solo stringendo il vento, che è l'unica andatura in cui la
     domanda ha senso — in poppa si stramba sempre. */
  if(Math.abs(boat.beta)<70*D2R){
    const ok=virataPronta();
    ctx.fillStyle=ok?C("--good"):C("--warn");
    ctx.fillText(ok?"● VIRATA: SI PASSA":"○ VIRATA: POCO ABBRIVIO",cxr,cyr+R+22*rk+20);
  }
  }

  /* ── regolazione / timone / sbandamento, in basso a sinistra */
  if(hud.scotte){
  const bw=box.bw, bh=box.bh, bx=box.bx, by=box.by;
  panel(bx,by,bw,bh);
  const gw=bw-24, gx=bx+12;
  function sailGauge(name,y,trimRad,W,st,extra){
    label(name,gx,y);
    const TXT={
      collo:   ["A COLLO — LA PRUA CADE","#6ea8d6"],
      avvolto: ["AVVOLTO (F)",C("--chart-dim")],
      sventato:["SVENTATO — POGGIA O AMMAINA",C("--warn")],
      fileggia:["FILEGGIA — CAZZA",C("--warn")],
      stretta: ["PRUA TROPPO AL VENTO — POGGIA",C("--warn")],
      ottima:  ["OTTIMA",C("--good")],
      aperta:  ["TUTTA APERTA — SPINTA MASSIMA",C("--good")],
      cazzata: ["UN PO' CAZZATA — LASCA",C("--chart")],
      lasca:   ["TROPPO LASCATA — CAZZA",C("--warn")],
      stallo:  ["IN STALLO — LASCA",C("--accent")]
    };
    // La regolazione automatica (T) tocca trim e jib da sola: senza un avviso
    // persistente qui, frecce e rotella sembrano rotte perché non cambiano niente.
    const auto=game.auto&&st!=="collo"&&st!=="avvolto"&&st!=="sventato";
    const t=auto?["AUTOMATICA — T TORNA AL MANUALE",C("--accent")]:(TXT[st]||TXT.cazzata);
    ctx.textAlign="right";ctx.font="10px ui-monospace,monospace";
    ctx.fillStyle=t[1];ctx.fillText((extra||"")+t[0],gx+gw,y);ctx.textAlign="left";

    const gy=y+7;
    if(st==="avvolto"||st==="collo"||st==="sventato"){
      ctx.fillStyle="rgba(243,234,212,.07)";ctx.fillRect(gx,gy,gw,11);
      if(st==="collo"){ctx.fillStyle="rgba(110,168,214,.30)";ctx.fillRect(gx,gy,gw,11);}
      return;
    }
    // La barra è la POSIZIONE DELLA SCOTTA, da tutta cazzata (sx) a tutta lascata (dx).
    // La fascia verde è dove dovrebbe stare adesso: basta portarci sopra il segno.
    const lo=W.lo*R2D, hi=W.hi*R2D, maxTdeg=W.maxT*R2D;
    const X=v=>gx+gw*clamp(v,0,maxTdeg)/maxTdeg;
    ctx.fillStyle="rgba(226,102,45,.26)";ctx.fillRect(gx,gy,X(lo)-gx,11);          // troppo cazzata
    ctx.fillStyle="rgba(127,196,122,.40)";ctx.fillRect(X(lo),gy,X(hi)-X(lo),11);   // finestra buona
    ctx.fillStyle="rgba(232,177,61,.28)";ctx.fillRect(X(hi),gy,gx+gw-X(hi),11);    // troppo lascata
    ctx.fillStyle="rgba(127,196,122,.9)";ctx.fillRect(X(W.opt*R2D)-0.5,gy,1,11);   // ottimo
    ctx.fillStyle=C("--chart");ctx.fillRect(X(trimRad*R2D)-1.5,gy-3,3,17);
    ctx.font="9px ui-monospace,monospace";ctx.fillStyle="rgba(243,234,212,.35)";
    ctx.fillText("CAZZATA",gx+2,gy+9.5);
    ctx.textAlign="right";ctx.fillText("LASCATA",gx+gw-2,gy+9.5);ctx.textAlign="left";
  }
  sailGauge(boat.reef?"RANDA · "+boat.reef+"ª MANO":"RANDA",by+18,boat.trim,boat.wM,boat.stM);
  sailGauge(boat.spi?"SPINNAKER":"FIOCCO",by+52,boat.jib,boat.wJ,boat.stJ,boat.butterfly?"A FARFALLA · ":"");

  // bilanciamento: da che parte tira la barca quando molli la barra
  label("BILANCIAMENTO",gx,by+88);
  const bal=boat.balance, sens=Math.abs(boat.yawSail||0)>0.5;   // °/s: sotto è ininfluente
  let btxt,bcol;
  if(!sens){btxt="NEUTRO — TIENE LA ROTTA";bcol=C("--good");}
  else if(bal>0.30){btxt="ORZA — CAZZA IL FIOCCO";bcol=C("--warn");}
  else if(bal<-0.30){btxt="PUGGIA — CAZZA LA RANDA";bcol=C("--warn");}
  else{btxt="NEUTRO — TIENE LA ROTTA";bcol=C("--good");}
  ctx.textAlign="right";ctx.font="10px ui-monospace,monospace";ctx.fillStyle=bcol;
  ctx.fillText(btxt,gx+gw,by+88);ctx.textAlign="left";
  const by2=by+95;
  ctx.fillStyle="rgba(243,234,212,.10)";ctx.fillRect(gx,by2,gw,9);
  ctx.fillStyle="rgba(127,196,122,.30)";ctx.fillRect(gx+gw*0.35,by2,gw*0.30,9);
  ctx.fillStyle=C("--chart");ctx.fillRect(gx+gw/2+bal*gw/2-1.5,by2-3,3,15);
  ctx.font="9px ui-monospace,monospace";ctx.fillStyle=C("--chart-dim");
  ctx.fillText("FIOCCO",gx,by2+22);ctx.textAlign="right";ctx.fillText("RANDA",gx+gw,by2+22);ctx.textAlign="left";

  // barra: comando (fantasma) e pala reale
  label("TIMONE",gx,by+140);
  const rx=gx+58, rw2=Math.min(104,gw-178);
  ctx.strokeStyle="rgba(243,234,212,.25)";ctx.beginPath();
  ctx.moveTo(rx,by+136);ctx.lineTo(rx+rw2,by+136);ctx.stroke();
  ctx.fillStyle="rgba(243,234,212,.25)";ctx.fillRect(rx+rw2/2-.5,by+132,1,8);
  ctx.fillStyle="rgba(243,234,212,.35)";ctx.fillRect(rx+rw2/2+boat.rudderCmd*rw2/2-1,by+129,2,14);
  ctx.fillStyle=C("--chart");ctx.fillRect(rx+rw2/2+boat.rudder*rw2/2-1.5,by+131,3,10);
  // cavallino: il neutro a cui tornano i comandi, sotto la scala
  if(Math.abs(boat.rudderTrim)>0.005){ctx.fillStyle=C("--accent");
    ctx.fillRect(rx+rw2/2+boat.rudderTrim*rw2/2-1,by+143,2,5);}
  label("SBAND.",gx+gw-120,by+140);
  ctx.fillStyle=Math.abs(boat.heel)>0.7?C("--accent"):C("--chart");
  ctx.font="13px ui-monospace,monospace";ctx.textAlign="right";
  ctx.fillText(Math.round(Math.abs(boat.heel)*32)+"°",gx+gw,by+141);ctx.textAlign="left";

  // col cavallino inserito la riga dice quello: un neutro spostato senza
  // segnale fisso è esattamente l'inganno già corretto per le vele automatiche
  const cavOn=!game.pilot&&Math.abs(boat.rudderTrim)>0.005;
  label(cavOn?"CAVALLINO":(game.pilot===1?"BARRA":"AUTOTIMONIERE"),gx,by+164);
  ctx.textAlign="right";ctx.font="10px ui-monospace,monospace";
  if(cavOn){ctx.fillStyle=C("--accent");
    ctx.fillText(Math.round(Math.abs(boat.rudderTrim)*100)+"% "+(boat.rudderTrim>0?"DRITTA":"SIN")
      +"  ·  MAIUSC+SPAZIO AZZERA",gx+gw,by+164);}
  else if(game.pilot===1){ctx.fillStyle=C("--chart");
    ctx.fillText("RICHIAMO AL CENTRO",gx+gw,by+164);}
  else if(game.pilot===2){ctx.fillStyle=C("--good");
    ctx.fillText("ROTTA "+String(Math.round((game.pilotTgt*R2D+360)%360)).padStart(3,"0")+"°",gx+gw,by+164);}
  else if(game.pilot===3){ctx.fillStyle=C("--good");
    ctx.fillText("VENTO "+Math.round(Math.abs(game.pilotTgt*R2D))+"° "+(game.pilotTgt>0?"DRITTA":"SIN"),gx+gw,by+164);}
  else{ctx.fillStyle=C("--chart-dim");ctx.fillText("SPENTO  ·  Z PER INSERIRE",gx+gw,by+164);}
  ctx.textAlign="left";
  }
  /* ── carta ridotta, in basso a destra — su schermo stretto non ci sta e
     non si disegna: la carta intera è a un tasto (C) o a un pulsante */
  if(box.cartina){
  const ms=MINI_LATO, mx=VW-ms-14, my2=box.fondo-ms-14;
  panel(mx,my2,ms,ms);
  const vista=cartinaVista(), k=vista.k;
  ctx.save();ctx.beginPath();ctx.rect(mx,my2,ms,ms);ctx.clip();
  ctx.translate(mx+ms/2,my2+ms/2);ctx.scale(k,k);ctx.translate(-vista.cx,-vista.cy);
  ctx.fillStyle="rgba(61,146,171,.30)";
  for(const is of world.islands){islandPath(is);ctx.fill();}
  // boe e barca rimpiccioliscono con lo zoom: sono segni, non oggetti, e
  // devono restare grandi uguali sullo schermo mentre la carta si allarga
  const mr=world.size/120/mini.z;
  world.marks.forEach((m,i)=>{
    ctx.fillStyle=i<game.next?C("--good"):(i===game.next?C("--accent"):"rgba(243,234,212,.35)");
    ctx.beginPath();ctx.arc(m.x,m.y,mr,0,TAU);ctx.fill();
  });
  if(piano.pts.length){                                 // la rotta pianificata, per intero
    ctx.strokeStyle="rgba(127,196,122,.65)";ctx.lineWidth=1.6/k;
    ctx.beginPath();
    piano.pts.forEach((p,j)=>j?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));
    ctx.stroke();
  }
  // i porti compaiono quando c'è lo spazio per distinguerli: a tutta carta
  // sarebbero venti puntini appiccicati sopra le coste
  if(mini.z>=2.5){
    ctx.fillStyle="rgba(243,234,212,.45)";
    for(const p of (world.ports||[])){ctx.beginPath();ctx.arc(p.x,p.y,mr*0.7,0,TAU);ctx.fill();}
  }
  ctx.fillStyle=C("--chart");
  ctx.save();ctx.translate(boat.x,boat.y);ctx.rotate(boat.h);
  const bs=world.size/40/mini.z;
  ctx.beginPath();ctx.moveTo(0,-bs);ctx.lineTo(bs*0.6,bs*0.73);ctx.lineTo(-bs*0.6,bs*0.73);ctx.closePath();ctx.fill();
  ctx.restore();ctx.restore();
  // il fattore di zoom in un angolo: senza, la rotella sulla cartina è un
  // comando che non esiste finché non lo si trova per sbaglio
  ctx.font="9px ui-monospace,monospace";ctx.textAlign="right";
  ctx.fillStyle=mini.z>1?C("--accent"):"rgba(243,234,212,.35)";
  ctx.fillText("×"+numIt(Math.round(mini.z*10)/10),mx+ms-5,my2+ms-5);
  ctx.textAlign="left";
  }

  /* ── la colonna di sinistra ──
     Regata (quando non ci sta in alto), traversata, incarico e rotta si
     impilano uno sotto l'altro. `colY` è il primo posto libero e scende
     solo per i riquadri che si disegnano davvero: spegnendone uno dal menù
     non deve restare il suo buco, e spegnendo gli strumenti la colonna
     comincia da sopra. */
  let colY=hud.strumenti ? py+ph+10 : py;

  /* ── regata, in alto a destra sotto la rosa */
  const ry=14, tw=176;
  const tp=VW-14-176-232 > 240 ? VW-14-176-232 : px;   // sotto gli strumenti se non c'è spazio
  const ryy=tp===px ? colY : ry;
  if(hud.regata){
  if(tp===px) colY+=74;
  panel(tp,ryy,tw,64);
  label("REGATA",tp+12,ryy+18);
  ctx.textAlign="left";
  value(game.done?fmtT(game.done):fmtT(game.clock),tp+12,ryy+44,game.done?C("--good"):C("--chart"),20);
  ctx.font="10px ui-monospace,monospace";ctx.fillStyle=C("--chart-dim");ctx.textAlign="right";
  ctx.fillText(game.done?"COMPLETATA":"BOA "+(game.next+1)+"/"+world.marks.length,tp+tw-12,ryy+44);
  if(!game.done && world.marks[game.next]){
    const m=world.marks[game.next];
    const d=Math.hypot(m.x-boat.x,m.y-boat.y);
    const br=(angOf(m.x-boat.x,m.y-boat.y)*R2D+360)%360;
    ctx.textAlign="left";ctx.font="10px ui-monospace,monospace";ctx.fillStyle=C("--chart-dim");
    ctx.fillText("RILEV "+String(Math.round(br)).padStart(3,"0")+"°   "+(d<1000?Math.round(d)+" m":(d/1000).toFixed(2)+" km"),tp+12,ryy+58);
    // freccia sul bordo se la boa è fuori campo. Qui si mescolano due
    // sistemi: la boa sta in coordinate di schermo VERE, gli strumenti in
    // quelle finte di hudBox(), quindi lo zoom va diviso per la scala.
    const zh=game.zoom/box.hs;
    const sx=VW/2+(m.x-cam.x)*zh, sy=VH/2+(m.y-cam.y)*zh;
    if(sx<40||sx>VW-40||sy<40||sy>VH-40){
      const a=Math.atan2(sy-VH/2,sx-VW/2);
      const ex=VW/2+Math.cos(a)*Math.min(VW/2-46,VH/2-46), ey=VH/2+Math.sin(a)*Math.min(VW/2-46,VH/2-46);
      ctx.save();ctx.translate(ex,ey);ctx.rotate(a);
      ctx.fillStyle=C("--accent");ctx.globalAlpha=.85;
      ctx.beginPath();ctx.moveTo(14,0);ctx.lineTo(-8,8);ctx.lineTo(-8,-8);ctx.closePath();ctx.fill();
      ctx.restore();
    }
  }
  }

  /* ── traversata in corso */
  if(hud.traversata&&voy&&voy.moving){
    const tw2=176, tx=14, ty=colY;
    colY+=(voy.ghost?62:46)+10;
    panel(tx,ty,tw2,voy.ghost?62:46);
    label("TRAVERSATA",tx+12,ty+16);
    ctx.textAlign="right";ctx.font="10px ui-monospace,monospace";ctx.fillStyle=C("--chart-dim");
    ctx.fillText(fmtT(voy.t).split(".")[0],tx+tw2-12,ty+16);ctx.textAlign="left";
    ctx.font="11px ui-monospace,monospace";ctx.fillStyle=C("--chart");
    ctx.fillText(voy.from,tx+12,ty+34);
    ctx.textAlign="right";ctx.fillStyle=C("--chart-dim");
    ctx.fillText(nm(voy.dist).toFixed(2)+" nm",tx+tw2-12,ty+34);ctx.textAlign="left";
    if(voy.ghost){
      ctx.font="10px ui-monospace,monospace";ctx.fillStyle=C("--chart-dim");
      ctx.fillText("→ "+voy.ghost.to,tx+12,ty+52);
      if(voy.delta!==null){
        const d=voy.delta;
        ctx.fillStyle=d<0?C("--good"):C("--accent");ctx.textAlign="right";
        ctx.fillText((d<0?"−":"+")+Math.abs(d).toFixed(0)+" s",tx+tw2-12,ty+52);ctx.textAlign="left";
      }else{
        ctx.fillStyle="rgba(243,234,212,.3)";ctx.textAlign="right";
        ctx.fillText("fuori rotta",tx+tw2-12,ty+52);ctx.textAlign="left";
      }
    }
  }

  /* ── incarico a bordo: dove va il carico e quanto tempo resta */
  if(hud.incarico&&CARRIERA.attiva&&CARRIERA.incarico){
    const inc=CARRIERA.incarico, tw4=176, tx=14;
    const ty=colY;
    colY+=62+10;
    panel(tx,ty,tw4,62);
    label("INCARICO",tx+12,ty+16);
    const resta=inc.limite-inc.t;
    ctx.textAlign="right";ctx.font="10px ui-monospace,monospace";
    ctx.fillStyle=resta<0?C("--warn"):(resta<inc.limite*0.2?C("--accent"):C("--chart-dim"));
    ctx.fillText((resta<0?"−":"")+fmtT(Math.abs(resta)).split(".")[0],tx+tw4-12,ty+16);
    ctx.textAlign="left";ctx.font="11px ui-monospace,monospace";ctx.fillStyle=C("--chart");
    ctx.fillText("→ "+inc.a,tx+12,ty+34);
    ctx.textAlign="right";ctx.fillStyle=C("--chart-dim");
    ctx.fillText(eur(inc.paga),tx+tw4-12,ty+34);ctx.textAlign="left";
    ctx.font="10px ui-monospace,monospace";
    // il rilevamento del porto di destinazione: è l'unica cosa che serve
    // sapere quando si naviga, il resto sta nel pannello
    const pd=portoDi(inc.a);
    if(pd){
      const br=(angOf(pd.x-boat.x,pd.y-boat.y)*R2D+360)%360;
      ctx.fillStyle=C("--chart-dim");
      ctx.fillText("RIL "+String(Math.round(br)).padStart(3,"0")+"°",tx+12,ty+52);
    }
    // a destra la distanza, o l'avaria se c'è: l'avaria vince, perché è
    // l'unica delle due che si può ancora smettere di peggiorare
    ctx.textAlign="right";
    if(inc.incagli){
      ctx.fillStyle=C("--warn");ctx.fillText("merce bagnata",tx+tw4-12,ty+52);
    }else if(pd){
      ctx.fillStyle=C("--chart-dim");
      ctx.fillText(nm(Math.hypot(pd.x-boat.x,pd.y-boat.y)).toFixed(1)+" nm",tx+tw4-12,ty+52);
    }
    ctx.textAlign="left";
  }

  /* ── rotta pianificata: il punto verso cui si va e quanto se ne è fuori */
  if(hud.rotta&&piano.pts.length){
    const tw3=176, tx=14, ty=colY;
    const arrivato=piano.i>=piano.pts.length;
    colY+=(arrivato?46:62)+10;
    panel(tx,ty,tw3,arrivato?46:62);
    label("ROTTA",tx+12,ty+16);
    ctx.textAlign="right";ctx.font="10px ui-monospace,monospace";ctx.fillStyle=C("--chart-dim");
    ctx.fillText(Math.min(piano.i+1,piano.pts.length)+"/"+piano.pts.length,tx+tw3-12,ty+16);
    ctx.textAlign="left";
    if(arrivato){
      ctx.font="11px ui-monospace,monospace";ctx.fillStyle=C("--good");
      ctx.fillText("PERCORSA TUTTA",tx+12,ty+34);
    }else{
      const p=piano.pts[piano.i];
      const d=Math.hypot(p.x-boat.x,p.y-boat.y);
      const br=(angOf(p.x-boat.x,p.y-boat.y)*R2D+360)%360;
      ctx.font="11px ui-monospace,monospace";ctx.fillStyle=C("--chart");
      ctx.fillText("RIL "+String(Math.round(br)).padStart(3,"0")+"°",tx+12,ty+34);
      ctx.textAlign="right";ctx.fillStyle=C("--chart-dim");
      ctx.fillText(nm(d).toFixed(2)+" nm",tx+tw3-12,ty+34);ctx.textAlign="left";
      // lo scarto è in metri VERI, come le miglia: la carta è ridotta 1:6
      const s=pianoScarto();
      ctx.font="10px ui-monospace,monospace";
      if(s===null){ctx.fillStyle="rgba(243,234,212,.3)";ctx.fillText("SCARTO —",tx+12,ty+52);}
      else{
        const mr=Math.abs(s)*SCALE_GEO;
        ctx.fillStyle=mr>400?C("--warn"):C("--good");
        ctx.fillText("SCARTO "+(mr<1852?Math.round(mr)+" m":nm(Math.abs(s)).toFixed(2)+" nm")
          +(mr<20?"":(s>0?" A DRITTA":" A SINISTRA")),tx+12,ty+52);
      }
    }
  }

  /* ── in panne: istruzioni che restano finché servono */
  if((boat.stuck>2.5||boat.gtime>2.5) && !game.paused){
    const ag=boat.gtime>2.5;
    // a metà schermo, ma mai addosso al pannello delle scotte: su un
    // telefono il fondo si alza e i due si sovrapporrebbero
    const pw2=Math.min(330,VW-28), px2=VW/2-pw2/2, py2=Math.min(VH*0.60,box.by-106);
    panel(px2,py2,pw2,96);
    ctx.textAlign="left";ctx.font="11px ui-monospace,monospace";
    ctx.fillStyle=C("--accent");
    ctx.fillText(ag?"INCAGLIATO — COME LIBERARSI":"IN PANNE — COME RIPARTIRE",px2+14,py2+22);
    ctx.font="11px ui-monospace,monospace";ctx.fillStyle=C("--chart");
    const steps=ag?[
      "1.  Lasca tutto: le vele ti spingono a riva   (\u2193)",
      "2.  Fiocco a collo   (B): la prua gira al largo",
      "3.  Poi cazza e scappa via di bolina"
    ]:[
      "1.  Lasca la randa tutta   (\u2193)",
      "2.  Fiocco a collo   (B)",
      "3.  Barra tutta da un lato e aspetta"
    ];
    steps.forEach((t,i)=>{
      const done=(i===1&&boat.jibBack);
      ctx.fillStyle=done?C("--good"):C("--chart");
      ctx.fillText(done?t.replace(/^\d\./,"\u2713 "):t,px2+14,py2+44+i*17);
    });
  }

  /* ── messaggi */
  if(game.msgT>0){
    ctx.globalAlpha=clamp(game.msgT,0,1);
    ctx.textAlign="center";ctx.font="13px ui-monospace,monospace";
    const tw2=ctx.measureText(game.msg).width+28;
    // gli avvisi stanno sopra i joystick; su schermo stretto anche sopra il
    // pannello delle scotte, che lì è largo quanto lo schermo e li
    // nasconderebbe sotto la scala del timone
    const my3=box.stretto?box.by-38:box.fondo-64;
    ctx.fillStyle="rgba(8,32,46,.88)";ctx.fillRect(VW/2-tw2/2,my3,tw2,30);
    ctx.strokeStyle="rgba(226,102,45,.5)";ctx.strokeRect(VW/2-tw2/2+.5,my3+.5,tw2-1,29);
    ctx.fillStyle=C("--chart");ctx.fillText(game.msg,VW/2,my3+20);
    ctx.globalAlpha=1;
  }
  if(game.paused){
    ctx.fillStyle="rgba(6,24,35,.55)";ctx.fillRect(0,0,VW,VH);
    ctx.fillStyle=C("--chart");ctx.font="16px ui-monospace,monospace";ctx.textAlign="center";
    ctx.fillText("IN PANNA — premi P per riprendere",VW/2,VH/2);
  }
  ctx.restore();
}

/* ══════════════════ interfaccia ══════════════════ */
/* Porto di partenza: la carta ne offre una ventina, tutti ancoraggi veri. */
const portEl=document.getElementById("port");
/* Il porto d'ARRIVO non fa partire niente: dice soltanto dove si vuole
   andare, ed è la domanda a cui risponde il consiglio di rotta (U). Sta
   accanto alla partenza perché è lì che si guarda quando si pianifica una
   traversata, prima di toccare la barra. */
const destEl=document.getElementById("dest");
function fillPorts(){
  const ps=world.ports||[];
  portEl.innerHTML="";
  ps.forEach((o,i)=>{
    const op=document.createElement("option");
    op.value=i;op.textContent=o.n;
    if(Math.abs(o.x-world.start.x)<2&&Math.abs(o.y-world.start.y)<2)op.selected=true;
    portEl.appendChild(op);
  });
  // altra carta, altri porti: la destinazione scelta prima non esiste più
  destPorto=null;
  if(destEl){
    destEl.innerHTML="";
    const vuoto=document.createElement("option");
    vuoto.value="";vuoto.textContent="— dove sono —";vuoto.selected=true;
    destEl.appendChild(vuoto);
    ps.forEach(o=>{
      if(o.n==="Mare aperto")return;
      const op=document.createElement("option");
      op.value=o.n;op.textContent=o.n;
      destEl.appendChild(op);
    });
  }
}
if(destEl)destEl.onchange=e=>{
  destPorto=e.target.value||null;e.target.blur();
  if(destPorto)say("Arrivo a "+destPorto+" — premi U per la rotta consigliata col vento che c'è");
  else say("Nessun porto d'arrivo: il consiglio segue la rotta tracciata, o il cursore sulla carta");
};
function startFrom(i){
  const o=(world.ports||[])[i]; if(!o)return;
  world.start={x:o.x,y:o.y};
  resetBoat();
  say("Partenza da "+o.n);
}
portEl.onchange=e=>{
  const i=parseInt(e.target.value,10);e.target.blur();
  // col carico a bordo il porto di partenza non si sceglie da un menù: si
  // arriva navigando, se no la consegna sarebbe un teletrasporto
  if(CARRIERA.attiva&&CARRIERA.incarico){
    e.target.value=(world.ports||[]).findIndex(o=>o.n===voy.from);
    say("Hai un carico per "+CARRIERA.incarico.a+": ci si va navigando");
    return;
  }
  if(game.started&&!game.done)
    askConfirm("Ripartire da "+world.ports[i].n+"? La regata in corso e il cronometro ripartono da zero.",()=>startFrom(i));
  else startFrom(i);
};

/* Flotta: la barca si sceglie dal menù. Cambiare scafo rimette al via,
   perché corredo e stato delle vele appartengono alla barca. */
const boatEl=document.getElementById("boatsel");
function fillBarche(){
  boatEl.innerHTML="";
  for(const id of FLOTTA.ordine){
    const b=FLOTTA.barche[id]; if(!b) continue;
    const op=document.createElement("option");
    // in carriera il menù non nasconde le altre barche: le mostra col
    // cartellino del prezzo, che è metà del motivo per andare a lavorare
    const daComprare=CARRIERA.attiva&&!barcaTua(id);
    op.value=id;op.textContent=b.nome+(daComprare?"  ("+eur(prezzoBarca(id))+")":"");
    op.title=b.sommario;
    if(id===barcaId)op.selected=true;
    boatEl.appendChild(op);
  }
}
function cambiaBarca(id){
  if(CARRIERA.attiva&&!barcaTua(id)){
    boatEl.value=barcaId;
    say(FLOTTA.barche[id].nome+" non è tua: costa "+eur(prezzoBarca(id))+" — la compri dalla carriera (I)");
    return;
  }
  if(CARRIERA.attiva&&CARRIERA.incarico){
    boatEl.value=barcaId;
    say("Hai un carico a bordo: sbarcalo prima di cambiare barca");
    return;
  }
  if(!setBarca(id)){boatEl.value=barcaId;return;}
  resetBoat();
  say(barcaCorrente().nome+" — "+barcaCorrente().sommario);
}
boatEl.onchange=e=>{
  const id=e.target.value;e.target.blur();
  if(id===barcaId)return;
  if(game.started&&!game.done)
    askConfirm("Passare a "+FLOTTA.barche[id].nome+"? La regata in corso e il cronometro ripartono da zero.",
      ()=>cambiaBarca(id),()=>{boatEl.value=barcaId;});   // annullando, il menù torna alla barca vera
  else cambiaBarca(id);
};

const askEl=document.getElementById("ask");
let askCb=null, askNoCb=null;
function askConfirm(msg,cb,no){
  document.getElementById("asktxt").textContent=msg;
  askCb=cb;askNoCb=no||null;askEl.classList.add("on");
  for(const k in keys)keys[k]=0;                  // niente tasti rimasti premuti
}
function askClose(yes){
  askEl.classList.remove("on");
  const c=askCb, n=askNoCb; askCb=null; askNoCb=null;
  if(yes){ if(c)c(); } else if(n) n();
}
document.getElementById("askyes").onclick=e=>{e.currentTarget.blur();askClose(true);};
document.getElementById("askno").onclick=e=>{e.currentTarget.blur();askClose(false);};
askEl.addEventListener("pointerdown",e=>{if(e.target===askEl)askClose(false);});

const helpEl=document.getElementById("help");
let firstClose=true;
function toggleHelp(){
  helpEl.classList.toggle("on");
  if(!helpEl.classList.contains("on")&&firstClose){firstClose=false;tutStart();}
}
document.getElementById("helpb").onclick=toggleHelp;
document.getElementById("logb").onclick=e=>{e.currentTarget.blur();toggleLog();};
document.getElementById("carb").onclick=e=>{e.currentTarget.blur();toggleCar();};
document.getElementById("logclose").onclick=e=>{e.currentTarget.blur();toggleLog();};
document.getElementById("logclear").onclick=e=>{e.currentTarget.blur();
  askConfirm("Cancellare tutto il giornale di bordo? Traversate, record e polare personale andranno persi.",
    ()=>{LOG={passages:[],polar:{},best:{}};saveLog();logRender();});};
const setEl=document.getElementById("settings"), showEl=document.getElementById("showm");
function toggleMenu(){
  const hid=setEl.classList.toggle("hidden");
  showEl.classList.toggle("on",hid);
  // il tutorial sale di dodici pixel quando il menù si nasconde. Una classe
  // e non uno stile in linea: su schermo stretto il foglio di stile lo
  // porta a metà schermo, e uno stile in linea vincerebbe su di lui
  document.getElementById("tut").classList.toggle("su",hid);
}
document.getElementById("hidem").onclick=e=>{e.currentTarget.blur();toggleMenu();};
// la carta a tutto schermo dal menù: su un telefono non c'è nessun C da premere
document.getElementById("chartb").onclick=e=>{e.currentTarget.blur();toggleChart();};
// il consiglio di rotta si chiede anche dal menù: apre la carta, perché è
// lì che la rotta consigliata si legge e si corregge
document.getElementById("consb").onclick=e=>{e.currentTarget.blur();
  if(consiglioApplica()&&!chart.on)toggleChart();};
showEl.onclick=toggleMenu;
document.getElementById("closehelp").onclick=toggleHelp;
helpEl.addEventListener("pointerdown",e=>{if(e.target===helpEl)toggleHelp();});
addEventListener("keydown",e=>{if(e.key==="Escape"&&helpEl.classList.contains("on"))toggleHelp();});
document.getElementById("reset").onclick=e=>{e.currentTarget.blur();
  askConfirm("Riportare la barca al via? La regata in corso e il cronometro ripartono da zero.",resetBoat);};
document.getElementById("mapsel").onchange=e=>{mapMode=e.target.value;e.target.blur();
  newWorld(semeCorrente());say(world.name);};
document.getElementById("gen").onclick=()=>{
  if(mapMode==="ionio"){mapMode="rnd";document.getElementById("mapsel").value="rnd";}
  newWorld(semeCorrente());say(world.name);};
/* Il ritmo si cambia da due parti — la tendina del menù e i tasti + − 0 —
   e la tendina deve seguire i tasti, altrimenti resta lì a mostrare un
   numero che non è più vero. Passano tutti e due di qui. */
function numIt(v){ return String(v).replace(".",","); }
function fmtRitmo(v){ return numIt(v)+"×"; }
function ritmoIndice(){
  let b=0;
  for(let i=1;i<RITMI.length;i++)
    if(Math.abs(RITMI[i]-timeScale)<Math.abs(RITMI[b]-timeScale))b=i;
  return b;
}
function setRitmo(v,dillo){
  timeScale=v;
  const el=document.getElementById("tscale");
  if(el)el.value=String(v);
  if(dillo!==false)say("Ritmo di gioco "+fmtRitmo(v)+(v===1?" — tempo reale":""));
}
function ritmoPasso(d){
  const i=clamp(ritmoIndice()+d,0,RITMI.length-1);
  if(RITMI[i]===timeScale){
    say("Ritmo di gioco "+fmtRitmo(timeScale)+(d>0?" — più veloce non si va":" — più lento non si va"));
    return;
  }
  setRitmo(RITMI[i]);
}
document.getElementById("tscale").onchange=e=>{setRitmo(parseFloat(e.target.value));e.target.blur();};

/* La tendina «Strumenti a schermo»: una casella per riquadro, costruite qui
   invece che a mano nel foglio HTML perché l'elenco che conta è HUD_VOCI e
   due elenchi da tenere in accordo sono un elenco di troppo. */
const hudselEl=document.getElementById("hudsel");
if(hudselEl){
  for(const [k,t] of HUD_VOCI){
    const l=document.createElement("label"), c=document.createElement("input"),
          s=document.createElement("span");
    c.type="checkbox";c.checked=true;c.id="hud-"+k;
    c.onchange=e=>{hud[k]=e.target.checked;e.target.blur();
      say(e.target.checked?t+": di nuovo a schermo":t+": nascosto — si riaccende dal menù");};
    s.textContent=t;
    l.appendChild(c);l.appendChild(s);
    hudselEl.appendChild(l);
  }
}
document.getElementById("vis").oninput=e=>{streakVis=parseFloat(e.target.value);};
document.getElementById("winv").onchange=e=>{wheelInv=e.target.checked;e.target.blur();};
document.getElementById("wstep").onchange=e=>{
  wheelStep=parseFloat(e.target.value);e.target.blur();
  // il conto è su uno scatto da 100 px, quello usuale: serve a dire cosa si è scelto
  const gradi=(100*wheelStep*W_SCOTTA*R2D).toFixed(1).replace(".",",");
  const passo=e.target.options[e.target.selectedIndex].textContent.trim();
  say("Passo delle rotelle "+passo+" — uno scatto ≈ "+gradi+"° di scotta");
};
document.getElementById("easy").onchange=e=>{
  assist=e.target.checked?0.55:1;
  say(e.target.checked?"Mare facile — raffiche e squilibri attenuati":"Mare vero — raffiche piene");
};
document.getElementById("wind").oninput=e=>{
  windBase=parseFloat(e.target.value);
  document.getElementById("windv").textContent=windBase.toFixed(1)+" m/s";
};
document.getElementById("meteo").onchange=e=>{
  meteoDin=e.target.checked;
  say(meteoDin?"Mare vivo — il vento gira con le ore e la marea porta la barca; il cursore è la media della giornata"
             :"Mare fermo — vento costante e acqua immobile");
};

/* ══════════════════ rotta pianificata ══════════════════ */
/* La rotta a matita sulla carta: una spezzata di punti segnati col mouse
   prima di partire, che poi resta tratteggiata sul mare mentre si naviga.
   Non governa niente — non è un autotimoniere, non tocca la fisica e la
   golden test non se ne accorge — serve a vedere dove si voleva passare e
   di quanto ci si sta scostando, che è esattamente quello che fa una linea
   tracciata sulla carta vera.

   `i` è il punto verso cui si sta andando: sale da solo quando ci si passa
   entro `PIANO_R`. La tratta in corso va da `da` a `pts[i]`, dove `da` è il
   punto precedente, oppure — sulla prima tratta — dov'era la barca quando
   la rotta è stata tracciata. Senza `da` lo scarto dalla rotta non
   esisterebbe fino al secondo punto, cioè proprio nel tratto in cui si
   esce dal porto e serve di più.

   Si chiama `piano` (il piano di rotta) e non `rotta` perché in tutto il
   resto del file, e nelle sonde di collaudo, *rotta* è la direzione della
   prua: due cose diverse con lo stesso nome nello stesso ambito sono un
   errore che aspetta.                                                  */
const PIANO_R=70;                  // raggio di passaggio: dentro, il punto è girato
const piano={pts:[],i:0,da:{x:0,y:0}};

function pianoAzzera(muto){
  piano.pts.length=0;piano.i=0;piano.da={x:boat.x,y:boat.y};
  if(!muto)say("Rotta cancellata");
}
function pianoTogli(k){
  if(k<0||k>=piano.pts.length)return false;
  piano.pts.splice(k,1);
  if(piano.i>k)piano.i--;                       // il punto attivo resta lo stesso punto
  if(piano.i>piano.pts.length)piano.i=piano.pts.length;
  if(!piano.pts.length)piano.da={x:boat.x,y:boat.y};
  return true;
}
/* Miglia vere che restano: dalla barca al punto attivo, poi di punto in punto. */
function pianoResta(){
  let d=0,px=boat.x,py=boat.y;
  for(let i=piano.i;i<piano.pts.length;i++){
    d+=Math.hypot(piano.pts[i].x-px,piano.pts[i].y-py);
    px=piano.pts[i].x;py=piano.pts[i].y;
  }
  return nm(d);
}
/* Un click sulla carta: sopra un punto lo toglie, altrove ne aggiunge uno in
   coda. La tolleranza è di 12 px sullo schermo a qualunque ingrandimento —
   in metri di gioco sarebbe irraggiungibile da lontano e grande come mezzo
   golfo da vicino. Sta qui, e non nell'ascoltatore, perché la harness non
   può recapitare eventi: è la stessa ragione di `rotella(e)`.          */
function pianoClick(x,y){
  const tol=12/chart.z;
  let k=-1,bd=tol;
  for(let i=0;i<piano.pts.length;i++){
    const d=Math.hypot(piano.pts[i].x-x,piano.pts[i].y-y);
    if(d<=bd){bd=d;k=i;}
  }
  if(k>=0){
    pianoTogli(k);
    say(piano.pts.length?"Punto di rotta tolto — ne restano "+piano.pts.length:"Rotta cancellata");
    return "tolto";
  }
  if(!piano.pts.length) piano.da={x:boat.x,y:boat.y};
  piano.pts.push({x:Math.round(x),y:Math.round(y)});
  say("Punto "+piano.pts.length+" segnato — "+pianoResta().toFixed(2)+" nm da qui alla fine");
  return "aggiunto";
}
/* Scarto dalla rotta: distanza dalla congiungente della tratta in corso,
   positiva se la barca è a dritta di essa. È il numero che distingue il
   seguire la linea dal puntare al punto: scarroccia tutta la traversata e
   arrivi lo stesso, ma passi dove non avevi guardato i fondali.        */
function pianoScarto(){
  const b=piano.pts[piano.i]; if(!b)return null;
  const a=piano.da, dx=b.x-a.x, dy=b.y-a.y, L=Math.hypot(dx,dy);
  if(L<1)return null;
  return ((boat.y-a.y)*dx-(boat.x-a.x)*dy)/L;
}
function pianoUpdate(){
  const p=piano.pts[piano.i]; if(!p)return;
  if(Math.hypot(boat.x-p.x,boat.y-p.y)>PIANO_R)return;
  piano.da={x:p.x,y:p.y};piano.i++;
  say(piano.i>=piano.pts.length?"Ultimo punto di rotta raggiunto"
      :"Punto "+piano.i+" passato — avanti al "+(piano.i+1)+", restano "+pianoResta().toFixed(2)+" nm");
}

/* Tratteggio sul mare. Le tratte già fatte restano, spente: si vede da dove
   si è passati senza confonderle con quelle da fare. */
const PIANO_COL={fatta:"rgba(127,196,122,.20)",avanti:"rgba(127,196,122,.45)",
                 attiva:"rgba(127,196,122,.85)"};
function drawPiano(z){
  if(!piano.pts.length)return;
  ctx.lineCap="round";
  const linea=(ax,ay,bx,by,col,w,dash)=>{
    ctx.strokeStyle=col;ctx.lineWidth=w/z;
    ctx.setLineDash([dash[0]/z,dash[1]/z]);
    ctx.beginPath();ctx.moveTo(ax,ay);ctx.lineTo(bx,by);ctx.stroke();
    ctx.setLineDash([]);
  };
  for(let j=1;j<piano.pts.length;j++){
    const a=piano.pts[j-1], b=piano.pts[j];
    linea(a.x,a.y,b.x,b.y,j<piano.i?PIANO_COL.fatta:PIANO_COL.avanti,1.6,[9,7]);
  }
  const att=piano.pts[piano.i];
  if(att){
    linea(piano.da.x,piano.da.y,att.x,att.y,PIANO_COL.attiva,2.2,[10,6]);
    // il cerchio di passaggio: dice quando il punto conterà per girato
    ctx.strokeStyle="rgba(127,196,122,.30)";ctx.lineWidth=1.4/z;
    ctx.beginPath();ctx.arc(att.x,att.y,PIANO_R,0,TAU);ctx.stroke();
  }
  ctx.font=(13/z).toFixed(2)+"px ui-monospace,monospace";
  ctx.textAlign="center";
  piano.pts.forEach((p,j)=>{
    const fatto=j<piano.i, attivo=j===piano.i;
    ctx.fillStyle=fatto?PIANO_COL.fatta:(attivo?PIANO_COL.attiva:PIANO_COL.avanti);
    ctx.beginPath();ctx.arc(p.x,p.y,5/z,0,TAU);ctx.fill();
    ctx.fillStyle=fatto?"rgba(243,234,212,.28)":"rgba(243,234,212,.75)";
    ctx.fillText(String(j+1),p.x,p.y-11/z);
  });
  ctx.textAlign="left";ctx.lineCap="butt";
}

/* ══════════════════ pianificazione dei bordi ══════════════════ */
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
const BORDI_ACQUA=60;      // margine dalla costa sotto cui un bordo è "sulla terra"
const polarMemo=new Map(), andatureMemo=new Map();
const bordiChiave=vento=>barcaId+"|"+(Math.round(vento*2)/2);

/* La soluzione del polare a una prua, tenuta in memoria: `{v, sco}`. */
function polarMemo1(twaDeg,vento){
  const k=bordiChiave(vento)+"|"+(Math.round(twaDeg*2)/2);
  let v=polarMemo.get(k);
  if(v===undefined){
    if(polarMemo.size>4000)polarMemo.clear();
    v=polarSolve(twaDeg,vento);polarMemo.set(k,v);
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
/* La prua da tenere su un bordo la cui scia è `rotta`, col vento da `da`:
   si punta più su della strada che si fa, dalla parte da cui soffia. */
const bordiPrua=(rotta,twa,sco)=>norm(rotta+(twa>=0?sco:-sco));
/* La velocità di una tratta di cui si conosce la scia e non la prua. È la
   stessa cosa di `polarV` presa dall'altro capo, ma ha una memoria sua
   perché la griglia del consiglio ne chiede decine di migliaia e ognuna
   costerebbe le tre passate di `polarPrua`.                            */
const polarSciaMemo=new Map();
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
/* Un bordo che sfiora la costa non è un bordo: si campiona ogni 100 m e si
   guarda la profondità, con lo stesso metro dell'incaglio ma un margine
   largo, perché qui si sta decidendo dove passare, non si sta passando. */
function bordoSullaTerra(ax,ay,bx,by){
  if(!world||!world.islands||!world.islands.length)return false;
  const n=Math.max(2,Math.ceil(Math.hypot(bx-ax,by-ay)/100));
  for(let i=0;i<=n;i++){
    const t=i/n;
    if(landDepth(world.islands,ax+(bx-ax)*t,ay+(by-ay)*t)>-BORDI_ACQUA)return true;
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
const BORDI_PAGA=0.01;             // sotto questo guadagno di tempo, zigzagare non paga
function bordiPer(ax,ay,bx,by,da,spd){
  const dx=bx-ax, dy=by-ay, dist=Math.hypot(dx,dy);
  if(!(dist>1)||!(spd>0.2))return null;
  const ril=angOf(dx,dy), twa=norm(da-ril), at=Math.abs(twa);
  const A=andature(spd);
  const stretta=at<A.bolina.twa, larga=at>A.poppa.twa;
  const out={fonte:"punto",bersaglio:{x:bx,y:by},ril,dist,twa,vento:{da,spd}};
  // sulla linea diretta la SCIA è il rilevamento: la prua da tenere è più
  // stretta di tutto lo scarroccio, ed è quella che rende `vDir`
  const pDir=polarPrua(at*R2D,spd), scoDir=at-pDir*D2R;
  const vDir=polarV(pDir,spd);                       // quanto rende la linea diretta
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
                terra:bordoSullaTerra(ax,ay,bx,by)};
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
            terra:bordoSullaTerra(ax,ay,vx,vy)||bordoSullaTerra(vx,vy,bx,by)};
  };
  const opz=[opzione("dritta"),opzione("sinistra")];
  const pulite=opz.filter(o=>!o.terra);
  const buone=(pulite.length?pulite:opz).slice().sort((p,q)=>q.rami[0].lung-p.rami[0].lung);
  out.scelta=buone[0];
  out.altra=opz.find(o=>o!==out.scelta)||null;
  return out;
}
/* Dove si vuole andare: il punto di rotta attivo se una rotta c'è — è
   quello il "dove voglio andare" già scritto sulla carta — altrimenti il
   punto sotto il cursore, che è come appoggiarci il compasso. */
let bordiOn=false;
function bordiBersaglio(){
  const p=piano.pts[piano.i];
  if(p)return {x:p.x,y:p.y,fonte:"punto"};
  if(chart.mx>0){const q=c2w(chart.mx,chart.my);return {x:q.x,y:q.y,fonte:"cursore"};}
  return null;
}
function bordiPiano(){
  const b=bordiBersaglio(); if(!b)return null;
  const w=windAt(boat.x,boat.y);            // lo stesso vento della rosa, letto dov'è la barca
  const p=bordiPer(boat.x,boat.y,b.x,b.y,w.from,w.spd);
  if(p)p.fonte=b.fonte;
  return p;
}
function toggleBordi(){
  bordiOn=!bordiOn;
  if(!chart.on)say(bordiOn?"Bordi accesi — si vedono sulla carta (C)":"Bordi spenti");
}

const BORDI_COL={linea:"rgba(176,48,138,.95)",alt:"rgba(176,48,138,.34)",
                 zona:"rgba(176,48,138,.09)",orlo:"rgba(176,48,138,.30)",
                 terra:"#a3402a"};
const bordiGradi=a=>String(Math.round((a*R2D+360)%360)%360).padStart(3,"0")+"°";
const bordiMure=m=>m==="dritta"?"MURE A DRITTA":"MURE A SINISTRA";

/* Il disegno in coordinate del mare: la zona morta, i due bordi scelti,
   l'altra coppia in sordina e il vertice dove si vira. */
function drawBordiMare(bp){
  const z=chart.z;
  if(bp.tipo!=="diretta"){
    // il settore che la barca non può tenere, aperto dalla parte del vento
    // (in bolina) o della poppa: è la ragione per cui esiste tutto il resto
    const r=bp.dist*1.2;
    const a1=(bp.tipo==="bolina"?bp.hD:bp.hS)-Math.PI/2;
    const a2=(bp.tipo==="bolina"?bp.hS:bp.hD)-Math.PI/2;
    ctx.fillStyle=BORDI_COL.zona;
    ctx.beginPath();ctx.moveTo(boat.x,boat.y);ctx.arc(boat.x,boat.y,r,a1,a2);ctx.closePath();ctx.fill();
    ctx.strokeStyle=BORDI_COL.orlo;ctx.lineWidth=1/z;
    ctx.setLineDash([5/z,5/z]);ctx.stroke();ctx.setLineDash([]);
  }
  // la congiungente: la rotta che si vorrebbe e che non si può tenere
  ctx.strokeStyle=BORDI_COL.alt;ctx.lineWidth=1.1/z;
  ctx.setLineDash([3/z,6/z]);
  ctx.beginPath();ctx.moveTo(boat.x,boat.y);ctx.lineTo(bp.bersaglio.x,bp.bersaglio.y);ctx.stroke();
  ctx.setLineDash([]);
  const spezzata=(o,col,w,dash)=>{
    ctx.strokeStyle=col;ctx.lineWidth=w/z;
    if(dash)ctx.setLineDash([dash[0]/z,dash[1]/z]);
    ctx.beginPath();ctx.moveTo(boat.x,boat.y);
    if(o.vertice)ctx.lineTo(o.vertice.x,o.vertice.y);
    ctx.lineTo(bp.bersaglio.x,bp.bersaglio.y);ctx.stroke();
    ctx.setLineDash([]);
  };
  if(bp.altra)spezzata(bp.altra,BORDI_COL.alt,1.4,[7,6]);
  spezzata(bp.scelta,bp.scelta.terra?BORDI_COL.terra:BORDI_COL.linea,2.2,null);
  const v=bp.scelta.vertice;
  if(v){
    ctx.strokeStyle=bp.scelta.terra?BORDI_COL.terra:BORDI_COL.linea;ctx.lineWidth=1.8/z;
    const r=7/z;
    ctx.beginPath();ctx.moveTo(v.x-r,v.y-r);ctx.lineTo(v.x+r,v.y+r);
    ctx.moveTo(v.x+r,v.y-r);ctx.lineTo(v.x-r,v.y+r);ctx.stroke();
    ctx.beginPath();ctx.arc(v.x,v.y,r*1.6,0,TAU);ctx.stroke();
  }
}

/* Il disegno in pixel: le etichette dei bordi e il pannello dei numeri.
   `S` converte mare → schermo, la stessa della carta. */
function drawBordiPannello(bp,S){
  const stretto=schermoStretto();
  const fondo=VH-16-(joy.on?46:0);
  const scrivi=(righe,x1,y1)=>{                     // riquadro ancorato in basso a destra
    ctx.font="11px ui-monospace,monospace";
    let w=0;for(const r of righe)w=Math.max(w,ctx.measureText(r[0]).width);
    w+=20;
    const h=righe.length*15+12, x=Math.max(8,x1-w), y=y1-h;   // schermo stretto: non esce a sinistra
    ctx.fillStyle="rgba(255,255,255,.86)";ctx.fillRect(x,y,w,h);
    ctx.strokeStyle=BORDI_COL.orlo;ctx.lineWidth=1;ctx.strokeRect(x+.5,y+.5,w-1,h-1);
    ctx.textAlign="left";ctx.textBaseline="middle";
    righe.forEach((r,i)=>{ctx.fillStyle=r[1]||CHART.ink;ctx.fillText(r[0],x+10,y+14+i*15);});
    return {x,y,w,h};
  };
  if(!bp){
    scrivi([["BORDI · "+(stretto?"TOCCA IL MARE PER SEGNARE DOVE VUOI ANDARE"
                                :"SEGNA UN PUNTO DI ROTTA, O PUNTA IL CURSORE DOVE VUOI ANDARE"),
            CHART.dim]],VW-16,fondo);
    return;
  }
  // etichetta di ogni bordo: rilevamento e miglia, come si scrive a matita
  const eti=(ax,ay,bx,by,col)=>{
    const d=Math.hypot(bx-ax,by-ay);
    if(d*chart.z<46)return;
    const q=S((ax+bx)/2,(ay+by)/2);
    if(q.x<-70||q.x>VW+70||q.y<-30||q.y>VH+30)return;
    const t=bordiGradi(angOf(bx-ax,by-ay))+"  "+nm(d).toFixed(2)+" nm";
    ctx.font="10px ui-monospace,monospace";
    const w=ctx.measureText(t).width+10;
    ctx.fillStyle="rgba(255,255,255,.78)";ctx.fillRect(q.x-w/2,q.y-8,w,16);
    ctx.textAlign="center";ctx.textBaseline="middle";
    ctx.fillStyle=col;ctx.fillText(t,q.x,q.y);
  };
  const col=bp.scelta.terra?BORDI_COL.terra:"#8c2570";
  const v=bp.scelta.vertice, b=bp.bersaglio;
  // sulla diretta i due numeri li scrive già la rotta a matita, e sarebbero
  // gli stessi: si etichettano solo i bordi, che sono roba nuova
  if(v){
    eti(boat.x,boat.y,v.x,v.y,col);eti(v.x,v.y,b.x,b.y,col);
                                                    // il vertice dice cosa si fa lì
    const q=S(v.x,v.y);
    if(q.x>-60&&q.x<VW+60&&q.y>-30&&q.y<VH+30){
      const t=bp.tipo==="bolina"?"VIRA":"STRAMBA";
      ctx.font="9px ui-monospace,monospace";ctx.textAlign="center";ctx.textBaseline="middle";
      ctx.fillStyle=col;ctx.fillText(t,q.x,q.y-18);
    }
  }
  const kn=x=>(x*1.94384).toFixed(1).replace(".",",")+" kn";
  const righe=[];
  if(bp.tipo==="diretta"){
    righe.push(["BORDI · DI FILATA",CHART.ink]);
    // la rotta scritta è quella da tenere alla barra, non il rilevamento:
    // per far strada lungo la congiungente si punta un po' più su
    righe.push([bordiGradi(bp.scelta.rami[0].rotta)+" · "+
                Math.round(bp.twaOtt*R2D)+"° AL VENTO "+
                (bp.twa>=0?"DA DRITTA":"DA SINISTRA"),CHART.dim]);
    righe.push([nm(bp.dist).toFixed(2)+" nm · "+kn(bp.v)+" · "+fmtT(bp.t).split(".")[0],CHART.ink]);
    if(bp.pari)righe.push(["IN POPPA STRAMBARE NON PAGA: TIENI LA DIRETTA",CHART.dim]);
  }else{
    righe.push(["BORDI · "+(bp.tipo==="bolina"?"DI BOLINA":"IN POPPA")+
                " A "+Math.round(bp.twaOtt*R2D)+"° · "+kn(bp.v),CHART.ink]);
    bp.scelta.rami.forEach((r,i)=>{
      righe.push([(i+1)+"  "+bordiMure(r.mure).padEnd(16)+bordiGradi(r.rotta)+"  "+
                  nm(r.lung).toFixed(2)+" nm",col]);
    });
    righe.push([nm(bp.totale).toFixed(2)+" nm · "+bp.allunga.toFixed(2).replace(".",",")+
                "× la diretta · "+fmtT(bp.t).split(".")[0],CHART.ink]);
    // più strada, meno tempo: è tutto il senso dei bordi. Sottovento il
    // confronto con la diretta è un numero onesto, perché quella rotta si
    // potrebbe davvero tenere; al vento no, e dire "guadagni tre ore" su
    // una rotta che nessuno terrebbe sarebbe un numero senza significato
    righe.push([bp.tipo==="bolina" ? "LA DIRETTA È SOTTO L'ANGOLO DI BOLINA: NON SI TIENE"
                : isFinite(bp.guadagno)
                  ? "GUADAGNI "+fmtT(bp.guadagno).split(".")[0]+" SULLA LINEA DIRETTA"
                  : "LA LINEA DIRETTA NON SI TIENE",CHART.dim]);
  }
  if(bp.scelta.terra)righe.push(["ATTENZIONE: IL BORDO TOCCA TERRA",BORDI_COL.terra]);
  else if(bp.altra&&bp.altra.terra)righe.push(["L'ALTRA COPPIA DI BORDI TOCCA TERRA",CHART.dim]);
  if(bp.fonte==="cursore")righe.push([stretto?"DAL CURSORE":"DAL CURSORE · SEGNA UN PUNTO PER FISSARLO",CHART.dim]);
  scrivi(righe,VW-16,fondo);
}

/* ══════════════════ consiglio di rotta ══════════════════ */
/* «Voglio andare a Fiskardo: da che parte ci vado?» I bordi rispondono per
   UNA tratta e a mare libero. Qui si risponde per l'intera traversata, con
   le terre in mezzo e con l'ombra di vento che ogni isola si porta
   sottovento. Il risultato è una rotta a punti — la stessa spezzata che si
   traccia a matita — che finisce dentro `piano`: da lì la disegna la
   carta, la segue lo scarto, e V dice dove virare sulla tratta in corso.
   Non governa niente nemmeno questo: è un consiglio, si può cambiare punto
   per punto, e la barca continua a doverla portare qualcuno.

   Il conto è un Dijkstra su una griglia di nodi in mare, dove il costo di
   un lato non è la sua lunghezza ma il TEMPO che ci vuole a percorrerlo:
   la stessa distanza costa il doppio se va presa di bolina, e costa
   moltissimo dentro l'ombra di un'isola, dove il vento non c'è. È questo
   che fa uscire dal conto le rotte che un marinaio riconosce — passare al
   vento dell'isola e non sottovento, allargare per andare a prendere il
   vento vero — senza che nessuna di quelle regole sia scritta qui dentro.

   Tre scelte che vale la pena sapere:

   - **Il vento è quello di adesso, senza raffiche.** Una rotta pensata
     sulle raffiche di questo secondo sarebbe sbagliata il secondo dopo: le
     raffiche si spengono per la durata del conto e si pianifica sul vento
     medio, ombre comprese, che invece stanno ferme finché sta ferma la
     direzione del vento. Quando il vento gira, il consiglio si richiede.
   - **Il costo di una tratta tiene già conto dei bordi.** Sotto l'angolo
     di bolina la velocità utile è la VMG diviso il coseno: è esattamente
     il tempo che `bordiPer` calcola per la stessa tratta — stesso
     parallelogramma — e un collaudo lo verifica. La griglia non ha quindi
     bisogno di disegnare gli zigzag per pagarli, e cerca la strada su
     linee dritte. I bordi si disegnano dopo, in `consBordeggia`, sulle
     tratte che la barca non può tenere: la rotta che esce è una rotta
     navigabile prua per prua, non una linea che entra nel vento.
   - **I punti che restano sono pochi.** Dalla griglia esce una scaletta di
     nodi; si tengono solo quelli che servono, unendo due tratte in una
     ogni volta che la linea dritta è libera e non costa più di una briciola
     in più. Un punto che sopravvive è un punto con una ragione: o una terra
     da girare, o del vento da andare a prendere. `CONS_PUNTI` è un
     obiettivo e non un tetto — si prova a unire con tolleranze via via più
     larghe finché i punti non scendono lì sotto, ma un giro largo attorno a
     Cefalonia di punti ne chiede una dozzina e nessuna tolleranza glieli
     toglie: quelli sono terra, non pignoleria. Il conto è fatto prima dei
     bordi: le virate si aggiungono dopo, e sono manovre, non posti.    */
const CONS_ACQUA=110;        // margine dalla costa sotto cui un nodo non è navigabile
const CONS_LATO=52;          // nodi per lato della griglia: è lui a fissare il costo del conto
const CONS_MARGINI=[0.28,0.7,1.5];  // quanto il riquadro si allarga oltre la congiungente
const CONS_PUNTI=8;          // punti di rotta a cui puntare: oltre, si unisce con più larghezza
const CONS_TOLL=[1.02,1.06,1.14,1.3];  // tolleranze crescenti per unire due tratte in una
const CONS_VICINI=[[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1],
                   [1,2],[2,1],[2,-1],[1,-2],[-1,-2],[-2,-1],[-2,1],[-1,2]];

/* Quanto rende davvero una direzione: la velocità con cui ci si avvicina
   al punto, bordi compresi. Sotto l'angolo di bolina la linea non si tiene
   e quel che conta è la VMG diviso il coseno; sottovento la diretta si
   tiene sempre, e vale la migliore fra lei e lo zigzag. Fuori da quei due
   settori è il polare e basta.                                          */
function velocitaUtile(twa,spd){
  if(!(spd>0.2))return 0;
  // il vento si arrotonda al metro al secondo: una griglia intera chiede
  // decine di migliaia di velocità e ogni valore nuovo di vento costa una
  // ricerca di VMG, cioè settanta equilibri velici. Mezzo nodo di
  // risoluzione in più non sposta una rotta, quel conto sì
  spd=Math.max(1,Math.round(spd));
  const at=Math.abs(norm(twa)), A=andature(spd);
  if(at<A.bolina.twa) return A.bolina.vmg/Math.max(Math.cos(at),1e-6);
  const v=polarScia(at*R2D,spd);
  if(at>A.poppa.twa) return Math.max(v,A.poppa.vmg/Math.max(-Math.cos(at),1e-6));
  return v;
}
/* Il tempo di una tratta dritta, col vento letto a metà. Le tratte lunghe
   si spezzano: un solo campione a metà di sei miglia direbbe che l'ombra
   di un'isola non c'è, ed è proprio l'ombra che si sta cercando di
   evitare.                                                              */
function consTempo(ax,ay,bx,by,passo,t0){
  const dx=bx-ax, dy=by-ay, d=Math.hypot(dx,dy);
  if(!(d>0))return 0;
  const ril=angOf(dx,dy), n=Math.max(1,Math.ceil(d/(passo||600)));
  const ux=dx/d, uy=dy/d;
  let t=0;
  for(let i=0;i<n;i++){
    const f=(i+0.5)/n, px=ax+dx*f, py=ay+dy*f;
    const w=windAt(px,py);
    const v=velocitaUtile(norm(w.from-ril),w.spd);
    /* La corrente entra qui, **a valle della polare** e non dentro: quel
       conto vive nel riferimento dell'acqua e deve restare esatto, insieme
       a tutte le sue memorie. Quello che cambia è la velocità sul fondo,
       ed è il pezzo di corrente che va nella direzione della tratta —
       quella di traverso ti sposta, ma non ti fa arrivare prima. Un
       prodotto scalare per campione: la griglia ne chiede decine di
       migliaia e non se ne accorge.
       `t0` è quando ci arrivi, non adesso: glielo passa il Dijkstra dalla
       sua stessa etichetta di costo, che è già un tempo. Così una rotta
       lunga vede la marea che troverà là in fondo — e siccome la marea
       gira ogni sei ore e una traversata può durarne tre, è la differenza
       fra un consiglio e un indovinello. */
    const cu=correnteAlT(px,py,game.t+(t0||0)+t);
    const vg=v+(cu.x*ux+cu.y*uy);
    t+=vg>0.05?(d/n)/vg:1e7;
  }
  return t;
}
/* Coda a priorità minima: un mucchio binario su due array paralleli.
   Serve solo qui, e serve che non allochi un oggetto per nodo. */
function consCoda(){
  const v=[],p=[];
  return {n:0,
    push(x,pr){
      let i=this.n++; v[i]=x;p[i]=pr;
      while(i>0){const q=(i-1)>>1; if(p[q]<=p[i])break;
        const a=v[i];v[i]=v[q];v[q]=a; const b=p[i];p[i]=p[q];p[q]=b; i=q;}
    },
    pop(){
      const top=v[0], i=--this.n;
      v[0]=v[i];p[0]=p[i];
      let j=0;
      for(;;){
        const a=2*j+1, b=a+1; let m=j;
        if(a<this.n&&p[a]<p[m])m=a;
        if(b<this.n&&p[b]<p[m])m=b;
        if(m===j)break;
        const x=v[j];v[j]=v[m];v[m]=x; const y=p[j];p[j]=p[m];p[m]=y; j=m;
      }
      return top;
    }};
}
/* La griglia: un riquadro attorno alla congiungente, con un nodo ogni
   `passo` metri e una bandierina per dire se lì c'è acqua. Il lato è
   fisso, quindi una traversata lunga si pianifica con maglie larghe e una
   corta con maglie fitte: il conto costa sempre uguale.                 */
function consGriglia(ax,ay,bx,by,marg){
  const m=Math.max(marg*Math.hypot(bx-ax,by-ay),700);
  const x0=Math.min(ax,bx)-m, y0=Math.min(ay,by)-m;
  const lx=Math.abs(bx-ax)+2*m, ly=Math.abs(by-ay)+2*m;
  const passo=Math.max(70,Math.max(lx,ly)/(CONS_LATO-1));
  const nx=Math.floor(lx/passo)+1, ny=Math.floor(ly/passo)+1;
  const isl=(world&&world.islands)||[];
  const nav=new Uint8Array(nx*ny);
  // di ogni nodo si tiene anche QUANTA acqua ha attorno: è la distanza
  // dalla costa più vicina, e serve a dire se il salto fino al nodo
  // accanto può incontrare terra senza doverla andare a cercare.
  // Si ferma a `LAND_VISTA` perché oltre quella `landDepth` non è più una
  // distanza vera (vede solo le isole vicine), e prendere per buono un
  // "sono a tre chilometri dalla costa" faceva saltare il controllo
  // proprio sui salti lunghi, cioè quelli che uno scoglio se lo mangiano
  const prof=new Float32Array(nx*ny);
  for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){
    const d=-landDepth(isl,x0+i*passo,y0+j*passo);
    prof[j*nx+i]=Math.min(d,LAND_VISTA);
    nav[j*nx+i]=d>CONS_ACQUA?1:0;
  }
  return {x0,y0,nx,ny,passo,nav,prof,
          wx:i=>x0+i*passo, wy:j=>y0+j*passo};
}
/* Un salto è buono solo se è in acqua tutto quanto, non solo ai due capi.
   Guardare le celle che attraversa non basta: le celle si guardano nei
   loro nodi, e una lingua di terra più stretta della maglia passa fra un
   nodo e l'altro senza farsi vedere — è così che una rotta consigliata
   tagliava la penisola di Palairos.

   Il primo controllo è gratis: se la distanza dalla costa dei due capi
   copre la lunghezza del salto, in mezzo non ci può essere niente. Vale
   per la grande maggioranza dei lati, che stanno al largo. Quando non
   basta — cioè vicino a una costa, dove la domanda è vera — la terra si va
   a guardare davvero, campionando la congiungente.                      */
function consSalto(G,i0,j0,i1,j1){
  const n=Math.max(2,Math.ceil(Math.hypot(i1-i0,j1-j0)*2));
  for(let k=0;k<=n;k++){
    const t=k/n;
    const i=Math.round(i0+(i1-i0)*t), j=Math.round(j0+(j1-j0)*t);
    if(!G.nav[j*G.nx+i])return false;
  }
  const L=Math.hypot(i1-i0,j1-j0)*G.passo;
  if(L<=G.prof[j0*G.nx+i0]+G.prof[j1*G.nx+i1]-2*CONS_ACQUA)return true;
  return consMareLibero({x:G.wx(i0),y:G.wy(j0)},{x:G.wx(i1),y:G.wy(j1)},false,false);
}
/* Il nodo navigabile più vicino a un punto, cercato a spirale: un porto
   vero sta a riva, quindi il nodo sopra il porto è quasi sempre "terra" e
   quello buono è il primo un po' più al largo. */
function consNodo(G,x,y){
  const ci=clamp(Math.round((x-G.x0)/G.passo),0,G.nx-1);
  const cj=clamp(Math.round((y-G.y0)/G.passo),0,G.ny-1);
  for(let r=0;r<=8;r++){
    let best=-1,bd=1e18;
    for(let j=Math.max(0,cj-r);j<=Math.min(G.ny-1,cj+r);j++)
      for(let i=Math.max(0,ci-r);i<=Math.min(G.nx-1,ci+r);i++){
        if(Math.max(Math.abs(i-ci),Math.abs(j-cj))!==r)continue;
        if(!G.nav[j*G.nx+i])continue;
        const d=Math.hypot(G.wx(i)-x,G.wy(j)-y);
        if(d<bd){bd=d;best=j*G.nx+i;}
      }
    if(best>=0)return best;
  }
  return -1;
}
function consDijkstra(G,s,g){
  const N=G.nx*G.ny;
  const costo=new Float64Array(N).fill(Infinity), prima=new Int32Array(N).fill(-1);
  const chiuso=new Uint8Array(N), q=consCoda();
  costo[s]=0; q.push(s,0);
  while(q.n){
    const u=q.pop();
    if(chiuso[u])continue;
    chiuso[u]=1;
    if(u===g)break;
    const ui=u%G.nx, uj=(u-ui)/G.nx, ux=G.wx(ui), uy=G.wy(uj);
    for(const v of CONS_VICINI){
      const vi=ui+v[0], vj=uj+v[1];
      if(vi<0||vj<0||vi>=G.nx||vj>=G.ny)continue;
      const w=vj*G.nx+vi;
      if(chiuso[w]||!G.nav[w])continue;
      if(!consSalto(G,ui,uj,vi,vj))continue;
      const c=costo[u]+consTempo(ux,uy,G.wx(vi),G.wy(vj),G.passo,costo[u]);
      if(c<costo[w]){costo[w]=c;prima[w]=u;q.push(w,c);}
    }
  }
  if(!isFinite(costo[g]))return null;
  const cam=[];
  for(let u=g;u>=0;u=prima[u])cam.push(u);
  return {cam:cam.reverse(),t:costo[g]};
}
/* Mare libero fra due punti, con lo stesso metro dei nodi. Vicino ai due
   capi si chiude un occhio: il porto di partenza e quello d'arrivo sono a
   riva per definizione, e nessuna rotta li raggiungerebbe mai. */
function consMareLibero(a,b,capoA,capoB){
  const isl=(world&&world.islands)||[];
  if(!isl.length)return true;
  const d=Math.hypot(b.x-a.x,b.y-a.y), n=Math.max(2,Math.ceil(d/90));
  const salta=CONS_ACQUA*2;
  for(let i=0;i<=n;i++){
    const t=i/n;
    if((capoA&&t*d<salta)||(capoB&&(1-t)*d<salta))continue;
    if(landDepth(isl,a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t)>-CONS_ACQUA)return false;
  }
  return true;
}
/* Da scaletta di nodi a punti di rotta: si tira la linea più lunga
   possibile, e la si accetta se è in acqua e non costa più di `toll`
   rispetto a passare per tutti i nodi in mezzo. Il secondo controllo è
   quello che salva le deviazioni fatte per il vento: aggirare un'ombra
   costa meno che attraversarla, quindi quella spezzata non si lascia
   raddrizzare. `CONS_SGUARDO` limita quanto avanti si guarda — senza, su
   una rotta lunga il conto diventa quadratico. */
const CONS_SGUARDO=30;
function consUnisci(pts,pre,passo,toll){
  const out=[0];
  let i=0;
  while(i<pts.length-1){
    let j=Math.min(pts.length-1,i+CONS_SGUARDO);
    for(;j>i+1;j--){
      if(!consMareLibero(pts[i],pts[j],i===0,j===pts.length-1))continue;
      if(consTempo(pts[i].x,pts[i].y,pts[j].x,pts[j].y,passo,pre[i])<=(pre[j]-pre[i])*toll)break;
    }
    out.push(j); i=j;
  }
  return out;
}
/* Si passa e ripassa finché non c'è più niente da unire: una traversata
   lunga esce dalla griglia come cinquanta nodi e `CONS_SGUARDO` ne guarda
   trenta per volta, quindi il primo giro lascia comunque una giuntura in
   mezzo al mare aperto. Al secondo giro sparisce. */
function consScaletta(pts,passo,toll){
  let cur=pts;
  for(let giro=0;giro<5&&cur.length>2;giro++){
    const pre=[0];
    for(let i=1;i<cur.length;i++)
      pre.push(pre[i-1]+consTempo(cur[i-1].x,cur[i-1].y,cur[i].x,cur[i].y,passo,pre[i-1]));
    const idx=consUnisci(cur,pre,passo,toll);
    if(idx.length===cur.length)break;
    cur=idx.map(k=>cur[k]);
  }
  return cur;
}
/* Le tratte che la barca NON PUÒ TENERE si aprono in bordi veri.

   La prima versione lasciava la spezzata dritta anche quando puntava dentro
   il vento, col ragionamento che i bordi sono un'altra domanda e li chiede
   `V`. Era sbagliato, e in mare si vede subito: la rotta tracciata è quella
   che poi si segue, e seguirne una che passa sotto l'angolo di bolina vuol
   dire fileggiare e fermarsi in panne. Una rotta che non si può navigare
   non è un consiglio.

   Gli angoli sono quelli di `bordiPer`, gli stessi di `V` — le due mure di
   massima VMG — ma i bordi non si costruiscono col parallelogramma. Un
   parallelogramma dà UNA virata sola, col vertice a miglia di lato dalla
   congiungente: al largo è giusto e in un canale è terra. Si bordeggia
   invece come si bordeggia davvero, un bordo per volta, e a decidere quando
   virare sono la layline e l'acqua che c'è: da lì vengono da sole le tre
   cose che uno zigzag disegnato a tavolino non sa fare — i bordi corti
   dentro un canale, quelli lunghi al largo, le mure sbilanciate quando la
   terra è da una parte sola. Quando nemmeno così si passa, la tratta resta
   dritta ed è segnata come troppo stretta: lì non ci si va a vela, e dirlo
   è meglio che disegnare una rotta che manda in panne.                  */
const CONS_BORDO=2600;       // lunghezza massima di un bordo: oltre, si vira comunque
// quante virate al massimo per una tratta sola. Sta qui per non lasciare
// il bordeggio a girare in tondo, ma va tenuto largo: dentro un canale i
// bordi sono corti e ognuno guadagna poco, e un tetto raggiunto lascia in
// mano l'ultimo pezzo come una tratta dritta dentro il vento — cioè
// esattamente il consiglio che non si vuole dare
const CONS_PASSI_MAX=32;
const CONS_BORDO_MIN=80;     // sotto, non è un bordo: è un tentativo di girarsi
const CONS_USCITA=400;       // sotto, una tratta stretta è l'uscita da un porto, non un consiglio
const CONS_PINZA=8*Math.PI/180;   // di quanto si può stringere sopra l'ottimo senza che sia un problema

/* Acqua libera davanti, lungo una rotta: si va avanti finché si può e si
   torna all'ultimo campione buono. `salta` è il tratto iniziale da non
   guardare, che serve quando si parte da dentro un porto. */
function consAcquaAvanti(x,y,h,max,salta){
  const isl=(world&&world.islands)||[];
  if(!isl.length)return max;
  const u=dv(h);
  let d=0;
  for(let s=60;s<=max;s+=60){
    if(s>(salta||0)&&landDepth(isl,x+u.x*s,y+u.y*s)>-CONS_ACQUA)return d;
    d=s;
  }
  return max;
}
/* I bordi di UNA tratta, generati come si bordeggia davvero: si tiene la
   mura finché si arriva alla **layline** dell'altra — la linea da cui il
   bersaglio si prende senza virare più — oppure finché c'è acqua, e lì si
   vira. Da qui vengono da sole le tre cose che uno zigzag simmetrico non
   sa fare: i bordi corti dentro un canale, quelli lunghi al largo, e le
   mure sbilanciate quando la terra è da una parte sola.

   Vale nello stesso modo per la bolina e per la poppa: cambia solo quale
   dei due limiti dell'andatura si sta toccando.

   I punti che escono di qui sono posti in mare, quindi il limite è quello
   della **scia**: un bordo disegnato all'angolo di prua sarebbe più
   stretto della strada che la barca sa fare, e chi lo segue si trova a
   dover puntare dentro il vento per tenere la linea.                    */
function consZigzag(ax,ay,bx,by,from,spd,capoA,capoB){
  const A=andature(spd);
  const at0=Math.abs(norm(from-angOf(bx-ax,by-ay)));
  const stretta=at0<A.bolina.twa;
  if(!stretta&&at0<=A.poppa.twa)return [];        // la linea si tiene: niente bordi
  const limite=stretta?A.bolina.twa:A.poppa.twa;
  const U=[dv(norm(from-limite)),dv(norm(from+limite))];
  const salta=CONS_ACQUA*2;
  const pts=[];
  let cx=ax, cy=ay;
  // la mura di partenza è quella con più acqua libera davanti: è la scelta
  // che si fa uscendo da un porto, e tiene la prima virata lontana dalla
  // costa da cui si è appena usciti
  const acqua0=U.map(u=>consAcquaAvanti(ax,ay,angOf(u.x,u.y),CONS_BORDO,capoA?salta:0));
  let mura=acqua0[1]>acqua0[0]?1:0;
  let uscito=false;
  for(let passo=0;passo<CONS_PASSI_MAX;passo++){
    const rem=Math.hypot(bx-cx,by-cy);
    if(rem<CONS_BORDO_MIN)break;
    const twaR=Math.abs(norm(from-angOf(bx-cx,by-cy)));
    const puoi=stretta?twaR>=limite-1e-9:twaR<=limite+1e-9;
    if(puoi&&consMareLibero({x:cx,y:cy},{x:bx,y:by},capoA&&!pts.length,capoB))break;
    let mosso=false;
    for(let prova=0;prova<2&&!mosso;prova++){
      const i=(mura+prova)%2, j=1-i, u=U[i], v=U[j];
      // fin dove si tiene questa mura prima di passare la layline dell'altra
      const det=u.x*v.y-u.y*v.x;
      let lay=det?((bx-cx)*v.y-(by-cy)*v.x)/det:Infinity;
      if(!(lay>0))lay=Infinity;
      const h=angOf(u.x,u.y);
      const voluto=Math.min(lay,CONS_BORDO);
      const acqua=consAcquaAvanti(cx,cy,h,voluto+60,capoA&&!pts.length?salta:0);
      // se a fermare il bordo è la terra e non la layline, si vira un po'
      // prima di arrivarci: tirare fino allo scoglio vuol dire ritrovarsi
      // in fondo a una baia senza spazio per virare da nessuna delle due parti
      const d=Math.min(voluto,acqua>=voluto?Infinity:acqua*0.8);
      if(d<CONS_BORDO_MIN)continue;             // da questa parte non c'è spazio
      cx+=u.x*d; cy+=u.y*d;
      pts.push({x:Math.round(cx),y:Math.round(cy),virata:stretta?"bolina":"poppa"});
      mura=j; mosso=true;
    }
    if(!mosso){
      // dentro un porto non c'è spazio per virare da nessuna delle due
      // parti, ed è normale: da lì si esce e basta, come si esce davvero.
      // Si mette un punto all'imboccatura e si comincia a bordeggiare da
      // lì, invece di rinunciare a tutta la tratta
      if(!pts.length&&capoA&&!uscito&&rem>salta*2){
        uscito=true;
        const u=dv(angOf(bx-cx,by-cy));
        cx+=u.x*salta; cy+=u.y*salta;
        pts.push({x:Math.round(cx),y:Math.round(cy),uscita:true});
        continue;
      }
      break;      // incastrati: si tiene quello che si è guadagnato finora
    }
  }
  // l'ultimo punto è di troppo se il bersaglio è lì accanto
  while(pts.length&&Math.hypot(pts[pts.length-1].x-bx,pts[pts.length-1].y-by)<CONS_BORDO_MIN)pts.pop();
  // e il ritorno sul bersaglio dev'essere in acqua: se il bordeggio si è
  // fermato in un posto da cui non si chiude, si torna indietro di un bordo
  while(pts.length){
    const u=pts[pts.length-1];
    if(consMareLibero({x:u.x,y:u.y},{x:bx,y:by},false,capoB))break;
    pts.pop();
  }
  return pts.length?pts:null;
}
function consBordeggia(ax,ay,punti){
  const out=[];
  let px=ax,py=ay;
  punti.forEach((p,k)=>{
    const capoA=k===0, capoB=k===punti.length-1;
    const w=windAt((px+p.x)/2,(py+p.y)/2);
    const messi=consZigzag(px,py,p.x,p.y,w.from,w.spd,capoA,capoB);
    if(messi)for(const q of messi)out.push(q);
    out.push({x:p.x,y:p.y});
    px=p.x;py=p.y;
  });
  return out;
}
/* Il piano completo da A a B. Torna null se non trova acqua per arrivarci
   nemmeno allargando il riquadro: succede coi punti a terra, ed è giusto
   che lo dica invece di inventare una rotta. */
function consigliaRotta(ax,ay,bx,by){
  if(!(Math.hypot(bx-ax,by-ay)>1))return null;
  shadeDir=dv(windDirBase+Math.PI);     // l'ombra guarda dove soffia, anche a tempo fermo
  const raffiche=gusts; gusts=[];       // si pianifica sul vento medio: le raffiche non aspettano
  try{
    for(const marg of CONS_MARGINI){
      const G=consGriglia(ax,ay,bx,by,marg);
      const s=consNodo(G,ax,ay), g=consNodo(G,bx,by);
      if(s<0||g<0)continue;
      const r=consDijkstra(G,s,g);
      if(!r)continue;
      return consRifinisci(G,r,ax,ay,bx,by);
    }
    return null;
  }finally{ gusts=raffiche; }
}
function consRifinisci(G,r,ax,ay,bx,by){
  // i nodi troppo vicini ai due capi non dicono niente e sposterebbero
  // solo il primo e l'ultimo punto della rotta di mezza maglia
  const vicino=G.passo*0.9;
  const pts=[{x:ax,y:ay}];
  for(const u of r.cam){
    const i=u%G.nx, p={x:G.wx(i),y:G.wy((u-i)/G.nx)};
    if(Math.hypot(p.x-ax,p.y-ay)<vicino||Math.hypot(p.x-bx,p.y-by)<vicino)continue;
    pts.push(p);
  }
  pts.push({x:bx,y:by});
  let corta=null;
  for(const toll of CONS_TOLL){
    corta=consScaletta(pts,G.passo,toll);
    if(corta.length-1<=CONS_PUNTI)break;
  }
  const grezzi=corta.slice(1).map(p=>({x:Math.round(p.x),y:Math.round(p.y)}));
  const punti=consBordeggia(ax,ay,grezzi);
  const w0=windAt(ax,ay);
  const out={da:{x:ax,y:ay},a:{x:bx,y:by},punti,tratte:[],t:0,totale:0,
             dist:Math.hypot(bx-ax,by-ay),passo:G.passo,vento:{da:w0.from,spd:w0.spd}};
  let px=ax,py=ay;
  for(const p of punti){
    const w=windAt((px+p.x)/2,(py+p.y)/2);
    const b=bordiPer(px,py,p.x,p.y,w.from,w.spd);
    // `out.t` è quanto si è già navigato: è l'ora in cui si affronta questa
    // tratta, e quindi la marea che ci si trova
    const t=consTempo(px,py,p.x,p.y,G.passo,out.t);
    const d=Math.hypot(p.x-px,p.y-py);
    // Una tratta è tenibile se sta fuori dalla zona morta. La tolleranza è
    // larga di proposito: il vento cambia lungo la tratta e con lui
    // l'angolo di bolina, e un bordo che stringe di qualche grado sopra
    // l'ottimo si naviga benissimo, si va solo un po' più piano. Quello che
    // va detto è la tratta che punta DENTRO il vento, dove ci si ferma. E
    // si guardano solo le tratte lunghe: l'uscita da un porto stretto è una
    // manovra di poche centinaia di metri, non un consiglio di rotta —
    // nessuno issa le vele in banchina
    const A=andature(w.spd);
    const stretta=!!b&&d>CONS_USCITA&&Math.abs(b.twa)<A.bolina.twa-CONS_PINZA;
    // `virata` sul punto dice che lì la tratta finisce perché si cambia
    // mure, non perché si è arrivati da qualche parte
    out.tratte.push({da:{x:px,y:py},a:{x:p.x,y:p.y},dist:d,t,
                     ril:angOf(p.x-px,p.y-py),virata:p.virata||null,stretta,
                     tipo:b?b.tipo:"diretta",twa:b?b.twa:0,vento:{da:w.from,spd:w.spd}});
    out.t+=t; out.totale+=d;
    px=p.x;py=p.y;
  }
  out.virate=punti.filter(p=>p.virata==="bolina").length;
  out.strambate=punti.filter(p=>p.virata==="poppa").length;
  // le tratte che nemmeno bordeggiando sono riuscite a stare in acqua: la
  // barca lì non ci passa a vela, e dirlo è meglio che far finta di niente
  out.strette=out.tratte.filter(t=>t.stretta).length;
  out.allunga=out.dist>0?out.totale/out.dist:1;
  // il tempo della linea dritta, per dire cosa è costata la deviazione
  out.tDiretta=consTempo(ax,ay,bx,by,G.passo);
  out.diretta=consMareLibero({x:ax,y:ay},{x:bx,y:by},true,true);
  return out;
}

/* Dove si vuole arrivare, in ordine di quanto è esplicita la richiesta: il
   porto scelto nel menù, il porto dell'incarico che si ha a bordo, la fine
   della rotta già tracciata, il cursore sulla carta. */
let destPorto=null;          // nome del porto d'arrivo scelto nel menù
let consiglio=null;          // l'ultimo piano calcolato: lo legge la carta
function consiglioBersaglio(){
  if(destPorto){
    const o=(world.ports||[]).find(q=>q.n===destPorto);
    if(o)return {x:o.x,y:o.y,nome:o.n,fonte:"menu"};
  }
  if(CARRIERA.attiva&&CARRIERA.incarico){
    const o=(world.ports||[]).find(q=>q.n===CARRIERA.incarico.a);
    if(o)return {x:o.x,y:o.y,nome:o.n,fonte:"incarico"};
  }
  const u=piano.pts[piano.pts.length-1];
  if(u)return {x:u.x,y:u.y,nome:null,fonte:"punto"};
  if(chart.on&&chart.mx>0){
    const q=c2w(chart.mx,chart.my);
    return {x:q.x,y:q.y,nome:null,fonte:"cursore"};
  }
  return null;
}
/* "2 virate", "una strambata": le manovre in chiaro, perché i punti dove
   si cambia mure non si contano come gli altri. */
function manovreDi(c){
  const p=[];
  if(c.virate)p.push(c.virate===1?"una virata":c.virate+" virate");
  if(c.strambate)p.push(c.strambate===1?"una strambata":c.strambate+" strambate");
  let s=p.length?" · "+p.join(" e "):"";
  // dove i bordi non ci stanno — un canale stretto, l'imboccatura di una
  // baia — la tratta resta com'è e lo si dice: è lì che si va a motore, o
  // si guarda la carta e si decide a mano
  if(c.strette)s+=" · attenzione: "+(c.strette===1?"una tratta è troppo stretta al vento"
                                                  :c.strette+" tratte sono troppo strette al vento");
  return s;
}
/* La rotta consigliata prende il posto di quella a matita: è la stessa
   spezzata, e tenerne due sulla carta vorrebbe dire non sapere più quale
   si sta seguendo. Chi ne aveva una tracciata se lo sente dire. */
function consiglioApplica(){
  const b=consiglioBersaglio();
  if(!b){say("Scegli il porto d'arrivo nel menù, o segna dove vuoi andare sulla carta (C)");return null;}
  const c=consigliaRotta(boat.x,boat.y,b.x,b.y);
  if(!c){say("Non trovo acqua per arrivare "+(b.nome?"a "+b.nome:"lì")+": è terra, o è chiuso");return null;}
  c.bersaglio=b;
  const cera=piano.pts.length;
  piano.pts.length=0;
  for(const p of c.punti)piano.pts.push({x:p.x,y:p.y});
  piano.i=0;piano.da={x:boat.x,y:boat.y};
  consiglio=c;
  // le virate e le strambate si dicono subito: sono i punti che non sono
  // "un posto dove passare" ma "una manovra da fare"
  say("Rotta consigliata"+(b.nome?" per "+b.nome:"")+": "+c.punti.length+
      (c.punti.length===1?" punto · ":" punti · ")+nm(c.totale).toFixed(2)+" nm · "+
      realT(c.t)+" col vento di adesso"+manovreDi(c)+
      (cera?" (sostituisce la rotta tracciata)":""));
  return c;
}
/* Il consiglio vale finché è ancora lui la rotta sulla carta: togli o
   sposta un punto e torna una rotta a matita come le altre, senza numeri
   che parlano di una spezzata che non c'è più. */
function consiglioVivo(){
  if(!consiglio||consiglio.punti.length!==piano.pts.length)return null;
  for(let i=0;i<piano.pts.length;i++)
    if(piano.pts[i].x!==consiglio.punti[i].x||piano.pts[i].y!==consiglio.punti[i].y)return null;
  return consiglio;
}

/* ══════════════════ carta nautica ══════════════════ */
/* Vista a tutto schermo con l'aspetto di una carta di navigazione: carta
   chiara, terre color sabbia, secche azzurre, reticolato in gradi veri.  */
const chart={x:0,y:0,z:1,on:false,drag:null,mx:0,my:0,has:false};
const CHART={paper:"#e6eef0",deep:"#eef5f6",shoal:"#b9d9e4",land:"#e8d7ae",
             ink:"#27505f",grid:"rgba(39,80,95,.16)",dim:"rgba(39,80,95,.55)"};
function chartFit(){
  chart.z=Math.min(VW,VH)*0.86/world.size;
  chart.x=0;chart.y=0;
}
function toggleChart(){
  chart.on=!chart.on;
  if(chart.on&&!chart.has){chartFit();chart.has=true;}
}
const c2w=(sx,sy)=>({x:(sx-VW/2)/chart.z+chart.x, y:(sy-VH/2)/chart.z+chart.y});
function dms(v,ns){
  const d0=Math.floor(Math.abs(v)), m0=(Math.abs(v)-d0)*60;
  return d0+"°"+(m0<10?"0":"")+m0.toFixed(1)+"′"+ns;
}
function drawChart(){
  ctx.setTransform(DPR,0,0,DPR,0,0);
  ctx.fillStyle=CHART.deep;ctx.fillRect(0,0,VW,VH);
  const g=world.geo;
  // il piano dei bordi si calcola una volta sola: serve due volte, in
  // coordinate del mare per le linee e in pixel per i numeri
  const bp=bordiOn?bordiPiano():null;
  ctx.save();
  ctx.translate(VW/2,VH/2);ctx.scale(chart.z,chart.z);ctx.translate(-chart.x,-chart.y);
  const hw=VW/2/chart.z, hh=VH/2/chart.z;
  const v={x0:chart.x-hw,x1:chart.x+hw,y0:chart.y-hh,y1:chart.y+hh};

  // reticolato: in gradi veri se la carta è georeferenziata, altrimenti metrico
  ctx.lineWidth=1/chart.z;ctx.strokeStyle=CHART.grid;
  const labels=[];
  if(g){
    const steps=[1,0.5,0.25,0.1,0.05,0.02,0.01,0.005];
    const stLon=steps.find(t=>(v.x1-v.x0)/(t*g.gx)<9)||0.005;
    const stLat=steps.find(t=>(v.y1-v.y0)/(t*g.gy)<9)||0.005;
    const lo0=g.lon0+v.x0/g.gx, lo1=g.lon0+v.x1/g.gx;
    for(let L=Math.ceil(lo0/stLon)*stLon;L<=lo1;L+=stLon){
      const x=(L-g.lon0)*g.gx;
      ctx.beginPath();ctx.moveTo(x,v.y0);ctx.lineTo(x,v.y1);ctx.stroke();
      labels.push([VW/2+(x-chart.x)*chart.z,null,dms(L,"E")]);
    }
    const la1=g.lat0-v.y0/g.gy, la0=g.lat0-v.y1/g.gy;
    for(let L=Math.ceil(la0/stLat)*stLat;L<=la1;L+=stLat){
      const y=(g.lat0-L)*g.gy;
      ctx.beginPath();ctx.moveTo(v.x0,y);ctx.lineTo(v.x1,y);ctx.stroke();
      labels.push([null,VH/2+(y-chart.y)*chart.z,dms(L,"N")]);
    }
  }else{
    const st=1000;
    for(let x=Math.ceil(v.x0/st)*st;x<=v.x1;x+=st){ctx.beginPath();ctx.moveTo(x,v.y0);ctx.lineTo(x,v.y1);ctx.stroke();}
    for(let y=Math.ceil(v.y0/st)*st;y<=v.y1;y+=st){ctx.beginPath();ctx.moveTo(v.x0,y);ctx.lineTo(v.x1,y);ctx.stroke();}
  }

  // terre, con la fascia di secche
  ctx.lineJoin="round";ctx.lineCap="round";
  for(const is of world.islands){
    if(is.x1<v.x0||is.x0>v.x1||is.y1<v.y0||is.y0>v.y1)continue;
    islandPath(is);
    ctx.strokeStyle=CHART.shoal;ctx.lineWidth=is.hw*2.6;ctx.stroke();
    ctx.fillStyle=CHART.land;ctx.fill();
    ctx.strokeStyle=CHART.ink;ctx.lineWidth=1.4/chart.z;ctx.stroke();
  }
  /* Le correnti, disegnate sopra il mare e sotto tutto il resto: sono lo
     sfondo su cui si pianifica, non un'informazione da leggere una per
     una. Le frecce dicono **dove porta l'acqua** — convenzione opposta a
     quella del vento, che si segna da dove viene — e la loro lunghezza
     quanto porta. Il passo è in pixel di schermo e non in unità di carta,
     così ingrandendo non si infittiscono: restano una griglia leggibile a
     qualunque scala.
     Sotto un decimo di nodo non si disegna niente: una freccia che non
     vuol dire nulla è peggio del mare bianco. */
  if(meteoDin&&world.corrente){
    const passo=52/chart.z;                       // 52 px di schermo, sempre
    ctx.lineWidth=1.1/chart.z;
    const i0=Math.floor(v.x0/passo), i1=Math.ceil(v.x1/passo);
    const j0=Math.floor(v.y0/passo), j1=Math.ceil(v.y1/passo);
    for(let i=i0;i<=i1;i++)for(let j=j0;j<=j1;j++){
      const x=i*passo, y=j*passo;
      const c=correnteAt(x,y), m=Math.hypot(c.x,c.y);
      if(m<0.05) continue;                        // meno di un decimo di nodo: niente
      if(landDepth(world.islands,x,y)>-20) continue;
      const L=(10+Math.min(m,1.0)*30)/chart.z, ux=c.x/m, uy=c.y/m;
      const forte=m*1.94384>1;
      ctx.strokeStyle=forte?"rgba(28,110,140,.75)":"rgba(28,110,140,.42)";
      ctx.beginPath();
      ctx.moveTo(x-ux*L/2,y-uy*L/2);ctx.lineTo(x+ux*L/2,y+uy*L/2);ctx.stroke();
      // la punta, dalla parte in cui porta
      const hx=x+ux*L/2, hy=y+uy*L/2, a=4.5/chart.z;
      ctx.beginPath();
      ctx.moveTo(hx,hy);
      ctx.lineTo(hx-ux*a*2+uy*a,hy-uy*a*2-ux*a);
      ctx.lineTo(hx-ux*a*2-uy*a,hy-uy*a*2+ux*a);
      ctx.closePath();ctx.fillStyle=ctx.strokeStyle;ctx.fill();
    }
  }
  // scia della traversata e fantasma
  if(voy&&voy.ghost){
    ctx.strokeStyle="rgba(39,80,95,.28)";ctx.lineWidth=1.4/chart.z;
    ctx.setLineDash([7/chart.z,5/chart.z]);ctx.beginPath();
    voy.ghost.track.forEach((q,i)=>i?ctx.lineTo(q[0],q[1]):ctx.moveTo(q[0],q[1]));
    ctx.stroke();ctx.setLineDash([]);
  }
  if(voy&&voy.track.length>1){
    ctx.strokeStyle="#c0562a";ctx.lineWidth=1.8/chart.z;ctx.beginPath();
    voy.track.forEach((q,i)=>i?ctx.lineTo(q[0],q[1]):ctx.moveTo(q[0],q[1]));
    ctx.stroke();
  }
  // la rotta pianificata, tracciata come a matita: la tratta in corso piena,
  // le altre più tenui, e il cerchio di passaggio attorno al punto attivo
  if(piano.pts.length){
    ctx.lineCap="round";
    ctx.strokeStyle="rgba(30,110,70,.55)";ctx.lineWidth=1.6/chart.z;
    ctx.setLineDash([8/chart.z,6/chart.z]);
    ctx.beginPath();
    piano.pts.forEach((p,j)=>j?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));
    ctx.stroke();
    const att=piano.pts[piano.i];
    if(att){
      ctx.strokeStyle="rgba(30,110,70,.95)";ctx.lineWidth=2.2/chart.z;
      ctx.beginPath();ctx.moveTo(piano.da.x,piano.da.y);ctx.lineTo(att.x,att.y);ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle="rgba(30,110,70,.35)";ctx.lineWidth=1.2/chart.z;
      ctx.beginPath();ctx.arc(att.x,att.y,PIANO_R,0,TAU);ctx.stroke();
    }
    ctx.setLineDash([]);ctx.lineCap="butt";
  }
  if(bp)drawBordiMare(bp);
  ctx.restore();

  // ─ simboli in pixel, così restano leggibili a ogni zoom
  const S=(wx,wy)=>({x:VW/2+(wx-chart.x)*chart.z, y:VH/2+(wy-chart.y)*chart.z});
  ctx.font="10px ui-monospace,monospace";ctx.textAlign="center";ctx.textBaseline="middle";
  for(const o of (world.ports||[])){
    const q=S(o.x,o.y);
    if(q.x<-40||q.x>VW+40||q.y<-40||q.y>VH+40)continue;
    ctx.strokeStyle=CHART.ink;ctx.lineWidth=1.2;
    ctx.beginPath();ctx.arc(q.x,q.y,4,0,TAU);ctx.stroke();
    ctx.beginPath();ctx.arc(q.x,q.y,1.4,0,TAU);ctx.fillStyle=CHART.ink;ctx.fill();
    ctx.fillStyle=CHART.dim;ctx.textAlign="left";
    ctx.fillText(o.n,q.x+8,q.y);
  }
  world.marks.forEach((m,i)=>{
    const q=S(m.x,m.y);
    const done=i<game.next, nxt=i===game.next;
    ctx.fillStyle=done?"#5c8f57":(nxt?"#d2611f":"rgba(39,80,95,.35)");
    ctx.beginPath();ctx.moveTo(q.x,q.y-7);ctx.lineTo(q.x+5,q.y+4);ctx.lineTo(q.x-5,q.y+4);ctx.closePath();ctx.fill();
    ctx.fillStyle=CHART.dim;ctx.textAlign="center";
    ctx.fillText(String(i+1),q.x,q.y+14);
  });
  // punti di rotta, numerati, con rilevamento e distanza di ogni tratta:
  // sono i due numeri che si scrivono a matita accanto alla linea
  if(piano.pts.length){
    const etichetta=(a,b2,attiva)=>{
      const dx=b2.x-a.x, dy=b2.y-a.y, d=Math.hypot(dx,dy);
      if(d*chart.z<50)return;                       // tratta corta: l'etichetta la coprirebbe
      const q=S((a.x+b2.x)/2,(a.y+b2.y)/2);
      if(q.x<-60||q.x>VW+60||q.y<-30||q.y>VH+30)return;
      const t=String(Math.round((angOf(dx,dy)*R2D+360)%360)).padStart(3,"0")+"°  "+nm(d).toFixed(2)+" nm";
      ctx.font=(attiva?10:9)+"px ui-monospace,monospace";
      const w=ctx.measureText(t).width+10;
      ctx.fillStyle="rgba(255,255,255,.72)";ctx.fillRect(q.x-w/2,q.y-8,w,16);
      ctx.textAlign="center";ctx.textBaseline="middle";
      ctx.fillStyle=attiva?"#1e6e46":CHART.dim;ctx.fillText(t,q.x,q.y);
    };
    for(let j=1;j<piano.pts.length;j++) etichetta(piano.pts[j-1],piano.pts[j],j===piano.i);
    if(piano.i===0&&piano.pts[0]) etichetta(piano.da,piano.pts[0],true);
    piano.pts.forEach((p,j)=>{
      const q=S(p.x,p.y);
      if(q.x<-40||q.x>VW+40||q.y<-40||q.y>VH+40)return;
      const attivo=j===piano.i, fatto=j<piano.i;
      ctx.fillStyle="rgba(255,255,255,.85)";
      ctx.beginPath();ctx.arc(q.x,q.y,5,0,TAU);ctx.fill();
      ctx.strokeStyle=fatto?"rgba(30,110,70,.40)":"#1e6e46";ctx.lineWidth=attivo?2.2:1.2;
      ctx.stroke();
      ctx.font="9px ui-monospace,monospace";ctx.textAlign="left";ctx.textBaseline="middle";
      ctx.fillStyle=fatto?"rgba(30,110,70,.45)":"#1e6e46";
      ctx.fillText(String(j+1),q.x+8,q.y-7);
    });
    ctx.textAlign="center";
  }

  // barca, con la rotta proiettata a dieci minuti
  const b=S(boat.x,boat.y);
  const sp=Math.hypot(boat.vx,boat.vy);
  if(sp>0.3){
    const d=dv(boat.h);
    const q2=S(boat.x+d.x*sp*600,boat.y+d.y*sp*600);
    ctx.strokeStyle="rgba(192,86,42,.55)";ctx.lineWidth=1.2;ctx.setLineDash([4,4]);
    ctx.beginPath();ctx.moveTo(b.x,b.y);ctx.lineTo(q2.x,q2.y);ctx.stroke();ctx.setLineDash([]);
  }
  ctx.save();ctx.translate(b.x,b.y);ctx.rotate(boat.h);
  ctx.fillStyle="#c0562a";ctx.strokeStyle="#7d3315";ctx.lineWidth=1;
  ctx.beginPath();ctx.moveTo(0,-9);ctx.lineTo(6,7);ctx.lineTo(0,4);ctx.lineTo(-6,7);ctx.closePath();
  ctx.fill();ctx.stroke();ctx.restore();

  // etichette del reticolato sui bordi
  ctx.font="9px ui-monospace,monospace";ctx.fillStyle=CHART.dim;
  // le latitudini partono più in basso su schermo stretto: lassù ci sono le
  // tre righe di intestazione, e ci finivano dentro
  const yMin=schermoStretto()?86:20;
  for(const L of labels){
    if(L[0]!==null&&L[0]>40&&L[0]<VW-40){ctx.textAlign="center";ctx.fillText(L[2],L[0],14);}
    if(L[1]!==null&&L[1]>yMin&&L[1]<VH-20){ctx.textAlign="left";ctx.fillText(L[2],6,L[1]);}
  }

  // rosa dei venti con la direzione del vento reale. Su schermo stretto
  // scende, perché in alto a destra c'è il pulsante ☰ del menù
  const w=windAt(boat.x,boat.y);
  const stretto=schermoStretto();
  const rx=VW-78, ry=stretto?126:78;
  ctx.strokeStyle=CHART.dim;ctx.lineWidth=1;
  ctx.beginPath();ctx.arc(rx,ry,34,0,TAU);ctx.stroke();
  ctx.beginPath();ctx.arc(rx,ry,26,0,TAU);ctx.stroke();
  for(let a=0;a<360;a+=30){const d=dv(a*D2R);
    ctx.beginPath();ctx.moveTo(rx+d.x*26,ry+d.y*26);ctx.lineTo(rx+d.x*34,ry+d.y*34);ctx.stroke();}
  ctx.fillStyle=CHART.ink;ctx.textAlign="center";ctx.textBaseline="middle";
  ctx.font="10px ui-monospace,monospace";ctx.fillText("N",rx,ry-42);
  const wp=dv(w.from);
  ctx.strokeStyle="#c0562a";ctx.lineWidth=2.4;
  ctx.beginPath();ctx.moveTo(rx+wp.x*24,ry+wp.y*24);ctx.lineTo(rx-wp.x*20,ry-wp.y*20);ctx.stroke();
  const wn=dv(w.from+Math.PI/2);
  ctx.fillStyle="#c0562a";ctx.beginPath();
  ctx.moveTo(rx-wp.x*20,ry-wp.y*20);
  ctx.lineTo(rx-wp.x*10+wn.x*6,ry-wp.y*10+wn.y*6);
  ctx.lineTo(rx-wp.x*10-wn.x*6,ry-wp.y*10-wn.y*6);ctx.closePath();ctx.fill();
  ctx.fillStyle=CHART.dim;ctx.font="9px ui-monospace,monospace";
  ctx.fillText("VENTO "+String(Math.round((w.from*R2D+360)%360)).padStart(3,"0")+"° "+
               (w.spd*1.94384).toFixed(0)+" kn",rx,ry+48);
  /* La marea nella stessa rosa, perché è l'altra metà della stessa
     domanda: da che parte mi porta il mare. La freccia è più sottile e
     punta **dove va** l'acqua, non da dove viene — è la convenzione delle
     correnti, opposta a quella del vento, e le due frecce insieme dicono
     in un colpo se il bordo che stai pensando è aiutato o contrastato.
     Sotto, il dato che serve davvero pianificando: fra quanto gira. */
  if(meteoDin&&world.corrente){
    const cu=correnteAt(boat.x,boat.y);
    const m=Math.hypot(cu.x,cu.y);
    if(m>0.02){
      const cp={x:cu.x/m,y:cu.y/m}, cn={x:-cp.y,y:cp.x};
      ctx.strokeStyle="#1c6e8c";ctx.lineWidth=1.6;
      ctx.beginPath();ctx.moveTo(rx-cp.x*20,ry-cp.y*20);ctx.lineTo(rx+cp.x*24,ry+cp.y*24);ctx.stroke();
      ctx.fillStyle="#1c6e8c";ctx.beginPath();
      ctx.moveTo(rx+cp.x*24,ry+cp.y*24);
      ctx.lineTo(rx+cp.x*14+cn.x*5,ry+cp.y*14+cn.y*5);
      ctx.lineTo(rx+cp.x*14-cn.x*5,ry+cp.y*14-cn.y*5);ctx.closePath();ctx.fill();
      ctx.fillStyle="#1c6e8c";
      ctx.fillText("MAREA "+String(Math.round((angOf(cu.x,cu.y)*R2D+360)%360)).padStart(3,"0")+"° "+
                   (m*1.94384).toFixed(1)+" kn",rx,ry+60);
    }else{
      ctx.fillStyle="#1c6e8c";ctx.fillText("MAREA — STANCA",rx,ry+60);
    }
    ctx.fillStyle=CHART.dim;
    ctx.fillText("GIRA FRA "+realT(prossimaStanca()).toUpperCase(),rx,ry+71);
  }

  // scala grafica, in miglia vere
  const targetPx=170;
  const nmPer=1852/SCALE_GEO;                    // metri di gioco per miglio reale
  let step=[0.25,0.5,1,2,5,10,20].find(t=>t*nmPer*chart.z>targetPx*0.55)||20;
  const pxs=step*nmPer*chart.z;
  // la scala grafica sta sopra la pulsantiera dei joystick, che sulla carta
  // resta visibile perché è l'unico modo di richiuderla col dito
  const bx=24, by=VH-38-(joy.on?40:0);
  ctx.strokeStyle=CHART.ink;ctx.lineWidth=1.4;
  ctx.beginPath();ctx.moveTo(bx,by);ctx.lineTo(bx+pxs,by);ctx.stroke();
  for(let i=0;i<=4;i++){const x=bx+pxs*i/4;
    ctx.beginPath();ctx.moveTo(x,by-4);ctx.lineTo(x,by+4);ctx.stroke();}
  ctx.fillStyle=CHART.ink;ctx.textAlign="left";ctx.font="10px ui-monospace,monospace";
  ctx.fillText("0",bx-2,by+14);ctx.fillText(step+" miglia nautiche",bx+pxs+8,by);

  // lettura del cursore: rilevamento e distanza dalla barca
  if(chart.mx>0){
    const p=c2w(chart.mx,chart.my);
    const dx=p.x-boat.x, dy=p.y-boat.y;
    const dist=Math.hypot(dx,dy), brg=(angOf(dx,dy)*R2D+360)%360;
    ctx.strokeStyle="rgba(192,86,42,.45)";ctx.lineWidth=1;ctx.setLineDash([3,4]);
    ctx.beginPath();ctx.moveTo(b.x,b.y);ctx.lineTo(chart.mx,chart.my);ctx.stroke();ctx.setLineDash([]);
    const txt="RIL "+String(Math.round(brg)).padStart(3,"0")+"°   "+nm(dist).toFixed(2)+" nm";
    ctx.font="11px ui-monospace,monospace";
    const tw3=ctx.measureText(txt).width+16;
    ctx.fillStyle="rgba(255,255,255,.85)";ctx.fillRect(chart.mx+12,chart.my-11,tw3,22);
    ctx.strokeStyle=CHART.dim;ctx.lineWidth=1;ctx.strokeRect(chart.mx+12.5,chart.my-10.5,tw3-1,21);
    ctx.fillStyle=CHART.ink;ctx.textAlign="left";ctx.textBaseline="middle";
    ctx.fillText(txt,chart.mx+20,chart.my);
    if(g){
      const la=g.lat0-p.y/g.gy, lo=g.lon0+p.x/g.gx;
      ctx.font="9px ui-monospace,monospace";ctx.fillStyle=CHART.dim;
      ctx.fillText(dms(la,"N")+"  "+dms(lo,"E"),chart.mx+20,chart.my+18);
    }
  }

  if(bordiOn)drawBordiPannello(bp,S);

  // intestazione
  ctx.textAlign="left";ctx.textBaseline="alphabetic";
  ctx.fillStyle=CHART.ink;ctx.font="12px ui-monospace,monospace";
  ctx.fillText(world.name.toUpperCase(),24,32);
  ctx.fillStyle=CHART.dim;ctx.font="9px ui-monospace,monospace";
  // due righe di istruzioni: per esteso quando c'è larghezza, in versione
  // da telefono quando non c'è — dove per giunta si pizzica invece di
  // girare una rotella e non c'è nessun tasto C da premere
  ctx.fillText(stretto
    ? "SCALA 1:"+SCALE_GEO+"  ·  TRASCINA  ·  PIZZICA PER INGRANDIRE  ·  CARTA CHIUDE"
    : "SCALA DI GIOCO 1:"+SCALE_GEO+"  ·  TRASCINA PER SPOSTARE  ·  ROTELLA PER INGRANDIRE  ·  C CHIUDE  ·  0 INQUADRA TUTTO",24,46);
  // la riga della rotta: come si traccia, e quanto è lunga quella che c'è.
  // Se la spezzata è quella consigliata lo dice, con la stima di quanto ci
  // vuole: è il numero per cui si è chiesto il consiglio
  const cons=consiglioVivo();
  if(cons){
    ctx.fillStyle="#1e6e46";
    const dove=cons.bersaglio&&cons.bersaglio.nome?" PER "+cons.bersaglio.nome.toUpperCase():"";
    ctx.fillText(stretto
      ? "CONSIGLIATA"+dove+" · "+pianoResta().toFixed(2)+" nm · "+realT(cons.t).toUpperCase()
      : "ROTTA CONSIGLIATA"+dove+" · "+cons.punti.length+(cons.punti.length===1?" PUNTO":" PUNTI")+
        manovreDi(cons).toUpperCase()+
        " · "+pianoResta().toFixed(2)+" nm DA QUI  ·  "+realT(cons.t).toUpperCase()+
        " COL VENTO DI ADESSO  ·  U LA RIFÀ  ·  CANC L'ULTIMO PUNTO",24,60);
  }else if(piano.pts.length){
    ctx.fillStyle="#1e6e46";
    ctx.fillText(stretto
      ? "ROTTA · "+piano.pts.length+" · "+pianoResta().toFixed(2)+" nm DA QUI  ·  TOCCA UN PUNTO PER TOGLIERLO"
      : "ROTTA · "+piano.pts.length+(piano.pts.length===1?" PUNTO":" PUNTI")+
        " · "+pianoResta().toFixed(2)+" nm DA QUI  ·  CLICCA SU UN PUNTO PER TOGLIERLO  ·  CANC L'ULTIMO  ·  MAIUSC+CANC TUTTA",24,60);
  }else{
    ctx.fillText(stretto
      ? "TOCCA IL MARE PER SEGNARE UN PUNTO DI ROTTA  ·  U LA CONSIGLIA"
      : "CLICCA SUL MARE PER SEGNARE UN PUNTO DI ROTTA: LA LINEA RESTA TRATTEGGIATA ANCHE IN NAVIGAZIONE  ·  U LA CONSIGLIA COL VENTO CHE C'È",24,60);
  }
  // la riga dei bordi: dove si accendono, e cosa stanno guardando
  ctx.fillStyle=bordiOn?"#8c2570":CHART.dim;
  ctx.fillText(bordiOn
    ? (stretto ? "BORDI ACCESI · BORDI SPEGNE"
               : "BORDI ACCESI · V LI SPEGNE · IL PIANO SEGUE IL PUNTO DI ROTTA ATTIVO, O IL CURSORE")
    : (stretto ? "BORDI: COME ARRIVARCI COL VENTO CHE C'È"
               : "V ACCENDE I BORDI: COME ARRIVARE AL PUNTO COL VENTO CHE C'È, E IN QUANTO"),24,74);
  disegnaPrevisione(stretto);
  ctx.textBaseline="alphabetic";
}

/* ── la previsione ──
   Dodici ore di vento, una freccia per ora, in fondo alla carta. Non è una
   stima e non è un modello ridotto: è **la stessa formula** valutata più
   avanti nel tempo, quindi quello che mostra è esattamente quello che
   succederà. È il regalo nascosto dell'aver preteso che il meteo fosse una
   funzione pura del cronometro invece di qualcosa che si integra: la
   previsione non è costata una riga di motore.
   Si disegna solo col meteo vivo acceso, perché a vento fermo prevedere
   una costante non serve a nessuno. E si disegna qui, sulla carta, che è
   dove si decide se partire adesso o aspettare: col vento a mezzogiorno la
   traversata sotto la costa è una cosa, con quello delle sette un'altra. */
function disegnaPrevisione(stretto){
  if(!meteoDin) return;
  const n=stretto?8:12, passo=48, alt=74;
  const larg=n*passo;
  const x0=VW-24-larg, y0=VH-24-alt;
  if(x0<24) return;                         // su uno schermo così non ci sta: meglio niente
  ctx.fillStyle="rgba(255,255,255,.82)";ctx.fillRect(x0-10,y0-16,larg+20,alt+24);
  ctx.strokeStyle=CHART.dim;ctx.lineWidth=1;ctx.strokeRect(x0-9.5,y0-15.5,larg+19,alt+23);
  ctx.fillStyle=CHART.dim;ctx.font="9px ui-monospace,monospace";
  ctx.textAlign="left";ctx.textBaseline="alphabetic";
  ctx.fillText("PREVISIONE — LE PROSSIME "+n+" ORE",x0-4,y0-4);
  const freccia=(cx,cy,dir,L,col)=>{          // punta dove va, non da dove viene
    const p=dv(dir), q=dv(dir+2.5), s=dv(dir-2.5);
    ctx.strokeStyle=col;ctx.fillStyle=col;ctx.lineWidth=1.6;
    ctx.beginPath();ctx.moveTo(cx-p.x*L/2,cy-p.y*L/2);ctx.lineTo(cx+p.x*L/2,cy+p.y*L/2);ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx+p.x*L/2,cy+p.y*L/2);
    ctx.lineTo(cx+p.x*L/2+q.x*5,cy+p.y*L/2+q.y*5);
    ctx.lineTo(cx+p.x*L/2+s.x*5,cy+p.y*L/2+s.y*5);
    ctx.closePath();ctx.fill();
  };
  ctx.fillStyle=CHART.dim;ctx.font="8px ui-monospace,monospace";
  ctx.textAlign="right";
  ctx.fillText("VENTO",x0-14,y0+22);
  ctx.fillText("MAREA",x0-14,y0+56);
  ctx.textAlign="center";
  for(let i=0;i<n;i++){
    const t=game.t+i*ORA_GIOCO, cx=x0+i*passo+passo/2;
    // ── il vento
    const v=ventoAl(t);
    freccia(cx,y0+16,v.from+Math.PI,6+Math.min(v.spd,18)*0.62,
            v.spd>windBase*1.15?"#8c2570":CHART.ink);
    ctx.fillStyle=CHART.ink;ctx.font="9px ui-monospace,monospace";
    ctx.fillText((v.spd*1.94384).toFixed(0),cx,y0+34);
    // ── l'ora, in mezzo alle due righe
    ctx.fillStyle=CHART.dim;ctx.font="8px ui-monospace,monospace";
    ctx.fillText(String(Math.floor(oraHDi(t))).padStart(2,"0"),cx,y0+44);
    /* ── la marea, letta dove sta la barca: è la sua corrente che conta,
       e il verso che si inverte a metà ciclo è la cosa che si viene a
       cercare qui — «parto adesso o aspetto che giri». */
    const cu=correnteAlT(boat.x,boat.y,t), m=Math.hypot(cu.x,cu.y);
    if(m>0.03){
      freccia(cx,y0+58,angOf(cu.x,cu.y),8+Math.min(m,1.0)*22,"#1c6e8c");
      ctx.fillStyle="#1c6e8c";ctx.font="9px ui-monospace,monospace";
      ctx.fillText((m*1.94384).toFixed(1),cx,y0+74);
    }else{
      // la stanca: l'ora in cui non porta, e quella prima di girare
      ctx.strokeStyle="#1c6e8c";ctx.lineWidth=1.4;
      ctx.beginPath();ctx.moveTo(cx-7,y0+58);ctx.lineTo(cx+7,y0+58);ctx.stroke();
      ctx.fillStyle="#1c6e8c";ctx.font="8px ui-monospace,monospace";
      ctx.fillText("STANCA",cx,y0+74);
    }
  }
  ctx.textAlign="left";
}

/* ══════════════════ giornale di bordo ══════════════════ */
/* Salvataggio a strati: usa l'archivio degli artefatti se c'è, altrimenti
   quello del browser, altrimenti tiene tutto in memoria per la sessione. */
const memStore={};
let storeKind="memoria";
const store={
  async get(k){
    try{ if(window.storage&&window.storage.get){const r=await window.storage.get(k);
      storeKind="archivio";if(r&&r.value)return JSON.parse(r.value);return null;} }catch(e){storeKind="archivio";return null;}
    try{ const v=localStorage.getItem(k); storeKind="browser"; return v?JSON.parse(v):null; }catch(e){}
    return memStore[k]!==undefined?memStore[k]:null;
  },
  async set(k,v){
    memStore[k]=v;
    const t=JSON.stringify(v);
    try{ if(window.storage&&window.storage.set){await window.storage.set(k,t);return;} }catch(e){}
    try{ localStorage.setItem(k,t); }catch(e){}
  }
};

const SCALE_GEO=6;                                   // la carta è ridotta 1:6
const nm=m=>m*SCALE_GEO/1852;                        // miglia nautiche vere
const avgKn=(m,t)=>m/t*1.94384;                      // velocità media effettiva della barca
const realT=t=>{                                     // tempo che ci vorrebbe alla scala vera
  const h=Math.floor(t*SCALE_GEO/3600), mi=Math.round(t*SCALE_GEO%3600/60);
  return h?h+" h "+String(mi).padStart(2,"0"):mi+" min";
};

/* ── l'orologio di bordo ──
   Che ora è, a bordo. Non è una scala del tempo nuova: è la stessa di
   `realT` e di `nm`, cioè quella che il gioco ha già. Le miglia mostrate
   sono vere e le distanze sono ridotte 1:6, quindi un secondo di
   cronometro è **`SCALE_GEO` secondi di orologio**, ed è l'unica scelta
   che non fa litigare il giornale di bordo col sole: se un passaggio dice
   «5 h», il cielo deve aver fatto cinque ore.
   Ne viene un giorno da 14 400 secondi di cronometro — quattro ore a
   ritmo 1×, due a 2×, un quarto d'ora a 16×. Una traversata copre quindi
   qualche ora della giornata, che è esattamente quello che si vuole:
   partire col fresco del mattino e arrivare che il sole cala.
   È una funzione pura di `game.t` e dell'ora di partenza — niente da
   integrare, niente che possa scivolare, e a parità di seme la stessa
   giornata. */
const GIORNO=86400/SCALE_GEO;         // secondi di cronometro in un giorno di bordo
let oraPartenza=8*3600;               // si salpa alle 08:00 (secondi veri da mezzanotte)
const oraDiBordo=()=>((oraPartenza+game.t*SCALE_GEO)%86400+86400)%86400;
const oraH=()=>oraDiBordo()/3600;     // 0…24, comoda per le formule del meteo
const oraHDi=t=>((oraPartenza+t*SCALE_GEO)%86400+86400)%86400/3600;   // a un istante qualunque
const ORA_GIOCO=3600/SCALE_GEO;       // secondi di cronometro in un'ora di bordo
const giornoDiBordo=()=>Math.floor((oraPartenza+game.t*SCALE_GEO)/86400);
const oraHM=()=>{                     // "14:32"
  const s=oraDiBordo();
  return String(Math.floor(s/3600)).padStart(2,"0")+":"+String(Math.floor(s%3600/60)).padStart(2,"0");
};
/* Le quattro fasi del cielo, con i loro confini. Le ore del crepuscolo
   sono quelle del Mediterraneo a mezza stagione, non un'astronomia vera:
   servono a dare un nome a quello che si vede, e a dire a chi guarda lo
   strumento se conviene partire adesso o aspettare la luce. */
function faseDelCielo(h=oraH()){
  if(h<5||h>=21) return "notte";
  if(h<7)  return "alba";
  if(h<19) return "giorno";
  return "tramonto";
}
let LOG={passages:[],polar:{},best:{}};
let voy=null, challenge=null;

async function loadLog(){
  const d=await store.get("vela:log");
  if(d&&d.passages){LOG=d; if(!LOG.polar)LOG.polar={}; if(!LOG.best)LOG.best={};}
  logRender();
}
function saveLog(){ store.set("vela:log",LOG); }

function nearestPort(x,y){
  let b=null,bd=1e18;
  for(const o of (world.ports||[])){const d=Math.hypot(o.x-x,o.y-y); if(d<bd){bd=d;b=o;}}
  return b?b.n:"Mare aperto";
}
function decimate(tr,n){
  if(tr.length<=n) return tr;
  const out=[]; for(let i=0;i<n;i++) out.push(tr[Math.floor(i*(tr.length-1)/(n-1))]);
  return out;
}
function startVoyage(from){
  voy={from,t:0,dist:0,track:[],moving:false,ghost:null,delta:null};
  let key=null;
  if(challenge&&challenge.startsWith(from+" → ")) key=challenge;
  else{
    let bw=-1;
    for(const k in LOG.best) if(k.startsWith(from+" → ")&&LOG.best[k].when>bw){bw=LOG.best[k].when;key=k;}
  }
  // il fantasma serve solo se ha una traccia da seguire: un record arrivato
  // da un codice di salvataggio leggero ha il tempo ma non la linea
  if(key&&LOG.best[key]&&LOG.best[key].track) voy.ghost={key,to:key.split(" → ")[1],...LOG.best[key]};
}
function voyUpdate(dt){
  incaricoAvanza(dt);            // la scadenza del noleggiatore corre anche da fermi
  if(!voy||!world.ports||!world.ports.length) return;
  const sp=Math.hypot(boat.vx,boat.vy);
  if(!voy.moving){ if(sp>0.7) voy.moving=true; else return; }
  voy.t+=dt; voy.dist+=sp*dt;
  const L=voy.track[voy.track.length-1];
  if(!L||Math.hypot(boat.x-L[0],boat.y-L[1])>30)
    voy.track.push([Math.round(boat.x),Math.round(boat.y),Math.round(voy.t*10)/10]);

  // polare personale: miglior rapporto velocità barca / velocità vento per settore
  const w=windAt(boat.x,boat.y);
  if(w.spd>2&&sp>0.3){
    const b="b"+Math.min(11,Math.floor(Math.abs(norm(w.from-boat.h))*R2D/15));
    const r=Math.round(sp/w.spd*1000)/1000;
    if(!LOG.polar[b]||r>LOG.polar[b]) LOG.polar[b]=r;
  }
  // confronto col fantasma: quanto tempo aveva impiegato lui per essere qui
  if(voy.ghost){
    let bd=1e18,bt=0;
    for(const q of voy.ghost.track){
      const d=(q[0]-boat.x)**2+(q[1]-boat.y)**2;
      if(d<bd){bd=d;bt=q[2];}
    }
    voy.delta=(bd<400*400)?voy.t-bt:null;
  }
  for(const o of world.ports){
    if(o.n===voy.from) continue;
    if(Math.hypot(boat.x-o.x,boat.y-o.y)<220){ arrive(o.n); return; }
  }
}
function arrive(to){
  const key=voy.from+" → "+to;
  const p={from:voy.from,to,t:voy.t,dist:voy.dist,when:Date.now()};
  const b=LOG.best[key];
  if(voy.t>30&&voy.dist>450){
    if(!b||voy.t<b.t){LOG.best[key]={t:voy.t,dist:voy.dist,when:p.when,track:decimate(voy.track,160)};p.rec=1;}
    LOG.passages.unshift(p);
    if(LOG.passages.length>80) LOG.passages.length=80;
    saveLog();
    say("Arrivato a "+to+" — "+fmtT(voy.t).split(".")[0]+" · "+nm(voy.dist).toFixed(1)+
        " nm · "+avgKn(voy.dist,voy.t).toFixed(1)+" kn di media"+(p.rec?"   ★ RECORD":""));
    logRender();
  }
  // la consegna non passa dal filtro della traversata registrata: un carico
  // sbarcato è un carico sbarcato, anche su una tratta corta
  if(CARRIERA.attiva){
    CARRIERA.miglia+=nm(voy.dist);
    const c=consegnaIncarico(to);
    if(c){
      say("Consegna a "+to+": "+eur(c.paga)+
          (c.ritardo?"   in ritardo di "+fmtMin(c.ritardo):"")+
          (c.perso?"   merce persa "+Math.round(c.perso*100)+"%":"")+
          "   ·   cassa "+eur(CARRIERA.soldi));
    }
    salvaCarriera();
    carRender();
  }
  challenge=null;
  startVoyage(to);
}

/* ─ interfaccia del giornale ─ */
const logEl=document.getElementById("logbook");
logEl.addEventListener("pointerdown",e=>{if(e.target===logEl)toggleLog();});
function toggleLog(){
  logEl.classList.toggle("on");
  if(logEl.classList.contains("on")) logRender();
}
function logRender(){
  if(!logEl||!logEl.classList.contains("on")) return;
  const tot=LOG.passages.reduce((a,p)=>a+p.dist,0), tt=LOG.passages.reduce((a,p)=>a+p.t,0);
  document.getElementById("logsum").innerHTML=
    "<b>"+LOG.passages.length+"</b> traversate · <b>"+nm(tot).toFixed(1)+"</b> miglia · <b>"+
    fmtT(tt).split(".")[0]+"</b> al timone, pari a "+realT(tt)+" di navigazione vera"+
    "<span style='color:var(--chart-dim)'>   (salvataggio: "+storeKind+")</span>";
  const keys=Object.keys(LOG.best).sort();
  document.getElementById("logbest").innerHTML = keys.length? 
    "<table>"+keys.map(k=>{
      const b=LOG.best[k];
      return "<tr><td>"+k+"</td><td class='n'>"+fmtT(b.t).split(".")[0]+"</td><td class='n'>"+
        nm(b.dist).toFixed(1)+" nm</td><td class='n'>"+avgKn(b.dist,b.t).toFixed(1)+" kn</td>"+
        "<td><button data-r=\""+k+"\">Sfida</button></td></tr>";
    }).join("")+"</table>"
    : "<div class='empty'>Nessuna traversata registrata. Esci da un porto e arriva in un altro: viene salvata da sola.</div>";
  document.getElementById("logbest").querySelectorAll("button").forEach(b=>{
    b.onclick=e=>{
      const k=e.currentTarget.dataset.r;
      challenge=k;
      const from=k.split(" → ")[0];
      const i=(world.ports||[]).findIndex(o=>o.n===from);
      if(i>=0){portEl.value=i;startFrom(i);}
      toggleLog();
      say("Sfida: "+k+" — record "+fmtT(LOG.best[k].t).split(".")[0]);
    };
  });
  document.getElementById("loglast").innerHTML = LOG.passages.length?
    "<table>"+LOG.passages.slice(0,12).map(p=>
      "<tr><td>"+p.from+" → "+p.to+"</td><td class='n'>"+fmtT(p.t).split(".")[0]+
      "</td><td class='n'>"+nm(p.dist).toFixed(1)+" nm</td><td class='n'>"+
      avgKn(p.dist,p.t).toFixed(1)+" kn</td><td class='r'>"+(p.rec?"★":"")+"</td></tr>").join("")+"</table>":"";
  drawPolarChart();
}
function drawPolarChart(){
  const cv2=document.getElementById("polarcv"); if(!cv2)return;
  const g=cv2.getContext("2d"), W2=cv2.width=300, H2=cv2.height=300;
  const cx=W2/2, cy=H2/2+8, R=118;
  g.clearRect(0,0,W2,H2);
  const vmax=Math.max(7,polarSpeed(100,windBase)*1.94384*1.15);
  const rad=v=>v/vmax*R;
  g.strokeStyle="rgba(243,234,212,.14)";g.lineWidth=1;
  for(let k=2;k<=Math.floor(vmax);k+=2){
    g.beginPath();g.arc(cx,cy,rad(k),0,TAU);g.stroke();
    g.fillStyle="rgba(243,234,212,.30)";g.font="9px ui-monospace,monospace";g.textAlign="left";
    g.fillText(k+" kn",cx+3,cy-rad(k)-2);
  }
  for(let a=0;a<360;a+=30){
    const d=dv(a*D2R);
    g.strokeStyle="rgba(243,234,212,.10)";
    g.beginPath();g.moveTo(cx,cy);g.lineTo(cx+d.x*R,cy+d.y*R);g.stroke();
  }
  g.fillStyle="rgba(243,234,212,.45)";g.font="9px ui-monospace,monospace";g.textAlign="center";
  g.fillText("VENTO",cx,cy-R-10);
  // curva teorica
  g.strokeStyle="rgba(127,196,122,.85)";g.lineWidth=1.8;g.beginPath();
  for(let a=0;a<=180;a+=4){
    const v=polarSpeed(a,windBase)*1.94384, d=dv(a*D2R);
    const x=cx+d.x*rad(v), y=cy+d.y*rad(v);
    a?g.lineTo(x,y):g.moveTo(x,y);
  }
  g.stroke();
  g.save();g.scale(-1,1);g.translate(-2*cx,0);
  g.strokeStyle="rgba(127,196,122,.35)";g.beginPath();
  for(let a=0;a<=180;a+=4){
    const v=polarSpeed(a,windBase)*1.94384, d=dv(a*D2R);
    const x=cx+d.x*rad(v), y=cy+d.y*rad(v);
    a?g.lineTo(x,y):g.moveTo(x,y);
  }
  g.stroke();g.restore();
  // punti personali
  let any=false;
  for(let b=0;b<12;b++){
    const r=LOG.polar["b"+b]; if(!r)continue; any=true;
    const a=(b*15+7.5), v=r*windBase*1.94384, d=dv(a*D2R);
    g.fillStyle=C("--accent");
    g.beginPath();g.arc(cx+d.x*rad(v),cy+d.y*rad(v),3.2,0,TAU);g.fill();
  }
  g.fillStyle="rgba(243,234,212,.5)";g.font="9px ui-monospace,monospace";g.textAlign="left";
  g.fillText("— teorico a "+(windBase*1.94384).toFixed(0)+" kn di vento",10,H2-16);
  g.fillStyle=C("--accent");
  g.fillText(any?"• tuo massimo per settore":"• nessun dato tuo ancora",10,H2-4);
}

/* ══════════════════ carriera ══════════════════ */
/* Il giornale di bordo registra già ogni traversata fra due porti veri: la
   carriera le dà uno scopo. Un carico, una scadenza, una paga — e il mare
   resta esattamente quello di prima, perché ogni euro passa comunque dal
   saper arrivare prima con quel vento lì.
   Quello che aggiunge davvero è una ragione per scegliere UNA barca: la
   stiva del gozzo non regge i carichi che pagano, e la dodici da regata
   vola ma non porta niente. Il prezzo e la stiva stanno in barche.json,
   accanto a ogni scafo, perché sono roba della barca e non del gioco.

   Tutto lo stato sta in `CARRIERA` ed è fatto di soli numeri e stringhe:
   è la stessa roba che finisce nel codice di salvataggio portatile qui
   sotto, e nient'altro deve entrarci. */
const CARRIERA_BARCA="gozzo";       // si comincia dal gozzo: costa poco e insegna il vento
const CARRIERA_SOLDI=1500;          // cassa iniziale: non basta per niente, ed è il punto
const NOLO_FISSO=110, NOLO_TON=55;  // paga in euro per miglio: parte fissa + parte a tonnellata
/* I nodi con cui il noleggiatore stima le scadenze non sono la velocità
   della barca: sono la velocità FATTA BUONA verso il porto d'arrivo, in
   linea d'aria. Il gozzo tocca i 4,8 kt al traverso, ma di bolina la sua
   VMG migliore è 2,1 kt teorici — e in mare ci sono i bordi, le terre da
   girare e l'ombra di vento sottovento alle isole. Stimare a 4,2 kt voleva
   dire chiedere a chi comincia una media che neanche col vento in poppa
   perfetto avrebbe tenuto: da qui le consegne impossibili. 2,8 kt è la
   media buona di una traversata mista, e i coefficienti di fretta aprono
   da lì: `comoda` la fa anche chi bolina tutto il tempo, `urgente` chiede
   2,2 kt fatti buoni, cioè una tratta portante o una barca vera. */
const VRIF=2.8;                     // nodi FATTI BUONI di riferimento per le scadenze
const RINUNCIA=0.2;                 // penale per un carico riconsegnato: un quinto della paga
const MERCI=["olio","vino nuovo","sale","legname","reti da pesca","ricambi per il faro",
             "posta e giornali","damigiane vuote","sacchi di farina","cassette di pesce",
             "mattoni","ghiaccio","calce","corde e paranchi","agnelli vivi","miele"];
const FRETTA=[{n:"comoda",kt:2.00,kp:0.85},{n:"normale",kt:1.50,kp:1},{n:"urgente",kt:1.25,kp:1.5}];

function carrieraVuota(){
  return {attiva:false,soldi:CARRIERA_SOLDI,barche:[CARRIERA_BARCA],incarico:null,
          consegne:0,guadagno:0,miglia:0,seme:1,storia:[],
          offerte:null,offertePorto:null,offerteSeme:0};
}
let CARRIERA=carrieraVuota();

const eur=n=>Math.round(n).toLocaleString("it-IT")+" €";
const prezzoBarca=id=>(FLOTTA.barche[id]&&FLOTTA.barche[id].prezzo)||0;
const stivaBarca=id=>(FLOTTA.barche[id]&&FLOTTA.barche[id].stiva)||0;
const barcaTua=id=>CARRIERA.barche.indexOf(id)>=0;
function portoDi(n){ return (world.ports||[]).find(o=>o.n===n)||null; }

/* Le offerte di un porto sono una FUNZIONE del porto e del seme, non un
   tiro di dadi: chiudendo e riaprendo il pannello si ritrovano le stesse
   tre, e un collaudo può verificarle senza rincorrere Math.random. Il seme
   avanza quando accetti, quando consegni o quando chiedi altre offerte. */
function offerteDi(porto,seme){
  const p0=portoDi(porto); if(!p0) return [];
  const cand=(world.ports||[])
    .filter(o=>o.n!==porto&&o.n!=="Mare aperto")
    .map(o=>({o,d:Math.hypot(o.x-p0.x,o.y-p0.y)}))
    .filter(c=>c.d>900)                       // sotto le tre miglia non è una traversata, è una manovra
    .sort((a,b)=>a.d-b.d);
  if(!cand.length) return [];
  const rng=mulberry32(hashStr(porto+"#"+seme));
  const stive=FLOTTA.ordine.map(stivaBarca);
  const stivaMax=Math.max(...stive), stivaMin=Math.min(...stive);
  const out=[];
  // una vicina, una di mezzo, una lontana: il porto non offre tre volte lo
  // stesso viaggio, e la scelta è fra comodo e ben pagato
  for(let f=0;f<3;f++){
    const a=Math.floor(cand.length*f/3), b=Math.max(a+1,Math.floor(cand.length*(f+1)/3));
    const c=cand[Math.min(cand.length-1,a+Math.floor(rng()*(b-a)))];
    if(!c||out.some(v=>v.a===c.o.n)) continue;
    const nmi=nm(c.d);
    const fr=FRETTA[Math.floor(rng()*FRETTA.length)];
    // La prima offerta sta SEMPRE nella stiva più piccola della flotta: con
    // tre partite di sette tonnellate un porto direbbe a chi comincia
    // "torna quando avrai una barca", che è il modo migliore di non farlo
    // tornare. Le altre due crescono, fino alla stiva più capace: sono
    // quelle che pagano, e sono il motivo per comprarsi una barca vera.
    const tetto=[stivaMin,stivaMin+(stivaMax-stivaMin)*0.45,stivaMax][f];
    const ton=Math.round((0.3+rng()*Math.max(0.1,tetto-0.3))*10)/10;
    out.push({da:porto,a:c.o.n,merce:MERCI[Math.floor(rng()*MERCI.length)],ton,
              fretta:fr.n,
              paga:Math.round(nmi*(NOLO_FISSO+NOLO_TON*ton)*fr.kp),
              limite:Math.round(c.d/(VRIF/1.94384)*fr.kt),
              nmi:Math.round(nmi*10)/10});
  }
  return out;
}
function offerteCorrenti(){
  const porto=voy?voy.from:null;
  if(!porto) return [];
  if(CARRIERA.offertePorto!==porto||CARRIERA.offerteSeme!==CARRIERA.seme||!CARRIERA.offerte){
    CARRIERA.offerte=offerteDi(porto,CARRIERA.seme);
    CARRIERA.offertePorto=porto;CARRIERA.offerteSeme=CARRIERA.seme;
  }
  return CARRIERA.offerte;
}
/* Accetta: restituisce null se il carico è a bordo, altrimenti il motivo in
   chiaro, che è anche quello che va detto al marinaio. */
function accettaOfferta(i){
  if(!CARRIERA.attiva) return "La carriera non è cominciata";
  if(CARRIERA.incarico) return "Hai già un carico a bordo";
  const of=offerteCorrenti()[i];
  if(!of) return "Offerta non più valida";
  if(of.ton>stivaBarca(barcaId))
    return barcaCorrente().nome+": stiva da "+stivaBarca(barcaId).toString().replace(".",",")+
           " t, il carico è "+of.ton.toString().replace(".",",")+" t";
  CARRIERA.incarico={...of,t:0,incagli:0,tocca:false};
  CARRIERA.seme++;salvaCarriera();
  return null;
}
function rinunciaIncarico(){
  const inc=CARRIERA.incarico; if(!inc) return;
  const penale=Math.min(CARRIERA.soldi,Math.round(inc.paga*RINUNCIA));
  CARRIERA.soldi-=penale;CARRIERA.incarico=null;CARRIERA.seme++;
  salvaCarriera();
  say("Carico riconsegnato — penale "+eur(penale));
}
/* Il cronometro dell'incarico corre anche da fermi: è la scadenza del
   noleggiatore, non il tempo al timone. Gli incagli invece si contano una
   volta per volta, sul fronte di salita, se no un secondo sugli scogli ne
   varrebbe cinquanta. */
function incaricoAvanza(dt){
  const inc=CARRIERA.incarico; if(!CARRIERA.attiva||!inc) return;
  inc.t+=dt;
  if(boat.grounded>0){ if(!inc.tocca){inc.tocca=true;inc.incagli++;} }
  else inc.tocca=false;
}
function consegnaIncarico(to){
  const inc=CARRIERA.incarico;
  if(!CARRIERA.attiva||!inc||inc.a!==to) return null;
  const ritardo=Math.max(0,inc.t-inc.limite);
  // in ritardo si paga a scalare, ma mai meno di un terzo: il carico è
  // arrivato lo stesso, ed è la differenza fra una multa e una beffa
  const kRit=ritardo?clamp(1-ritardo/inc.limite*0.8,0.33,1):1;
  const perso=Math.min(0.6,0.18*inc.incagli);          // toccando il fondo si bagna la merce
  const paga=Math.round(inc.paga*kRit*(1-perso));
  CARRIERA.soldi+=paga;CARRIERA.consegne++;CARRIERA.guadagno+=paga;
  CARRIERA.storia.unshift({da:inc.da,a:to,merce:inc.merce,ton:inc.ton,paga,pattuita:inc.paga,
                           t:Math.round(inc.t),limite:inc.limite,perso,quando:Date.now()});
  if(CARRIERA.storia.length>40) CARRIERA.storia.length=40;
  CARRIERA.incarico=null;CARRIERA.seme++;
  salvaCarriera();
  return {paga,ritardo,perso};
}
function compraBarca(id){
  if(!CARRIERA.attiva) return "La carriera non è cominciata";
  if(!FLOTTA.barche[id]) return "Barca sconosciuta";
  if(barcaTua(id)) return "È già tua";
  const p=prezzoBarca(id);
  if(CARRIERA.soldi<p) return "Mancano "+eur(p-CARRIERA.soldi);
  CARRIERA.soldi-=p;CARRIERA.barche.push(id);
  salvaCarriera();
  return null;
}
function carrieraInizia(){
  CARRIERA=carrieraVuota();CARRIERA.attiva=true;   // una carriera nuova parte pulita
  setBarca(CARRIERA_BARCA);if(boatEl)boatEl.value=CARRIERA_BARCA;
  fillBarche();resetBoat();salvaCarriera();carRender();
  say("Carriera aperta a "+(voy?voy.from:"—")+" — "+eur(CARRIERA.soldi)+" in cassa e un gozzo");
}
function carrieraChiudi(){
  CARRIERA=carrieraVuota();
  fillBarche();salvaCarriera();carRender();
  say("Carriera abbandonata — si torna a navigare e basta");
}
/* Cambiando carta i porti dell'incarico possono non esistere più: il carico
   non si perde per colpa tua, quindi decade senza penale. */
function carrieraVerificaCarta(){
  const inc=CARRIERA.incarico;
  if(!CARRIERA.attiva||!inc) return;
  if(!portoDi(inc.a)||!portoDi(inc.da)){
    CARRIERA.incarico=null;CARRIERA.seme++;salvaCarriera();
    say("Altra carta, altri porti: l'incarico per "+inc.a+" decade");
  }
}
function salvaCarriera(){
  // le offerte no: si ricalcolano da porto e seme, e nel salvataggio
  // sarebbero solo peso morto che invecchia
  const {offerte,offertePorto,offerteSeme,...c}=CARRIERA;
  store.set("vela:carriera",c);
}
/* Ripulisce uno stato che arriva da fuori — archivio o codice di
   salvataggio — e non merita fiducia: chiavi mancanti, barche che non
   esistono più, numeri che non sono numeri. */
function carrieraSana(c){
  const b=carrieraVuota();
  if(!c||typeof c!=="object") return b;
  const num=(v,d)=>Number.isFinite(Number(v))?Number(v):d;
  const out=carrieraVuota();
  out.attiva=!!c.attiva;
  out.soldi=Math.max(0,Math.round(num(c.soldi,b.soldi)));
  out.consegne=Math.max(0,Math.round(num(c.consegne,0)));
  out.guadagno=Math.max(0,Math.round(num(c.guadagno,0)));
  out.miglia=Math.max(0,num(c.miglia,0));
  out.seme=Math.max(1,Math.round(num(c.seme,1)));
  out.barche=(Array.isArray(c.barche)?c.barche:[]).filter(id=>!!FLOTTA.barche[id]);
  if(!out.barche.length) out.barche=[CARRIERA_BARCA];
  out.storia=(Array.isArray(c.storia)?c.storia:[]).slice(0,40)
    .filter(p=>p&&typeof p.a==="string").map(p=>({da:String(p.da||"—"),a:String(p.a),
      merce:String(p.merce||"—"),ton:num(p.ton,0),paga:Math.round(num(p.paga,0)),
      pattuita:Math.round(num(p.pattuita,num(p.paga,0))),t:Math.round(num(p.t,0)),
      limite:Math.round(num(p.limite,0)),perso:num(p.perso,0),quando:num(p.quando,0)}));
  const i=c.incarico;
  if(i&&typeof i.a==="string"&&Number.isFinite(Number(i.paga)))
    out.incarico={da:String(i.da||"—"),a:i.a,merce:String(i.merce||"—"),ton:num(i.ton,0.5),
      fretta:String(i.fretta||"normale"),paga:Math.round(num(i.paga,0)),
      limite:Math.max(1,Math.round(num(i.limite,600))),nmi:num(i.nmi,0),
      t:Math.max(0,num(i.t,0)),incagli:Math.max(0,Math.round(num(i.incagli,0))),tocca:false};
  return out;
}
async function caricaCarriera(){
  const d=await store.get("vela:carriera");
  if(d) CARRIERA=carrieraSana(d);
  if(CARRIERA.attiva&&!barcaTua(barcaId)){setBarca(CARRIERA.barche[0]);if(boatEl)boatEl.value=barcaId;}
  fillBarche();carRender();
}

/* ══════════════════ salvataggio portatile ══════════════════ */
/* L'archivio del browser non attraversa i dispositivi: quello del telefono
   e quello del computer sono due mondi separati, e senza un server non c'è
   nessun modo di farli parlare da soli. Quindi il salvataggio si porta a
   mano, come una carta d'imbarco: un codice di testo da copiare e incollare
   dove vuoi, o lo stesso codice dentro un file .vela da passarsi via mail,
   chiavetta o messaggio. Nessun account, niente rete, funziona ovunque giri
   il gioco.

   Il codice è `VELA1.<base64url del JSON>.<firma>`: la firma è l'hash che
   il gioco già usa per i semi, e serve solo a dire "questo testo è arrivato
   storto", non a impedire di modificarlo. Chi vuole barare con i propri
   record è liberissimo. */
const SALVA_V=1;
const b64enc=s=>{
  const by=new TextEncoder().encode(s);
  let bin="";for(let i=0;i<by.length;i++)bin+=String.fromCharCode(by[i]);
  return btoa(bin).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
};
const b64dec=s=>{
  const bin=atob(s.replace(/-/g,"+").replace(/_/g,"/"));
  const by=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++)by[i]=bin.charCodeAt(i);
  return new TextDecoder().decode(by);
};
/* `leggero` butta via le tracce dei fantasmi, che da sole sono il grosso del
   giornale: nel codice da incollare a mano contano più i record che la
   linea sulla carta, e un codice di quarantamila caratteri non lo incolla
   nessuno. Nel file, che nessuno legge a occhio, ci sta tutto. */
function statoSalvabile(leggero){
  const log=leggero
    ? {passages:LOG.passages,polar:LOG.polar,
       best:Object.fromEntries(Object.entries(LOG.best).map(([k,b])=>{const{track,...r}=b;return [k,r];}))}
    : LOG;
  const {offerte,offertePorto,offerteSeme,...car}=CARRIERA;
  return {v:SALVA_V,gioco:"vela",quando:Date.now(),barca:barcaId,log,carriera:car};
}
function codificaStato(leggero){
  const j=JSON.stringify(statoSalvabile(leggero));
  return "VELA1."+b64enc(j)+"."+hashStr(j).toString(36);
}
function decodificaStato(codice){
  const c=String(codice||"").trim().replace(/\s+/g,"");
  const p=c.split(".");
  if(p.length!==3||p[0]!=="VELA1") throw new Error("Non sembra un codice Vela");
  let j;
  try{ j=b64dec(p[1]); }catch(e){ throw new Error("Codice illeggibile: forse è stato tagliato"); }
  if(hashStr(j).toString(36)!==p[2]) throw new Error("Codice danneggiato: la firma non torna");
  let st;
  try{ st=JSON.parse(j); }catch(e){ throw new Error("Codice illeggibile: forse è stato tagliato"); }
  if(!st||st.gioco!=="vela") throw new Error("Non è un salvataggio di Vela");
  if(Number(st.v)>SALVA_V) throw new Error("Salvataggio scritto da una versione più nuova del gioco");
  return st;
}
/* Applica uno stato letto da fuori. Sostituisce, non fonde: un salvataggio
   è una fotografia di una carriera, e mescolarla con quella che c'era qui
   darebbe una terza carriera che non è vissuta da nessuna parte. */
function applicaStato(st){
  const l=st.log;
  if(l&&Array.isArray(l.passages))
    LOG={passages:l.passages,polar:l.polar||{},best:l.best||{}};
  CARRIERA=carrieraSana(st.carriera);
  if(st.barca&&FLOTTA.barche[st.barca]&&(!CARRIERA.attiva||barcaTua(st.barca))){
    setBarca(st.barca);if(boatEl)boatEl.value=st.barca;
  }else if(CARRIERA.attiva&&!barcaTua(barcaId)){
    setBarca(CARRIERA.barche[0]);if(boatEl)boatEl.value=barcaId;
  }
  saveLog();salvaCarriera();
  fillBarche();logRender();carRender();
}

/* ══════════════════ ripresa della sessione ══════════════════ */
/* Il giornale e la carriera sopravvivevano già al ricaricamento della
   pagina; la barca no. Un F5 in mezzo al canale — o il telefono che scarta
   la scheda mentre rispondi a un messaggio — riportava al porto, sullo
   scafo di partenza, con la traversata in corso buttata via e il carico
   che intanto continuava a fare tardi. Qui si tiene da parte il resto:
   quale carta, quale barca, dove stava e com'era regolata, a che punto era
   la traversata, la rotta tracciata a mano.

   È una fotografia della sessione, non un salvataggio: sta accanto agli
   altri due nell'archivio del browser e nel codice portatile non entra —
   una posizione in mare non ha senso su un altro dispositivo, dove magari
   la carta è un'altra. Come tutto quello che si rilegge da fuori passa da
   un filtro in entrata: chiavi mancanti, barche che non esistono più,
   coordinate fuori dalla carta.                                        */
const SESSIONE_V=1;
const SESS_OGNI=3;              // secondi di orologio vero fra un salvataggio e l'altro
let sessPronta=false;           // finché non si è letto l'archivio non ci si scrive sopra
let sessT=0;

function sessioneCorrente(){
  const se=document.getElementById("seed");
  return {
    v:SESSIONE_V, quando:Date.now(),
    carta:{modo:mapMode, seme:se?se.value:""},
    barca:barcaId, ritmo:timeScale, dest:destPorto, sfida:challenge,
    /* Il tempo e il vento. Il vento non era mai stato salvato: finché la
       direzione era una costante scritta nel file non si notava, ma è
       comunque la differenza fra ritrovare la bolina dov'era e ritrovarsela
       da rifare. `t` è il cronometro, da cui discende l'ora di bordo. */
    tempo:{t:game.t, ora0:oraPartenza},
    /* Le fasi del regime si salvano invece di ridedurle dal seme. Sono due
       numeri, e la deduzione era un filo teso fra due cose che possono
       divergere: la carta è costruita con un seme, il campo di testo ne
       mostra un altro, e la giornata ripresa non era più quella. */
    vento:{dir:windDirBase, base:windBase, meteo:meteoDin, fasi:meteoFasi.slice()},
    scafo:{x:boat.x,y:boat.y,h:boat.h,vx:boat.vx,vy:boat.vy,
           trim:boat.trim,jib:boat.jib,barra:boat.rudderTrim,
           reef:boat.reef,spi:boat.spi,fiocco:boat.jibFurled},
    regata:{avviata:game.started,clock:game.clock,boa:game.next,fatta:game.done},
    rotta:{i:piano.i,pts:piano.pts.map(p=>({x:p.x,y:p.y}))},
    // la traccia si assottiglia come quella dei fantasmi: serve al
    // confronto col record, non a ridisegnare ogni metro percorso
    traversata: voy?{da:voy.from,t:voy.t,dist:voy.dist,track:decimate(voy.track,160)}:null
  };
}
function salvaSessione(){ if(sessPronta) store.set("vela:sessione",sessioneCorrente()); }

/* Rimette la sessione dov'era. Torna `true` se ha ripreso qualcosa, così
   chi chiama sa se c'è da annunciarlo. Ordine obbligato: prima la carta,
   perché rifarla rimette la barca al via e cancella la rotta; poi la
   barca, che al cambio di scafo riporta a posto vele e terzaroli; solo
   alla fine la posizione. */
function riprendiSessione(s){
  if(!s||typeof s!=="object"||Number(s.v)!==SESSIONE_V) return false;
  const num=(v,d)=>Number.isFinite(Number(v))?Number(v):d;
  const c=s.scafo||{};
  const x=num(c.x,NaN), y=num(c.y,NaN);
  if(!Number.isFinite(x)||!Number.isFinite(y)) return false;

  const modo=(s.carta&&s.carta.modo==="rnd")?"rnd":"ionio";
  const seme=String((s.carta&&s.carta.seme)||"").trim();
  const se=document.getElementById("seed"); if(se&&seme)se.value=seme;
  if(modo!==mapMode||modo==="rnd"){
    mapMode=modo;
    const ms=document.getElementById("mapsel"); if(ms)ms.value=modo;
    newWorld(seme||semeCorrente());
  }
  /* Il fuori-carta si misura sulla carta appena rifatta, non su quella che
     c'era prima: le due hanno lati diversi, e un punto buono nel Ionio
     cadrebbe fuori da un arcipelago casuale. Se la barca non ci sta si
     rinuncia — meglio il porto di partenza che un punto che non esiste —
     e a quel punto la carta ripresa è comunque quella giusta. */
  if(Math.hypot(x,y)>world.size*2) return false;

  if(s.barca&&FLOTTA.barche[s.barca]&&(!CARRIERA.attiva||barcaTua(s.barca))){
    setBarca(s.barca); if(boatEl)boatEl.value=barcaId;
  }
  if(RITMI.indexOf(num(s.ritmo,0))>=0) setRitmo(Number(s.ritmo),false);

  /* Tempo e vento, filtrati come tutto il resto: quel testo lo può aver
     scritto chiunque. Il cronometro non può essere negativo, l'ora di
     partenza si riporta dentro le ventiquattr'ore, il vento dentro la
     scala del cursore — un vento di trecento nodi non è una sessione, è
     un dispetto. Vanno rimessi **prima** della posizione, perché
     `newWorld` più sopra ha già ricostruito raffiche e tratteggi sul
     vento vecchio, e da qui in poi tutto quello che si calcola deve
     vedere quello giusto. */
  const tm=s.tempo||{}, ve=s.vento||{};
  game.t=Math.max(0,num(tm.t,game.t));
  oraPartenza=((num(tm.ora0,8*3600)%86400)+86400)%86400;
  windDirBase=norm(num(ve.dir,windDirBase));
  windBase=clamp(num(ve.base,windBase),2,16);
  meteoDin=!!ve.meteo;
  const mEl=document.getElementById("meteo"); if(mEl)mEl.checked=meteoDin;
  // le fasi del regime, se la fotografia le porta; altrimenti dal seme
  if(Array.isArray(ve.fasi)&&ve.fasi.length===2&&ve.fasi.every(v=>Number.isFinite(Number(v))))
    meteoFasi=ve.fasi.map(Number);
  else meteoSemina(seme||semeCorrente());
  const wEl=document.getElementById("wind"), wVal=document.getElementById("windv");
  if(wEl)wEl.value=String(windBase);
  if(wVal)wVal.textContent=windBase.toFixed(1)+" m/s";

  boat.x=x;boat.y=y;
  boat.vx=num(c.vx,0);boat.vy=num(c.vy,0);
  boat.h=norm(num(c.h,boat.h));
  boat.trim=clamp(num(c.trim,boat.trim),0,90*D2R);
  boat.spi=!!c.spi&&!!K.SAIL_SPI;
  boat.jibFurled=boat.spi?true:!!c.fiocco;
  boat.jib=clamp(num(c.jib,boat.jib),0,boat.spi?90*D2R:80*D2R);
  boat.rudderTrim=clamp(num(c.barra,0),-1,1);
  boat.reef=clamp(Math.round(num(c.reef,0)),0,K.REEF.length-1);
  boat.wake.length=0;

  const g=s.regata||{};
  game.started=!!g.avviata;
  game.clock=Math.max(0,num(g.clock,0));
  game.next=clamp(Math.round(num(g.boa,0)),0,world.marks.length);
  game.done=Number.isFinite(Number(g.fatta))?Number(g.fatta):null;

  // la sfida prima della traversata: è lei a dire quale fantasma inseguire
  challenge=(typeof s.sfida==="string"&&LOG.best[s.sfida])?s.sfida:null;
  const t=s.traversata;
  if(t&&typeof t.da==="string"){
    startVoyage(t.da);
    voy.t=Math.max(0,num(t.t,0));
    voy.dist=Math.max(0,num(t.dist,0));
    voy.track=(Array.isArray(t.track)?t.track:[])
      .filter(q=>Array.isArray(q)&&q.length>=3&&q.every(v=>Number.isFinite(Number(v))))
      .map(q=>[Number(q[0]),Number(q[1]),Number(q[2])]);
    voy.moving=voy.t>0;
  }else if(world.ports&&world.ports.length) startVoyage(nearestPort(boat.x,boat.y));

  const r=s.rotta||{};
  piano.pts.length=0;
  for(const p of (Array.isArray(r.pts)?r.pts:[]).slice(0,60))
    if(p&&Number.isFinite(Number(p.x))&&Number.isFinite(Number(p.y)))
      piano.pts.push({x:Number(p.x),y:Number(p.y)});
  piano.i=clamp(Math.round(num(r.i,0)),0,piano.pts.length);
  piano.da={x:boat.x,y:boat.y};

  destPorto=(typeof s.dest==="string"&&portoDi(s.dest))?s.dest:null;
  if(destEl)destEl.value=destPorto||"";

  // vista e vento vanno rifatti attorno al punto nuovo: la telecamera
  // altrimenti arriva scivolando da dove stava, e le raffiche restano
  // indietro in mezzo al mare che la barca ha già lasciato
  cam.x=boat.x;cam.y=boat.y;
  gusts=[];for(let i=0;i<14;i++)gusts.push(newGust(true));
  streaks=[];for(let i=0;i<160;i++)streaks.push(spawnStreak(true));
  registroInizia();                     // la partita ripresa ricomincia a registrare da qui
  return true;
}
async function caricaSessione(){
  let ripresa=false;
  try{ ripresa=riprendiSessione(await store.get("vela:sessione")); }catch(e){}
  sessPronta=true;
  if(ripresa){
    // chi riprende una navigazione non ha bisogno che gli si riapra la
    // guida davanti al mare: l'ha già letta quando ha cominciato
    if(helpEl)helpEl.classList.remove("on");
    say("Ripresa la navigazione"+(voy?" da "+voy.from:"")+" — "+barcaCorrente().nome);
  }
  return ripresa;
}

/* ══════════════════ interfaccia della carriera ══════════════════ */
const carEl=document.getElementById("carriera");
if(carEl) carEl.addEventListener("pointerdown",e=>{if(e.target===carEl)toggleCar();});
function toggleCar(){
  if(!carEl) return;
  carEl.classList.toggle("on");
  if(carEl.classList.contains("on")) carRender();
}
function carDice(t,buona){
  const el=document.getElementById("carmsg");
  if(!el) return;
  el.textContent=t||"";
  el.style.color=buona?"var(--good)":"var(--warn)";
}
const fmtMin=s=>{const m=Math.floor(s/60);return m>=1?m+" min "+String(Math.floor(s%60)).padStart(2,"0")+" s":Math.round(s)+" s";};
function carRender(){
  if(!carEl||!carEl.classList.contains("on")) return;
  const attiva=CARRIERA.attiva;
  document.getElementById("carsum").innerHTML = attiva
    ? "<b>"+eur(CARRIERA.soldi)+"</b> in cassa · <b>"+CARRIERA.consegne+"</b> consegne · <b>"+
      CARRIERA.miglia.toFixed(1)+"</b> miglia di carriera · a bordo dello <b>"+barcaCorrente().nome+"</b>"+
      "<span style='color:var(--chart-dim)'>   (salvataggio: "+storeKind+")</span>"
    : "<div class='empty'>Nessuna carriera aperta. Si comincia con "+eur(CARRIERA_SOLDI)+
      " e un gozzo: si portano carichi da un porto all'altro, si viene pagati a miglio e a tonnellata, "+
      "e con quello che resta si compra una barca che ne porti di più.</div>";

  /* ── incarico a bordo ── */
  const inc=CARRIERA.incarico, incEl=document.getElementById("carinc");
  if(attiva&&inc){
    const resta=inc.limite-inc.t;
    incEl.innerHTML="<table><tr><td><b>"+inc.da+" → "+inc.a+"</b></td><td class='n'>"+eur(inc.paga)+"</td></tr>"+
      "<tr><td>"+inc.merce+" · "+String(inc.ton).replace(".",",")+" t · consegna "+inc.fretta+"</td>"+
      "<td class='n'>"+inc.nmi.toFixed(1)+" nm</td></tr>"+
      "<tr><td style='color:"+(resta>0?"var(--chart-dim)":"var(--warn)")+"'>"+
      (resta>0?"restano "+fmtMin(resta):"in ritardo di "+fmtMin(-resta))+
      (inc.incagli?" · "+inc.incagli+(inc.incagli>1?" incagli":" incaglio")+", merce bagnata":"")+
      "</td><td class='n'><button id='carrin'>Rinuncia</button></td></tr></table>";
    const rb=document.getElementById("carrin");
    if(rb) rb.onclick=()=>{rinunciaIncarico();carRender();};
  }else if(attiva){
    incEl.innerHTML="<div class='empty'>Stiva vuota. Prendi un incarico dal porto qui sotto.</div>";
  }else incEl.innerHTML="";

  /* ── offerte del porto ── */
  const offEl=document.getElementById("caroff");
  if(attiva&&!inc){
    const off=offerteCorrenti();
    offEl.innerHTML = off.length
      ? "<table>"+off.map((o,i)=>{
          const regge=o.ton<=stivaBarca(barcaId);
          return "<tr><td>→ <b>"+o.a+"</b><br><span style='color:var(--chart-dim)'>"+o.merce+" · "+
            String(o.ton).replace(".",",")+" t · "+o.fretta+"</span></td>"+
            "<td class='n'>"+o.nmi.toFixed(1)+" nm<br>"+fmtMin(o.limite)+"</td>"+
            "<td class='n'>"+eur(o.paga)+"</td>"+
            "<td><button data-o='"+i+"'"+(regge?"":" disabled title='Non ci sta in stiva'")+
            ">Carica</button></td></tr>";
        }).join("")+"</table>"+
        "<div style='margin-top:8px'><button id='caraltre'>Altre offerte</button></div>"
      : "<div class='empty'>Da qui non partono carichi: porta la barca in un porto della carta.</div>";
    offEl.querySelectorAll("button").forEach(b=>{
      b.onclick=e=>{
        const d=e.currentTarget.dataset.o;
        if(d===undefined||d===""){ CARRIERA.seme++;salvaCarriera();carDice("");carRender();return; }
        const err=accettaOfferta(parseInt(d,10));
        if(err) carDice(err,false);
        else{ const q=CARRIERA.incarico; carDice("",true);
              say("Carico a bordo: "+q.merce+" per "+q.a+" — "+eur(q.paga)+", "+fmtMin(q.limite)); }
        carRender();
      };
    });
  }else offEl.innerHTML="";

  /* ── cantiere ── */
  const flEl=document.getElementById("carflotta");
  flEl.innerHTML = attiva
    ? "<table>"+FLOTTA.ordine.map(id=>{
        const b=FLOTTA.barche[id]; if(!b) return "";
        const tua=barcaTua(id), qui=id===barcaId;
        return "<tr><td><b>"+b.nome+"</b><br><span style='color:var(--chart-dim)'>stiva "+
          String(stivaBarca(id)).replace(".",",")+" t · "+b.sommario+"</span></td>"+
          "<td class='n'>"+(tua?"":eur(prezzoBarca(id)))+"</td><td>"+
          (qui?"<span style='color:var(--good)'>a bordo</span>"
             :tua?"<button data-i='"+id+"'>Imbarca</button>"
                 :"<button data-c='"+id+"'>Compra</button>")+"</td></tr>";
      }).join("")+"</table>"
    : "";
  flEl.querySelectorAll("button").forEach(b=>{
    b.onclick=e=>{
      const c=e.currentTarget.dataset.c, i=e.currentTarget.dataset.i;
      if(c){
        const err=compraBarca(c);
        carDice(err||FLOTTA.barche[c].nome+" è tua — "+eur(CARRIERA.soldi)+" in cassa",!err);
      }else if(i){
        if(CARRIERA.incarico) carDice("Prima sbarca il carico: non si cambia barca con la stiva piena",false);
        else{ cambiaBarca(i); if(boatEl)boatEl.value=barcaId; carDice("A bordo dello "+FLOTTA.barche[i].nome,true); }
      }
      carRender();
    };
  });

  /* ── consegne fatte ── */
  const stEl=document.getElementById("carstoria");
  if(stEl) stEl.innerHTML = attiva&&CARRIERA.storia.length
    ? "<table>"+CARRIERA.storia.slice(0,10).map(p=>
        "<tr><td>"+p.da+" → "+p.a+"</td><td class='n'>"+eur(p.paga)+"</td>"+
        "<td class='r'>"+(p.paga<p.pattuita?"−"+Math.round((1-p.paga/(p.pattuita||1))*100)+"%":"★")+
        "</td></tr>").join("")+"</table>"
    : "";
  const sb=document.getElementById("carstart");
  if(sb) sb.textContent=attiva?"Ricomincia da capo":"Comincia la carriera";
}
function carSalvaCodice(leggero){
  const ta=document.getElementById("carcode");
  const c=codificaStato(leggero);
  if(ta){ ta.value=c; try{ ta.focus();ta.select&&ta.select(); }catch(e){} }
  return c;
}
if(carEl){
  document.getElementById("carclose").onclick=e=>{e.currentTarget.blur();toggleCar();};
  document.getElementById("carstart").onclick=e=>{e.currentTarget.blur();
    if(CARRIERA.attiva)
      askConfirm("Ricominciare la carriera da capo? Cassa, flotta e consegne tornano a zero.",
        ()=>{carrieraInizia();carDice("");});
    else{carrieraInizia();carDice("");}
  };
  document.getElementById("carclear").onclick=e=>{e.currentTarget.blur();
    askConfirm("Abbandonare la carriera? Cassa, barche comprate e consegne vanno perse. "+
               "Se vuoi tenerla, genera prima un codice di salvataggio.",carrieraChiudi);};
  document.getElementById("carexp").onclick=e=>{e.currentTarget.blur();
    const c=carSalvaCodice(true);
    carDice("Codice pronto: "+c.length+" caratteri. Copialo e incollalo sull'altro dispositivo.",true);};
  document.getElementById("carcopy").onclick=async e=>{e.currentTarget.blur();
    const c=document.getElementById("carcode").value||carSalvaCodice(true);
    try{ await navigator.clipboard.writeText(c); carDice("Codice copiato negli appunti",true); }
    catch(err){ carDice("Gli appunti non si aprono: seleziona il codice e copialo a mano",false); }};
  document.getElementById("carfile").onclick=e=>{e.currentTarget.blur();
    try{
      const c=codificaStato(false);                     // nel file ci sta tutto, tracce comprese
      const b=new Blob([c],{type:"text/plain"});
      const u=URL.createObjectURL(b), a=document.createElement("a");
      const d=new Date(), p=n=>String(n).padStart(2,"0");
      a.href=u;a.download="vela-"+d.getFullYear()+p(d.getMonth()+1)+p(d.getDate())+".vela";
      a.click();setTimeout(()=>URL.revokeObjectURL(u),4000);
      carDice("File scaricato: portalo dove vuoi e aprilo da lì",true);
    }catch(err){ carDice("Il browser non lascia scaricare il file: usa il codice",false); }};
  document.getElementById("carimp").onclick=e=>{e.currentTarget.blur();
    caricaCodice(document.getElementById("carcode").value);};
  document.getElementById("carload").onclick=e=>{e.currentTarget.blur();
    document.getElementById("carfilein").click();};
  document.getElementById("carfilein").onchange=async e=>{
    const f=e.target.files&&e.target.files[0]; if(!f) return;
    try{ caricaCodice(await f.text()); }catch(err){ carDice("Il file non si legge",false); }
    e.target.value="";
  };
}
/* Un codice che arriva da fuori sostituisce tutto: si chiede conferma, ed è
   l'ultima occasione per generarne uno di quello che c'è adesso. */
function caricaCodice(txt){
  let st;
  try{ st=decodificaStato(txt); }
  catch(err){ carDice(err.message,false); return; }
  const q=st.quando?new Date(st.quando).toLocaleDateString("it-IT"):"data ignota";
  const c=st.carriera&&st.carriera.attiva
    ? "carriera con "+eur(st.carriera.soldi||0)+" e "+(st.carriera.consegne||0)+" consegne"
    : "solo giornale di bordo";
  askConfirm("Caricare il salvataggio del "+q+" ("+c+")? Quello che c'è adesso su questo dispositivo viene sostituito.",
    ()=>{applicaStato(st);carDice("Salvataggio caricato",true);
         say("Salvataggio caricato — "+(CARRIERA.attiva?eur(CARRIERA.soldi)+" in cassa":"giornale di bordo"));});
}

/* ══════════════════ tutorial ══════════════════ */
/* Ogni passo ha un obiettivo verificabile sullo stato della barca e mette in
   evidenza lo strumento di cui parla, così si impara guardando la cosa giusta. */
const tut={on:false,i:0,hold:0,mem:{},t:0};
const kn=()=>Math.hypot(boat.vx,boat.vy)*1.94384;
const twaNow=()=>norm(windAt(boat.x,boat.y).from-boat.h);

const TUT=[
{ttl:"Benvenuto a bordo",hi:null,manual:true,
 txt:"Undici metri, randa e fiocco. In pochi minuti vediamo <b>cosa guardare</b> per non trovarti mai fermo senza capire perché. Puoi chiudere il tutorial quando vuoi."},

{ttl:"Da dove viene il vento",hi:"rose",manual:true,
 txt:"I <b>tratteggi</b> sull'acqua scorrono nella direzione in cui soffia il vento: più sono lunghi e chiari, più è forte. Nella <b>rosa</b> in alto a destra la freccia arancione indica da dove viene, e il settore giallo è la zona in cui non puoi navigare. La rosa è orientata a prua: sta ferma la barchetta e gira il mondo."},

{ttl:"La barra",hi:"rudder",init(){tut.mem.h0=boat.h;},
 txt:"Le <b>frecce sinistra e destra</b> muovono la barra, che <b>resta dove la lasci</b>: non torna al centro da sola. Sull'indicatore TIMONE il segno chiaro è dove l'hai messa, quello pieno è dove è arrivata la pala. <b>Spazio</b> la rimette dritta. Per gli aggiustamenti piccoli ci sono <b>,</b> e <b>.</b>, cinque volte più fini: ci torniamo fra poco, perché sono la chiave per non combattere col timone. Se preferisci il mouse, <b>Alt + rotella</b> — o il <b>tasto destro premuto</b> mentre giri la rotella — muove la barra e la lascia dov'è: in su a dritta, in giù a sinistra, dalla parte in cui gireresti la ruota. Un <b>doppio click del tasto destro</b> la rimette dritta, come Spazio.",
 goal:"Accosta finché la rotta è cambiata di 60°",
 ok:()=>Math.abs(norm(boat.h-tut.mem.h0))>60*D2R},

{ttl:"Regolare le vele",hi:"sails",hold:2.5,
 txt:"Le due barre in basso a sinistra sono la <b>posizione delle scotte</b>: tutta cazzata a sinistra, tutta lascata a destra. La <b>fascia verde</b> è dove la scotta dovrebbe stare adesso. Porta il segno bianco dentro il verde con <b>↑↓</b> per la randa e <b>Q E</b> per il fiocco. Guarda anche le vele: diventano bianche col bordo verde quando sono giuste. Anche la <b>rotella</b> le regola, a scatti da un quinto; se ti sembrano troppo fini, nel menù in alto alza il <i>passo rotelle</i>.",
 goal:"Tieni entrambe le vele nella fascia verde per 2 secondi",
 ok:()=>boat.stM==="ottima"&&(boat.stJ==="ottima"||boat.stJ==="aperta")},

{ttl:"Il vento apparente",hi:"sails",
 txt:"Muovendoti, il vento che senti a bordo gira verso prua. Per questo la <b>fascia verde si sposta a sinistra man mano che acceleri</b>: devi cazzare ancora un po'. È il motivo per cui in barca si regola in continuazione.",
 goal:"Supera i 4,5 nodi tenendo le vele a posto",
 ok:()=>kn()>4.5},

{ttl:"Il muro del vento",hi:"sails",
 txt:"Adesso rompiamo qualcosa apposta. <b>Orza</b>, cioè gira verso il vento, e continua. Vedrai le vele diventare <b>ambra e trasparenti</b>, i filetti rossi sollevarsi, e la barca fermarsi. Entro ~35° dal vento non si naviga: si chiama essere <b>in panne</b>.",
 goal:"Fermati con la prua nel vento (sotto 1,2 nodi)",
 ok:()=>kn()<1.2&&Math.abs(boat.beta)<45*D2R},

{ttl:"Uscire dalla panne",hi:"sails",init(){tut.mem.used=false;},
 txt:"Da fermo il timone non serve a niente: senza acqua che scorre sulla pala non gira niente. La manovra vera è il <b>fiocco a collo</b>: premi <b>B</b>. Il fiocco viene tenuto dal lato sbagliato, diventa azzurro, e il vento spinge la prua sottovento. Aiuta anche lascare la randa.",
 goal:"Premi B e fai cadere la prua oltre i 65° dal vento",
 ok(){if(boat.jibBack)tut.mem.used=true;
      return tut.mem.used&&Math.abs(boat.beta)>65*D2R&&kn()>1.5;}},

{ttl:"Il bilanciamento",hi:"balance",hold:6,
 txt:"La <b>randa</b> tira a poppavia del centro della barca e la fa <b>orzare</b>; il <b>fiocco</b> tira a prua e la fa <b>puggiare</b>. La barra dell'indicatore BILANCIAMENTO dice chi sta vincendo. Portala al centro cazzando o lascando una delle due, e la barca tiene la rotta da sola. È il vero motivo per cui in barca si toccano le scotte, non il timone.<br><br>Quello che resta lo assorbe il <b>cavallino</b>: di bolina serve un quarto di barra tenuta ferma, e con <b>,</b> e <b>.</b> sposti il <i>neutro</i> lì. Da allora <b>Spazio</b> riporta la barra al cavallino, non al centro, quindi correggere una raffica non ti fa perdere la regolazione.",
 goal:"Naviga sopra i 3 nodi con bilanciamento neutro e barra quasi al centro, per 6 secondi",
 ok:()=>kn()>3&&Math.abs(boat.balance)<0.28&&Math.abs(boat.rudderCmd)<0.18},

{ttl:"Le raffiche",hi:null,
 txt:"Le <b>macchie scure</b> sull'acqua sono raffiche: dentro, i tratteggi si allungano e corrono. Ti danno più velocità ma anche più sbandamento, e spesso ruotano un po' il vento. Vederle arrivare da sopravvento ti dà il tempo di prepararti.",
 goal:"Entra dentro una raffica",
 ok:()=>windAt(boat.x,boat.y).spd>windBase*1.09},

{ttl:"Andature portanti",hi:"sails",hold:1.5,
 txt:"Più poggi, più le vele vanno tenute <b>perpendicolari al vento</b>: l'angolo migliore passa da 27° di bolina a 90° in poppa. Non esiste una regolazione buona per tutte le andature — per questo la fascia verde si sposta parecchio. Seguila e basta.",
 goal:"Porta il vento oltre i 150° con entrambe le vele nel verde",
 ok:()=>Math.abs(twaNow())>150*D2R&&(boat.stM==="aperta"||boat.stM==="ottima")
        &&(boat.stJ==="aperta"||boat.stJ==="ottima")},

{ttl:"Lo spinnaker",hi:"instr",
 txt:"Scappando davanti al vento te ne porti via una parte: il vento apparente crolla e la pressione sulle vele quasi si dimezza. Se qui la velocità non sale non è colpa della regolazione, sono le <b>vele sbagliate</b>. Premi <b>G</b>: lo spinnaker è tre volte il fiocco e resta molto meno coperto dalla randa. Si regola con <b>Q E</b>. Di bolina però si sgonfia, quindi ammainalo prima di risalire il vento.",
 goal:"Issa lo spinnaker e supera i 5,5 nodi",
 ok:()=>boat.spi&&kn()>5.5},

{ttl:"Autotimoniere",hi:"rudder",
 txt:"<b>Z</b> cambia il modo di governo in quattro passi. <b>Richiamo al centro</b>: la barra torna dritta da sola se la molli, come con un elastico. <b>Rotta</b>: mantiene la direzione bussola. <b>Vento</b>: mantiene l'angolo col vento apparente, come un autotimoniere a vento vero. <b>Barra libera</b>: resta dove la metti. Negli ultimi due le frecce spostano la rotta impostata invece di muovere la barra.",
 goal:"Inserisci l'autotimoniere con Z",
 ok:()=>game.pilot!==0},

{ttl:"Sei pronto",hi:null,manual:true,
 txt:"Riassunto: <b>colore delle vele</b> per capire se tirano, <b>fascia verde</b> per sapere dove mettere la scotta, <b>bilanciamento</b> per non combattere col timone, <b>B</b> se ti pianti. Adesso ci sono sei boe da girare in ordine, con il cronometro. <b>H</b> riapre i comandi in qualsiasi momento."}
];

const tutEl=document.getElementById("tut");
function tutRender(){
  const st=TUT[tut.i];
  document.getElementById("tutnum").textContent=(tut.i+1)+"/"+TUT.length;
  document.getElementById("tutttl").textContent=st.ttl;
  document.getElementById("tuttxt").innerHTML=st.txt;
  const g=document.getElementById("tutgoal");
  g.textContent=st.goal?"▸ "+st.goal:"";
  g.style.display=st.goal?"block":"none";
  document.getElementById("tutnext").style.display=st.manual?"inline-block":"none";
  document.getElementById("tutskip").style.display=st.manual?"none":"inline-block";
}
function tutStart(){
  tut.on=true;tut.i=0;tut.hold=0;tut.mem={};tut.t=0;
  game.auto=false;game.pilot=0;
  // Il tutorial parla della barca di riferimento: dice "undici metri" e ha
  // un passo sullo spinnaker, che sul gozzo non esiste. Ci si torna sopra.
  const cambiata=barcaId!==BARCA_BASE;
  if(cambiata){setBarca(BARCA_BASE);if(boatEl)boatEl.value=BARCA_BASE;}
  resetBoat();
  if(cambiata)say("Tutorial: si torna sullo "+barcaCorrente().nome);
  tutEl.classList.add("on");tutRender();
}
function tutNext(){
  tut.i++;tut.hold=0;tut.mem={};tut.t=0;
  if(tut.i>=TUT.length){tutQuit();return;}
  if(TUT[tut.i].init)TUT[tut.i].init();
  tutRender();
}
function tutQuit(){tut.on=false;tutEl.classList.remove("on");say("Buon vento — sei ai comandi");}
function tutUpdate(dt){
  if(!tut.on)return;
  const st=TUT[tut.i];tut.t+=dt;
  if(st.manual||!st.ok)return;
  if(st.ok()){
    tut.hold+=dt;
    if(tut.hold>=(st.hold||0.4)){say("✓ "+st.ttl);tutNext();}
  }else tut.hold=Math.max(0,tut.hold-dt*1.5);
  const g=document.getElementById("tutgoal");
  if(st.hold&&tut.hold>0.05) g.textContent="▸ "+st.goal+"   ("+Math.max(0,(st.hold-tut.hold)).toFixed(1)+" s)";
  else if(st.goal) g.textContent="▸ "+st.goal;
}
function tutHighlight(){
  if(!tut.on)return;
  const key=TUT[tut.i].hi;if(!key)return;
  // gli aloni inseguono i pannelli: stessa impaginazione, stessa scala
  const box=hudBox(), lato=2*(box.rosa+18);
  const P={
    rose:  [box.rx-box.rosa-18,box.ry-box.rosa-18,lato,lato],
    instr: [10,10,204,134],
    sails: [box.bx-4,box.by-4,box.bw+8,84],
    balance:[box.bx-4,box.by+74,box.bw+8,48],
    rudder:[box.bx-4,box.by+120,box.bw+8,58]
  }[key];
  if(!P)return;
  const p=0.5+0.5*Math.sin(game.t*3.2);
  ctx.save();ctx.scale(box.hs,box.hs);
  ctx.strokeStyle="rgba(226,102,45,"+(0.35+0.5*p).toFixed(2)+")";
  ctx.lineWidth=2;ctx.setLineDash([7,5]);ctx.lineDashOffset=-game.t*14;
  ctx.strokeRect(P[0]+.5,P[1]+.5,P[2],P[3]);
  ctx.setLineDash([]);
  ctx.restore();
}
document.getElementById("tutnext").onclick=e=>{e.currentTarget.blur();tutNext();};
document.getElementById("tutskip").onclick=e=>{e.currentTarget.blur();tutNext();};
document.getElementById("tutquit").onclick=e=>{e.currentTarget.blur();tutQuit();};
document.getElementById("tutb").onclick=e=>{e.currentTarget.blur();tutStart();};

/* Il contatore del passo fisso (vedi «loop», in fondo): sta qui perché il
   registro qui sotto lo legge già all'avvio, prima che il ciclo esista. */
const PASSO_LOGICO=1/120;
let passoAcc=0, passiFatti=0;

/* ══════════════════ registro dei comandi ══════════════════
   Dal seme, dal passo fisso e dalle raffiche legate alla barca discende
   che la stessa partenza con gli stessi comandi rifà la stessa
   navigazione, cifra per cifra. Questa sezione tiene i comandi.

   Non registra i gesti — tasti, rotella, dita, menù, consiglio di rotta:
   sono troppe strade, e dimenticarne una vorrebbe dire un rigioco che
   diverge in silenzio. Registra i **controlli**, cioè quello che i gesti
   cambiano: barra, cavallino, scotte, terzaroli, vele, pilota, rotta
   impostata, regolazione automatica, vento di riferimento, mare facile,
   meteo vivo, barca, la manovra in corso e il pad del timone. All'inizio
   di ogni passo logico si guarda cosa è diverso da com'era alla fine del
   passo prima: lì in mezzo la simulazione non gira, quindi qualunque
   differenza l'ha fatta il timoniere, da qualunque strada sia passato. Si
   scrive il valore esatto, non lo scarto, così il rigioco non accumula
   arrotondamenti. In più si scrivono i tasti **tenuti** (frecce, Q/E,
   virgola e punto, Maiusc), perché quelli il passo li legge mentre gira.

   Un registro comincia a ogni partenza — `resetBoat`, quindi anche
   `newWorld`, e la ripresa di una sessione — con una fotografia di tutto
   quello che la simulazione legge: barca, cronometro, raffiche, lo stato
   dei loro generatori, fasi del meteo. Rifà la barca e il vento, non la
   carriera né il giornale: quelli guardano la barca, non la muovono.

   **Un controllo nuovo** — qualunque cosa il giocatore possa cambiare e
   che il passo logico legga — va aggiunto a `controlli()` e ad
   `applicaControlli()`, o il rigioco smette di tornare. Il collaudo in
   test/registro.test.js passa da tutte le strade che ci sono oggi. */
const REGISTRO_V=1;
const REGISTRO_MAX=400000;       // eventi: ore di navigazione fitta; oltre si smette e lo si dice
let registro=null;               // quello che si sta scrivendo
let rigioco=null;                // {reg, i, p0} mentre si rifà un registro
let tasti=keys;                  // cosa leggono input() e autopilot()
let ultimiControlli=null, ultimaMaschera=0;

const copia=o=>o==null?o:JSON.parse(JSON.stringify(o));
function controlli(){
  return {barca:barcaId, rudderCmd:boat.rudderCmd, rudderTrim:boat.rudderTrim,
          trim:boat.trim, jib:boat.jib, reef:boat.reef, spi:boat.spi,
          jibFurled:boat.jibFurled, jibBack:boat.jibBack,
          pilot:game.pilot, pilotTgt:game.pilotTgt, auto:game.auto,
          windBase, windDirBase, assist, meteoDin,
          manovra:manovra?copia(manovra):null, joyOn:joy.on, joyX:joy.timone.x};
}
/* Scrive i controlli presenti in `c`. La barca per prima, perché
   setBarca() rimette a posto terzaroli e fiocco: i valori registrati
   vengono dopo e hanno l'ultima parola. */
function applicaControlli(c){
  if("barca" in c && c.barca!==barcaId) setBarca(c.barca);
  for(const k of ["rudderCmd","rudderTrim","trim","jib","reef","spi","jibFurled","jibBack"])
    if(k in c) boat[k]=c[k];
  for(const k of ["pilot","pilotTgt","auto"]) if(k in c) game[k]=c[k];
  if("windBase" in c) windBase=c.windBase;
  if("windDirBase" in c) windDirBase=c.windDirBase;
  if("assist" in c) assist=c.assist;
  if("meteoDin" in c) meteoDin=c.meteoDin;
  if("manovra" in c) manovra=copia(c.manovra);
  if("joyOn" in c) joy.on=c.joyOn;
  if("joyX" in c) joy.timone.x=c.joyX;
}
function fotografia(){
  const b=copia(boat); b.wake=[];                 // la scia è disegno, e pesa
  return {barca:barcaId, boat:b,
          game:{t:game.t,started:game.started,clock:game.clock,next:game.next,done:game.done},
          gusts:copia(gusts), rngR:rngRaffiche.stato(), rngT:rngTratti.stato(),
          meteoFasi:meteoFasi.slice(), k:SIM.mascheraTasti(keys), c:controlli()};
}
function registroInizia(){
  if(rigioco) return;                             // il rigioco ha la sua partenza
  registro={v:REGISTRO_V, gioco:"vela", modo:mapMode, seme:semeMondo,
            foto:fotografia(), eventi:[], p0:passiFatti};
  ultimiControlli=registro.foto.c; ultimaMaschera=registro.foto.k;
}
/* Il registro così com'è adesso, chiuso e pronto da portare via: una
   copia, perché quello vero continua a scriversi. `n` è quanti passi
   copre. Niente funzioni né riferimenti: è JSON, come il salvataggio. */
function registroCorrente(){
  if(!registro) return null;
  const r=copia(registro); r.n=passiFatti-registro.p0; delete r.p0;
  return r;
}
function registroPasso(){
  if(rigioco){ rigiocoPasso(); return; }
  if(!registro||registro.troncato) return;
  const ora=controlli(), d=SIM.differenze(ultimiControlli,ora), m=SIM.mascheraTasti(keys);
  if(!d&&m===ultimaMaschera) return;
  if(registro.eventi.length>=REGISTRO_MAX){ registro.troncato=true; return; }
  const e={p:passiFatti-registro.p0};
  if(d) e.c=d;
  if(m!==ultimaMaschera){ e.k=m; ultimaMaschera=m; }
  registro.eventi.push(e);
}
function registroFinePasso(){
  if(registro||rigioco) ultimiControlli=controlli();
}

/* ── il rigioco ──
   Rifà la carta dal seme, rimette la fotografia e da lì, a ogni passo,
   prima annulla quello che la tastiera vera ha toccato — durante un
   rigioco non governa nessuno — poi scrive i controlli registrati per quel
   passo. Finito il registro, la barca torna a chi sta alla tastiera, nello
   stato esatto in cui l'aveva lasciata chi l'ha registrato. */
function rigioca(reg){
  if(!reg||reg.v!==REGISTRO_V||!reg.foto||!Array.isArray(reg.eventi)) return false;
  rigioco=null;
  mapMode=reg.modo==="rnd"?"rnd":"ionio";
  newWorld(reg.seme);
  const f=reg.foto;
  setBarca(f.barca);
  Object.assign(boat,copia(f.boat)); boat.wake.length=0;
  Object.assign(game,f.game);
  gusts=copia(f.gusts);
  rngRaffiche=SIM.mulberry32(f.rngR); rngTratti=SIM.mulberry32(f.rngT);
  meteoFasi=f.meteoFasi.slice();
  applicaControlli(f.c);
  cam.x=boat.x; cam.y=boat.y;
  registro=null;
  rigioco={reg, i:0, p0:passiFatti};
  ultimiControlli=controlli();
  tasti=SIM.tastiDaMaschera(f.k);
  return true;
}
function rigiocoPasso(){
  const r=rigioco, p=passiFatti-r.p0;
  if(p>=r.reg.n){ rigiocoFine(); return; }
  applicaControlli(ultimiControlli);              // la tastiera vera non conta
  while(r.i<r.reg.eventi.length&&r.reg.eventi[r.i].p===p){
    const e=r.reg.eventi[r.i++];
    if(e.c) applicaControlli(e.c);
    if("k" in e) tasti=SIM.tastiDaMaschera(e.k);
  }
}
/* Il registro è finito: la barca è di nuovo tua, e da qui si registra. */
function rigiocoFine(){
  rigioco=null; tasti=keys;
  registroInizia();
}

/* ══════════════════ loop ══════════════════ */
fillBarche();
newWorld(semeCorrente());
helpEl.classList.add("on");
/* L'archivio si legge in ordine, e la sessione per ultima: la carriera
   dice quali barche sono tue, e senza quella risposta la ripresa non
   saprebbe se lo scafo di ieri si può ancora imbarcare. Il gioco intanto
   gira già — il primo fotogramma non aspetta il disco. */
async function avvio(){
  await loadLog();
  await caricaCarriera();
  await caricaSessione();
}
avvio();
// l'ultima parola prima che la pagina se ne vada: `pagehide` è l'unico
// evento che arriva davvero anche sul telefono che cambia applicazione
addEventListener("pagehide",salvaSessione);
addEventListener("visibilitychange",()=>{if(document.hidden)salvaSessione();});
// su schermo piccolo il menù aperto coprirebbe mezzo mare — in orizzontale
// tutto: si parte col solo ☰, che è dove il telefono se lo aspetta
if(innerWidth<640||innerHeight<560) toggleMenu();
/* ── il passo fisso ──
   La simulazione avanza a passi logici tutti uguali, 1/120 di secondo di
   tempo simulato, qualunque sia il fotogramma. Prima avanzava di quanto
   diceva l'orologio del computer, tagliato in sottopassi diversi a seconda
   del ritmo: la stessa partita su due computer — o su uno con un
   fotogramma perso — non era la stessa partita, e il 16× navigava con un
   passo più grosso dell'1×. Ora il tempo vero decide solo **quanti** passi
   fare, mai **cosa** fa un passo: un replay è seme più comandi, contati a
   passi.

   1/120 è il sottopasso che il ciclo usava già a 1× e 60 Hz, quindi lì non
   cambia niente; agli altri ritmi il passo è più fine di prima, mai più
   grosso. È anche abbastanza corto da non chiedere di interpolare il
   disegno: un passo sposta la barca di qualche centimetro, sotto il pixel,
   e un fotogramma con un passo in più o in meno non si vede. A 16× sono
   una trentina di passi per fotogramma, e la fisica costa poco: lo misura
   il collaudo.

   Tutto quello che decide come va la barca sta in `passoLogico`; resta nel
   fotogramma solo quello che si guarda — tratteggi, tutorial, avvisi. */
// PASSO_LOGICO, passoAcc e passiFatti sono dichiarati prima del registro dei
// comandi: il primo newWorld dell'avvio apre già un registro, e li legge
function passoLogico(dt){
  registroPasso();           // per primo: quello che il timoniere ha cambiato fra un passo e l'altro
  game.t+=dt;
  input(dt);
  manovraUpdate(dt);         // prima dell'autotimoniere: se governa lei, l'altro non c'è
  autopilot(dt);
  ventoPasso(dt);
  trimWindows();
  physics(dt);
  voyUpdate(dt);
  pianoUpdate();
  passiFatti++;
  registroFinePasso();
}
let last=performance.now();
function frame(now){
  let dt=clamp((now-last)/1000,0,0.05);last=now;   // mai negativo: un timestamp anomalo faceva esplodere la fisica
  if(!game.paused && !chart.on && !helpEl.classList.contains("on") && !askEl.classList.contains("on")
     && !logEl.classList.contains("on") && !(carEl&&carEl.classList.contains("on"))){
    const sdt=dt*timeScale;                              // il tempo simulato scorre più in fretta
    passoAcc+=sdt;
    // il margine evita che 2/60 diviso in quarti di 1/120 faccia tre passi
    // e ne rimandi uno per un arrotondamento all'ultima cifra
    while(passoAcc>=PASSO_LOGICO-1e-9){ passoAcc-=PASSO_LOGICO; passoLogico(PASSO_LOGICO); }
    trattiAggiorna(sdt);
    tutUpdate(sdt);
    if(game.msgT>0)game.msgT-=dt;                        // gli avvisi durano in tempo reale
  }
  // la fotografia della sessione si aggiorna anche a gioco fermo: un
  // pannello aperto quando si chiude la scheda non deve costare la posizione
  sessT+=dt;
  if(sessT>=SESS_OGNI){sessT=0;salvaSessione();}
  joyVista();
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
