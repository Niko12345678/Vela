/* La costa vista dal mare: quanto si è lontani da terra, da che parte è il
   largo, e dove le terre fanno ombra al vento.

   Funzioni pure sulle isole della carta (`world.islands`, poligoni con il
   loro riquadro): nessuna legge `world` da sé. Spostate da
   src/legacy/game.js così come erano, aritmetica compresa; lì restano gli
   involucri con gli stessi nomi.                                        */

/* Distanza con segno dalla costa: positiva a terra, negativa in mare.
   Serve sia per l'incaglio sia per posizionare le boe.

   Un'isola oltre `LAND_VISTA` dal proprio riquadro non viene nemmeno
   guardata, e questo rende il numero **esatto solo da vicino**: sotto i
   400 m nessuna costa può sfuggire, sopra il valore è quello dell'isola
   che si è vista, non della più vicina in assoluto. Chi lo usa come
   distanza vera — e non solo per dire "qui c'è terra" — deve fermarsi lì:
   fidarsene alla larga ha già fatto passare una rotta consigliata sopra
   uno scoglio.                                                          */
export const LAND_VISTA=400;
export function landDepth(islands,x,y){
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
export function seaward(islands,x,y,e){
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
export function buildShade(islands){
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
