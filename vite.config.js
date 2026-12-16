import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

// Su GitHub Pages il sito sta sotto /nome-repo/, non sulla radice del dominio.
// È l'inciampo classico del primo deploy: senza questo, in produzione
// non carica niente e la console si riempie di 404.
// In locale (`npm run dev`) la base resta "/". `npm run preview` serve la
// build già fatta, che i suoi percorsi li ha scritti con /nome-repo/: deve
// usare la stessa base, o il bundle risponde 404 e il gioco non parte.
const repo = process.env.GITHUB_REPOSITORY?.split("/")[1] ?? "vela";

export default defineConfig(({ command, isPreview }) => ({
  base: command === "build" || isPreview ? `/${repo}/` : "/",
  build: {
    target: "es2022",
    outDir: "dist",
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 700,     // three.js da solo è mezzo mega: lo carica solo 3d.html
    // Due pagine: il gioco (index.html) e la prova in 3D (3d.html), che è
    // la sola a caricare three.js. Senza questo la build vede solo la prima.
    rolldownOptions: {
      input: {
        gioco: fileURLToPath(new URL("index.html", import.meta.url)),
        tre: fileURLToPath(new URL("3d.html", import.meta.url))
      }
    }
  }
}));
