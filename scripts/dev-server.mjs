import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { context } from "esbuild";
import { loadLocalEnvironment } from "./env.mjs";

await loadLocalEnvironment();
const outputDirectory = path.resolve("dist/assets");
let assetFiles = new Map();

const compiler = await context({
  entryPoints: ["src/main.tsx"],
  outfile: path.join(outputDirectory, "app.js"),
  bundle: true,
  format: "esm",
  target: ["es2022"],
  sourcemap: "inline",
  jsx: "automatic",
  write: false,
  define: {
    "import.meta.env.VITE_VAPID_PUBLIC_KEY": JSON.stringify(process.env.VITE_VAPID_PUBLIC_KEY ?? ""),
    "import.meta.env.VITE_SUPABASE_URL": JSON.stringify(process.env.VITE_SUPABASE_URL ?? ""),
    "import.meta.env.VITE_SUPABASE_ANON_KEY": JSON.stringify(process.env.VITE_SUPABASE_ANON_KEY ?? ""),
    "import.meta.env.PROD": "false",
    "import.meta.env.DEV": "true",
  },
  plugins: [{
    name: "capture-output-files",
    setup(build) {
      build.onEnd((result) => {
        if (result.errors.length === 0) {
          assetFiles = new Map(
            (result.outputFiles ?? []).map((file) => ["/assets/" + path.basename(file.path), file.contents]),
          );
          console.log("Aplicação compilada.");
        }
      });
    },
  }],
  logLevel: "info",
});

await compiler.watch();

const publicTypes = new Map([
  ["/manifest.webmanifest", "application/manifest+json"],
  ["/sw.js", "text/javascript; charset=utf-8"],
  ["/icon.svg", "image/svg+xml"],
  ["/gd-gemeos-logo.png", "image/png"],
  ["/favicon.ico", "image/x-icon"],
  ["/apple-touch-icon.png", "image/png"],
  ["/safari-pinned-tab.svg", "image/svg+xml"],
  ...[32, 64, 180, 192, 512].map(size => [`/gd-app-icon-${size}.png`, "image/png"]),
]);

const server = createServer(async (request, response) => {
  if (request.method !== "GET") {
    response.writeHead(405).end("Método não permitido");
    return;
  }

  const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
  if (assetFiles.has(pathname)) {
    const type = pathname.endsWith(".css") ? "text/css; charset=utf-8" : "text/javascript; charset=utf-8";
    response.writeHead(200, { "content-type": type, "cache-control": "no-store" }).end(assetFiles.get(pathname));
    return;
  }

  if (publicTypes.has(pathname)) {
    try {
      const file = await readFile(path.join("public", pathname.slice(1)));
      response.writeHead(200, { "content-type": publicTypes.get(pathname), "cache-control": "no-store" }).end(file);
    } catch {
      response.writeHead(404).end("Não encontrado");
    }
    return;
  }

  try {
    const html = await readFile("index.html", "utf8");
    response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }).end(html);
  } catch {
    response.writeHead(500).end("Não foi possível carregar a aplicação.");
  }
});

const port = Number(process.env.PORT ?? 5173);
server.listen(port, "127.0.0.1", () => {
  console.log("GD Gémeos disponível em http://localhost:" + port);
});

process.on("SIGINT", async () => {
  server.close();
  await compiler.dispose();
  process.exit(0);
});
