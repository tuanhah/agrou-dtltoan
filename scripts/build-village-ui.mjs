/**
 * Draws the small village icons and the old paper of the notebook. All shapes are DTL's own.
 *   node scripts/build-village-ui.mjs
 * Writes public/assets/village/{icons.webp,paper.webp,icons.json}.
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const OUT = path.resolve(import.meta.dirname, '../public/assets/village');
const CELL = 96;
const COLUMNS = 6;
const LINE = '#3b2111';

// Every icon lives in a 96x96 box. `o` is the shared dark outline of the painted DTL icons.
const o = `stroke="${LINE}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"`;
const person = (x, y, s, cloth) => `<g transform="translate(${x} ${y}) scale(${s})">
  <path d="M-25 34c0-20 9-29 25-29s25 9 25 29z" fill="url(#${cloth})" ${o}/>
  <circle cx="0" cy="-10" r="15" fill="url(#skin)" ${o}/>
  <path d="M-16-11c0-15 9-20 16-20s16 5 16 20c-5-1-8-4-10-8-5 5-13 8-22 8z" fill="url(#wood)" ${o}/></g>`;
const badge = (x, y, fill, mark) => `<circle cx="${x}" cy="${y}" r="18" fill="url(#${fill})" ${o}/>${mark}`;
const cream = 'stroke="#fff3cf" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" fill="none"';
const shine = '<path d="M30 26c5-6 12-9 19-9" stroke="#fff6d8" stroke-width="4" stroke-linecap="round" fill="none" opacity=".7"/>';

const ICONS = {
  // Notebook marks
  trust: `<path d="M48 8 80 19v24c0 22-13 36-32 45C29 79 16 65 16 43V19z" fill="url(#gold)" ${o}/>
    <path d="M48 20 69 27v17c0 14-8 24-21 31-13-7-21-17-21-31V27z" fill="url(#green)"/><path d="m35 46 10 11 18-22" ${cream}/>`,
  doubt: `<path d="M6 48C18 28 32 20 48 20s30 8 42 28C78 68 64 76 48 76S18 68 6 48z" fill="url(#cream)" ${o}/>
    <circle cx="48" cy="48" r="19" fill="url(#gold)" ${o}/><circle cx="48" cy="48" r="8" fill="${LINE}"/><circle cx="42" cy="41" r="4.5" fill="#fff"/>`,
  wolf: `<ellipse cx="48" cy="62" rx="24" ry="20" fill="url(#red)" ${o}/>
    <ellipse cx="17" cy="43" rx="9" ry="12" fill="url(#red)" ${o} transform="rotate(-24 17 43)"/><ellipse cx="37" cy="26" rx="9.5" ry="13" fill="url(#red)" ${o}/>
    <ellipse cx="60" cy="26" rx="9.5" ry="13" fill="url(#red)" ${o}/><ellipse cx="79" cy="43" rx="9" ry="12" fill="url(#red)" ${o} transform="rotate(24 79 43)"/>
    <path d="M35 57c5-6 12-8 18-7" stroke="#ffc2a4" stroke-width="4" stroke-linecap="round" fill="none"/>`,
  unknown: `<circle cx="48" cy="48" r="38" fill="url(#gold)" ${o}/><circle cx="48" cy="48" r="28" fill="url(#wood)"/>
    <path d="M37 40c0-8 5-12 11-12 7 0 12 4 12 11 0 9-12 9-12 18" ${cream}/><circle cx="48" cy="69" r="4.6" fill="#fff3cf"/>`,
  pen: `<path d="M84 8C52 12 29 31 25 65l8 6C62 65 80 41 84 8z" fill="url(#cream)" ${o}/><path d="M72 20C54 33 41 48 32 66" stroke="#b98d56" stroke-width="4" fill="none" stroke-linecap="round"/>
    <path d="m27 62-13 25 22-14z" fill="url(#gold)" ${o}/>`,
  mail: `<path d="M10 24h76v50H10z" fill="url(#cream)" ${o}/><path d="m11 26 37 28 37-28" fill="none" ${o}/><circle cx="48" cy="58" r="14" fill="url(#red)" ${o}/>
    <path d="m42 58 5 5 8-9" stroke="#ffe2b8" stroke-width="4" fill="none" stroke-linecap="round"/>`,
  // People
  add: `${person(38, 48, 1.12, 'green')}${badge(73, 70, 'gold', `<path d="M73 61v18M64 70h18" ${cream}/>`)}`,
  unfriend: `${person(38, 48, 1.12, 'stone')}${badge(73, 70, 'red', `<path d="M64 70h18" ${cream}/>`)}`,
  block: `<circle cx="48" cy="48" r="37" fill="url(#red)" ${o}/><circle cx="48" cy="48" r="22" fill="url(#wood)"/><path d="M31 65 65 31" stroke="url(#red)" stroke-width="11"/>
    <circle cx="48" cy="48" r="24.5" fill="none" stroke="${LINE}" stroke-width="4"/>${shine}`,
  lock: `<path d="M30 46V32c0-12 8-19 18-19s18 7 18 19v14" fill="none" stroke="${LINE}" stroke-width="17"/><path d="M30 46V32c0-12 8-19 18-19s18 7 18 19v14" fill="none" stroke="#c9d3cf" stroke-width="7.5"/>
    <rect x="18" y="42" width="60" height="44" rx="9" fill="url(#gold)" ${o}/><circle cx="48" cy="60" r="7" fill="${LINE}"/><path d="M48 60v13" stroke="${LINE}" stroke-width="7" stroke-linecap="round"/>`,
  lost: `<path d="M12 40c22-20 50-20 72 0M27 56c13-12 29-12 42 0" fill="none" stroke="${LINE}" stroke-width="16" stroke-linecap="round"/>
    <path d="M12 40c22-20 50-20 72 0M27 56c13-12 29-12 42 0" fill="none" stroke="#e6b65b" stroke-width="7" stroke-linecap="round"/><circle cx="48" cy="74" r="8" fill="url(#gold)" ${o}/>
    <path d="M20 84 76 14" stroke="${LINE}" stroke-width="16" stroke-linecap="round"/><path d="M20 84 76 14" stroke="#dc5a3e" stroke-width="7" stroke-linecap="round"/>`,
  aim: `<circle cx="44" cy="52" r="35" fill="url(#cream)" ${o}/><circle cx="44" cy="52" r="23" fill="url(#red)" ${o}/><circle cx="44" cy="52" r="10" fill="url(#cream)" ${o}/>
    <path d="M46 50 76 20" stroke="${LINE}" stroke-width="12" stroke-linecap="round"/><path d="M46 50 76 20" stroke="#d99b4a" stroke-width="5" stroke-linecap="round"/>
    <path d="m70 13 1 12 12 1 9-10-11-2-1-10z" fill="url(#green)" stroke="${LINE}" stroke-width="4" stroke-linejoin="round"/>`,
  // Results
  victory: `<path d="M22 14h52v20c0 18-10 30-26 30S22 52 22 34z" fill="url(#gold)" ${o}/><path d="M22 22H9c0 16 6 24 17 26M74 22h13c0 16-6 24-17 26" fill="none" ${o}/>
    <path d="M42 63h12v12H42z" fill="url(#gold)" ${o}/><rect x="28" y="74" width="40" height="13" rx="4" fill="url(#wood)" ${o}/><path d="m48 23 4 8 9 1-7 6 2 9-8-4-8 4 2-9-7-6 9-1z" fill="#fff3cf"/>`,
  defeat: `<path d="M48 8 80 19v24c0 22-13 36-32 45C29 79 16 65 16 43V19z" fill="url(#stone)" ${o}/><path d="M48 20 69 27v17c0 14-8 24-21 31-13-7-21-17-21-31V27z" fill="url(#red)"/>
    <path d="m55 9-12 21 13 11-15 14 8 32" fill="none" stroke="${LINE}" stroke-width="6" stroke-linejoin="round"/>`,
  mvp: `<path d="m32 58-9 31 14-7 9 9 5-25zM64 58l9 31-14-7-9 9-5-25z" fill="url(#red)" ${o}/>
    <path d="m48 5 12 15 19-1-1 19 13 13-16 9-5 18-18-6-18 6-5-18-16-9 13-13-1-19 19 1z" transform="translate(6.5 3) scale(.865)" fill="url(#gold)" ${o}/>
    <path d="m48 21 6 12 13 2-10 9 3 13-12-6-12 6 3-13-10-9 13-2z" fill="#fff3cf" stroke="#a5661f" stroke-width="3" stroke-linejoin="round"/>`,
  guide: `<path d="M48 26c-9-8-23-10-40-8v56c17-2 31 0 40 8 9-8 23-10 40-8V18c-17-2-31 0-40 8z" fill="url(#cream)" ${o}/><path d="M48 26v55" ${o}/>
    <path d="M18 34c7 0 13 1 19 4M18 47c7 0 13 1 19 4M18 60c7 0 13 1 19 4" stroke="#b98d56" stroke-width="4" fill="none" stroke-linecap="round"/>
    <path d="M62 41c0-5 3-8 7-8s8 3 8 7c0 6-8 6-8 12" stroke="#2f6a45" stroke-width="5.5" fill="none" stroke-linecap="round"/><circle cx="69" cy="62" r="3.4" fill="#2f6a45"/>`,
  skip: `<path d="M12 20v56l34-28zM46 20v56l34-28z" fill="url(#gold)" ${o}/><path d="M84 20v56" stroke="${LINE}" stroke-width="13" stroke-linecap="round"/><path d="M84 20v56" stroke="#eabb62" stroke-width="4.5" stroke-linecap="round"/>`,
  talk: `<path d="M10 14h62v40H40L25 69V54H10z" fill="url(#cream)" ${o}/><path d="M23 28h36M23 40h24" stroke="#b98d56" stroke-width="5" stroke-linecap="round"/>
    <path d="M52 62h34v22H70l-9 8v-8h-9z" fill="url(#green)" ${o}/>`,
};

const ramp = (id, a, b, c) => `<linearGradient id="${id}" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="${a}"/><stop offset=".5" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></linearGradient>`;
const DEFS = `<defs>${ramp('gold', '#ffe9a6', '#eab54f', '#a9691f')}${ramp('green', '#7fbf73', '#3f7d4b', '#1f4a31')}${ramp('red', '#f08a62', '#c4472f', '#7c241b')}
  ${ramp('wood', '#8a5a34', '#5f3a21', '#3f2414')}${ramp('cream', '#fff8e0', '#f1dcae', '#cfa66c')}${ramp('stone', '#c3cbc4', '#87928d', '#525d5a')}${ramp('skin', '#ffe0bd', '#f3bd8c', '#d3925f')}</defs>`;

fs.mkdirSync(OUT, { recursive: true });
const names = Object.keys(ICONS);
const rows = Math.ceil(names.length / COLUMNS);
const sheet = `<svg xmlns="http://www.w3.org/2000/svg" width="${COLUMNS * CELL}" height="${rows * CELL}">${DEFS}${names
  .map((n, i) => `<svg x="${(i % COLUMNS) * CELL}" y="${Math.floor(i / COLUMNS) * CELL}" width="${CELL}" height="${CELL}" viewBox="-4 -4 104 104">${ICONS[n]}</svg>`)
  .join('')}</svg>`;
await sharp(Buffer.from(sheet)).webp({ quality: 88, alphaQuality: 95 }).toFile(path.join(OUT, 'icons.webp'));

// Seamless stained paper: a few layers of repeating value noise
const SIZE = 512;
let seed = 9;
const random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
const smooth = (t) => t * t * (3 - 2 * t);
const layer = (n) => {
  const grid = Array.from({ length: n * n }, random);
  const at = (i, j) => grid[(j % n) * n + (i % n)];
  return (x, y) => {
    const [u, v] = [(x / SIZE) * n, (y / SIZE) * n];
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const [a, b] = [smooth(u - i), smooth(v - j)];
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
};
const layers = [[layer(4), 0.5], [layer(9), 0.28], [layer(23), 0.14], [layer(90), 0.08]];
const pixels = Buffer.alloc(SIZE * SIZE * 3);
for (let y = 0; y < SIZE; y += 1) {
  for (let x = 0; x < SIZE; x += 1) {
    const stain = Math.max(0, layers.reduce((sum, [f, k]) => sum + f(x, y) * k, 0) - 0.45) * 75 + random() * 7;
    [240, 220, 176].forEach((c, i) => { pixels[(y * SIZE + x) * 3 + i] = c - stain * [0.9, 1.15, 1.4][i]; });
  }
}
await sharp(pixels, { raw: { width: SIZE, height: SIZE, channels: 3 } }).webp({ quality: 55 }).toFile(path.join(OUT, 'paper.webp'));

fs.writeFileSync(path.join(OUT, 'icons.json'), `${JSON.stringify({ atlas: 'icons.webp', cell: CELL, columns: COLUMNS, anchor: [0.5, 0.5], sprites: names, source: 'DTL • scripts/build-village-ui.mjs' }, null, 2)}\n`);
for (const f of ['icons.webp', 'paper.webp']) console.log(f, fs.statSync(path.join(OUT, f)).size);

// Header buttons in the very frame of the supplied ones: the wood of info.png without its letter,
// with a golden sign like the gear's
const TILE = 'public/assets/dtl-title-v3/icons/info.png';
const plank = await sharp(TILE).extract({ left: 30, top: 36, width: 32, height: 78 }).toBuffer();
const blank = await sharp(TILE).composite([
  { input: plank, left: 58, top: 36 }, { input: await sharp(plank).flop().toBuffer(), left: 84, top: 36 },
]).png().toBuffer();
const sign = {
  guide: '<path d="M80 54c-9-7-21-9-34-7v52c13-2 25 0 34 7 9-7 21-9 34-7V47c-13-2-25 0-34 7z"/><path class="cut" d="M80 55v49M55 60c6 0 11 1 16 3M55 72c6 0 11 1 16 3M55 84c6 0 11 1 16 3"/><path class="cut" d="M91 66c0-9 14-9 14 0 0 6-7 6-7 12M98 87v1"/>',
  friends: '<circle cx="99" cy="61" r="11"/><path d="M84 104c0-17 6-26 16-26s17 9 17 26z"/><circle cx="65" cy="58" r="14"/><path d="M42 108c0-21 9-31 23-31s23 10 23 31z"/>',
  journal: '<path d="M50 47q0-6 6-6h46q5 0 5 5v64q0 5-5 5H56q-6 0-6-6z"/><path class="cut" d="M62 42v72"/><path class="cut" d="M73 57h23M73 69h23"/><path d="M116 62c-15 6-27 21-32 42l-3 12 9-9c15-7 24-23 26-45z"/>',
};
for (const [name, shapes] of Object.entries(sign)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#ffedb8"/><stop offset="1" stop-color="#eebb5e"/></linearGradient></defs>
    <style>path,circle{fill:url(#g);stroke:#3a1f0e;stroke-width:4;stroke-linejoin:round;paint-order:stroke}.cut{fill:none;stroke:#5a3417;stroke-width:4.5;stroke-linecap:round}</style>${shapes}</svg>`;
  await sharp(blank).composite([{ input: Buffer.from(svg) }]).webp({ quality: 92 }).toFile(`public/assets/village/tile-${name}.webp`);
}
