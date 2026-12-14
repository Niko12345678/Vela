/* src/sim/ — la simulazione pura.
 *
 * Tre cose da difendere. Che si possa importare da sola, come modulo vero,
 * senza harness né DOM finto: è il nodo che teneva tutto dentro game.js.
 * Che resti pura (CLAUDE.md, regola 3): niente DOM, niente Date, niente
 * Math.random, nessun import da render/ o ui/. E che dica esattamente le
 * stesse cose che il gioco vede attraverso i suoi involucri, barca per
 * barca: se le due strade si separano, una delle due ha smesso di essere
 * la simulazione.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import * as SIM from "../src/sim/index.js";
import { runInGame } from "./harness.js";

const here = dirname(fileURLToPath(import.meta.url));
const DIR = join(here, "..", "src", "sim");
const FLOTTA = JSON.parse(readFileSync(join(here, "..", "src", "data", "barche.json"), "utf8"));

test("src/sim resta puro: niente DOM, orologio, caso né import da fuori", () => {
  const vietati = [
    [/\bdocument\b|\bwindow\b|\blocalStorage\b|\bgetComputedStyle\b/, "DOM"],
    [/\bDate\b|\bperformance\b|\brequestAnimationFrame\b/, "orologio"],
    [/Math\.random/, "Math.random"],
    [/\bglobalThis\b/, "globalThis"]
  ];
  const file = readdirSync(DIR).filter(f => f.endsWith(".js"));
  assert.ok(file.length >= 3, "src/sim/ deve contenere i moduli estratti");
  for (const f of file) {
    // i commenti possono parlare di ciò che il codice non deve fare
    const codice = readFileSync(join(DIR, f), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    for (const [re, cosa] of vietati)
      assert.ok(!re.test(codice), `${f} usa ${cosa}`);
    for (const [, da] of codice.matchAll(/\bfrom\s+["']([^"']+)["']/g))
      assert.ok(da.startsWith("./"), `${f} importa ${da}: src/sim importa solo da sé`);
    assert.ok(!/\bimport\s*\(/.test(codice), `${f} usa un import dinamico`);
  }
});

test("la barca è un argomento: due scafi nello stesso istante, senza toccarli", () => {
  const kG = Object.freeze({ ...FLOTTA.barche.gozzo.k });
  const kC = Object.freeze({ ...FLOTTA.barche.crociera11.k });
  const g = SIM.polarSolve(kG, 90, 7), c = SIM.polarSolve(kC, 90, 7);
  assert.ok(c.v > g.v, `lo sloop deve battere il gozzo al traverso (${c.v} contro ${g.v})`);
  assert.ok(g.sco > c.sco, "il gozzo scarroccia più dello sloop");
  // chiamato di nuovo dopo l'altro scafo, il primo risultato non cambia
  assert.deepEqual(SIM.polarSolve(kG, 90, 7), g);
});

test("il gioco e src/sim dicono gli stessi numeri, per ogni barca", async () => {
  const r = await runInGame(`
    const out = {};
    for (const id of Object.keys(FLOTTA.barche)) {
      setBarca(id);
      out[id] = { p: [polarSolve(45, 7), polarSolve(150, 11)],
                  t: [bestTrim(0.7, 90*D2R, false), bestTrim(-2.4, 80*D2R, true)],
                  a: [aeroC(0.4, false), sailAback(1.1, 0.3)] };
    }
    report(out);
  `);
  for (const [id, b] of Object.entries(FLOTTA.barche)) {
    const k = b.k;
    assert.deepEqual(r[id], {
      p: [SIM.polarSolve(k, 45, 7), SIM.polarSolve(k, 150, 11)],
      t: [SIM.bestTrim(k, 0.7, 90 * SIM.D2R, false), SIM.bestTrim(k, -2.4, 80 * SIM.D2R, true)],
      a: [SIM.aeroC(k, 0.4, false), SIM.sailAback(k, 1.1, 0.3)]
    }, `la barca ${id} vede numeri diversi nel gioco e in src/sim`);
  }
});
