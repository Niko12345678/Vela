/* LE SPORADI.
 *
 * La seconda carta vera. Per il gioco non è niente di nuovo: stesse
 * chiavi, stessa scala, stessa pipeline del Ionio. Qui si collauda solo
 * che ci si arrivi davvero — dalla tendina, dalla sessione, dal registro —
 * e che porti, boe e partenza stiano in acqua, non sugli scogli.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { runInGame } from "./harness.js";

test("la carta delle Sporadi si carica, con porti e boe in acqua libera", async () => {
  const r = await runInGame(`
    mapMode = "sporadi"; newWorld("x");
    const mare = p => -landDepth(world.islands, p.x, p.y);
    report({
      nome: world.name, terre: world.islands.map(i => i.n).filter(Boolean),
      porti: world.ports.map(p => ({ n: p.n, m: mare(p) })),
      boe: world.marks.map(p => ({ n: p.n, m: mare(p) })),
      via: mare(world.start), barca: mare(boat), da: voy && voy.from
    });
  `);
  assert.equal(r.nome, "Sporadi");
  for (const n of ["Skiathos", "Skopelos", "Alonissos", "Peristera"])
    assert.ok(r.terre.includes(n), n + " c'è");
  assert.ok(r.porti.length >= 8, "abbastanza porti per le traversate");
  assert.equal(r.boe.length, 6, "il giro ha le sue sei boe");
  for (const p of [...r.porti, ...r.boe])
    assert.ok(p.m > 100, p.n + " sta in acqua, lontano dalla costa (" + Math.round(p.m) + " m)");
  assert.ok(r.via > 100, "si parte in acqua libera");
  assert.equal(r.da, "Skiathos", "e il porto di partenza è Skiathos");
});

test("una sessione sulle Sporadi si riprende sulle Sporadi", async () => {
  const r = await runInGame(`
    mapMode = "sporadi"; newWorld("x");
    boat.x += 150;
    const s = sessioneCorrente();
    mapMode = "ionio"; newWorld("x");
    const ripresa = riprendiSessione(s);
    const strana = modoSano("atlantide");
    report({ modo: s.carta.modo, ripresa, ora: mapMode, nome: world.name, strana });
  `);
  assert.equal(r.modo, "sporadi");
  assert.ok(r.ripresa);
  assert.equal(r.ora, "sporadi", "la carta ripresa è quella salvata");
  assert.equal(r.nome, "Sporadi");
  assert.equal(r.strana, "ionio", "una carta che non esiste torna al Ionio");
});
