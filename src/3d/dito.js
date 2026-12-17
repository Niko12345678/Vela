/* Comandi a dito della vista 3D, gli stessi del gioco 2D (game.js, «le
   manopole delle scotte» e il pad del timone), così chi gioca dal
   telefono trova le stesse mani.

   - Timone: un pad orizzontale. Dove metti il pomo sta la barra, a
     destra la prua va a dritta; vicino al centro si incastra sul dritto;
     doppio tocco = barra al centro. Senza dito il pomo segue la barra
     (tasti, rotella, vele automatiche non la toccano ma l'avviso sì).
   - Scotte: manopole da girare. Sono un verricello: in senso ORARIO si
     cazza, due giri interi vanno da tutta cazzata a tutta lascata. La
     manopola non ha uno stato suo: legge e scrive `b.trim` e `b.jib`.
     L'anello esterno è la corsa della scotta con la fascia verde buona.

   Qui sta solo il dito e il disegno; lo stato è quello di `P.b`.        */
const D2R = Math.PI / 180, R2D = 180 / Math.PI, TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const SNAP = 0.05, POMO = 22, DOPPIO_MS = 320;
const GIRI = 2, ARCO = GIRI * 360, MORTO = 13;
const A0 = 135, ARC = 270;

export function montaDito({ P, avviso }){
  const stato = { timone: { id: null, ultimo: -1e9 }, manopole: [] };

  // ─ il timone
  const pad = document.getElementById("dtimone"), pomo = pad.querySelector(".pomo");
  const mezzo = () => Math.max(1, pad.getBoundingClientRect().width / 2 - POMO);
  const leggi = e => {
    const r = pad.getBoundingClientRect();
    const q = clamp((e.clientX - (r.left + r.width / 2)) / mezzo(), -1, 1);
    P().b.rudderCmd = Math.abs(q) <= SNAP ? 0 : q;
  };
  pad.addEventListener("pointerdown", e => {
    e.preventDefault();
    const st = stato.timone;
    if (e.timeStamp - st.ultimo <= DOPPIO_MS){       // doppio tocco: dritta
      st.ultimo = -1e9; P().b.rudderCmd = 0; avviso("Barra dritta"); return;
    }
    st.ultimo = e.timeStamp; st.id = e.pointerId;
    pad.setPointerCapture?.(e.pointerId); pad.classList.add("attivo"); leggi(e);
  });
  pad.addEventListener("pointermove", e => { if (stato.timone.id === e.pointerId){ e.preventDefault(); leggi(e); } });
  const mollaT = e => { if (stato.timone.id === null || stato.timone.id === e.pointerId){ stato.timone.id = null; pad.classList.remove("attivo"); } };
  for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) pad.addEventListener(ev, mollaT);

  // ─ le manopole
  const defs = [
    { el: document.getElementById("dranda"), nome: () => "RANDA",
      leggi: b => b.trim, scrivi: (b, v) => { b.trim = v; }, corsa: () => 90 * D2R,
      finestra: b => b.wM, stato: b => b.stM },
    { el: document.getElementById("dfiocco"), nome: () => "FIOCCO",
      leggi: b => b.jib, scrivi: (b, v) => { b.jib = v; }, corsa: () => 80 * D2R,
      finestra: b => b.wJ, stato: b => b.stJ }
  ];
  for (const m of defs){
    m.cv = m.el.querySelector("canvas"); m.ang = null; m.dito = null; m.firma = "";
    const centro = e => { const r = m.el.getBoundingClientRect(); return { x: e.clientX - (r.left + r.width / 2), y: e.clientY - (r.top + r.height / 2) }; };
    m.el.addEventListener("pointerdown", e => {
      e.preventDefault(); m.dito = e.pointerId;
      m.el.setPointerCapture?.(e.pointerId); m.el.classList.add("attivo");
      const d = centro(e); m.ang = Math.atan2(d.y, d.x) * R2D;
      const p = P(); if (p.auto){ p.auto = false; avviso("Vele a mano"); }
    });
    m.el.addEventListener("pointermove", e => {
      if (m.dito !== e.pointerId) return;
      e.preventDefault();
      const d = centro(e), a = Math.atan2(d.y, d.x) * R2D;
      if (m.ang !== null && Math.hypot(d.x, d.y) > MORTO){
        let dg = a - m.ang; if (dg > 180) dg -= 360; else if (dg < -180) dg += 360;
        const b = P().b, c = m.corsa();
        m.scrivi(b, clamp(m.leggi(b) - dg / ARCO * c, 0, c));   // orario (dg > 0) cazza
      }
      m.ang = a;
    });
    const molla = e => { if (m.dito === null || m.dito === e.pointerId){ m.dito = null; m.ang = null; m.el.classList.remove("attivo"); } };
    for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) m.el.addEventListener(ev, molla);
    stato.manopole.push(m);
  }

  // ─ a ogni fotogramma: pomo dove sta la barra, manopole ridisegnate se cambiano
  return function aggiorna(){
    const p = P(), b = p.b;
    pomo.style.transform = "translate(" + (clamp(b.rudderCmd, -1, 1) * mezzo()).toFixed(1) + "px,0)";
    const fiocco = !!p.k.SAIL_JIB;
    defs[1].el.style.display = fiocco ? "" : "none";
    for (const m of defs) if (m.el.style.display !== "none") disegna(m, b, p.auto);
  };
}

function disegna(m, b, auto){
  const el = m.cv, lato = Math.round(el.clientWidth || 96);
  if (lato < 10) return;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const v = m.leggi(b), corsa = m.corsa(), W = m.finestra(b), st = m.stato(b);
  const u = clamp(v / corsa, 0, 1);
  const firma = [lato, u.toFixed(4), st, auto ? 1 : 0, m.dito !== null ? 1 : 0, W ? [W.lo, W.hi, W.opt, W.maxT].map(x => x.toFixed(3)).join(",") : ""].join("|");
  if (firma === m.firma) return;
  m.firma = firma;
  if (el.width !== Math.round(lato * dpr)){ el.width = el.height = Math.round(lato * dpr); }
  const g = el.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, lato, lato);
  const cx = lato / 2, cy = lato / 2, R = lato / 2 - 1;
  const A = q => (A0 + ARC * clamp(q, 0, 1)) * D2R;
  const arco = (r, q0, q1, col, sp) => { if (q1 <= q0) return; g.beginPath(); g.lineWidth = sp; g.strokeStyle = col; g.arc(cx, cy, r, A(q0), A(q1)); g.stroke(); };
  const raggio = (q, r0, r1, col, sp) => {
    const a = A(q), c = Math.cos(a), s = Math.sin(a);
    g.beginPath(); g.lineWidth = sp; g.strokeStyle = col; g.moveTo(cx + c * r0, cy + s * r0); g.lineTo(cx + c * r1, cy + s * r1); g.stroke();
  };
  for (let i = 0; i <= 36; i++){
    const grossa = i % 6 === 0;
    raggio(i / 36, R - 1 - (grossa ? 8 : 5), R - 1, grossa ? "rgba(243,234,212,.45)" : "rgba(243,234,212,.22)", grossa ? 1.6 : 1);
  }
  const ra = R - 12;
  if (W && W.maxT > 0){
    const q = x => clamp(x / W.maxT, 0, 1);
    arco(ra, 0, q(W.lo), "rgba(226,102,45,.26)", 5);
    arco(ra, q(W.lo), q(W.hi), "rgba(127,196,122,.45)", 5);
    arco(ra, q(W.hi), 1, "rgba(232,177,61,.28)", 5);
    raggio(q(W.opt), ra - 3, ra + 3, "rgba(127,196,122,.95)", 1.4);
  }
  raggio(u, ra - 6, ra + 6, "#f3ead4", 2.6);
  // il corpo, che gira due giri interi
  const ri = R * 0.56;
  g.beginPath(); g.fillStyle = "rgba(14,50,70,.98)"; g.arc(cx, cy, ri, 0, TAU); g.fill();
  g.beginPath(); g.lineWidth = 1; g.strokeStyle = m.dito !== null ? "#e2662d" : "rgba(243,234,212,.3)"; g.arc(cx, cy, ri, 0, TAU); g.stroke();
  const fi = (-90 - ARCO * u) * D2R;
  g.beginPath(); g.fillStyle = auto ? "#e8b13d" : "#f3ead4";
  g.arc(cx + Math.cos(fi) * ri * 0.6, cy + Math.sin(fi) * ri * 0.6, ri * 0.17, 0, TAU); g.fill();
  g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#f3ead4";
  g.font = Math.round(lato * 0.15) + "px ui-monospace,monospace";
  g.fillText(Math.round(v * R2D) + "°", cx, cy);
  g.font = "8px ui-monospace,monospace"; g.fillStyle = auto ? "#e8b13d" : "rgba(243,234,212,.6)";
  g.fillText(auto ? "AUTO" : m.nome(), cx, cy + R * 0.82);
}
