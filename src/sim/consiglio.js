/* Il consiglio di rotta: la traversata intera da A a B, con le terre in
   mezzo e l'ombra di vento delle isole.

   Spostato da src/legacy/game.js così com'era, aritmetica e ordine
   compresi. Tutto quello che prima leggeva dal gioco arriva in `amb`,
   primo argomento di ogni funzione che ne ha bisogno:

     P          il polare memorizzato della barca (`polareMemo`, bordi.js)
     isole      le isole della carta, o niente
     vento      (x, y) → {from, spd}: il vento medio, senza raffiche
     corrente   (x, y, t) → {x, y}: la corrente all'istante t
     t0         l'istante di partenza (il cronometro di adesso)          */
import { R2D, clamp, norm, dv, angOf } from "./matematica.js";
import { landDepth, LAND_VISTA } from "./costa.js";
import { bordiPer } from "./bordi.js";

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
export const CONS_ACQUA=110;        // margine dalla costa sotto cui un nodo non è navigabile
export const CONS_LATO=52;          // nodi per lato della griglia: è lui a fissare il costo del conto
export const CONS_MARGINI=[0.28,0.7,1.5];  // quanto il riquadro si allarga oltre la congiungente
export const CONS_PUNTI=8;          // punti di rotta a cui puntare: oltre, si unisce con più larghezza
export const CONS_TOLL=[1.02,1.06,1.14,1.3];  // tolleranze crescenti per unire due tratte in una
export const CONS_VICINI=[[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1],
                   [1,2],[2,1],[2,-1],[1,-2],[-1,-2],[-2,-1],[-2,1],[-1,2]];

/* Quanto rende davvero una direzione: la velocità con cui ci si avvicina
   al punto, bordi compresi. Sotto l'angolo di bolina la linea non si tiene
   e quel che conta è la VMG diviso il coseno; sottovento la diretta si
   tiene sempre, e vale la migliore fra lei e lo zigzag. Fuori da quei due
   settori è il polare e basta.                                          */
export function velocitaUtile(amb,twa,spd){
  if(!(spd>0.2))return 0;
  // il vento si arrotonda al metro al secondo: una griglia intera chiede
  // decine di migliaia di velocità e ogni valore nuovo di vento costa una
  // ricerca di VMG, cioè settanta equilibri velici. Mezzo nodo di
  // risoluzione in più non sposta una rotta, quel conto sì
  spd=Math.max(1,Math.round(spd));
  const at=Math.abs(norm(twa)), A=amb.P.andature(spd);
  if(at<A.bolina.twa) return A.bolina.vmg/Math.max(Math.cos(at),1e-6);
  const v=amb.P.scia(at*R2D,spd);
  if(at>A.poppa.twa) return Math.max(v,A.poppa.vmg/Math.max(-Math.cos(at),1e-6));
  return v;
}
/* Il tempo di una tratta dritta, col vento letto a metà. Le tratte lunghe
   si spezzano: un solo campione a metà di sei miglia direbbe che l'ombra
   di un'isola non c'è, ed è proprio l'ombra che si sta cercando di
   evitare.                                                              */
export function consTempo(amb,ax,ay,bx,by,passo,t0){
  const dx=bx-ax, dy=by-ay, d=Math.hypot(dx,dy);
  if(!(d>0))return 0;
  const ril=angOf(dx,dy), n=Math.max(1,Math.ceil(d/(passo||600)));
  const ux=dx/d, uy=dy/d;
  let t=0;
  for(let i=0;i<n;i++){
    const f=(i+0.5)/n, px=ax+dx*f, py=ay+dy*f;
    const w=amb.vento(px,py);
    const v=velocitaUtile(amb,norm(w.from-ril),w.spd);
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
    const cu=amb.corrente(px,py,amb.t0+(t0||0)+t);
    const vg=v+(cu.x*ux+cu.y*uy);
    t+=vg>0.05?(d/n)/vg:1e7;
  }
  return t;
}
/* Coda a priorità minima: un mucchio binario su due array paralleli.
   Serve solo qui, e serve che non allochi un oggetto per nodo. */
export function consCoda(){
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
export function consGriglia(amb,ax,ay,bx,by,marg){
  const m=Math.max(marg*Math.hypot(bx-ax,by-ay),700);
  const x0=Math.min(ax,bx)-m, y0=Math.min(ay,by)-m;
  const lx=Math.abs(bx-ax)+2*m, ly=Math.abs(by-ay)+2*m;
  const passo=Math.max(70,Math.max(lx,ly)/(CONS_LATO-1));
  const nx=Math.floor(lx/passo)+1, ny=Math.floor(ly/passo)+1;
  const isl=amb.isole||[];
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
export function consSalto(amb,G,i0,j0,i1,j1){
  const n=Math.max(2,Math.ceil(Math.hypot(i1-i0,j1-j0)*2));
  for(let k=0;k<=n;k++){
    const t=k/n;
    const i=Math.round(i0+(i1-i0)*t), j=Math.round(j0+(j1-j0)*t);
    if(!G.nav[j*G.nx+i])return false;
  }
  const L=Math.hypot(i1-i0,j1-j0)*G.passo;
  if(L<=G.prof[j0*G.nx+i0]+G.prof[j1*G.nx+i1]-2*CONS_ACQUA)return true;
  return consMareLibero(amb,{x:G.wx(i0),y:G.wy(j0)},{x:G.wx(i1),y:G.wy(j1)},false,false);
}
/* Il nodo navigabile più vicino a un punto, cercato a spirale: un porto
   vero sta a riva, quindi il nodo sopra il porto è quasi sempre "terra" e
   quello buono è il primo un po' più al largo. */
export function consNodo(G,x,y){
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
export function consDijkstra(amb,G,s,g){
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
      if(!consSalto(amb,G,ui,uj,vi,vj))continue;
      const c=costo[u]+consTempo(amb,ux,uy,G.wx(vi),G.wy(vj),G.passo,costo[u]);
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
export function consMareLibero(amb,a,b,capoA,capoB){
  const isl=amb.isole||[];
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
export const CONS_SGUARDO=30;
export function consUnisci(amb,pts,pre,passo,toll){
  const out=[0];
  let i=0;
  while(i<pts.length-1){
    let j=Math.min(pts.length-1,i+CONS_SGUARDO);
    for(;j>i+1;j--){
      if(!consMareLibero(amb,pts[i],pts[j],i===0,j===pts.length-1))continue;
      if(consTempo(amb,pts[i].x,pts[i].y,pts[j].x,pts[j].y,passo,pre[i])<=(pre[j]-pre[i])*toll)break;
    }
    out.push(j); i=j;
  }
  return out;
}
/* Si passa e ripassa finché non c'è più niente da unire: una traversata
   lunga esce dalla griglia come cinquanta nodi e `CONS_SGUARDO` ne guarda
   trenta per volta, quindi il primo giro lascia comunque una giuntura in
   mezzo al mare aperto. Al secondo giro sparisce. */
export function consScaletta(amb,pts,passo,toll){
  let cur=pts;
  for(let giro=0;giro<5&&cur.length>2;giro++){
    const pre=[0];
    for(let i=1;i<cur.length;i++)
      pre.push(pre[i-1]+consTempo(amb,cur[i-1].x,cur[i-1].y,cur[i].x,cur[i].y,passo,pre[i-1]));
    const idx=consUnisci(amb,cur,pre,passo,toll);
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
export const CONS_BORDO=2600;       // lunghezza massima di un bordo: oltre, si vira comunque
// quante virate al massimo per una tratta sola. Sta qui per non lasciare
// il bordeggio a girare in tondo, ma va tenuto largo: dentro un canale i
// bordi sono corti e ognuno guadagna poco, e un tetto raggiunto lascia in
// mano l'ultimo pezzo come una tratta dritta dentro il vento — cioè
// esattamente il consiglio che non si vuole dare
export const CONS_PASSI_MAX=32;
export const CONS_BORDO_MIN=80;     // sotto, non è un bordo: è un tentativo di girarsi
export const CONS_USCITA=400;       // sotto, una tratta stretta è l'uscita da un porto, non un consiglio
export const CONS_PINZA=8*Math.PI/180;   // di quanto si può stringere sopra l'ottimo senza che sia un problema

/* Acqua libera davanti, lungo una rotta: si va avanti finché si può e si
   torna all'ultimo campione buono. `salta` è il tratto iniziale da non
   guardare, che serve quando si parte da dentro un porto. */
export function consAcquaAvanti(amb,x,y,h,max,salta){
  const isl=amb.isole||[];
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
export function consZigzag(amb,ax,ay,bx,by,from,spd,capoA,capoB){
  const A=amb.P.andature(spd);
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
  const acqua0=U.map(u=>consAcquaAvanti(amb,ax,ay,angOf(u.x,u.y),CONS_BORDO,capoA?salta:0));
  let mura=acqua0[1]>acqua0[0]?1:0;
  let uscito=false;
  for(let passo=0;passo<CONS_PASSI_MAX;passo++){
    const rem=Math.hypot(bx-cx,by-cy);
    if(rem<CONS_BORDO_MIN)break;
    const twaR=Math.abs(norm(from-angOf(bx-cx,by-cy)));
    const puoi=stretta?twaR>=limite-1e-9:twaR<=limite+1e-9;
    if(puoi&&consMareLibero(amb,{x:cx,y:cy},{x:bx,y:by},capoA&&!pts.length,capoB))break;
    let mosso=false;
    for(let prova=0;prova<2&&!mosso;prova++){
      const i=(mura+prova)%2, j=1-i, u=U[i], v=U[j];
      // fin dove si tiene questa mura prima di passare la layline dell'altra
      const det=u.x*v.y-u.y*v.x;
      let lay=det?((bx-cx)*v.y-(by-cy)*v.x)/det:Infinity;
      if(!(lay>0))lay=Infinity;
      const h=angOf(u.x,u.y);
      const voluto=Math.min(lay,CONS_BORDO);
      const acqua=consAcquaAvanti(amb,cx,cy,h,voluto+60,capoA&&!pts.length?salta:0);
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
    if(consMareLibero(amb,{x:u.x,y:u.y},{x:bx,y:by},false,capoB))break;
    pts.pop();
  }
  return pts.length?pts:null;
}
export function consBordeggia(amb,ax,ay,punti){
  const out=[];
  let px=ax,py=ay;
  punti.forEach((p,k)=>{
    const capoA=k===0, capoB=k===punti.length-1;
    const w=amb.vento((px+p.x)/2,(py+p.y)/2);
    const messi=consZigzag(amb,px,py,p.x,p.y,w.from,w.spd,capoA,capoB);
    if(messi)for(const q of messi)out.push(q);
    out.push({x:p.x,y:p.y});
    px=p.x;py=p.y;
  });
  return out;
}
/* Il piano completo da A a B. Torna null se non trova acqua per arrivarci
   nemmeno allargando il riquadro: succede coi punti a terra, ed è giusto
   che lo dica invece di inventare una rotta. Il vento che arriva in
   `amb.vento` è già quello medio, senza raffiche: lo prepara il gioco. */
export function consigliaRotta(amb,ax,ay,bx,by){
  if(!(Math.hypot(bx-ax,by-ay)>1))return null;
  for(const marg of CONS_MARGINI){
    const G=consGriglia(amb,ax,ay,bx,by,marg);
    const s=consNodo(G,ax,ay), g=consNodo(G,bx,by);
    if(s<0||g<0)continue;
    const r=consDijkstra(amb,G,s,g);
    if(!r)continue;
    return consRifinisci(amb,G,r,ax,ay,bx,by);
  }
  return null;
}
export function consRifinisci(amb,G,r,ax,ay,bx,by){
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
    corta=consScaletta(amb,pts,G.passo,toll);
    if(corta.length-1<=CONS_PUNTI)break;
  }
  const grezzi=corta.slice(1).map(p=>({x:Math.round(p.x),y:Math.round(p.y)}));
  const punti=consBordeggia(amb,ax,ay,grezzi);
  const w0=amb.vento(ax,ay);
  const out={da:{x:ax,y:ay},a:{x:bx,y:by},punti,tratte:[],t:0,totale:0,
             dist:Math.hypot(bx-ax,by-ay),passo:G.passo,vento:{da:w0.from,spd:w0.spd}};
  let px=ax,py=ay;
  for(const p of punti){
    const w=amb.vento((px+p.x)/2,(py+p.y)/2);
    const b=bordiPer(amb.P,amb.isole,px,py,p.x,p.y,w.from,w.spd);
    // `out.t` è quanto si è già navigato: è l'ora in cui si affronta questa
    // tratta, e quindi la marea che ci si trova
    const t=consTempo(amb,px,py,p.x,p.y,G.passo,out.t);
    const d=Math.hypot(p.x-px,p.y-py);
    // Una tratta è tenibile se sta fuori dalla zona morta. La tolleranza è
    // larga di proposito: il vento cambia lungo la tratta e con lui
    // l'angolo di bolina, e un bordo che stringe di qualche grado sopra
    // l'ottimo si naviga benissimo, si va solo un po' più piano. Quello che
    // va detto è la tratta che punta DENTRO il vento, dove ci si ferma. E
    // si guardano solo le tratte lunghe: l'uscita da un porto stretto è una
    // manovra di poche centinaia di metri, non un consiglio di rotta —
    // nessuno issa le vele in banchina
    const A=amb.P.andature(w.spd);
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
  out.tDiretta=consTempo(amb,ax,ay,bx,by,G.passo);
  out.diretta=consMareLibero(amb,{x:ax,y:ay},{x:bx,y:by},true,true);
  return out;
}

