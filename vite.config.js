import { defineConfig } from "vite";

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
    assetsInlineLimit: 0
  }
}));
