/* Cielo, mare e isole della vista 3D. Solo disegno: legge la partita,
   non la cambia.

   Coordinate: la carta ha x verso Est e y verso Sud (vedi `dv` in
   src/sim/matematica.js); in three.js la stessa carta sta sul piano
   x–z, con z = y della carta e l'alto su +y. Un metro della carta è
   un'unità di three.js.                                                 */
import * as THREE from "three";
import { grigliaIsola } from "./terreno.js";

export const NEBBIA_LONTANO = 9000;

/* ─ cielo: una sfera che segue la telecamera, sfumata dall'orizzonte
   allo zenit, con l'alone del sole. Nessuna texture. */
export function creaCielo(sole, orizzonte, zenit){
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uSole: { value: sole }, uOr: { value: orizzonte }, uZen: { value: zenit } },
    vertexShader: `varying vec3 vD;
      void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
    fragmentShader: `uniform vec3 uSole, uOr, uZen; varying vec3 vD;
      void main(){
        float y = max(vD.y, 0.);
        vec3 c = mix(uOr, uZen, pow(y, 0.55));
        float s = max(dot(normalize(vD), uSole), 0.);
        c += vec3(1.,.92,.75) * (pow(s, 600.) * 2. + pow(s, 12.) * .18);
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
      }`
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(NEBBIA_LONTANO * 1.1, 32, 16), mat);
  // per ultimo e con il test di profondità: colora solo i pixel che mare,
  // isole e barca hanno lasciato liberi. Disegnato per primo costava un
  // riempimento intero dello schermo in più, che senza scheda video è un
  // terzo del fotogramma.
  m.renderOrder = 10; m.frustumCulled = false;
  return m;
}

/* ─ mare: un piano grande che segue la barca. L'onda è tutta nel
   fragment shader (quattro treni d'onda nella direzione del vento, che
   si spengono in lontananza per non sfarfallare), più il riflesso del
   cielo e del sole. Le raffiche sono chiazze più scure e più mosse:
   arrivano come uniform, al massimo 14 come nella simulazione. */
export const MAX_RAFFICHE = 14;
export function creaMare(sole, profondo, cielo){
  const g = [];
  for (let i = 0; i < MAX_RAFFICHE; i++) g.push(new THREE.Vector4(0, 0, 1, 0));
  const mat = new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uT: { value: 0 }, uVento: { value: new THREE.Vector2(0, 1) }, uForza: { value: 7 },
      uSole: { value: sole }, uProf: { value: profondo }, uCielo: { value: cielo },
      uCam: { value: new THREE.Vector3() }
    }]),
    vertexShader: `varying vec3 vW; varying float vRaf;
      uniform vec4 uG[${MAX_RAFFICHE}];
      #include <fog_pars_vertex>
      void main(){
        vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz;
        float raf = 0.;
        for (int i = 0; i < ${MAX_RAFFICHE}; i++){
          vec4 g = uG[i]; float dd = length(w.xz - g.xy);
          if (dd < g.z) raf = max(raf, g.w * cos(dd / g.z * 1.5708));
        }
        vRaf = raf;
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform float uT, uForza; uniform vec2 uVento;
      uniform vec3 uSole, uProf, uCielo, uCam;
      varying vec3 vW; varying float vRaf;
      #include <fog_pars_fragment>
      vec2 ruota(vec2 d, float a){ float c = cos(a), s = sin(a); return vec2(c*d.x - s*d.y, s*d.x + c*d.y); }
      vec2 onda(vec2 p, vec2 d, float k, float a, float dist){
        float att = clamp(1. - dist * k * 0.006, 0., 1.);   // le onde corte si spengono prima: niente sfarfallio
        // metà della celerità vera: a quella giusta le increspature corte
        // filavano via troppo in fretta per seguirne la direzione
        return d * (a * k * cos(dot(p, d) * k - uT * 0.5 * sqrt(9.8 * k)) * att);
      }
      void main(){
        vec2 p = vW.xz;
        float dist = length(uCam - vW);
        float raf = vRaf;
        float A = (0.25 + 0.05 * uForza) * (1. + raf * 1.6);
        // tutte le onde vanno col vento, al più 20° di lato: prima ce
        // n'erano a 70° e oltre, e l'acqua sembrava andare in tutte le
        // direzioni insieme
        vec2 gr = onda(p, uVento, 0.22, 0.34 * A, dist)
                + onda(p, ruota(uVento, 0.3), 0.41, 0.16 * A, dist)
                + onda(p, ruota(uVento, -0.25), 0.83, 0.07 * A, dist)
                + onda(p, ruota(uVento, 0.12), 1.6, 0.03 * A, dist);
        vec3 n = normalize(vec3(-gr.x, 1., -gr.y));
        vec3 v = normalize(uCam - vW);
        float fr = 0.02 + 0.98 * pow(1. - max(dot(n, v), 0.), 5.);
        vec3 c = mix(uProf * (1. - 0.3 * raf), uCielo, fr);
        vec3 r = reflect(-v, n);
        c += vec3(1., .95, .85) * pow(max(dot(r, uSole), 0.), 220.) * 1.6;
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`
  });
  mat.uniforms.uG = { value: g };
  // suddiviso solo perché le raffiche si calcolano ai vertici (170 m di
  // maglia, contro raffiche larghe da 180 a 560): per pixel costavano un
  // terzo del fotogramma su un browser senza scheda video
  const m = new THREE.Mesh(new THREE.PlaneGeometry(NEBBIA_LONTANO * 2.4, NEBBIA_LONTANO * 2.4, 128, 128), mat);
  m.rotation.x = -Math.PI / 2;
  m.frustumCulled = false;
  return m;
}

/* Aggiorna il mare: segue la telecamera a passi interi (così il disegno
   delle onde non scivola), vento e raffiche dalla partita. */
export function aggiornaMare(mare, P, cam, t, vento){
  const u = mare.material.uniforms;
  mare.position.x = Math.round(cam.x / 200) * 200;
  mare.position.z = Math.round(cam.z / 200) * 200;
  u.uT.value = t;
  u.uCam.value.copy(cam);
  // verso cui soffia, sul piano x–z (z = y della carta)
  const a = vento.from + Math.PI;
  u.uVento.value.set(Math.sin(a), -Math.cos(a));
  u.uForza.value = vento.spd;
  const g = u.uG.value;
  for (let i = 0; i < MAX_RAFFICHE; i++){
    const r = P.gusts[i];
    if (r) g[i].set(r.x, r.y, r.r, r.s); else g[i].set(0, 0, 1, 0);
  }
}

/* ─ isole: una griglia di quote per isola (terreno.js), colorata per
   quota: battigia chiara, macchia verde, roccia in alto. */
const C_SABBIA = new THREE.Color("#d9c896"), C_MACCHIA = new THREE.Color("#5f7f3e"),
      C_BOSCO = new THREE.Color("#3f5f2c"), C_ROCCIA = new THREE.Color("#8f8774"),
      C_FONDO = new THREE.Color("#2f7f8f");
export function creaIsole(world){
  const gruppo = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const tmp = new THREE.Color();
  for (const is of world.islands){
    const G = grigliaIsola(is);
    const n = G.nx * G.ny;
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    for (let j = 0; j < G.ny; j++)
      for (let i = 0; i < G.nx; i++){
        const k = j * G.nx + i, h = G.h[k];
        pos[3 * k] = G.x0 + i * G.cell; pos[3 * k + 1] = h; pos[3 * k + 2] = G.y0 + j * G.cell;
        const q = h / G.H;
        if (h < 0) tmp.copy(C_FONDO).lerp(C_SABBIA, Math.max(0, 1 + h / 4));
        else if (h < 2.5) tmp.copy(C_SABBIA);
        else if (q < 0.45) tmp.copy(C_MACCHIA).lerp(C_BOSCO, q / 0.45);
        else tmp.copy(C_BOSCO).lerp(C_ROCCIA, Math.min(1, (q - 0.45) / 0.4));
        col[3 * k] = tmp.r; col[3 * k + 1] = tmp.g; col[3 * k + 2] = tmp.b;
      }
    const idx = new Uint32Array(G.quadri.length * 6);
    for (let q = 0; q < G.quadri.length; q++){
      const k = G.quadri[q], o = q * 6;
      idx[o] = k; idx[o + 1] = k + G.nx; idx[o + 2] = k + 1;
      idx[o + 3] = k + 1; idx[o + 4] = k + G.nx; idx[o + 5] = k + G.nx + 1;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    gruppo.add(new THREE.Mesh(geo, mat));
  }
  return gruppo;
}

/* ─ boe del percorso: un cilindro giallo con una bandierina; la
   prossima da girare è arancione e più alta. */
export function creaBoe(world){
  const gruppo = new THREE.Group();
  const geo = new THREE.CylinderGeometry(1.2, 1.6, 3.5, 12);
  const asta = new THREE.CylinderGeometry(0.06, 0.06, 4, 5);
  for (const m of world.marks){
    const b = new THREE.Group();
    const corpo = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: "#f2c230" }));
    corpo.position.y = 0.8;
    const a = new THREE.Mesh(asta, new THREE.MeshLambertMaterial({ color: "#333" }));
    a.position.y = 4.5;
    b.add(corpo, a);
    b.position.set(m.x, 0, m.y);
    b.userData.corpo = corpo;
    gruppo.add(b);
  }
  return gruppo;
}
export function aggiornaBoe(boe, P, t){
  boe.children.forEach((b, i) => {
    const prossima = i === P.next;
    b.userData.corpo.material.color.set(i < P.next ? "#9a9a9a" : prossima ? "#ff6a1a" : "#f2c230");
    const s = prossima ? 2.2 : 1;
    b.scale.set(s, s, s);
    b.position.y = Math.sin(t * 1.3 + i) * 0.25;
  });
}
