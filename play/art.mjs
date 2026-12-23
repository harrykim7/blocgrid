// Makes the pixel art: play/flags.js and play/map.png.
// Run: node play/art.mjs <folder of flag-icons 4x3 SVGs, named by country code>
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";

const here = new URL("./", import.meta.url), dir = process.argv[2];
const flags = {};
for (const f of readdirSync(dir).filter(f => f.endsWith(".svg")).sort()) {
  const png = await sharp(readFileSync(`${dir}/${f}`), { density: 100 })
    .resize(48, 36, { fit: "fill" }).png({ palette: true, colours: 16, dither: 0 }).toBuffer();
  flags[f.slice(0, 2).toUpperCase()] = "data:image/png;base64," + png.toString("base64");
}
writeFileSync(new URL("flags.js", here),
  "// Flag artwork: flag-icons 7.9.0, MIT licence, (c) Panayiotis Lipiridis, redrawn as pixels. Generated.\nvar FLAGS=" + JSON.stringify(flags) + ";\n");

// The map: each pixel is land if its centre falls inside a country's outline.
const W = 320, H = 150, TOP = 82, BOTTOM = -57;
const geo = new URL("../node_modules/world-countries/data/", import.meta.url);
const rings = [];
for (const f of readdirSync(geo).filter(f => f.endsWith(".geo.json"))) {
  for (const { geometry: g } of JSON.parse(readFileSync(new URL(f, geo))).features) {
    if (!g) continue;
    for (const poly of g.type === "Polygon" ? [g.coordinates] : g.coordinates) rings.push(poly[0]);
  }
}
const land = new Uint8Array(W * H);
for (const r of rings) for (let y = 0; y < H; y++) {
  const lat = TOP - (y + .5) / H * (TOP - BOTTOM), cuts = [];
  for (let i = 1; i < r.length; i++) {
    const [x1, y1] = r[i - 1], [x2, y2] = r[i];
    if ((y1 > lat) !== (y2 > lat)) cuts.push(x1 + (lat - y1) / (y2 - y1) * (x2 - x1));
  }
  cuts.sort((a, b) => a - b);
  for (let i = 0; i + 1 < cuts.length; i += 2)
    for (let x = Math.ceil((cuts[i] + 180) / 360 * W - .5); x < (cuts[i + 1] + 180) / 360 * W - .5; x++)
      if (x >= 0 && x < W) land[y * W + x] = 1;
}
const at = (x, y) => y >= 0 && y < H && land[y * W + (x + W) % W];
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const px = Buffer.alloc(W * H * 3);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const speck = (x * 7 + y * 13) % 29 === 0;
  const c = at(x, y)
    ? !at(x, y - 1) ? "#a8e84a" : !at(x, y + 1) ? "#007a4a" : speck ? "#1fa84f" : "#38c45a"
    : at(x, y - 1) ? "#1767b8" : at(x, y + 1) || at(x - 1, y) || at(x + 1, y) ? "#6fd0ff"
    : y % 6 === 0 && (x + (y % 12 ? 5 : 0)) % 11 < 2 ? "#55bdff" : "#29a3f5";
  px.set(hex(c), (y * W + x) * 3);
}
await sharp(px, { raw: { width: W, height: H, channels: 3 } }).png({ palette: true, dither: 0 }).toFile(new URL("map.png", here).pathname);
