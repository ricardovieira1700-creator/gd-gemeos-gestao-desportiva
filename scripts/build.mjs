import { cp, mkdir, rm } from "node:fs/promises";
import { build } from "esbuild";
import { loadLocalEnvironment } from "./env.mjs";

await loadLocalEnvironment();
await rm("dist", { recursive: true, force: true });
await mkdir("dist/assets", { recursive: true });

await build({
  entryPoints: ["src/main.tsx"],
  outfile: "dist/assets/app.js",
  bundle: true,
  format: "esm",
  target: ["es2022"],
  minify: true,
  sourcemap: true,
  jsx: "automatic",
  define: {
    "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(process.env.VITE_SUPABASE_URL ?? ""),
    "import.meta.env.VITE_SUPABASE_ANON_KEY": JSON.stringify(process.env.VITE_SUPABASE_ANON_KEY ?? ""),
    "import.meta.env.PROD": "true",
    "import.meta.env.DEV": "false",
  },
  logLevel: "info",
});

await cp("index.html", "dist/index.html");
await cp("public", "dist", { recursive: true });
console.log("Aplicação criada em dist/.");
