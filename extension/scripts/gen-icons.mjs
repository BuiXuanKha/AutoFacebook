import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(__dirname, "../icons");
fs.mkdirSync(dir, { recursive: true });

/** PNG tối thiểu 1x1 cam — Chrome scale; thay bằng icon đẹp sau */
const minimalOrangePng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

for (const name of ["icon48.png", "icon128.png"]) {
  fs.writeFileSync(path.join(dir, name), minimalOrangePng);
}
console.log("Icons written to", dir);