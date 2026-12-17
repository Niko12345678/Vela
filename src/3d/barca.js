/* La barca della vista 3D: scafo, albero, vele, sartiame, barra, filetti
   e segnavento. Solo disegno: tutto quello che si muove lo dice lo stato
   della fisica (`P.b`).

   Due modelli, con le misure in `MODELLI`: lo sloop di 11 m
   (`crociera11`) e la deriva da crociera a una vela (`deriva`, vedi
   flotta3d.js). Lo scafo, l'attrezzatura e il punto da cui si guarda
   discendono da quelle misure.

   Riferimento locale: prua verso -z, dritta verso +x, alto +y, origine
   al centro della barca a pelo d'acqua. Misure in metri.

   Gli angoli della fisica (prua, boma, fiocco) sono in convenzione
   bussola relativa alla prua: un angolo `a` diventa la direzione locale
   (sin a, 0, -cos a), cioè una rotazione attorno a y di -a.            */
import * as THREE from "three";

/* Lo sbandamento della fisica va da 0 a 1 (0,62 è già «troppa tela»).
   In gradi lo si apre con una radice, così anche un lasco con poco vento
   inclina un po' l'orizzonte: 0,05 → 7°, 0,12 → 11°, 0,62 → 30°. */
export const sbandaGradi = h => Math.sign(h) * 40 * Math.pow(Math.abs(h), 0.6);

/* Le misure. `lung` lunghezza dello scafo, `baglio` mezzo baglio
   massimo, `bordo` altezza del ponte a centro barca, `cav` quanto sale
   a prua, `fondo` pescaggio dello scafo (senza chiglia). L'albero sta a
   `alberoU` della lunghezza da prua. `occhio`: dove siede chi governa,
   come frazione di lunghezza (`u`), altezza sopra il ponte e distanza
   dal centro verso sopravvento. */
export const MODELLI = {
  crociera11: { lung: 10.6, baglio: 1.85, bordo: 1.0, cav: 0.35, fondo: 0.5,
    alberoU: 0.4, alberoH: 15.6, bomaSu: 1.75, bomaL: 4.6, fiocco: true,
    tuga: true, aperta: false, battagliola: true, barraL: 1.4, roach: 0,
    occhio: { u: 0.9, su: 1.15, lato: 1.15 }, campo: 72, guarda: 0, filetti: [0.25, 0.5, 0.75] },
  deriva: { lung: 4.5, baglio: 0.82, bordo: 0.42, cav: 0.12, fondo: 0.2,
    alberoU: 0.2, alberoH: 6.0, bomaSu: 0.8, bomaL: 2.9, fiocco: false,
    tuga: false, aperta: true, battagliola: false, barraL: 1.2,
    // scafo blu con l'interno chiaro, randa con allunamento e stecche,
    // scotta e vang in vista, pala del timone: così sembra una deriva
    roach: 0.38, colori: { fuori: "#24507a", dentro: "#ece4cf", riga: "#f4efe2" }, vang: true, scottaPoppa: true,
    // seduto sul bordo vicino alla poppa, con la barra davanti e in basso
    // e i filetti in alto davanti. Nicola vuole vederli insieme: posto,
    // campo (90° in verticale), sguardo e altezza dei filetti sono
    // cercati proiettando i punti con la telecamera vera, finché la punta
    // della barra e il filetto più alto stanno entrambi nello schermo.
    occhio: { u: 0.92, su: 0.8, lato: 0.72 }, campo: 90, guarda: -0.15, prolunga: true, filetti: [0.12, 0.24, 0.36] }
};

/* Lo scafo per sezioni: mezzo baglio, cavallino del ponte e fondo
   cambiano lungo la barca; ogni sezione è una U dal trincarino di
   sinistra a quello di dritta passando per la chiglia. */
function forme(M){
  const prua = -M.lung * 0.52;
  const baglio = u => u < 0.6 ? M.baglio * Math.pow(Math.sin(u / 0.6 * Math.PI / 2), 0.7)
                              : M.baglio * (1 - 0.25 * ((u - 0.6) / 0.4) ** 2);
  const ponte = u => M.bordo + M.cav * (1 - u) ** 2;
  const fondo = u => -0.12 * M.fondo / 0.5 - M.fondo * Math.pow(Math.sin(Math.PI * Math.min(u * 1.05, 1)), 0.6);
  const z = u => prua + u * M.lung;
  return { baglio, ponte, fondo, z };
}

function creaScafo(M, F){
  const N = 28, K = 10;
  const pos = [], idx = [], dpos = [], didx = [];
  // la deriva è aperta: il piano di calpestio sta sotto il bordo
  const calpestio = u => M.aperta ? F.ponte(u) - 0.3 : F.ponte(u);
  for (let i = 0; i <= N; i++){
    const u = i / N, z = F.z(u), hb = F.baglio(u), yt = F.ponte(u), yk = F.fondo(u);
    for (let j = 0; j <= K; j++){
      const f = -Math.PI / 2 + Math.PI * j / K;
      pos.push(hb * Math.sin(f), yt - (yt - yk) * Math.pow(Math.cos(f), 1.5), z);
    }
    const w = M.aperta ? hb * 0.85 : hb;
    dpos.push(-w, calpestio(u), z, w, calpestio(u), z);
  }
  for (let i = 0; i < N; i++)
    for (let j = 0; j < K; j++){
      const a = i * (K + 1) + j, b = a + K + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  // specchio di poppa: un ventaglio sull'ultima sezione
  const c = pos.length / 3, ul = N * (K + 1);
  pos.push(0, F.ponte(1) * 0.6 + F.fondo(1) * 0.4, F.z(1));
  for (let j = 0; j < K; j++) idx.push(c, ul + j + 1, ul + j);
  idx.push(c, ul, ul + K);                  // e la parte alta, fra i due trincarini
  for (let i = 0; i < N; i++){ const a = 2 * i; didx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const gd = new THREE.BufferGeometry();
  gd.setAttribute("position", new THREE.Float32BufferAttribute(dpos, 3));
  gd.setIndex(didx); gd.computeVertexNormals();
  const gruppo = new THREE.Group();
  if (M.colori){
    // fuori colorato, dentro chiaro: un secondo guscio poco più stretto e
    // più alto sul fondo fa l'interno. Da fuori lo copre il primo, da
    // dentro si vede lui.
    gruppo.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: M.colori.fuori, side: THREE.DoubleSide })));
    const gi = g.clone(), pi = gi.attributes.position;
    for (let q = 0; q < pi.count; q++){
      const u = Math.min(1, Math.max(0, (pi.getZ(q) - F.z(0)) / M.lung));
      const yt = F.ponte(u);
      pi.setX(q, pi.getX(q) * 0.95);
      pi.setY(q, yt - (yt - pi.getY(q)) * 0.93 - 0.005);
      pi.setZ(q, pi.getZ(q) + (u > 0.97 ? -0.03 : 0));
    }
    gi.computeVertexNormals();
    gruppo.add(new THREE.Mesh(gi, new THREE.MeshLambertMaterial({ color: M.colori.dentro, side: THREE.DoubleSide })));
    // riga chiara sotto il bordo, lungo tutta la barca
    const rp = [], ri = [];
    for (let i = 0; i <= N; i++){
      const u = i / N, z = F.z(u), hb = F.baglio(u) * 1.004, yt = F.ponte(u);
      for (const s of [-1, 1]) rp.push(s * hb, yt - 0.02, z, s * hb * 0.995, yt - 0.075, z);
    }
    for (let i = 0; i < N; i++) for (const o of [0, 2]){
      const a = i * 4 + o, b = a + 4;
      ri.push(a, a + 1, b, a + 1, b + 1, b);
    }
    const gr = new THREE.BufferGeometry();
    gr.setAttribute("position", new THREE.Float32BufferAttribute(rp, 3)); gr.setIndex(ri); gr.computeVertexNormals();
    gruppo.add(new THREE.Mesh(gr, new THREE.MeshLambertMaterial({ color: M.colori.riga, side: THREE.DoubleSide })));
  } else
    gruppo.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: M.aperta ? "#e9e2cf" : "#f4f1ea", side: THREE.DoubleSide })));
  gruppo.add(new THREE.Mesh(gd, new THREE.MeshLambertMaterial({ color: M.aperta ? "#c7b48f" : "#b48a5a", side: THREE.DoubleSide })));
  const box = (w, h, l, colore, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), new THREE.MeshLambertMaterial({ color: colore }));
    m.position.set(x, y, z); gruppo.add(m);
  };
  if (M.tuga){
    box(2.3, 0.55, 3.4, "#f2efe6", 0, F.ponte(0.42) + 0.25, F.z(0.42) + 0.75);
    // pozzetto: le panche ai lati, per dare la misura da dove si guarda
    for (const s of [-1, 1]) box(0.3, 0.32, 2.6, "#a98257", s * 1.25, F.ponte(0.8) + 0.16, F.z(0.77));
  }
  if (M.aperta){
    // coperta di prua, falchette, banco e cassa della deriva
    box(M.baglio * 1.3, 0.05, M.lung * 0.2, "#efe9da", 0, F.ponte(0.1) - 0.02, F.z(0.1));
    for (const s of [-1, 1]) box(0.16, 0.06, M.lung * 0.75, "#8a6a45", s * M.baglio * 0.86, F.ponte(0.55), F.z(0.55));
    box(M.baglio * 1.7, 0.05, 0.25, "#8a6a45", 0, F.ponte(0.45) - 0.1, F.z(0.45));
    box(0.08, 0.3, 1.0, "#cfc6b0", 0, F.ponte(0.38) - 0.15, F.z(0.38));
  }
  return gruppo;
}

/* Una vela come griglia di triangoli, i vertici riscritti a ogni
   fotogramma da `forma(u, v, out)`. */
function creaVela(colore, NU = 10, NV = 12){
  const n = (NU + 1) * (NV + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  const idx = [];
  for (let j = 0; j < NV; j++)
    for (let i = 0; i < NU; i++){
      const a = j * (NU + 1) + i, b = a + NU + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  g.setIndex(idx);
  const uv = new Float32Array(n * 2);
  for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++){ const q = j * (NU + 1) + i; uv[2 * q] = i / NU; uv[2 * q + 1] = j / NV; }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: colore, side: THREE.DoubleSide, map: tela() }));
  m.userData = { NU, NV };
  m.frustumCulled = false;
  return m;
}
/* La tela: ferzi (le cuciture fra i teli) e, sulla randa con
   allunamento, le tasche delle stecche. Disegnata una volta su un canvas;
   u va lungo la corda (0 inferitura, 1 balumina), v in altezza. */
let _tela = null;
function tela(){
  if (_tela) return _tela;
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas"); c.width = 256; c.height = 512;
  const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, 256, 512);
  g.strokeStyle = "rgba(120,110,90,.35)"; g.lineWidth = 2;
  for (let k = 1; k < 9; k++){ const y = 512 - k * 57; g.beginPath(); g.moveTo(0, y + 14); g.lineTo(256, y - 14); g.stroke(); }
  g.fillStyle = "rgba(90,80,60,.45)";
  for (const v of [0.22, 0.45, 0.68, 0.86]) g.fillRect(256 * 0.62, 512 * (1 - v) - 3, 256 * 0.38, 6);
  g.strokeStyle = "rgba(90,80,60,.5)"; g.lineWidth = 6;
  g.beginPath(); g.moveTo(3, 0); g.lineTo(3, 512); g.stroke();        // gratile d'inferitura
  _tela = new THREE.CanvasTexture(c);
  _tela.colorSpace = THREE.SRGBColorSpace;
  return _tela;
}
function riscriviVela(m, forma){
  const { NU, NV } = m.userData, a = m.geometry.attributes.position, o = new THREE.Vector3();
  for (let j = 0; j <= NV; j++)
    for (let i = 0; i <= NU; i++){
      forma(i / NU, j / NV, o);
      a.setXYZ(j * (NU + 1) + i, o.x, o.y, o.z);
    }
  a.needsUpdate = true;
  m.geometry.computeVertexNormals();
}

const linea = (colore) => new THREE.LineBasicMaterial({ color: colore });
function segmenti(n, colore){
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 6), 3));
  const l = new THREE.LineSegments(g, linea(colore));
  l.frustumCulled = false;
  return l;
}

export function creaBarca(id){
  const M = MODELLI[id] || MODELLI.crociera11, F = forme(M);
  // punti fissi dell'attrezzatura
  const alberoZ = F.z(M.alberoU), piede = F.ponte(M.alberoU);
  const testaD = new THREE.Vector3(0, piede + M.alberoH, alberoZ);
  const muraF = new THREE.Vector3(0, F.ponte(0.02) + 0.1, F.z(0.015));
  const stralloTop = new THREE.Vector3(0, piede + M.alberoH * 0.88, alberoZ);
  const R = { M, F, alberoZ, piede, testaD, muraF, stralloTop,
              bomaY: piede + M.bomaSu, randaH: M.alberoH - M.bomaSu - 0.15 };

  const barca = new THREE.Group();        // posizione e prua
  const scafo = new THREE.Group();        // sbandamento e beccheggio
  barca.add(scafo);
  scafo.add(creaScafo(M, F));

  const alluminio = new THREE.MeshLambertMaterial({ color: "#c9c9c9" });
  const r0 = M.alberoH > 10 ? 0.1 : 0.05;
  const albero = new THREE.Mesh(new THREE.CylinderGeometry(r0 * 0.7, r0, M.alberoH, 8), alluminio);
  albero.position.set(0, piede + M.alberoH / 2, alberoZ);
  scafo.add(albero);

  // sartiame fisso: strallo, paterazzo (solo lo sloop), sartie, battagliola
  const sart = [muraF, stralloTop];
  const sartia = F.baglio(M.alberoU + 0.05) * 0.95;
  for (const s of [-1, 1]) sart.push(testaD, new THREE.Vector3(s * sartia, F.ponte(M.alberoU + 0.05), alberoZ + M.lung * 0.04));
  if (M.fiocco) sart.push(testaD, new THREE.Vector3(0, F.ponte(1) + 0.1, F.z(1) - 0.1));
  if (M.battagliola) for (const s of [-1, 1]){
    let prev = null;
    for (let u = 0.12; u <= 0.97; u += 0.085){
      const p = new THREE.Vector3(s * F.baglio(u) * 0.97, F.ponte(u) + 0.6, F.z(u));
      sart.push(new THREE.Vector3(p.x, F.ponte(u), p.z), p);    // candeliere
      if (prev) sart.push(prev, p);                             // draglia
      prev = p;
    }
  }
  scafo.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(sart), linea("#3a3a3a")));

  // boma e randa: la randa vive nel riferimento del boma
  const boma = new THREE.Group();
  boma.position.set(0, R.bomaY, alberoZ);
  const asta = new THREE.Mesh(new THREE.CylinderGeometry(r0 * 0.6, r0 * 0.6, M.bomaL, 6), alluminio);
  asta.rotation.x = Math.PI / 2; asta.position.z = -M.bomaL / 2;
  boma.add(asta);
  const randa = creaVela(M.fiocco ? "#f7f5ef" : "#fbf3e2");
  boma.add(randa);
  scafo.add(boma);
  // scotta (dalla varea del boma al centro dello specchio) e vang (dal
  // boma al piede d'albero): due righe che si riscrivono a ogni fotogramma
  const cime = segmenti(2, "#444");
  cime.visible = !!(M.vang || M.scottaPoppa);
  scafo.add(cime);

  const fiocco = creaVela("#f1efe8");
  fiocco.visible = M.fiocco;
  scafo.add(fiocco);

  // barra del timone, imperniata sullo specchio di poppa
  const barra = new THREE.Group();
  barra.position.set(0, F.ponte(0.98) + (M.aperta ? 0.05 : 0.35), F.z(0.98));
  const bastone = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, M.barraL),
                                 new THREE.MeshLambertMaterial({ color: "#7a5230" }));
  bastone.position.z = -M.barraL / 2;
  barra.add(bastone);
  if (M.aperta){
    // pala del timone appesa allo specchio: gira con la barra
    const pala = new THREE.Mesh(new THREE.BoxGeometry(0.03, 1.0, 0.28),
                                new THREE.MeshLambertMaterial({ color: "#e8e2d2" }));
    pala.position.set(0, -0.45, 0.16);
    const testaT = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.25, 0.18),
                                  new THREE.MeshLambertMaterial({ color: "#7a5230" }));
    testaT.position.set(0, -0.05, 0.08);
    barra.add(pala, testaT);
  }
  if (M.prolunga){
    // prolunga della barra: sulla deriva si governa seduti sul bordo, e
    // la prolunga sale dalla punta della barra verso la mano
    const pr = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.9, 5),
                              new THREE.MeshLambertMaterial({ color: "#222" }));
    pr.position.set(0.25, 0.28, -M.barraL + 0.1);
    pr.rotation.z = -1.0; pr.rotation.x = 0.4;
    barra.add(pr);
    barra.userData.prolunga = pr;
  }
  scafo.add(barra);

  // segnavento in testa d'albero: la freccia punta da dove viene il vento apparente
  const segnavento = new THREE.Group();
  segnavento.position.copy(testaD).add(new THREE.Vector3(0, 0.15, 0));
  const sv = M.alberoH > 10 ? 1 : 0.6;
  const freccia = new THREE.Mesh(new THREE.ConeGeometry(0.09 * sv, 0.5 * sv, 6),
                                 new THREE.MeshBasicMaterial({ color: "#222" }));
  freccia.rotation.x = -Math.PI / 2; freccia.position.z = -0.45 * sv;
  const coda = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.22 * sv, 0.3 * sv),
                              new THREE.MeshBasicMaterial({ color: "#e2662d" }));
  coda.position.z = 0.35 * sv;
  segnavento.add(freccia, coda);
  scafo.add(segnavento);

  // filetti: tre coppie sul fiocco (sopravvento rosso, sottovento verde)
  // e tre sulla balumina della randa. Sulla deriva senza fiocco, le
  // coppie vanno sulla randa, vicino all'albero.
  const filSopra = segmenti(3, "#d33"), filSotto = segmenti(3, "#2a2"), filBal = segmenti(3, "#e2662d");
  if (M.fiocco) scafo.add(filSopra, filSotto); else boma.add(filSopra, filSotto);
  boma.add(filBal);

  const testa = new THREE.Group();        // la testa di chi sta al timone
  testa.position.set(0, F.ponte(M.occhio.u) + M.occhio.su, F.z(M.occhio.u));
  scafo.add(testa);

  return { barca, scafo, boma, randa, fiocco, barra, segnavento, filSopra, filSotto, filBal, testa, cime, R };
}

/* Stato di una vela dai nomi della fisica (`trimState`). */
const sventa = s => s === "fileggia" || s === "lasca" || s === "stretta";
const stalla = s => s === "cazzata" || s === "stallo";

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(),
      _n = new THREE.Vector3(), _l = new THREE.Vector3(), _e = new THREE.Vector3();

/* Tre coppie di filetti: `punto(u, v, out)` dà la vela, `n` la normale
   verso sottovento, `st` lo stato della vela. Le altezze stanno nel
   modello: sulla deriva sono più basse, per vederle dal timone. */
function filetti(B, punto, n, st, t){
  const sop = B.filSopra.geometry.attributes.position, sot = B.filSotto.geometry.attributes.position;
  const o = new THREE.Vector3(), q = new THREE.Vector3(), dir = new THREE.Vector3();
  const L = B.R.M.alberoH > 10 ? 0.32 : 0.2;
  B.R.M.filetti.forEach((v, i) => {
    punto(0.15, v, o); punto(0.3, v, q);
    dir.subVectors(q, o).normalize();
    for (const [attr, segno, agitato] of [[sop, -1, sventa(st)], [sot, 1, stalla(st)]]){
      const s = o.clone().addScaledVector(n, segno * 0.04);
      const ang = agitato ? 1.1 + 0.8 * Math.sin(t * 25 + i * 1.7 + segno) : 0.08 * Math.sin(t * 19 + i);
      const e = s.clone().addScaledVector(dir, L * Math.cos(ang))
                         .add(new THREE.Vector3(0, L * Math.sin(ang), 0));
      attr.setXYZ(2 * i, s.x, s.y, s.z); attr.setXYZ(2 * i + 1, e.x, e.y, e.z);
    }
  });
  sop.needsUpdate = sot.needsUpdate = true;
}

export function aggiornaBarca(B, P, t){
  const b = P.b, k = P.k, { M } = B.R;
  B.barca.position.set(b.x, 0, b.y);
  B.barca.rotation.y = -b.h;
  // sbandamento: forza laterale verso dritta (heel > 0) = dritta giù
  B.scafo.rotation.z = -sbandaGradi(b.heel) * Math.PI / 180;
  B.scafo.rotation.x = Math.sin(t * 0.9) * 0.012 + Math.sin(t * 1.7 + 1) * 0.006;
  B.scafo.position.y = Math.sin(t * 1.1) * 0.06;

  // chi governa siede sopravvento, e passa dall'altra parte quando la
  // barca vira: il boma va a -x quando boomSide = +1, quindi sopravvento è +x
  const xs = M.occhio.lato * b.boomSide;
  B.testa.position.x += (xs - B.testa.position.x) * 0.04;
  B.barra.rotation.y = b.rudder * 0.6;          // la barra va dalla parte opposta alla virata
  const pr = B.barra.userData.prolunga;
  if (pr){ pr.position.x = 0.25 * b.boomSide; pr.rotation.z = -1.0 * b.boomSide; }
  B.segnavento.rotation.y = -b.beta;

  // ─ randa
  B.boma.rotation.y = -b.boomDraw;
  const lato = b.boomSide;                      // +x locale del boma è sottovento quando lato = +1
  const frac = k.REEF[b.reef] ?? 1;
  const H = B.R.randaH * Math.pow(frac, 0.7);
  const pancia = 0.11 * Math.sqrt(Math.max(0, 1 - b.luff));
  const sbatte = b.luff * (M.alberoH > 10 ? 0.35 : 0.18);
  const bl = M.bomaL;
  // l'allunamento: la balumina si gonfia in fuori a metà altezza
  const cordaR = v => (bl - 0.15) * (1 - v) + 0.18 * v + (M.roach || 0) * Math.sin(Math.PI * Math.pow(v, 0.8));
  const formaRanda = (u, v, o) => {
    const corda = cordaR(v);
    const c = Math.sin(Math.PI * Math.pow(u, 0.8));
    let x = lato * (pancia * corda * c + 0.12 * v * u * corda);              // pancia e svergolamento
    x += sbatte * Math.sin(9 * u - 13 * t + 3 * v) * Math.sin(Math.PI * u) * (0.4 + v);
    o.set(x, 0.05 + v * H, -u * corda);
  };
  riscriviVela(B.randa, formaRanda);
  // filetti di balumina: dritti quando la randa porta, sventolano se è stallata
  {
    const a = B.filBal.geometry.attributes.position, L = M.alberoH > 10 ? 0.35 : 0.22;
    [0.3, 0.6, 0.85].forEach((v, i) => {
      const corda = cordaR(v);
      const y = 0.05 + v * H, z = -corda;
      const st = stalla(b.stM);
      const ang = st ? 1.2 + 0.7 * Math.sin(t * 23 + i * 2) : 0.1 * Math.sin(t * 17 + i);
      a.setXYZ(2 * i, 0, y, z);
      a.setXYZ(2 * i + 1, lato * L * Math.sin(ang), y - L * Math.sin(ang * 0.5) * (st ? 1 : 0),
               z - L * Math.cos(ang));
    });
    a.needsUpdate = true;
  }

  if (B.cime.visible){
    const a = B.cime.geometry.attributes.position, by = B.R.bomaY, bz = B.R.alberoZ;
    const sul = d => [d * Math.sin(b.boomDraw), by, bz - d * Math.cos(b.boomDraw)];   // punto del boma a d dall'albero
    const p = sul(bl - 0.1), poppa = [0, B.R.F.ponte(1) + 0.05, B.R.F.z(1) - 0.05];
    const q = sul(0.55);
    a.setXYZ(0, p[0], p[1], p[2]); a.setXYZ(1, ...poppa);
    a.setXYZ(2, q[0], q[1] - 0.02, q[2]); a.setXYZ(3, 0, B.R.piede + 0.08, bz - 0.05);
    a.needsUpdate = true;
  }

  if (!M.fiocco){
    // una vela sola: i filetti d'inferitura stanno sulla randa
    filetti(B, formaRanda, _n.set(lato, 0, 0), b.stM, t);
    return;
  }

  // ─ fiocco: mura a prua, penna sullo strallo, bugna dove dice la scotta
  const su = b.spi || !b.jibFurled;
  B.fiocco.visible = su;
  B.filSopra.visible = B.filSotto.visible = su;
  if (!su) return;
  const { muraF, stralloTop } = B.R;
  const ja = b.jibDraw, piede = Math.abs(muraF.z - B.R.alberoZ) * 1.06;
  const bugna = _c.set(Math.sin(ja) * piede, -0.3, -Math.cos(ja) * piede).add(muraF);
  _a.subVectors(stralloTop, muraF); _b.subVectors(bugna, muraF);
  _n.crossVectors(_a, _b).normalize();
  if (_n.x * bugna.x < 0) _n.negate();          // la pancia va dalla parte della bugna: sottovento
  const panciaJ = 0.12 * Math.sqrt(Math.max(0, 1 - b.luffJ)), sbatteJ = b.luffJ;
  const punto = (u, v, o) => {
    _l.copy(muraF).lerp(stralloTop, v);
    _e.copy(bugna).lerp(stralloTop, v);
    const corda = _l.distanceTo(_e);
    o.copy(_l).lerp(_e, u);
    const c = Math.sin(Math.PI * Math.pow(u, 0.8));
    o.addScaledVector(_n, panciaJ * corda * c
      + sbatteJ * 0.3 * Math.sin(10 * u - 15 * t + 4 * v) * Math.sin(Math.PI * u));
    return corda;
  };
  riscriviVela(B.fiocco, punto);
  // filetti di inferitura: sopravvento si alza se la vela sventa (troppo
  // lascata o prua troppo al vento), sottovento se è troppo cazzata
  filetti(B, punto, _n, b.stJ, t);
}
