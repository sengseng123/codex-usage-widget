import { cp, mkdir } from "node:fs/promises";

const root = new URL("../", import.meta.url);
await mkdir(new URL("dist/renderer", root), { recursive: true });
await mkdir(new URL("dist/assets", root), { recursive: true });
await cp(new URL("src/renderer/index.html", root), new URL("dist/renderer/index.html", root));
await cp(new URL("src/renderer/styles.css", root), new URL("dist/renderer/styles.css", root));
await cp(new URL("assets/icon.svg", root), new URL("dist/assets/icon.svg", root));
