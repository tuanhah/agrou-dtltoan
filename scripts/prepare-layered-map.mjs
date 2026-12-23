// Extract the supplied illustrations. Run from the project root with node scripts/prepare-layered-map.mjs.
import sharp from 'sharp';
import fs from 'node:fs';
const layout = JSON.parse(fs.readFileSync('src/world/map-layout.json', 'utf8'));
const out = 'public/assets/maps/layered/';
fs.mkdirSync(out, { recursive: true });
const source = (name) => sharp(`assets_src/maps/${name}.png`);
const rect = (left, top, width, height) => ({ left, top, width, height });
const crops = {
  hall: [16, 54, 419, 346],
  cottage: [443, 58, 394, 362],
  cabin: [849, 88, 363, 302],
  stage: [55, 436, 364, 378],
  bridge: [436, 512, 385, 278],
  stool: [900, 535, 242, 212],
  pit: [26, 940, 383, 264],
  wood: [436, 886, 352, 327],
  waterfall: [813, 875, 373, 342],
};
const mask = (width, height, d) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><path fill="white" d="${d}"/></svg>`,
  );
for (const [id, crop] of Object.entries(crops)) {
  const { data, info } = await source('village-objects')
    .extract(rect(...crop))
    .raw()
    .toBuffer({ resolveWithObject: true });
  // The sheet has near-transparent residue outside the outlines.
  for (let i = 3; i < data.length; i += 4) if (data[i] < 16) data[i] = 0;
  const sprite = sharp(data, { raw: info });
  await sprite.png().toFile(out + id + '.png');
  if (id === 'bridge') {
    const rail = mask(info.width, info.height, 'M0 118 H52 V140 Q163 90 275 151 L325 150 V280 H0Z');
    await sprite
      .composite([{ input: rail, blend: 'dest-in' }])
      .png()
      .toFile(out + 'rail.png');
  }
}

// Keep every flame on the same baseline, including the detached embers.
const flames = [];
for (let i = 0; i < 8; i++) {
  const left = Math.round((((i % 4) + 0.5) * 1774) / 4) - 160,
    top = i < 4 ? 0 : 444;
  const input = await source('campfire-frames')
    .extract(rect(left, top, 320, 380))
    .png()
    .toBuffer();
  flames.push({ input, left: (i % 4) * 320, top: Math.floor(i / 4) * 380 });
}
await sharp({ create: { width: 1280, height: 760, channels: 4, background: '#00000000' } })
  .composite(flames)
  .png()
  .toFile(out + 'flames.png');

const [width, height] = layout.sourceSize;
const rgb = { width, height, channels: 3 };
const day = await source('village-terrain').resize(width, height, { fit: 'fill' }).raw().toBuffer();
const lobby = await source('tavern-lobby').raw().toBuffer();
async function savePlate(id, pixels, path) {
  const plate = sharp(pixels, { raw: rgb });
  await plate
    .clone()
    .webp({ quality: 96 })
    .toFile(out + id + '.webp');
  await plate
    .composite([{ input: mask(width, height, path), blend: 'dest-in' }])
    .webp({ quality: 96 })
    .toFile(out + id + '-front.webp');
}
await savePlate(
  'lobby',
  lobby,
  'M0 705 L80 625 L194 763 L317 830 L327 799 L490 739 L490 707 L532 707 L532 726 L680 685 L680 665 L729 665 Q833 596 944 664 L990 665 L990 686 L1148 725 L1148 708 L1192 708 L1192 740 L1362 803 L1454 775 L1595 625 L1672 705 V941 H0Z',
);
const front =
  'M0 560 L50 596 L91 668 L150 728 Q285 689 370 803 L445 830 L496 857 L600 888 L652 941 H0Z M850 941 L906 866 L969 837 L1020 870 L1120 834 L1190 800 L1265 785 L1320 731 L1352 737 L1200 941Z M1672 739 L1590 790 L1515 850 L1360 941 H1672Z';
await savePlate('day', day, front);

// Retain the supplied skies, banks, water and meadow. Exclude every painted
// prop from the two reference plates so hiding or sorting a sprite never
// exposes a second copy. Use the empty terrain under those footprints.
const cutouts = [
  [50, 35, 405, 308],
  [410, 64, 658, 247],
  [702, 0, 1100, 265],
  [1080, 164, 1360, 287],
  [15, 277, 336, 595],
  [708, 357, 956, 580],
  [1319, 566, 1658, 790],
  ...layout.stools.map(([x, y, w, h]) => [x - w * 0.63, y - 24, x + w * 0.63, y + h]),
];
const paths = cutouts.map(([x, y, r, b]) => `M${x} ${y} H${r} V${b} H${x}Z`).join(' ');
const coverage = await sharp(mask(width, height, paths))
  .extractChannel(3)
  .raw()
  .toBuffer();
const expanded = mask(width, height, paths)
  .toString()
  .replace('<path ', '<path stroke="white" stroke-width="55" stroke-linejoin="round" ');
const feather = await sharp(Buffer.from(expanded)).blur(23).extractChannel(3).raw().toBuffer();
for (const [id, plate] of [
  ['night', sharp('vendor/agrou-role-effects-v1/assets/demo/village_night.png')],
  ['dawn', source('village-dawn')],
]) {
  const pixels = await plate.raw().toBuffer(),
    night = id === 'night';
  for (let p = 0; p < width * height; p++) {
    const mix = Math.max(coverage[p], feather[p]) / 255;
    if (!mix) continue;
    const x = p % width,
      y = Math.floor(p / width),
      i = 3 * p;
    const water = day[i + 2] > day[i] * 1.35 && day[i + 1] > day[i] * 1.2;
    const warm = Math.exp(-(((x - 834) / 248) ** 2 + ((y - 505) / 130) ** 2));
    const r = day[i],
      g = day[i + 1],
      b = day[i + 2];
    const graded = night
      ? [r * 0.2 + 2 + warm * 195, g * 0.3 + 4 + warm * 82, b * 0.55 + 20 + warm * 6]
      : [r * 0.67 + 37, g * 0.55 + 26, b * 0.6 + 49];
    if (water && night) {
      graded[0] = r * 0.45;
      graded[1] = g * 0.43;
      graded[2] = b * 0.78;
    }
    for (let c = 0; c < 3; c++) pixels[i + c] = Math.round(pixels[i + c] * (1 - mix) + graded[c] * mix);
  }
  await savePlate(id, pixels, front);
}
