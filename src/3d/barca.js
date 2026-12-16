/* La barca della vista 3D: scafo, albero, randa, fiocco, sartiame,
   barra, filetti e segnavento. Solo disegno: tutto quello che si muove
   lo dice lo stato della fisica (`P.b`).

   Riferimento locale: prua verso -z, dritta verso +x, alto +y, origine
   al centro della barca a pelo d'acqua. Misure in metri, per uno sloop
   di 11 m come `crociera11`.

   Gli angoli della fisica (prua, boma, fiocco) sono in convenzione
   bussola relativa alla prua: un angolo `a` diventa la direzione locale
   (sin a, 0, -cos a), cioè una rotazione attorno a y di -a.            */
import * as THREE from "three";

/* Lo sbandamento della fisica va da 0 a 1 (0,62 è già «troppa tela»).
   In gradi lo si apre con una radice, così anche un lasco con poco vento
   inclina un po' l'orizzonte: 0,05 → 7°, 0,12 → 11°, 0,62 → 30°. */
export const sbandaGradi = h => Math.sign(h) * 40 * Math.pow(Math.abs(h), 0.6);

/* Lo scafo per sezioni: mezzo baglio, cavallino del ponte e fondo
   cambiano lungo la barca; ogni sezione è una U dal trincarino di
   sinistra a quello di dritta passando per la chiglia. */
const LUNG = 10.6, PRUA_Z = -5.5;
function baglio(u){ return u < 0.6 ? 1.85 * Math.pow(Math.sin(u / 0.6 * Math.PI / 2), 0.7)
                                   : 1.85 * (1 - 0.25 * ((u - 0.6) / 0.4) ** 2); }
export function ponte(u){ return 1.0 + 0.35 * (1 - u) ** 2; }
function fondo(u){ return -0.12 - 0.5 * Math.pow(Math.sin(Math.PI * Math.min(u * 1.05, 1)), 0.6); }
export const zDaU = u => PRUA_Z + u * LUNG;

function creaScafo(){
  const N = 28, M = 10;
  const pos = [], idx = [], dpos = [], didx = [];
  for (let i = 0; i <= N; i++){
    const u = i / N, z = zDaU(u), hb = baglio(u), yt = ponte(u), yk = fondo(u);
    for (let j = 0; j <= M; j++){
      const f = -Math.PI / 2 + Math.PI * j / M;
      pos.push(hb * Math.sin(f), yt - (yt - yk) * Math.pow(Math.cos(f), 1.5), z);
    }
    dpos.push(-hb, yt, z, hb, yt, z);
  }
  for (let i = 0; i < N; i++)
    for (let j = 0; j < M; j++){
      const a = i * (M + 1) + j, b = a + M + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  // specchio di poppa: un ventaglio sull'ultima sezione
  const c = pos.length / 3, ul = N * (M + 1);
  pos.push(0, ponte(1) * 0.6 + fondo(1) * 0.4, zDaU(1));
  for (let j = 0; j < M; j++) idx.push(c, ul + j + 1, ul + j);
  for (let i = 0; i < N; i++){ const a = 2 * i; didx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }

  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const gd = new THREE.BufferGeometry();
  gd.setAttribute("position", new THREE.Float32BufferAttribute(dpos, 3));
  gd.setIndex(didx); gd.computeVertexNormals();
  const gruppo = new THREE.Group();
  gruppo.add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: "#f4f1ea", side: THREE.DoubleSide })));
  gruppo.add(new THREE.Mesh(gd, new THREE.MeshLambertMaterial({ color: "#b48a5a", side: THREE.DoubleSide })));
  // tuga
  const tuga = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.55, 3.4),
                              new THREE.MeshLambertMaterial({ color: "#f2efe6" }));
  tuga.position.set(0, ponte(0.42) + 0.25, -0.6);
  gruppo.add(tuga);
  // pozzetto: le panche ai lati, per dare la misura da dove si guarda
  for (const s of [-1, 1]){
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.32, 2.6),
                             new THREE.MeshLambertMaterial({ color: "#a98257" }));
    p.position.set(s * 1.25, ponte(0.8) + 0.16, 2.9);
    gruppo.add(p);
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
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: colore, side: THREE.DoubleSide }));
  m.userData = { NU, NV };
  m.frustumCulled = false;
  return m;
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

/* Punti fissi dell'attrezzatura. */
const ALBERO_Z = -1.3, ALBERO_H = 15.6;
const PIEDE_Y = ponte(0.4);
const TESTA = new THREE.Vector3(0, PIEDE_Y + ALBERO_H, ALBERO_Z);
const MURA_F = new THREE.Vector3(0, ponte(0.02) + 0.1, -5.35);       // mura del fiocco, a prua
const STRALLO_TOP = new THREE.Vector3(0, PIEDE_Y + ALBERO_H * 0.88, ALBERO_Z);
const BOMA_Y = PIEDE_Y + 1.75, BOMA_L = 4.6;          // sopra la testa di chi governa
export const OCCHIO = new THREE.Vector3(0, ponte(0.9) + 1.15, 4.0);   // seduto al timone

export function creaBarca(){
  const barca = new THREE.Group();        // posizione e prua
  const scafo = new THREE.Group();        // sbandamento e beccheggio
  barca.add(scafo);
  scafo.add(creaScafo());

  const legno = new THREE.MeshLambertMaterial({ color: "#c9c9c9" });
  const albero = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, ALBERO_H, 8), legno);
  albero.position.set(0, PIEDE_Y + ALBERO_H / 2, ALBERO_Z);
  scafo.add(albero);

  // sartiame fisso: strallo, paterazzo, sartie, battagliola
  const sart = [
    MURA_F, STRALLO_TOP,
    TESTA, new THREE.Vector3(0, ponte(1) + 0.1, zDaU(1) - 0.1),
    TESTA, new THREE.Vector3(1.75, ponte(0.5), -0.9),
    TESTA, new THREE.Vector3(-1.75, ponte(0.5), -0.9)
  ];
  for (const s of [-1, 1]){
    let prev = null;
    for (let u = 0.12; u <= 0.97; u += 0.085){
      const p = new THREE.Vector3(s * baglio(u) * 0.97, ponte(u) + 0.6, zDaU(u));
      sart.push(new THREE.Vector3(p.x, ponte(u), p.z), p);      // candeliere
      if (prev) sart.push(prev, p);                             // draglia
      prev = p;
    }
  }
  scafo.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(sart), linea("#3a3a3a")));

  // boma e randa: la randa vive nel riferimento del boma
  const boma = new THREE.Group();
  boma.position.set(0, BOMA_Y, ALBERO_Z);
  const asta = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, BOMA_L, 6), legno);
  asta.rotation.x = Math.PI / 2; asta.position.z = -BOMA_L / 2;
  boma.add(asta);
  const randa = creaVela("#f7f5ef");
  boma.add(randa);
  scafo.add(boma);

  const fiocco = creaVela("#f1efe8");
  scafo.add(fiocco);

  // barra del timone
  const barra = new THREE.Group();
  barra.position.set(0, ponte(0.97) + 0.35, zDaU(0.97));
  const bastone = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 1.4),
                                 new THREE.MeshLambertMaterial({ color: "#7a5230" }));
  bastone.position.z = -0.7;
  barra.add(bastone);
  scafo.add(barra);

  // segnavento in testa d'albero: la freccia punta da dove viene il vento apparente
  const segnavento = new THREE.Group();
  segnavento.position.copy(TESTA).add(new THREE.Vector3(0, 0.15, 0));
  const freccia = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.5, 6),
                                 new THREE.MeshBasicMaterial({ color: "#222" }));
  freccia.rotation.x = -Math.PI / 2; freccia.position.z = -0.45;
  const coda = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.22, 0.3),
                              new THREE.MeshBasicMaterial({ color: "#e2662d" }));
  coda.position.z = 0.35;
  segnavento.add(freccia, coda);
  scafo.add(segnavento);

  // filetti: tre coppie sul fiocco (sopravvento rosso, sottovento verde)
  // e tre sulla balumina della randa
  const filSopra = segmenti(3, "#d33"), filSotto = segmenti(3, "#2a2"), filBal = segmenti(3, "#e2662d");
  scafo.add(filSopra, filSotto);
  boma.add(filBal);

  const testa = new THREE.Group();        // la testa di chi sta al timone
  testa.position.copy(OCCHIO);
  scafo.add(testa);

  return { barca, scafo, boma, randa, fiocco, barra, segnavento, filSopra, filSotto, filBal, testa };
}

/* Stato di una vela dai nomi della fisica (`trimState`). */
const sventa = s => s === "fileggia" || s === "lasca" || s === "stretta";
const stalla = s => s === "cazzata" || s === "stallo";

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(),
      _n = new THREE.Vector3(), _l = new THREE.Vector3(), _e = new THREE.Vector3();

export function aggiornaBarca(B, P, t){
  const b = P.b, k = P.k;
  B.barca.position.set(b.x, 0, b.y);
  B.barca.rotation.y = -b.h;
  // sbandamento: forza laterale verso dritta (heel > 0) = dritta giù
  B.scafo.rotation.z = -sbandaGradi(b.heel) * Math.PI / 180;
  B.scafo.rotation.x = Math.sin(t * 0.9) * 0.012 + Math.sin(t * 1.7 + 1) * 0.006;
  B.scafo.position.y = Math.sin(t * 1.1) * 0.06;

  // chi governa siede sopravvento, e passa dall'altra parte quando la
  // barca vira: il boma va a -x quando boomSide = +1, quindi sopravvento è +x
  const xs = 1.15 * b.boomSide;
  B.testa.position.x += (xs - B.testa.position.x) * Math.min(1, 0.04);
  B.barra.rotation.y = b.rudder * 0.6;          // la barra va dalla parte opposta alla virata
  B.segnavento.rotation.y = -b.beta;

  // ─ randa
  B.boma.rotation.y = -b.boomDraw;
  const lato = b.boomSide;                      // +x locale del boma è sottovento quando lato = +1
  const frac = k.REEF[b.reef] ?? 1;
  const H = (ALBERO_H - 1.6) * Math.pow(frac, 0.7);
  const pancia = 0.11 * Math.sqrt(Math.max(0, 1 - b.luff));
  const sbatte = b.luff;
  riscriviVela(B.randa, (u, v, o) => {
    const corda = (BOMA_L - 0.15) * (1 - v) + 0.18 * v;
    const c = Math.sin(Math.PI * Math.pow(u, 0.8));
    let x = lato * (pancia * corda * c + 0.12 * v * u * corda);              // pancia e svergolamento
    x += sbatte * 0.35 * Math.sin(9 * u - 13 * t + 3 * v) * Math.sin(Math.PI * u) * (0.4 + v);
    o.set(x, 0.05 + v * H, -u * corda);
  });
  // filetti di balumina: dritti quando la randa porta, sventolano se è stallata
  {
    const a = B.filBal.geometry.attributes.position;
    const va = [0.3, 0.6, 0.85];
    va.forEach((v, i) => {
      const corda = (BOMA_L - 0.15) * (1 - v) + 0.18 * v;
      const y = 0.05 + v * H, z = -corda;
      const st = stalla(b.stM);
      const ang = st ? 1.2 + 0.7 * Math.sin(t * 23 + i * 2) : 0.1 * Math.sin(t * 17 + i);
      a.setXYZ(2 * i, 0, y, z);
      a.setXYZ(2 * i + 1, lato * 0.3 * Math.sin(ang), y - 0.3 * Math.sin(ang * 0.5) * (st ? 1 : 0),
               z - 0.35 * Math.cos(ang));
    });
    a.needsUpdate = true;
  }

  // ─ fiocco: mura a prua, penna sullo strallo, bugna dove dice la scotta
  const su = b.spi || !b.jibFurled;
  B.fiocco.visible = su;
  B.filSopra.visible = B.filSotto.visible = su;
  if (!su) return;
  const ja = b.jibDraw;
  const bugna = _c.set(Math.sin(ja) * 4.3, -0.3, -Math.cos(ja) * 4.3).add(MURA_F);
  _a.subVectors(STRALLO_TOP, MURA_F); _b.subVectors(bugna, MURA_F);
  _n.crossVectors(_a, _b).normalize();
  if (_n.x * bugna.x < 0) _n.negate();          // la pancia va dalla parte della bugna: sottovento
  const panciaJ = 0.12 * Math.sqrt(Math.max(0, 1 - b.luffJ)), sbatteJ = b.luffJ;
  const punto = (u, v, o) => {
    _l.copy(MURA_F).lerp(STRALLO_TOP, v);
    _e.copy(bugna).lerp(STRALLO_TOP, v);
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
  const sop = B.filSopra.geometry.attributes.position, sot = B.filSotto.geometry.attributes.position;
  const o = new THREE.Vector3(), q = new THREE.Vector3(), dir = new THREE.Vector3();
  [0.25, 0.5, 0.75].forEach((v, i) => {
    punto(0.15, v, o); punto(0.3, v, q);
    dir.subVectors(q, o).normalize();
    for (const [attr, segno, agitato] of [[sop, -1, sventa(b.stJ)], [sot, 1, stalla(b.stJ)]]){
      const s = o.clone().addScaledVector(_n, segno * 0.04);
      const ang = agitato ? 1.1 + 0.8 * Math.sin(t * 25 + i * 1.7 + segno) : 0.08 * Math.sin(t * 19 + i);
      const e = s.clone().addScaledVector(dir, 0.32 * Math.cos(ang))
                         .add(new THREE.Vector3(0, 0.32 * Math.sin(ang), 0));
      attr.setXYZ(2 * i, s.x, s.y, s.z); attr.setXYZ(2 * i + 1, e.x, e.y, e.z);
    }
  });
  sop.needsUpdate = sot.needsUpdate = true;
}
