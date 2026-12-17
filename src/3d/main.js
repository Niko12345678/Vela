/* Vela in 3D, versione di prova: la stessa simulazione del gioco 2D vista
   dal timone, con three.js. Punto d'ingresso di 3d.html.

   Qui stanno il ciclo, i comandi da tastiera e mouse e gli strumenti in
   HTML. La fisica è in partita.js (che usa src/sim/), il disegno in
   scena.js e barca.js.                                                  */
import * as THREE from "three";
import ionio from "../data/ionian.json" with { type: "json" };
import sporadi from "../data/sporadi.json" with { type: "json" };
import { FLOTTA3D } from "./flotta3d.js";
import { nuovaPartita, avanza, ventoQui, apparente } from "./partita.js";
import { creaCielo, creaMare, aggiornaMare, creaIsole, creaBoe, aggiornaBoe, creaScia, aggiornaScia, azzeraScia,
         NEBBIA_LONTANO } from "./scena.js";
import { creaBarca, aggiornaBarca, sbandaGradi } from "./barca.js";
import { creaGalleggianti, aggiornaGalleggianti, creaFiliVento, aggiornaFiliVento } from "./riferimenti.js";

const CARTE = { ionio, sporadi };
const D2R = Math.PI / 180, KN = 1.94384;
const $ = id => document.getElementById(id);

/* ─ qualità: quanti pixel disegna davvero la scheda video. Su uno
   schermo 4K senza accelerazione il riempimento è il collo di bottiglia,
   quindi la risoluzione interna ha un tetto in larghezza. */
const QUALITA = { bassa: 960, media: 1440, alta: 2560, piena: 1e9 };
/* Si parte alta e, se il fotogramma non regge, si scende da sé di un
   gradino alla volta. Se la scegli tu, resta quella. */
const ORDINE_Q = ["bassa", "media", "alta", "piena"];
let qualita = localStorage.getItem("vela3d.qualita") || "alta";
let qualitaScelta = !!localStorage.getItem("vela3d.qualita");

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
document.body.prepend(renderer.domElement);
function ridimensiona(){
  const w = innerWidth, h = innerHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio, QUALITA[qualita] / w));
  renderer.setSize(w, h);
  for (const c of [camTimone, camFuori]){ c.aspect = w / h; c.updateProjectionMatrix(); }
}

const scene = new THREE.Scene();
const SOLE = new THREE.Vector3(-0.55, 0.42, -0.72).normalize();     // nord-ovest, come nel 2D
const C_ORIZZ = new THREE.Color("#cfe0ea"), C_ZEN = new THREE.Color("#4f86b8");
scene.fog = new THREE.Fog(C_ORIZZ, 600, NEBBIA_LONTANO);
const cielo = creaCielo(SOLE, C_ORIZZ, C_ZEN);
scene.add(cielo);
const mare = creaMare(SOLE, new THREE.Color("#0d3d55"), new THREE.Color("#9fc2d6"));
scene.add(mare);
const scia = creaScia();
scene.add(scia);
const galleggianti = creaGalleggianti();
scene.add(galleggianti);
const fili = creaFiliVento();
scene.add(fili);
scene.add(new THREE.HemisphereLight("#dbe8f2", "#3d5a44", 1.4));
const luce = new THREE.DirectionalLight("#fff4e0", 2.2);
luce.position.copy(SOLE).multiplyScalar(1000);
scene.add(luce);

let barcaId = localStorage.getItem("vela3d.barca") in FLOTTA3D ? localStorage.getItem("vela3d.barca") : "crociera11";
let B = null;
const camTimone = new THREE.PerspectiveCamera(72, 1, 0.2, NEBBIA_LONTANO * 1.2);
function montaBarca(){
  if (B){ scene.remove(B.barca); B.barca.traverse(o => o.geometry && o.geometry.dispose()); }
  B = creaBarca(barcaId);
  scene.add(B.barca);
  B.testa.add(camTimone);
  camTimone.fov = B.R.M.campo; camTimone.updateProjectionMatrix();
  sguardo.yaw = 0; sguardo.pitch = B.R.M.guarda;
}
const camFuori = new THREE.PerspectiveCamera(55, 1, 0.5, NEBBIA_LONTANO * 1.2);
let vista = "timone";

let P = null, isole = null, boe = null;
function caricaCarta(id){
  const vecchio = P;
  montaBarca();
  P = nuovaPartita({ carta: CARTE[id], k: FLOTTA3D[barcaId].k,
                     windBase: vecchio ? vecchio.windBase : 7 });
  P.auto = vecchio ? vecchio.auto : false;
  for (const g of [isole, boe]) if (g){ scene.remove(g); g.traverse(o => o.geometry && o.geometry.dispose()); }
  isole = creaIsole(P.world); scene.add(isole);
  azzeraScia(scia);
  boe = creaBoe(P.world); scene.add(boe);
  minimappa.carta = null;
  minimappa.traccia.length = 0;
}

/* ─ comandi. I tasti tenuti contano a ogni passo, non a ogni pressione:
   la barra e le scotte si muovono finché tieni premuto. */
const giu = new Set();
const inp = { barra: 0, randa: 0, fiocco: 0, centra: false };
function leggiComandi(){
  inp.barra = (giu.has("ArrowRight") || giu.has("KeyD") ? 1 : 0) - (giu.has("ArrowLeft") || giu.has("KeyA") ? 1 : 0);
  inp.randa = (giu.has("ArrowUp") ? 1 : 0) - (giu.has("ArrowDown") ? 1 : 0);
  inp.fiocco = (giu.has("KeyW") ? 1 : 0) - (giu.has("KeyS") ? 1 : 0);
  inp.centra = giu.has("Space");
  if (!inp.randa && rotella) inp.randa = Math.sign(rotella);
}
let pausa = false;
addEventListener("keydown", e => {
  if (e.target.closest && e.target.closest("select,input")) return;
  if (e.code.startsWith("Arrow") || e.code === "Space") e.preventDefault();
  giu.add(e.code);
  if (e.repeat) return;
  if (e.code === "KeyV"){ vista = vista === "timone" ? "fuori" : "timone"; sguardo.yaw = 0; sguardo.pitch = vista === "timone" ? B.R.M.guarda : 0; }
  if (e.code === "KeyT"){ P.auto = !P.auto; avviso(P.auto ? "Vele automatiche" : "Vele a mano"); }
  if (e.code === "KeyX"){ P.b.reef = (P.b.reef + 1) % P.k.REEF.length;
    avviso(P.b.reef ? P.b.reef + (P.b.reef > 1 ? " mani" : " mano") + " di terzaroli" : "Tutta randa"); }
  if (e.code === "KeyP") pausa = !pausa;
  if (e.code === "KeyH") $("aiuto").classList.toggle("on");
  if (e.code === "KeyM") ingrandisciMinimappa();
  if (e.code === "Equal" || e.code === "NumpadAdd") zoomMinimappa(-1);
  if (e.code === "Minus" || e.code === "NumpadSubtract") zoomMinimappa(1);
});
addEventListener("keyup", e => giu.delete(e.code));
addEventListener("blur", () => giu.clear());

/* ─ sguardo libero: trascina col mouse per girare la testa, doppio clic
   per tornare a guardare a prua. In vista esterna gira attorno alla barca. */
const sguardo = { yaw: 0, pitch: 0, dist: 34 };
let trascina = null;
renderer.domElement.addEventListener("pointerdown", e => { trascina = { x: e.clientX, y: e.clientY }; renderer.domElement.setPointerCapture(e.pointerId); });
renderer.domElement.addEventListener("pointermove", e => {
  if (!trascina) return;
  sguardo.yaw -= (e.clientX - trascina.x) * 0.005;
  sguardo.pitch = Math.max(-1.2, Math.min(1.45, sguardo.pitch - (e.clientY - trascina.y) * 0.005));
  trascina = { x: e.clientX, y: e.clientY };
});
renderer.domElement.addEventListener("pointerup", () => trascina = null);
renderer.domElement.addEventListener("dblclick", () => { sguardo.yaw = 0; sguardo.pitch = vista === "timone" ? B.R.M.guarda : 0; });
/* ─ rotella: la scotta della randa. Rotella verso di te = cazza (tiri la
   scotta), via da te = lasca, 3° a scatto. Lo scatto non sposta la vela
   di colpo: si accumula e la scotta corre alla velocità di sempre (il
   winch cazza piano se c'è vento nella vela). Con Maiusc, da fuori, la
   rotella allontana e avvicina la telecamera. Sopra la carta piccola la
   rotella resta lo zoom della carta. */
let rotella = 0;                                   // radianti ancora da cazzare (+) o lascare (−)
renderer.domElement.addEventListener("wheel", e => {
  e.preventDefault();
  if (e.shiftKey && vista === "fuori"){
    sguardo.dist = Math.max(14, Math.min(160, sguardo.dist * ((e.deltaY || e.deltaX) > 0 ? 1.1 : 0.9)));
    return;
  }
  if (P.auto){ P.auto = false; avviso("Vele a mano"); }
  const scatti = Math.sign(e.deltaY) * Math.min(3, Math.max(1, Math.abs(e.deltaY) / 100));
  rotella = Math.max(-40 * D2R, Math.min(40 * D2R, rotella + scatti * 3 * D2R));
}, { passive: false });

function aggiornaCamera(){
  if (vista === "timone"){
    B.testa.rotation.set(sguardo.pitch, sguardo.yaw, 0, "YXZ");
    return camTimone;
  }
  const b = P.b, a = b.h + Math.PI - sguardo.yaw, el = 0.28 + sguardo.pitch * 0.5;
  const d = sguardo.dist * B.R.M.lung / 10.6;      // la deriva si guarda più da vicino
  camFuori.position.set(b.x + Math.sin(a) * d * Math.cos(el), 1.5 + d * Math.sin(Math.max(el, 0.03)),
                        b.y - Math.cos(a) * d * Math.cos(el));
  camFuori.lookAt(b.x, B.R.M.alberoH * 0.32, b.y);
  return camFuori;
}

/* ─ strumenti in HTML: costano niente alla scheda video */
let avvisoT = 0;
function avviso(t){ $("avviso").textContent = t; avvisoT = 3; }
const COLORE_STATO = { ottima: "#7fc47a", aperta: "#7fc47a", lasca: "#e8b13d", cazzata: "#e8b13d",
                       fileggia: "#e2662d", stallo: "#e2662d", stretta: "#e2662d", avvolto: "#888" };
const NOME_STATO = { ottima: "ok", aperta: "tutta aperta", lasca: "troppo lascata", cazzata: "troppo cazzata",
                     fileggia: "fileggia", stallo: "stallo", stretta: "prua al vento" };
const gradi = a => Math.round(((a * 180 / Math.PI) % 360 + 360) % 360).toString().padStart(3, "0") + "°";
function strumenti(){
  const b = P.b, w = ventoQui(P), ap = apparente(P, w);
  const sp = Math.hypot(b.vx, b.vy) * KN;
  $("vel").textContent = sp.toFixed(1);
  $("prua").textContent = gradi(b.h);
  $("awa").textContent = Math.round(Math.abs(ap.beta) * 180 / Math.PI) + "° " + (ap.beta >= 0 ? "dritta" : "sinistra");
  $("aws").textContent = (ap.spd * KN).toFixed(0) + " kn";
  $("tws").textContent = (w.spd * KN).toFixed(0) + " kn da " + gradi(w.from);
  $("sbanda").textContent = Math.round(Math.abs(sbandaGradi(b.heel))) + "°";
  const vela = (id, ang, st) => {
    const el = $(id);
    el.querySelector("b").textContent = Math.round(ang * 180 / Math.PI) + "°";
    const s = el.querySelector("i");
    s.textContent = NOME_STATO[st] || st || "";
    s.style.color = COLORE_STATO[st] || "#ccc";
  };
  vela("randa", b.trim, b.stM);
  $("fiocco").style.display = P.k.SAIL_JIB ? "" : "none";
  if (P.k.SAIL_JIB) vela("fiocco", b.jib, b.stJ);
  quadrante(w, ap);
  $("barraind").style.left = (50 + b.rudderCmd * 46) + "%";
  $("auto").style.display = P.auto ? "inline" : "none";
  if (P.msgT > 0 && P.msg && $("avviso").textContent !== P.msg){ avviso(P.msg); }
}

/* ─ quadrante del vento: la barca vista dall'alto con la prua in su, la
   freccia lunga è il vento reale e quella corta l'apparente, tutte e due
   puntate da dove soffia verso dove va. È quello che dall'acqua è
   difficile capire, e che dalla carta 2D si vedeva a colpo d'occhio. */
function quadrante(w, ap){
  const cv = $("quadrante"), g = cv.getContext("2d"), S = cv.width, c = S / 2, b = P.b;
  g.clearRect(0, 0, S, S);
  g.strokeStyle = "rgba(243,234,212,.35)"; g.lineWidth = 1;
  g.beginPath(); g.arc(c, c, c - 3, 0, 7); g.stroke();
  // settori di bolina (45° per lato): lì dentro la barca non va
  g.fillStyle = "rgba(226,102,45,.18)";
  const rel = w.from - b.h;                        // da dove viene, rispetto alla prua
  g.beginPath(); g.moveTo(c, c);
  g.arc(c, c, c - 3, rel - Math.PI / 2 - Math.PI / 4, rel - Math.PI / 2 + Math.PI / 4); g.fill();
  // scafo
  g.fillStyle = "#f3ead4"; g.beginPath();
  g.moveTo(c, c - 14); g.quadraticCurveTo(c + 7, c, c + 4, c + 12); g.lineTo(c - 4, c + 12);
  g.quadraticCurveTo(c - 7, c, c, c - 14); g.fill();
  const freccia = (ang, L, colore, sp) => {
    const dx = Math.sin(ang), dy = -Math.cos(ang);              // verso cui punta "da dove viene"
    const x0 = c + dx * (c - 6), y0 = c + dy * (c - 6), x1 = x0 - dx * L, y1 = y0 - dy * L;
    g.strokeStyle = g.fillStyle = colore; g.lineWidth = sp;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    const px = -dy, py = dx;
    g.beginPath(); g.moveTo(x1 - dx * 6, y1 - dy * 6); g.lineTo(x1 + px * 5, y1 + py * 5); g.lineTo(x1 - px * 5, y1 - py * 5); g.fill();
  };
  freccia(rel, c * 0.62, "#9fd0ff", 3);            // vento reale
  freccia(ap.beta, c * 0.42, "#e8b13d", 2);        // vento apparente
}

/* ─ carta piccola in un angolo, nord in alto. Si ingrandisce con la
   rotella sopra la carta, con + e − (anche i pulsanti) e con M diventa
   grande il doppio. Disegna la traccia degli ultimi chilometri e una
   linea davanti alla barca lunga quanto la strada di un minuto: lì si
   vede come ci si muove davvero, scarroccio compreso. */
const SCALE_MM = [300, 600, 1200, 2500, 5000, 10000, 20000, 40000];   // raggio in metri
const minimappa = { el: $("minimappa"), carta: null, n: 0, traccia: [],
                    z: Math.max(0, Math.min(SCALE_MM.length - 1, +(localStorage.getItem("vela3d.zoom") ?? 4))),
                    grande: localStorage.getItem("vela3d.grande") === "1" };
function zoomMinimappa(d){
  minimappa.z = Math.max(0, Math.min(SCALE_MM.length - 1, minimappa.z + d));
  localStorage.setItem("vela3d.zoom", minimappa.z);
  disegnaMinimappa();
}
function ingrandisciMinimappa(si = !minimappa.grande){
  minimappa.grande = si; localStorage.setItem("vela3d.grande", si ? "1" : "0");
  const S = si ? 360 : 180;
  minimappa.el.width = minimappa.el.height = S;
  $("mm").classList.toggle("grande", si);
  disegnaMinimappa();
}
$("minimappa").addEventListener("wheel", e => { e.preventDefault(); zoomMinimappa(e.deltaY > 0 ? 1 : -1); }, { passive: false });
$("mmpiu").addEventListener("click", () => zoomMinimappa(-1));
$("mmmeno").addEventListener("click", () => zoomMinimappa(1));
$("mmgrande").addEventListener("click", () => ingrandisciMinimappa());
function disegnaMinimappa(){
  const cv = minimappa.el, g = cv.getContext("2d"), S = cv.width, R = SCALE_MM[minimappa.z], b = P.b;
  const sc = S / (2 * R), tx = x => (x - b.x) * sc + S / 2, ty = y => (y - b.y) * sc + S / 2;
  const tr = minimappa.traccia;
  if (!tr.length || Math.hypot(b.x - tr[tr.length - 1].x, b.y - tr[tr.length - 1].y) > 8){
    tr.push({ x: b.x, y: b.y });
    if (tr.length > 1500) tr.shift();
  }
  g.fillStyle = "#12506d"; g.fillRect(0, 0, S, S);
  g.fillStyle = "#8fb26b";
  for (const is of P.world.islands){
    if (is.x1 < b.x - R || is.x0 > b.x + R || is.y1 < b.y - R || is.y0 > b.y + R) continue;
    g.beginPath();
    for (let i = 0; i < is.p.length; i += 2) g.lineTo(tx(is.p[i]), ty(is.p[i + 1]));
    g.fill();
  }
  // traccia: dove sei passato
  g.strokeStyle = "rgba(243,234,212,.55)"; g.lineWidth = 1.5; g.setLineDash([3, 3]);
  g.beginPath(); for (const q of tr) g.lineTo(tx(q.x), ty(q.y)); g.lineTo(S / 2, S / 2); g.stroke();
  g.setLineDash([]);
  P.world.marks.forEach((m, i) => {
    g.fillStyle = i === P.next ? "#ff6a1a" : i < P.next ? "#999" : "#f2c230";
    g.beginPath(); g.arc(tx(m.x), ty(m.y), i === P.next ? 4 : 2.5, 0, 7); g.fill();
  });
  // dove vai: la strada di un minuto (almeno 12 pixel, se ti muovi)
  const sp = Math.hypot(b.vx, b.vy);
  if (sp > 0.1){
    const L = Math.max(12, sp * 60 * sc);
    g.strokeStyle = "#7fc47a"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(S / 2, S / 2); g.lineTo(S / 2 + b.vx / sp * L, S / 2 + b.vy / sp * L); g.stroke();
  }
  // il vento: freccia in alto a destra che soffia dove soffia
  const w = ventoQui(P), wa = w.from + Math.PI, wx = S - 22, wy = 22;
  g.strokeStyle = "#9fd0ff"; g.lineWidth = 2; g.beginPath();
  g.moveTo(wx - Math.sin(wa) * 12, wy + Math.cos(wa) * 12); g.lineTo(wx + Math.sin(wa) * 12, wy - Math.cos(wa) * 12); g.stroke();
  g.beginPath(); g.arc(wx + Math.sin(wa) * 12, wy - Math.cos(wa) * 12, 3, 0, 7); g.fillStyle = "#9fd0ff"; g.fill();
  // la barca
  g.save(); g.translate(S / 2, S / 2); g.rotate(b.h);
  g.fillStyle = "#fff"; g.beginPath(); g.moveTo(0, -7); g.lineTo(4, 5); g.lineTo(-4, 5); g.fill();
  g.restore();
  // scala: un quarto del lato, in metri o miglia vere (la carta è 1:6)
  const m = R / 2, mi = m * 6 / 1852;
  g.fillStyle = "#f3ead4"; g.font = "10px monospace";
  g.fillRect(8, S - 12, S / 4, 2);
  g.fillText(mi >= 1 ? mi.toFixed(mi < 10 ? 1 : 0) + " mi" : Math.round(mi * 1852 / 10) * 10 + " m", 8, S - 16);
}

/* ─ comandi a dito. Accesi dove non c'è una tastiera (come nel 2D). I
   pulsanti «tieni» fanno quello che fa un tasto tenuto premuto, gli
   altri quello che fa un tasto premuto una volta: passano dagli stessi
   eventi della tastiera, così i comandi restano in un posto solo. */
const SE_TOCCO = "ontouchstart" in window || matchMedia("(pointer: coarse)").matches;
if (SE_TOCCO){
  document.body.classList.add("tocco");
  const tasto = (tipo, code) => dispatchEvent(new KeyboardEvent(tipo, { code }));
  for (const el of document.querySelectorAll("#tocco [data-tieni]")){
    const code = el.dataset.tieni;
    const giu_ = e => { e.preventDefault(); el.setPointerCapture?.(e.pointerId); el.classList.add("on"); tasto("keydown", code); };
    const su = () => { if (!el.classList.contains("on")) return; el.classList.remove("on"); tasto("keyup", code); };
    el.addEventListener("pointerdown", giu_);
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) el.addEventListener(ev, su);
    el.addEventListener("contextmenu", e => e.preventDefault());
  }
  for (const el of document.querySelectorAll("#tocco [data-premi]"))
    el.addEventListener("pointerdown", e => {
      e.preventDefault(); tasto("keydown", el.dataset.premi); tasto("keyup", el.dataset.premi);
    });
  $("timp").addEventListener("pointerdown", e => { e.preventDefault(); document.body.classList.toggle("impon"); });
  $("aiuto").addEventListener("click", () => $("aiuto").classList.remove("on"));
  // doppio tocco: dritto a prua (dblclick non arriva sempre dai telefoni)
  let ultimoTocco = 0;
  renderer.domElement.addEventListener("pointerdown", e => {
    if (e.pointerType !== "touch") return;
    if (e.timeStamp - ultimoTocco < 300){ sguardo.yaw = 0; sguardo.pitch = vista === "timone" ? B.R.M.guarda : 0; }
    ultimoTocco = e.timeStamp;
  });
}
function aggiornaTocco(){
  if (!SE_TOCCO) return;
  const j = !!P.k.SAIL_JIB;
  for (const id of ["tfioccol", "tfioccosu", "tfioccogiu"]) $(id).style.display = j ? "" : "none";
  $("tauto").classList.toggle("on", !!P.auto);
}

/* ─ impostazioni */
$("carta").addEventListener("change", e => caricaCarta(e.target.value));
$("vento").addEventListener("input", e => { P.windBase = +e.target.value; $("ventov").textContent = (+e.target.value).toFixed(1) + " m/s"; });
$("qualita").value = qualita;
$("qualita").addEventListener("change", e => { qualita = e.target.value; qualitaScelta = true; localStorage.setItem("vela3d.qualita", qualita); ridimensiona(); });
$("riparti").addEventListener("click", () => caricaCarta($("carta").value));
for (const [id, v] of Object.entries(FLOTTA3D)) $("barca").add(new Option(v.nome, id));
$("barca").value = barcaId;
$("barca").addEventListener("change", e => {
  barcaId = e.target.value; localStorage.setItem("vela3d.barca", barcaId);
  caricaCarta($("carta").value);
});
addEventListener("resize", ridimensiona);

/* ─ il ciclo */
let ultimo = performance.now(), tVis = 0, fps = 0, fpsN = 0, fpsT = 0, lenti = 0;
function fotogramma(ora){
  const dt = Math.min((ora - ultimo) / 1000, 0.1); ultimo = ora;
  leggiComandi();
  if (!pausa){
    const prima = P.b.trim, passi = P.passi;
    avanza(P, inp, dt);
    // quanto della rotella è stato fatto (cazzare stringe il boma: trim
    // cala). Se la scotta è già a fondo corsa non si muove: si lascia stare.
    if (rotella && P.passi > passi){
      const fatto = prima - P.b.trim, resta = rotella - fatto;
      rotella = fatto !== 0 && Math.sign(resta) === Math.sign(rotella) ? resta : 0;
    }
  }
  tVis += dt;
  aggiornaBarca(B, P, tVis);
  aggiornaBoe(boe, P, tVis);
  aggiornaScia(scia, P, B.R.M.lung, B.R.M.baglio);
  const cam = aggiornaCamera();
  const pc = cam.getWorldPosition(new THREE.Vector3());
  cielo.position.copy(pc);
  aggiornaMare(mare, P, pc, tVis);
  aggiornaGalleggianti(galleggianti, P, tVis);
  aggiornaFiliVento(fili, ventoQui(P), pc, pausa ? 0 : dt);
  renderer.render(scene, cam);
  strumenti();
  aggiornaTocco();
  if (++minimappa.n % 6 === 0) disegnaMinimappa();
  if (avvisoT > 0 && (avvisoT -= dt) <= 0) $("avviso").textContent = "";
  fpsN++; fpsT += dt;
  if (fpsT > 1){
    fps = Math.round(fpsN / fpsT); fpsN = 0; fpsT = 0; $("fps").textContent = fps + " fps";
    lenti = fps < 28 && !pausa && !document.hidden ? lenti + 1 : 0;
    const i = ORDINE_Q.indexOf(qualita);
    if (lenti >= 3 && !qualitaScelta && i > 0){
      qualita = ORDINE_Q[i - 1]; $("qualita").value = qualita; ridimensiona(); lenti = 0;
      avviso("Qualità abbassata a «" + qualita + "» per tenere il gioco fluido");
    }
  }
  requestAnimationFrame(fotogramma);
}

caricaCarta("ionio");
ridimensiona();
ingrandisciMinimappa(minimappa.grande);
$("caricamento").remove();
window.VELA3D = { get P(){ return P; }, renderer, scene };     // per le prove dalla console
requestAnimationFrame(fotogramma);
