/* Riferimenti per capire come ci si muove e da dove viene il vento.

   Dal timone il mare da solo dice poco: le onde sono uguali dappertutto e
   l'occhio non sa se è la barca che va o l'acqua che scorre. Qui due cose:

   - galleggianti: chiazze di schiuma e qualche gavitello arancione FERMI
     sull'acqua. Stanno un po' sopra la superficie, quindi passano accanto
     allo scafo con la parallasse delle cose vere: si vede quanto in fretta
     e da che parte si va (scarroccio compreso).
   - fili di vento: righe chiare sottili nell'aria che volano col vento
     REALE. Dalla barca in moto si vedono andare col vento apparente, come
     lo sentiresti in faccia. Non esistono in mare, ma sono la cosa che
     nella prova si capiva meno.

   I galleggianti dipendono solo dalla cella della carta (hash intero, in
   JavaScript): ripassando nello stesso punto si ritrovano uguali.        */
import * as THREE from "three";

const CELLA = 9, RAGGIO = 110;                       // metri
const MAX_SCH = 400, MAX_GAV = 40;

function hash(i, j, s){
  let h = (i * 374761393 + j * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function creaGalleggianti(){
  const gruppo = new THREE.Group();
  const sch = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 10).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: "#eef3f3", transparent: true, opacity: 0.6, depthWrite: false }), MAX_SCH);
  sch.renderOrder = 1; sch.frustumCulled = false;
  const gav = new THREE.InstancedMesh(new THREE.SphereGeometry(0.28, 10, 6),
    new THREE.MeshLambertMaterial({ color: "#ff7a1f" }), MAX_GAV);
  gav.frustumCulled = false;
  gruppo.add(sch, gav);
  gruppo.userData = { sch, gav };
  return gruppo;
}

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), V = new THREE.Vector3(), SU = new THREE.Vector3(0, 1, 0);
export function aggiornaGalleggianti(g, P, t){
  const { sch, gav } = g.userData, b = P.b;
  const ci = Math.floor(b.x / CELLA), cj = Math.floor(b.y / CELLA), n = Math.ceil(RAGGIO / CELLA);
  let ns = 0, ng = 0;
  for (let j = cj - n; j <= cj + n; j++)
    for (let i = ci - n; i <= ci + n; i++){
      const h = hash(i, j, 1);
      if (h > 0.5) continue;
      const x = (i + hash(i, j, 2)) * CELLA, y = (j + hash(i, j, 3)) * CELLA;
      if ((x - b.x) ** 2 + (y - b.y) ** 2 > RAGGIO * RAGGIO) continue;
      const onda = Math.sin(t * 1.4 + h * 40) * 0.06;
      if (h < 0.012 && ng < MAX_GAV){
        M.compose(V.set(x, 0.12 + onda, y), Q.identity(), S.set(1, 1, 1));
        gav.setMatrixAt(ng++, M);
      } else if (ns < MAX_SCH){
        // chiazze allungate a caso, da 0,25 a 0,9 m, appena sopra l'acqua
        const r = 0.25 + 0.65 * hash(i, j, 4);
        Q.setFromAxisAngle(SU, hash(i, j, 5) * 6.28);
        M.compose(V.set(x, 0.07 + onda * 0.3, y), Q, S.set(r, 1, r * (0.35 + 0.4 * hash(i, j, 6))));
        sch.setMatrixAt(ns++, M);
      }
    }
  sch.count = ns; gav.count = ng;
  sch.instanceMatrix.needsUpdate = gav.instanceMatrix.needsUpdate = true;
}

/* ─ fili di vento: N segmenti in un cubo che segue la camera. Ognuno vola
   col vento reale; quando esce dal cubo rientra dall'altra parte, e per
   non vederli sparire di colpo sbiadiscono verso il bordo. */
const FILI = 240, LATO = 70;
export function creaFiliVento(){
  const pos = new Float32Array(FILI * 2 * 3), coda = new Float32Array(FILI * 2);
  for (let i = 0; i < FILI; i++) coda[2 * i + 1] = 1;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("coda", new THREE.BufferAttribute(coda, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uCam: { value: new THREE.Vector3() }, uForza: { value: 0 } },
    vertexShader: `attribute float coda; uniform vec3 uCam; varying float vA;
      void main(){
        float d = length(position.xz - uCam.xz);
        vA = (1. - coda) * smoothstep(${(LATO / 2).toFixed(1)}, ${(LATO * 0.28).toFixed(1)}, d) * smoothstep(2., 6., d);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `uniform float uForza; varying float vA;
      void main(){ gl_FragColor = vec4(1., 1., 1., vA * uForza); }`
  });
  const m = new THREE.LineSegments(g, mat);
  m.frustumCulled = false; m.renderOrder = 2;
  const p = [];
  for (let i = 0; i < FILI; i++)
    p.push({ x: (Math.random() - 0.5) * LATO, y: (Math.random() - 0.5) * LATO, z: 0.6 + Math.random() * 9 });
  m.userData.p = p;                                 // posizioni rispetto alla camera, in metri
  m.userData.cam = null;
  return m;
}
const avvolgi = v => v - LATO * Math.round(v / LATO);
export function aggiornaFiliVento(fili, w, cam, dt){
  const p = fili.userData.p, pos = fili.geometry.attributes.position;
  const a = w.from + Math.PI, vx = Math.sin(a) * w.spd, vy = -Math.cos(a) * w.spd;
  // la camera si è spostata: i fili restano fermi nell'aria, quindi in
  // coordinate della camera si spostano al contrario
  const prima = fili.userData.cam || cam;
  const mx = cam.x - prima.x, my = cam.z - prima.z;
  fili.userData.cam = cam.clone();
  const L = 0.25 + w.spd * 0.18;                     // più vento, righe più lunghe
  for (let i = 0; i < p.length; i++){
    const q = p[i];
    q.x = avvolgi(q.x + vx * dt - mx); q.y = avvolgi(q.y + vy * dt - my);
    const X = cam.x + q.x, Z = cam.z + q.y;
    pos.setXYZ(2 * i, X, q.z, Z);
    pos.setXYZ(2 * i + 1, X - Math.sin(a) * L, q.z, Z + Math.cos(a) * L);
  }
  pos.needsUpdate = true;
  fili.material.uniforms.uCam.value.copy(cam);
  fili.material.uniforms.uForza.value = Math.min(0.7, 0.3 + w.spd * 0.04);
}
