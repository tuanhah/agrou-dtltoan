import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const OUT_DIR = path.resolve('public/assets/cards');
const SCRATCH_DIR = path.resolve('.cache/cards');
const SHEET_1 = path.resolve('assets_src/cards/roles-3x2.png');
const SHEET_2 = path.resolve('assets_src/cards/roles-4x2.png');

const TARGET_W = 512;
const TARGET_H = 768;
const CORNER_RADIUS = 32;

const SHEET_1_GRID = {
  cols: 3,
  rows: 2,
  cards: [
    ['werewolf', 'white_wolf', 'village_chief'],
    ['lovers', 'tanner', 'pied_piper'],
  ],
};

const SHEET_2_GRID = {
  cols: 4,
  rows: 2,
  cards: [
    ['villager', 'seer', 'guard', 'witch'],
    ['hunter', 'cupid', 'little_girl', 'elder'],
  ],
};

function makeRoundedMaskSvg(w, h, r) {
  return Buffer.from(
    `<svg width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg">
      <rect x="0" y="0" width="${w}" height="${h}" rx="${r}" ry="${r}" fill="#ffffff"/>
    </svg>`
  );
}

/**
 * Finds the exact tight bounding box of the colored card border inside a grid cell,
 * stripping dark black outer gutters so no neighboring fragments ever bleed in.
 */
async function findTightCardBox(cellBuffer) {
  const { data, info } = await sharp(cellBuffer).raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;

  const isCardPixel = (x, y) => {
    const idx = (y * width + x) * channels;
    const r = data[idx];
    const g = data[idx + 1];
    const b = data[idx + 2];
    // Pure black gutters between cards have R,G,B < 26
    return r > 28 || g > 28 || b > 28;
  };

  // Scan along horizontal & vertical center bands to find exact outer card frame edges
  const midY1 = Math.floor(height * 0.25);
  const midY2 = Math.floor(height * 0.75);
  const midX1 = Math.floor(width * 0.25);
  const midX2 = Math.floor(width * 0.75);

  let minX = 0;
  for (let x = 0; x < Math.floor(width * 0.2); x++) {
    let hits = 0;
    for (let y = midY1; y <= midY2; y += 4) if (isCardPixel(x, y)) hits++;
    if (hits > (midY2 - midY1) / 8) {
      minX = x;
      break;
    }
  }

  let maxX = width - 1;
  for (let x = width - 1; x >= Math.floor(width * 0.8); x--) {
    let hits = 0;
    for (let y = midY1; y <= midY2; y += 4) if (isCardPixel(x, y)) hits++;
    if (hits > (midY2 - midY1) / 8) {
      maxX = x;
      break;
    }
  }

  let minY = 0;
  for (let y = 0; y < Math.floor(height * 0.15); y++) {
    let hits = 0;
    for (let x = midX1; x <= midX2; x += 4) if (isCardPixel(x, y)) hits++;
    if (hits > (midX2 - midX1) / 8) {
      minY = y;
      break;
    }
  }

  let maxY = height - 1;
  for (let y = height - 1; y >= Math.floor(height * 0.85); y--) {
    let hits = 0;
    for (let x = midX1; x <= midX2; x += 4) if (isCardPixel(x, y)) hits++;
    if (hits > (midX2 - midX1) / 8) {
      maxY = y;
      break;
    }
  }

  return {
    left: minX,
    top: minY,
    width: Math.max(10, maxX - minX + 1),
    height: Math.max(10, maxY - minY + 1),
  };
}

async function processSheet(sheetPath, grid) {
  const meta = await sharp(sheetPath).metadata();
  const cellW = Math.floor(meta.width / grid.cols);
  const cellH = Math.floor(meta.height / grid.rows);
  const maskSvg = makeRoundedMaskSvg(TARGET_W, TARGET_H, CORNER_RADIUS);

  const exported = [];

  for (let row = 0; row < grid.rows; row++) {
    for (let col = 0; col < grid.cols; col++) {
      const id = grid.cards[row][col];
      const left = col * cellW;
      const top = row * cellH;
      const w = col === grid.cols - 1 ? meta.width - left : cellW;
      const h = row === grid.rows - 1 ? meta.height - top : cellH;

      const cellBuf = await sharp(sheetPath).extract({ left, top, width: w, height: h }).png().toBuffer();
      const tight = await findTightCardBox(cellBuf);

      // Extract tight card, resize cleanly to 512x768 (preserving exact 2:3 aspect), apply crisp rounded corners
      const outPath = path.join(OUT_DIR, `${id}.png`);
      await sharp(cellBuf)
        .extract(tight)
        .resize(TARGET_W, TARGET_H, { fit: 'fill', kernel: sharp.kernel.lanczos3 })
        .ensureAlpha()
        .composite([{ input: maskSvg, blend: 'dest-in' }])
        .png({ compressionLevel: 9, palette: true, quality: 92, effort: 8 })
        .toFile(outPath);

      const stat = await fs.stat(outPath);
      exported.push({ id, outPath, sizeKB: Math.round(stat.size / 1024) });
      console.log(`✓ Exported ${id}.png (${TARGET_W}x${TARGET_H}, ${Math.round(stat.size / 1024)} KB)`);
    }
  }
  return exported;
}

/**
 * Creates a cohesive 2D cartoon medieval forest village card_back.png (512x768)
 * with bold outlines, moonlit pine silhouettes, warm golden emblem, and rounded corners.
 */
async function generateCardBack() {
  const svg = `
  <svg width="${TARGET_W}" height="${TARGET_H}" viewBox="0 0 512 768" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="nightSky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#0f1b33"/>
        <stop offset="55%" stop-color="#1b2d52"/>
        <stop offset="100%" stop-color="#111d36"/>
      </linearGradient>
      <radialGradient id="moonGlow" cx="50%" cy="44%" r="42%">
        <stop offset="0%" stop-color="#fef3c7" stop-opacity="0.32"/>
        <stop offset="65%" stop-color="#f59e0b" stop-opacity="0.08"/>
        <stop offset="100%" stop-color="#0f1b33" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="goldFrame" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#f6c768"/>
        <stop offset="50%" stop-color="#d49334"/>
        <stop offset="100%" stop-color="#f5c25b"/>
      </linearGradient>
      <clipPath id="cardClip">
        <rect x="0" y="0" width="512" height="768" rx="${CORNER_RADIUS}" ry="${CORNER_RADIUS}"/>
      </clipPath>
    </defs>

    <g clip-path="url(#cardClip)">
      <!-- Outer dark ink + warm gold border -->
      <rect x="0" y="0" width="512" height="768" fill="#1b1410"/>
      <rect x="10" y="10" width="492" height="748" rx="26" fill="url(#goldFrame)" stroke="#1b1410" stroke-width="6"/>
      <rect x="26" y="26" width="460" height="716" rx="18" fill="url(#nightSky)" stroke="#1b1410" stroke-width="5"/>
      <rect x="26" y="26" width="460" height="716" rx="18" fill="url(#moonGlow)"/>

      <!-- Subtle decorative corner flourishes -->
      <rect x="42" y="42" width="428" height="684" rx="12" fill="none" stroke="#eab308" stroke-width="2.5" stroke-opacity="0.45"/>
      <circle cx="58" cy="58" r="7" fill="#f5c25b" stroke="#1b1410" stroke-width="3"/>
      <circle cx="454" cy="58" r="7" fill="#f5c25b" stroke="#1b1410" stroke-width="3"/>
      <circle cx="58" cy="710" r="7" fill="#f5c25b" stroke="#1b1410" stroke-width="3"/>
      <circle cx="454" cy="710" r="7" fill="#f5c25b" stroke="#1b1410" stroke-width="3"/>

      <!-- Twinkling cartoon stars -->
      <g fill="#fef3c7">
        <circle cx="105" cy="115" r="4"/>
        <circle cx="410" cy="130" r="3.5"/>
        <circle cx="148" cy="180" r="2.8"/>
        <circle cx="375" cy="195" r="3"/>
        <circle cx="96" cy="245" r="2.5"/>
        <circle cx="420" cy="260" r="2.8"/>
        <circle cx="122" cy="555" r="3"/>
        <circle cx="392" cy="560" r="3.5"/>
      </g>

      <!-- Stylized pine forest silhouettes at bottom -->
      <g fill="#0c1528" stroke="#080d18" stroke-width="4" stroke-linejoin="round">
        <polygon points="36,720 82,575 128,720"/>
        <polygon points="94,720 144,600 194,720"/>
        <polygon points="318,720 368,600 418,720"/>
        <polygon points="384,720 430,575 476,720"/>
      </g>

      <!-- Central medieval medallion -->
      <circle cx="256" cy="340" r="144" fill="#172542" stroke="#1b1410" stroke-width="8"/>
      <circle cx="256" cy="340" r="132" fill="none" stroke="url(#goldFrame)" stroke-width="7"/>
      <circle cx="256" cy="340" r="116" fill="#0f1b33" stroke="#1b1410" stroke-width="5"/>

      <!-- Full moon behind emblem -->
      <circle cx="256" cy="316" r="72" fill="#fef3c7" stroke="#1b1410" stroke-width="5"/>
      <circle cx="234" cy="296" r="11" fill="#fde68a"/>
      <circle cx="278" cy="332" r="8" fill="#fde68a"/>
      <circle cx="268" cy="285" r="6" fill="#fde68a"/>

      <!-- Bold 2D cartoon howling wolf silhouette + village pine crest -->
      <path d="M196,422 C202,386 218,360 226,342 L222,310 L242,326 L256,312 L268,280 L282,302 L306,294 L290,326 C306,338 314,364 316,422 Z"
            fill="#1e293b" stroke="#0b1120" stroke-width="6" stroke-linejoin="round"/>
      <!-- Glowing wolf eye -->
      <polygon points="264,316 277,312 272,322" fill="#facc15"/>

      <!-- Village pine icon below medallion -->
      <g transform="translate(256, 512)">
        <rect x="-126" y="-26" width="252" height="54" rx="14" fill="#f5e6c8" stroke="#1b1410" stroke-width="6"/>
        <text x="0" y="9" text-anchor="middle" font-family="Inter, Arial Black, sans-serif" font-weight="900" font-size="28" letter-spacing="3" fill="#1b1410">MA SÓI</text>
      </g>

      <text x="256" y="580" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-weight="800" font-size="16" letter-spacing="4" fill="#f6c768">LÀNG BÍ ẨN</text>
    </g>
  </svg>`;

  const outPath = path.join(OUT_DIR, 'card_back.png');
  await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(outPath);
  const stat = await fs.stat(outPath);
  console.log(`✓ Generated card_back.png (${TARGET_W}x${TARGET_H}, ${Math.round(stat.size / 1024)} KB)`);
}

async function buildContactSheet(ids) {
  const thumbW = 160;
  const thumbH = 240;
  const cols = 5;
  const rows = Math.ceil(ids.length / cols);
  const gap = 14;
  const canvasW = cols * thumbW + (cols + 1) * gap;
  const canvasH = rows * thumbH + (rows + 1) * gap;

  const composites = [];
  for (let i = 0; i < ids.length; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const buf = await sharp(path.join(OUT_DIR, `${ids[i]}.png`))
      .resize(thumbW, thumbH)
      .png()
      .toBuffer();
    composites.push({
      input: buf,
      left: gap + c * (thumbW + gap),
      top: gap + r * (thumbH + gap),
    });
  }

  await fs.mkdir(SCRATCH_DIR, { recursive: true });
  const sheetOut = path.join(SCRATCH_DIR, 'role_cards_contact_sheet.png');
  await sharp({
    create: {
      width: canvasW,
      height: canvasH,
      channels: 4,
      background: { r: 15, g: 23, b: 42, alpha: 1 },
    },
  })
    .composite(composites)
    .png()
    .toFile(sheetOut);
  console.log(`✓ Contact sheet saved to ${sheetOut}`);
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const a = await processSheet(SHEET_1, SHEET_1_GRID);
  const b = await processSheet(SHEET_2, SHEET_2_GRID);
  await generateCardBack();

  const allIds = [...b.map((x) => x.id), ...a.map((x) => x.id), 'card_back'];
  await buildContactSheet(allIds);
  console.log(`Done! Exported ${allIds.length} standardized 512x768 role card assets.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
