import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = new URL("../", import.meta.url);
const input = new URL("assets/icon.svg", root);
const buildOutput = new URL("build/icon.png", root);
const runtimeOutput = new URL("dist/assets/icon.png", root);

await mkdir(new URL("build", root), { recursive: true });
await sharp(fileURLToPath(input))
  .resize(512, 512)
  .png()
  .toFile(fileURLToPath(buildOutput));
await sharp(fileURLToPath(input))
  .resize(64, 64)
  .png()
  .toFile(fileURLToPath(runtimeOutput));
