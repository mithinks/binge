// Copies the web app (the folder above) into www/, which Capacitor bundles into the iPhone app.
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "../..");
const out = path.resolve(import.meta.dirname, "../www");
const FILES = [
  "index.html", "styles.css", "manifest.json", "catalog.json",
  "app.js", "store.js", "catalog.js", "config.js", "recommend.js", "native.js",
  "privacy.html", "support.html", "legal.css", "legal.js",
  "icon.svg", "icon-180.png", "icon-192.png", "icon-512.png", "icon-maskable-512.png",
];
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
for (const f of FILES) {
  const src = path.join(root, f);
  if (!fs.existsSync(src)) { console.warn(`  (skipped missing ${f})`); continue; }
  fs.copyFileSync(src, path.join(out, f));
}
console.log(`Copied ${FILES.length} web files into www/`);
