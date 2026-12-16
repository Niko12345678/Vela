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

/* ─ mare: un piano grande che segue la barca. Le onde sono tutte nel
   fragment shader: quattro treni d'onda orientati col vento, che si
   spengono dove i pixel non bastano a disegnarli, più il riflesso del
   cielo e del sole.

   Il mare è FERMO: onde, chiazze e schiuma stanno ferme nello spazio.
   Tre tentativi di mare in movimento (onde alla celerità vera, a metà,
   a un ottavo, raffiche che scorrono a metà del vento) hanno dato tutti
   la stessa impressione a Nicola: «l'acqua va velocissima e al
   contrario». Con tutto fermo, l'unica cosa che si muove è la barca.
   Le raffiche non si disegnano più sull'acqua: andavano alla deriva più
   veloci della deriva stessa. Restano nella fisica. */
export function creaMare(sole, profondo, cielo){
  const mat = new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
      uT: { value: 0 }, uVento: { value: new THREE.Vector2(0, 1) }, uForza: { value: 7 },
      uSole: { value: sole }, uProf: { value: profondo }, uCielo: { value: cielo },
      uCam: { value: new THREE.Vector3() }
    }]),
    vertexShader: `varying vec3 vW;
      #include <fog_pars_vertex>
      void main(){
        vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz;
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `uniform float uT, uForza; uniform vec2 uVento;
      uniform vec3 uSole, uProf, uCielo, uCam;
      varying vec3 vW;
      #include <fog_pars_fragment>
      // le celle vanno riportate vicino all'origine (mod 289) prima di sin():
      // la carta è a chilometri dall'origine e sin() di numeri così grandi,
      // in float32, dà valori legati fra loro: chiazze lisce al posto
      // delle ondine. Ripetere ogni 289 celle non si vede.
      float hash(vec2 c){ c = mod(c, 289.); return fract(sin(dot(c, vec2(127.1, 311.7))) * 43758.5453); }
      float rumore(vec2 x){
        vec2 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y);
      }
      vec2 ruota(vec2 d, float a){ float c = cos(a), s = sin(a); return vec2(c*d.x - s*d.y, s*d.x + c*d.y); }
      /* Quanto mare copre un pixel, in metri. Lo si ricava dalle derivate
         sullo schermo: vicino alla barca pochi centimetri, a cento metri,
         guardando radente dal timone, diversi metri. Un'onda più corta di
         quattro pixel non si può disegnare: se la si disegna lo stesso
         (prima la si spegneva solo con la distanza, troppo tardi) diventa
         un moiré che corre veloce e all'indietro — come le ruote dei carri
         nei film. Era quello che Nicola vedeva: "l'acqua va velocissima e
         va al contrario". */
      float pixel;
      vec2 onda(vec2 p, vec2 d, float k, float a, float dist){
        float att = clamp(1.5 - pixel * k * 1.2, 0., 1.);   // via prima di arrivare a 4 pixel per onda
        return d * (a * k * cos(dot(p, d) * k) * att);
      }
      void main(){
        vec2 p = vW.xz;
        pixel = length(fwidth(p));
        float dist = length(uCam - vW);
        /* Riferimenti fermi sull'acqua. Onde fatte solo di sinusoidi sono
           uguali dappertutto, e allora non si vede se è la barca che va o
           l'acqua che scorre. Due cose ancorate al mare danno la misura:
           chiazze di mare più o meno mosso (rumore fisso, ~40 m) e le
           creste di schiuma, ferme, che la barca si lascia dietro. */
        float mosso = 0.55 + 0.9 * rumore(p * 0.025);
        float A = (0.25 + 0.05 * uForza) * mosso;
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
        vec3 c = mix(uProf * (1.08 - 0.16 * mosso), uCielo, fr);
        // creste: celle di 7 × 4 m allineate al vento, in ognuna al più
        // una macchia bianca allungata di traverso, che nasce e svanisce.
        // Più vento, più creste.
        vec2 tr = vec2(-uVento.y, uVento.x);
        vec2 q = vec2(dot(p, uVento), dot(p, tr)) / vec2(7., 4.);
        vec2 cel = floor(q), f = fract(q) - 0.5;
        float h = hash(cel);
        float dens = clamp((uForza - 2.5) / 9., 0.2, 0.55) * mosso;   // anche col vento leggero qualche cresta: è il riferimento fermo per capire come ci si muove
        vec2 o = vec2(hash(cel + 3.1), hash(cel + 7.7)) - 0.5;
        float d = length((f - o * 0.5) * vec2(2.6, 1.));
        float vita = 0.6 + 0.4 * h;
        float schiuma = step(h, dens) * smoothstep(0.17, 0.03, d + 0.09 * rumore(p * 1.7)) * vita
                      * clamp(1.6 - pixel * 1.2, 0., 1.);   // creste di 4 m: via quando un pixel ne copre uno
        c = mix(c, vec3(0.93, 0.95, 0.96), schiuma * 0.85);
        // ondine ferme vicino alla barca: righe chiare e scure di ~60 cm
        // di traverso al vento, irregolari. Guardando in basso dal timone
        // le onde lunghe quasi non cambiano colore all'acqua; queste sì, e
        // scorrendo verso poppa dicono quanto in fretta si va.
        float fase = dot(p, uVento) * 10. + 5. * rumore(vec2(dot(p, uVento) * 0.5, dot(p, tr) * 0.35));
        float rig = 0.5 + 0.5 * sin(fase);
        rig *= rig * (0.4 + rumore(p * 0.6));       // creste più strette, a tratti
        c *= 1. + (rig - 0.3) * 0.32 * clamp(1.5 - pixel * 12., 0., 1.);   // via prima del moiré
        vec3 r = reflect(-v, n);
        c += vec3(1., .95, .85) * pow(max(dot(r, uSole), 0.), 220.) * 1.6;
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(NEBBIA_LONTANO * 2.4, NEBBIA_LONTANO * 2.4), mat);
  m.rotation.x = -Math.PI / 2;
  m.frustumCulled = false;
  return m;
}

/* Aggiorna il mare: segue la telecamera a passi interi (così il disegno
   delle onde non scivola), vento e raffiche dalla partita. */
export function aggiornaMare(mare, P, cam, t){
  const u = mare.material.uniforms;
  mare.position.x = Math.round(cam.x / 200) * 200;
  mare.position.z = Math.round(cam.z / 200) * 200;
  u.uT.value = t;
  u.uCam.value.copy(cam);
  /* Il verso delle onde è quello del vento IMPOSTATO, fisso, mai quello
     del momento. Era questo il guaio dell'«acqua velocissima e al
     contrario»: il vento del momento gira di qualche grado (oscillazioni
     e raffiche), e le onde sono cos(p·d·k) con p in coordinate della
     carta, dove la barca sta a chilometri dall'origine. Girare d di un
     millesimo di radiante, a 4 km, sposta il disegno di metri: il mare
     intero scorreva a decine di metri al secondo, in un verso che
     dipendeva da come girava il vento. */
  const a = P.windDirBase + Math.PI;           // verso cui soffia, sul piano x–z (z = y della carta)
  u.uVento.value.set(Math.sin(a), -Math.cos(a));
  u.uForza.value = P.windBase;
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

/* ─ scia: una striscia di schiuma che parte dalla poppa e resta dove la
   barca è passata. È il riferimento più chiaro che ci sia del proprio
   moto sull'acqua: si allarga, sbiadisce e si apre a V come quella del
   2D. I punti si prendono ogni metro e mezzo, al più 80. */
const SCIA_N = 80;
export function creaScia(){
  const pos = new Float32Array(SCIA_N * 2 * 3), alfa = new Float32Array(SCIA_N * 2);
  const lato = new Float32Array(SCIA_N * 2);
  for (let i = 0; i < SCIA_N; i++){ lato[2 * i] = -1; lato[2 * i + 1] = 1; }
  const idx = [];
  for (let i = 0; i < SCIA_N - 1; i++){ const a = 2 * i; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("alfa", new THREE.BufferAttribute(alfa, 1));
  g.setAttribute("lato", new THREE.BufferAttribute(lato, 1));
  g.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]),
    vertexShader: `attribute float alfa, lato; varying float vA, vL; varying vec2 vP;
      #include <fog_pars_vertex>
      void main(){ vA = alfa; vL = lato; vP = position.xz; vec4 mvPosition = modelViewMatrix * vec4(position, 1.);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `varying float vA, vL; varying vec2 vP;
      #include <fog_pars_fragment>
      // hash senza sin(): la carta è a chilometri dall'origine e sin() di
      // numeri così grandi, in float32, dà valori legati fra loro (chiazze
      // lisce al posto delle ondine). Questo (Dave Hoskins) regge.
      float hash(vec2 c){ vec3 p3 = fract(vec3(c.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      void main(){
        // schiuma ai bordi (le due onde della V) e rada al centro, rotta a chiazze
        float bordo = 0.3 + 0.7 * pow(abs(vL), 3.);
        float rotta = 0.55 + 0.45 * hash(floor(vP * 1.3));
        gl_FragColor = vec4(0.94, 0.96, 0.97, vA * bordo * rotta);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`
  });
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false; m.renderOrder = 1;
  m.userData.punti = [];
  return m;
}
export function aggiornaScia(scia, P, lung, baglio){
  const b = P.b, pt = scia.userData.punti;
  const sp = Math.hypot(b.vx, b.vy);
  const fx = Math.sin(b.h), fy = -Math.cos(b.h);
  const x = b.x - fx * lung * 0.5, y = b.y - fy * lung * 0.5;   // lo specchio di poppa
  if (sp > 0.2 && (!pt.length || Math.hypot(x - pt[0].x, y - pt[0].y) > 1.5))
    pt.unshift({ x, y, s: Math.min(1, sp / 3) });
  if (pt.length > SCIA_N) pt.length = SCIA_N;
  const pos = scia.geometry.attributes.position, al = scia.geometry.attributes.alfa;
  for (let i = 0; i < SCIA_N; i++){
    const a = pt[Math.min(i, pt.length - 1)] || { x, y, s: 0 };
    const q = pt[Math.min(i + 1, pt.length - 1)] || a;
    let dx = a.x - q.x, dy = a.y - q.y; const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
    const t = i / SCIA_N, w = baglio * 0.45 + i * 0.09;          // si apre man mano
    const vis = i < pt.length - 1 ? 0.6 * a.s * (1 - t) ** 1.5 : 0;
    pos.setXYZ(2 * i, a.x - dy * w, 0.04, a.y + dx * w);
    pos.setXYZ(2 * i + 1, a.x + dy * w, 0.04, a.y - dx * w);
    al.setX(2 * i, vis); al.setX(2 * i + 1, vis);
  }
  pos.needsUpdate = al.needsUpdate = true;
}
export function azzeraScia(scia){ scia.userData.punti.length = 0; }
