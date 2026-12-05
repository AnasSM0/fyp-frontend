// Copies the MediaPipe WASM runtime from node_modules into public/mediapipe/wasm/
// so the face detector can load offline (no CDN). Idempotent; runs on postinstall,
// predev and prebuild.
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(root, "node_modules", "@mediapipe", "tasks-vision", "wasm");
const dest = path.join(root, "public", "mediapipe", "wasm");

if (!existsSync(src) || !statSync(src).isDirectory()) {
  console.error(
    `copy-mediapipe-assets: source folder not found: ${src}\nRun "npm install" first (needs @mediapipe/tasks-vision).`,
  );
  process.exit(1);
}

mkdirSync(dest, { recursive: true });
const files = readdirSync(src).filter((f) => statSync(path.join(src, f)).isFile());
for (const f of files) copyFileSync(path.join(src, f), path.join(dest, f));
console.log(`copy-mediapipe-assets: copied ${files.length} files to public/mediapipe/wasm/`);
