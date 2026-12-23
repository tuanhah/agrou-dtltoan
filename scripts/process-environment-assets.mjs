import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const OUT_ROOT = path.resolve('public/assets/environment');
const SCRATCH_DIR = 'C:/Users/dayla/.gemini/antigravity/brain/28db69f3-0b7b-4bf7-ab57-4216d0009a50/scratch';

const SHEET_NATURE =
  'C:/Users/dayla/.gemini/antigravity/brain/28db69f3-0b7b-4bf7-ab57-4216d0009a50/forest_village_sprite_sheet_1797778537458.jpg';
const SHEET_VILLAGE =
  'C:/Users/dayla/.gemini/antigravity/brain/28db69f3-0b7b-4bf7-ab57-4216d0009a50/medieval_village_sprite_sheet_1797778553349.jpg';
const SHEET_TAVERN =
  'C:/Users/dayla/.gemini/antigravity/brain/28db69f3-0b7b-4bf7-ab57-4216d0009a50/medieval_forest_village_spritesheet_1797778456846.jpg';

const manifestEntries = [];

/**
 * Flood-fills pure/near-white background pixels starting from all 4 cell borders,
 * preserving interior whites (cottage walls, mug foam, glows) while feathering edges smoothly.
 */
async function removeWhiteBgAndTrim(buf, targetW, targetH, options = {}) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const visited = new Uint8Array(width * height);
  const bg = new Uint8Array(width * height);
  const queue = new Int32Array(width * height);
  let head = 0;
  let tail = 0;

  const isNearWhite = (idx) => {
    const o = idx * 4;
    const r = data[o];
    const g = data[o + 1];
    const b = data[o + 2];
    const min = Math.min(r, g, b);
    const max = Math.max(r, g, b);
    if (options.softCyanHalo) {
      // Remove pure white & bright pastel cyan glow background on Spirit Forest items
      return min > 215 || (g > 235 && b > 235 && r > 185);
    }
    return min > 224 && max - min < 26;
  };

  const enqueue = (x, y) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const idx = y * width + x;
    if (visited[idx] || !isNearWhite(idx)) return;
    visited[idx] = 1;
    bg[idx] = 1;
    queue[tail++] = idx;
  };

  for (let x = 0; x < width; x++) {
    enqueue(x, 0);
    enqueue(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    enqueue(0, y);
    enqueue(width - 1, y);
  }

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % width;
    const y = (idx / width) | 0;
    enqueue(x + 1, y);
    enqueue(x - 1, y);
    enqueue(x, y + 1);
    enqueue(x, y - 1);
  }

  // Also clear enclosed pure-white holes (e.g. between bridge railings, well posts, tripod legs)
  if (options.clearInteriorWhite) {
    for (let i = 0; i < width * height; i++) {
      if (bg[i]) continue;
      const o = i * 4;
      const r = data[o];
      const g = data[o + 1];
      const b = data[o + 2];
      if (r > 240 && g > 240 && b > 240) {
        bg[i] = 1;
      }
    }
  }

  // Keep only foreground components touching/within the central region (removes stray neighbor edge slivers)
  if (options.stripEdgeSlivers) {
    const compVisited = new Uint8Array(width * height);
    const comps = [];
    for (let i = 0; i < width * height; i++) {
      if (bg[i] || compVisited[i]) continue;
      const pixels = [];
      let qh = 0;
      let qt = 0;
      compVisited[i] = 1;
      queue[qt++] = i;
      while (qh < qt) {
        const cur = queue[qh++];
        pixels.push(cur);
        const cx = cur % width;
        const cy = (cur / width) | 0;
        for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const ni = ny * width + nx;
          if (!bg[ni] && !compVisited[ni]) {
            compVisited[ni] = 1;
            queue[qt++] = ni;
          }
        }
      }
      comps.push(pixels);
    }
    const maxLen = comps.reduce((m, c) => Math.max(m, c.length), 0);
    for (const pixels of comps) {
      if (pixels.length < maxLen * 0.04) {
        for (const p of pixels) bg[p] = 1;
      }
    }
  }

  // Clear background + soft edge de-fringe
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const o = idx * 4;
      if (bg[idx]) {
        data[o + 3] = 0;
      } else {
        const nearBg =
          (x > 0 && bg[idx - 1]) ||
          (x < width - 1 && bg[idx + 1]) ||
          (y > 0 && bg[idx - width]) ||
          (y < height - 1 && bg[idx + width]);
        const lum = (data[o] + data[o + 1] + data[o + 2]) / 3;
        if (options.softCyanHalo && lum > 190 && data[o + 2] > data[o] + 10) {
          data[o + 3] = Math.max(0, Math.min(255, Math.round((242 - lum) * 3.8)));
        } else if (nearBg && lum > 195) {
          data[o + 3] = Math.max(0, Math.round((242 - lum) * 4));
        }
        if (data[o + 3] > 24) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
  }

  if (maxX <= minX || maxY <= minY) {
    minX = 0;
    minY = 0;
    maxX = width - 1;
    maxY = height - 1;
  }

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;

  let pipeline = sharp(data, { raw: { width, height, channels: 4 } }).extract({
    left: minX,
    top: minY,
    width: cropW,
    height: cropH,
  });

  if (options.modulate) {
    pipeline = pipeline.modulate(options.modulate);
  }
  if (options.flop) {
    pipeline = pipeline.flop();
  }

  return pipeline
    .resize(targetW, targetH, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
      kernel: sharp.kernel.lanczos3,
    })
    .png({ compressionLevel: 9, palette: true, quality: 92 })
    .toBuffer();
}

async function extractCell(sheetPath, cols, rows, col, row, subRect = null) {
  const meta = await sharp(sheetPath).metadata();
  const cw = Math.floor(meta.width / cols);
  const ch = Math.floor(meta.height / rows);
  let left = col * cw;
  let top = row * ch;
  let width = col === cols - 1 ? meta.width - left : cw;
  let height = row === rows - 1 ? meta.height - top : ch;
  if (subRect) {
    left += Math.floor(width * subRect.x);
    top += Math.floor(height * subRect.y);
    width = Math.floor(width * subRect.w);
    height = Math.floor(height * subRect.h);
  }
  return sharp(sheetPath).extract({ left, top, width, height }).png().toBuffer();
}

async function saveAsset(category, id, buf, width, height, artSource) {
  const dir = path.join(OUT_ROOT, category);
  await fs.mkdir(dir, { recursive: true });
  const outPath = path.join(dir, `${id}.png`);
  await fs.writeFile(outPath, buf);
  const stat = await fs.stat(outPath);
  manifestEntries.push({
    category,
    id,
    path: `/assets/environment/${category}/${id}.png`,
    width,
    height,
    sizeKB: Math.round(stat.size / 1024),
    artSource,
  });
}

async function saveSvgAsset(category, id, width, height, svgBody) {
  const svg = `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">${svgBody}</svg>`;
  const buf = await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
  await saveAsset(category, id, buf, width, height, 'vector_illustrated');
}

async function main() {
  await fs.mkdir(OUT_ROOT, { recursive: true });

  // =========================================================================
  // 1. EXTRACT AI-ILLUSTRATED HERO ASSETS FROM OUR 3 GENERATED 4x2 SHEETS
  // =========================================================================
  const aiSpecs = [
    // Sheet A (Nature + Core Village)
    { sheet: SHEET_NATURE, c: 0, r: 0, cat: 'nature', id: 'pine_tree_tall', w: 180, h: 230, src: 'ai_illustrated' },
    { sheet: SHEET_NATURE, c: 0, r: 0, cat: 'nature', id: 'pine_tree_wide', w: 176, h: 210, src: 'ai_variant', opt: { flop: true, modulate: { hue: 8, brightness: 0.96 } } },
    { sheet: SHEET_NATURE, c: 0, r: 0, cat: 'nature', id: 'pine_tree_sapling', w: 110, h: 148, src: 'ai_variant', opt: { modulate: { brightness: 1.05, saturation: 1.08 } } },
    { sheet: SHEET_NATURE, c: 0, r: 0, cat: 'nature', id: 'pine_tree_snow_tip', w: 176, h: 224, src: 'ai_variant', opt: { flop: true, modulate: { hue: 28, saturation: 0.72, brightness: 1.06 } } },
    { sheet: SHEET_NATURE, c: 1, r: 0, cat: 'nature', id: 'broadleaf_oak', w: 196, h: 226, src: 'ai_illustrated' },
    { sheet: SHEET_NATURE, c: 1, r: 0, cat: 'nature', id: 'broadleaf_autumn', w: 182, h: 218, src: 'ai_variant', opt: { flop: true, modulate: { hue: -54, saturation: 1.15, brightness: 1.05 } } },
    { sheet: SHEET_NATURE, c: 2, r: 0, cat: 'nature', id: 'bush_berries', w: 112, h: 86, src: 'ai_illustrated' },
    { sheet: SHEET_NATURE, c: 2, r: 0, cat: 'nature', id: 'bush_lush', w: 112, h: 86, src: 'ai_variant', opt: { flop: true, modulate: { hue: 14, saturation: 0.92 } } },
    { sheet: SHEET_NATURE, c: 2, r: 0, cat: 'nature', id: 'bush_flowering', w: 110, h: 84, src: 'ai_variant', opt: { modulate: { hue: 32, brightness: 1.06 } } },
    { sheet: SHEET_NATURE, c: 3, r: 0, cat: 'nature', id: 'rock_boulder', w: 120, h: 86, src: 'ai_illustrated' },
    { sheet: SHEET_NATURE, c: 3, r: 0, cat: 'nature', id: 'rock_cluster', w: 106, h: 74, src: 'ai_variant', opt: { flop: true, modulate: { brightness: 0.94 } } },

    { sheet: SHEET_NATURE, c: 0, r: 1, cat: 'buildings', id: 'cottage_timber_a', w: 256, h: 240, src: 'ai_illustrated', opt: { stripEdgeSlivers: true } },
    { sheet: SHEET_NATURE, c: 1, r: 1, cat: 'buildings', id: 'village_well', w: 148, h: 174, src: 'ai_illustrated', opt: { clearInteriorWhite: true, stripEdgeSlivers: true } },
    { sheet: SHEET_NATURE, c: 2, r: 1, cat: 'buildings', id: 'wooden_bridge', w: 220, h: 146, src: 'ai_illustrated', opt: { clearInteriorWhite: true, stripEdgeSlivers: true } },
    { sheet: SHEET_NATURE, c: 3, r: 1, cat: 'campfire', id: 'campfire_base', w: 164, h: 108, src: 'ai_illustrated', sub: { x: 0.04, y: 0.56, w: 0.92, h: 0.44 }, opt: { stripEdgeSlivers: true } },
    { sheet: SHEET_NATURE, c: 3, r: 1, cat: 'campfire', id: 'campfire_flames', w: 112, h: 128, src: 'ai_illustrated', sub: { x: 0.24, y: 0.04, w: 0.52, h: 0.62 }, opt: { stripEdgeSlivers: true } },

    // Sheet B (Village Cottages, Tavern Exterior, Decor)
    { sheet: SHEET_VILLAGE, c: 0, r: 0, cat: 'buildings', id: 'cottage_timber_b', w: 256, h: 244, src: 'ai_illustrated', opt: { stripEdgeSlivers: true } },
    { sheet: SHEET_VILLAGE, c: 0, r: 0, cat: 'buildings', id: 'cottage_chimney', w: 260, h: 248, src: 'ai_variant', opt: { flop: true, modulate: { hue: -12, brightness: 1.02 }, stripEdgeSlivers: true } },
    { sheet: SHEET_VILLAGE, c: 1, r: 0, cat: 'buildings', id: 'tavern_exterior', w: 310, h: 270, src: 'ai_illustrated', opt: { stripEdgeSlivers: true } },
    { sheet: SHEET_VILLAGE, c: 2, r: 0, cat: 'buildings', id: 'storage_shed', w: 208, h: 196, src: 'ai_illustrated', opt: { stripEdgeSlivers: true } },
    { sheet: SHEET_VILLAGE, c: 3, r: 0, cat: 'buildings', id: 'tavern_bookshelf', w: 132, h: 168, src: 'ai_illustrated', opt: { stripEdgeSlivers: true } },
    { sheet: SHEET_VILLAGE, c: 0, r: 1, cat: 'buildings', id: 'fence_horizontal', w: 148, h: 72, src: 'ai_illustrated', opt: { clearInteriorWhite: true, stripEdgeSlivers: true } },
    { sheet: SHEET_VILLAGE, c: 1, r: 1, cat: 'buildings', id: 'signpost', w: 94, h: 134, src: 'ai_illustrated', opt: { clearInteriorWhite: true, stripEdgeSlivers: true } },
    { sheet: SHEET_VILLAGE, c: 2, r: 1, cat: 'campfire', id: 'cooking_cauldron', w: 118, h: 118, src: 'ai_illustrated', opt: { clearInteriorWhite: true, stripEdgeSlivers: true } },
    { sheet: SHEET_VILLAGE, c: 3, r: 1, cat: 'campfire', id: 'firewood_stack', w: 102, h: 74, src: 'ai_illustrated', sub: { x: 0.02, y: 0.08, w: 0.56, h: 0.66 }, opt: { stripEdgeSlivers: true } },
    { sheet: SHEET_VILLAGE, c: 3, r: 1, cat: 'campfire', id: 'woven_blanket', w: 108, h: 66, src: 'ai_illustrated', sub: { x: 0.44, y: 0.48, w: 0.54, h: 0.5 }, opt: { stripEdgeSlivers: true } },

    // Sheet C (Tavern Interior, Spirit Forest, Judgment Plaza)
    { sheet: SHEET_TAVERN, c: 0, r: 0, cat: 'buildings', id: 'tavern_counter', w: 240, h: 128, src: 'ai_illustrated', opt: { stripEdgeSlivers: true } },
    { sheet: SHEET_TAVERN, c: 1, r: 0, cat: 'buildings', id: 'tavern_fireplace', w: 176, h: 192, src: 'ai_illustrated', opt: { stripEdgeSlivers: true } },
    { sheet: SHEET_TAVERN, c: 2, r: 0, cat: 'campfire', id: 'oak_barrel', w: 74, h: 90, src: 'ai_illustrated', sub: { x: 0.04, y: 0.08, w: 0.45, h: 0.82 }, opt: { stripEdgeSlivers: true } },
    { sheet: SHEET_TAVERN, c: 2, r: 0, cat: 'campfire', id: 'supply_crate', w: 78, h: 78, src: 'ai_illustrated', sub: { x: 0.44, y: 0.34, w: 0.54, h: 0.62 }, opt: { stripEdgeSlivers: true } },
    { sheet: SHEET_TAVERN, c: 3, r: 0, cat: 'campfire', id: 'wooden_bench', w: 116, h: 68, src: 'ai_illustrated', sub: { x: 0.02, y: 0.06, w: 0.68, h: 0.82 }, opt: { clearInteriorWhite: true, stripEdgeSlivers: true } },
    { sheet: SHEET_TAVERN, c: 3, r: 0, cat: 'campfire', id: 'stump_seat', w: 76, h: 64, src: 'ai_illustrated', sub: { x: 0.62, y: 0.52, w: 0.36, h: 0.44 }, opt: { stripEdgeSlivers: true } },
    { sheet: SHEET_TAVERN, c: 3, r: 0, cat: 'nature', id: 'tree_stump', w: 84, h: 72, src: 'ai_illustrated', sub: { x: 0.62, y: 0.52, w: 0.36, h: 0.44 }, opt: { stripEdgeSlivers: true } },
    { sheet: SHEET_TAVERN, c: 0, r: 1, cat: 'nature', id: 'spirit_tree_glow', w: 192, h: 232, src: 'ai_illustrated', opt: { softCyanHalo: true, stripEdgeSlivers: true } },
    { sheet: SHEET_TAVERN, c: 1, r: 1, cat: 'nature', id: 'mushrooms_glowing', w: 84, h: 74, src: 'ai_illustrated', opt: { softCyanHalo: true, stripEdgeSlivers: true } },
    { sheet: SHEET_TAVERN, c: 2, r: 1, cat: 'buildings', id: 'fence_post', w: 72, h: 118, src: 'ai_illustrated', opt: { softCyanHalo: true, clearInteriorWhite: true, stripEdgeSlivers: true } },
    { sheet: SHEET_TAVERN, c: 3, r: 1, cat: 'buildings', id: 'judgment_platform', w: 310, h: 186, src: 'ai_illustrated', opt: { clearInteriorWhite: true, stripEdgeSlivers: true } },
  ];

  for (const s of aiSpecs) {
    const cell = await extractCell(s.sheet, 4, 2, s.c, s.r, s.sub ?? null);
    const png = await removeWhiteBgAndTrim(cell, s.w, s.h, s.opt ?? {});
    await saveAsset(s.cat, s.id, png, s.w, s.h, s.src);
  }

  // =========================================================================
  // 2. REMAINING CRISP 2D CARTOON VECTOR-ILLUSTRATED ASSETS (SMALL FLORA, PATHS,
  //    15 ROLE EQUIPMENT & 10 ATMOSPHERIC EFFECTS — TOTAL = 70 ASSETS!)
  // =========================================================================
  const INK = '#231710';

  // Small Nature Flora (7)
  await saveSvgAsset('nature', 'grass_tuft_a', 80, 52, `
    <path d="M12,46 Q18,16 26,44 Q38,8 46,44 Q58,18 68,46 Z" fill="#4b8b3b" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"/>
    <path d="M22,46 Q32,20 40,46 Q50,24 58,46 Z" fill="#6ab04c" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>
  `);
  await saveSvgAsset('nature', 'grass_tuft_b', 84, 58, `
    <path d="M10,52 Q16,12 28,50 Q42,4 52,50 Q66,14 74,52 Z" fill="#3f7c34" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"/>
    <path d="M24,52 Q36,18 46,52 Q56,24 64,52 Z" fill="#70b84f" stroke="${INK}" stroke-width="3"/>
  `);
  await saveSvgAsset('nature', 'flowers_wild', 78, 56, `
    <ellipse cx="39" cy="44" rx="28" ry="8" fill="#4a8739" stroke="${INK}" stroke-width="3"/>
    <circle cx="22" cy="34" r="7" fill="#fef08a" stroke="${INK}" stroke-width="2.5"/><circle cx="22" cy="34" r="2.6" fill="#f59e0b"/>
    <circle cx="40" cy="24" r="8" fill="#fbcfe8" stroke="${INK}" stroke-width="2.5"/><circle cx="40" cy="24" r="3" fill="#facc15"/>
    <circle cx="57" cy="33" r="7" fill="#ffffff" stroke="${INK}" stroke-width="2.5"/><circle cx="57" cy="33" r="2.6" fill="#f59e0b"/>
  `);
  await saveSvgAsset('nature', 'flowers_moonlit', 78, 56, `
    <ellipse cx="39" cy="44" rx="28" ry="8" fill="#1e4d5c" stroke="${INK}" stroke-width="3"/>
    <circle cx="22" cy="34" r="7" fill="#7dd3fc" stroke="${INK}" stroke-width="2.5"/><circle cx="22" cy="34" r="2.6" fill="#e0f2fe"/>
    <circle cx="40" cy="24" r="8" fill="#c084fc" stroke="${INK}" stroke-width="2.5"/><circle cx="40" cy="24" r="3" fill="#fef9c3"/>
    <circle cx="57" cy="33" r="7" fill="#38bdf8" stroke="${INK}" stroke-width="2.5"/><circle cx="57" cy="33" r="2.6" fill="#ffffff"/>
  `);
  await saveSvgAsset('nature', 'mushrooms_red', 72, 62, `
    <ellipse cx="36" cy="52" rx="24" ry="7" fill="#3e7532" stroke="${INK}" stroke-width="2.5"/>
    <rect x="20" y="34" width="10" height="17" rx="4" fill="#fef3c7" stroke="${INK}" stroke-width="2.8"/>
    <path d="M10,36 C10,16 40,16 40,36 Z" fill="#dc2626" stroke="${INK}" stroke-width="3"/>
    <circle cx="20" cy="27" r="3" fill="#ffffff"/><circle cx="30" cy="26" r="2.5" fill="#ffffff"/>
    <rect x="44" y="39" width="8" height="12" rx="3" fill="#fef3c7" stroke="${INK}" stroke-width="2.6"/>
    <path d="M36,41 C36,27 60,27 60,41 Z" fill="#ef4444" stroke="${INK}" stroke-width="2.8"/>
    <circle cx="47" cy="34" r="2.2" fill="#ffffff"/>
  `);
  await saveSvgAsset('nature', 'fallen_branch', 124, 56, `
    <path d="M12,38 Q56,22 110,34 L106,45 Q56,34 16,47 Z" fill="#7c4f2b" stroke="${INK}" stroke-width="3.5" stroke-linejoin="round"/>
    <path d="M62,28 L76,12 L82,16 L70,30 Z" fill="#6b4222" stroke="${INK}" stroke-width="3"/>
    <ellipse cx="44" cy="28" rx="14" ry="5" fill="#5da246" stroke="${INK}" stroke-width="2.5"/>
  `);

  // Building Stone Path Slab (1) + Campfire Embers (1)
  await saveSvgAsset('buildings', 'stone_path_tile', 132, 74, `
    <ellipse cx="44" cy="36" rx="30" ry="18" fill="#9ca3af" stroke="${INK}" stroke-width="3"/>
    <ellipse cx="88" cy="30" rx="24" ry="14" fill="#8b949e" stroke="${INK}" stroke-width="3"/>
    <ellipse cx="78" cy="52" rx="20" ry="12" fill="#a8b0ba" stroke="${INK}" stroke-width="3"/>
    <ellipse cx="30" cy="54" rx="14" ry="9" fill="#8f98a2" stroke="${INK}" stroke-width="2.8"/>
  `);
  await saveSvgAsset('campfire', 'campfire_embers', 132, 82, `
    <defs><radialGradient id="eg"><stop offset="0%" stop-color="#fef08a"/><stop offset="55%" stop-color="#f97316"/><stop offset="100%" stop-color="#7c2d12" stop-opacity="0"/></radialGradient></defs>
    <ellipse cx="66" cy="44" rx="52" ry="26" fill="url(#eg)"/>
    <circle cx="52" cy="42" r="5" fill="#fef08a"/><circle cx="78" cy="46" r="4" fill="#fb923c"/><circle cx="65" cy="37" r="4.5" fill="#fde047"/>
  `);

  // 15 Role Equipment Assets (crisp 2D cartoon standalone files in public/assets/environment/role_equipment/)
  const roleEq = [
    ['potion_heal', 72, 86, `<rect x="28" y="8" width="16" height="11" rx="2" fill="#b45309" stroke="${INK}" stroke-width="3"/><rect x="26" y="18" width="20" height="14" fill="#e2e8f0" stroke="${INK}" stroke-width="3"/><circle cx="36" cy="56" r="24" fill="#22c55e" stroke="${INK}" stroke-width="3.5"/><ellipse cx="26" cy="48" rx="6" ry="9" fill="#bbf7d0" opacity="0.8"/>`],
    ['potion_poison', 72, 86, `<rect x="28" y="8" width="16" height="11" rx="2" fill="#92400e" stroke="${INK}" stroke-width="3"/><rect x="26" y="18" width="20" height="14" fill="#e2e8f0" stroke="${INK}" stroke-width="3"/><circle cx="36" cy="56" r="24" fill="#9333ea" stroke="${INK}" stroke-width="3.5"/><ellipse cx="26" cy="48" rx="6" ry="9" fill="#f0abfc" opacity="0.8"/>`],
    ['guard_shield', 96, 112, `<path d="M48,8 L86,24 L80,68 Q72,92 48,104 Q24,92 16,68 L10,24 Z" fill="#eab308" stroke="${INK}" stroke-width="4"/><path d="M48,20 L74,32 L70,66 Q62,84 48,92 Q34,84 26,66 L22,32 Z" fill="#1e3a5f" stroke="${INK}" stroke-width="3"/><polygon points="48,32 62,54 54,54 64,72 32,72 42,54 34,54" fill="#facc15"/>`],
    ['crystal_ball', 88, 88, `<defs><radialGradient id="cb" cx="38%" cy="34%" r="60%"><stop offset="0%" stop-color="#e0f2fe"/><stop offset="45%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#1d4ed8"/></radialGradient></defs><circle cx="44" cy="44" r="34" fill="url(#cb)" stroke="${INK}" stroke-width="4"/><path d="M48,30 A14,14 0 1,0 48,58 A11,11 0 1,1 48,30 Z" fill="#fef9c3"/>`],
    ['hunter_bow', 72, 136, `<line x1="20" y1="16" x2="20" y2="120" stroke="#fef3c7" stroke-width="3"/><path d="M20,16 Q64,68 20,120" fill="none" stroke="${INK}" stroke-width="14" stroke-linecap="round"/><path d="M20,16 Q64,68 20,120" fill="none" stroke="#92400e" stroke-width="8" stroke-linecap="round"/>`],
    ['hunter_arrow', 96, 32, `<line x1="12" y1="16" x2="76" y2="16" stroke="${INK}" stroke-width="8" stroke-linecap="round"/><line x1="12" y1="16" x2="76" y2="16" stroke="#d97706" stroke-width="4"/><polygon points="90,16 70,6 74,16 70,26" fill="#cbd5e1" stroke="${INK}" stroke-width="3"/><polygon points="8,16 24,6 28,16 24,26" fill="#fef3c7" stroke="${INK}" stroke-width="3"/>`],
    ['cupid_bow', 76, 136, `<line x1="22" y1="16" x2="22" y2="120" stroke="#fbcfe8" stroke-width="3"/><path d="M22,16 Q68,68 22,120" fill="none" stroke="${INK}" stroke-width="14" stroke-linecap="round"/><path d="M22,16 Q68,68 22,120" fill="none" stroke="#facc15" stroke-width="8" stroke-linecap="round"/>`],
    ['heart_projectile', 100, 44, `<line x1="12" y1="22" x2="70" y2="22" stroke="${INK}" stroke-width="8" stroke-linecap="round"/><line x1="12" y1="22" x2="70" y2="22" stroke="#facc15" stroke-width="4"/><path d="M92,22 C80,4 64,8 68,22 C64,36 80,40 92,22 Z" fill="#f43f5e" stroke="${INK}" stroke-width="3.5"/>`],
    ['elder_staff', 56, 172, `<path d="M28,160 L28,48 Q28,16 44,24 Q50,36 38,44" fill="none" stroke="${INK}" stroke-width="16" stroke-linecap="round"/><path d="M28,160 L28,48 Q28,16 44,24 Q50,36 38,44" fill="none" stroke="#92400e" stroke-width="9" stroke-linecap="round"/>`],
    ['chief_staff', 68, 176, `<line x1="34" y1="164" x2="34" y2="52" stroke="${INK}" stroke-width="14" stroke-linecap="round"/><line x1="34" y1="164" x2="34" y2="52" stroke="#b45309" stroke-width="8" stroke-linecap="round"/><circle cx="34" cy="34" r="24" fill="#facc15" stroke="${INK}" stroke-width="4"/><polygon points="34,18 46,42 22,42" fill="#15803d"/>`],
    ['chief_crown', 68, 44, `<polygon points="8,36 12,12 24,24 34,6 44,24 56,12 60,36" fill="#facc15" stroke="${INK}" stroke-width="4" stroke-linejoin="round"/><circle cx="34" cy="28" r="4.5" fill="#ef4444"/>`],
    ['pied_piper_flute', 112, 28, `<rect x="6" y="8" width="100" height="13" rx="6" fill="#eab308" stroke="${INK}" stroke-width="3.5"/><circle cx="32" cy="14.5" r="2.6" fill="${INK}"/><circle cx="46" cy="14.5" r="2.6" fill="${INK}"/><circle cx="60" cy="14.5" r="2.6" fill="${INK}"/><circle cx="74" cy="14.5" r="2.6" fill="${INK}"/><circle cx="88" cy="14.5" r="2.6" fill="${INK}"/>`],
    ['wolf_claw', 128, 128, `<path d="M18,26 Q64,54 106,102" fill="none" stroke="#dc2626" stroke-width="14" stroke-linecap="round"/><path d="M36,16 Q76,48 114,88" fill="none" stroke="#dc2626" stroke-width="12" stroke-linecap="round"/><path d="M12,48 Q52,72 88,112" fill="none" stroke="#dc2626" stroke-width="12" stroke-linecap="round"/><path d="M22,30 Q64,56 102,98" fill="none" stroke="#fef08a" stroke-width="4" stroke-linecap="round"/>`],
    ['silver_moon_magic', 128, 128, `<circle cx="64" cy="64" r="46" fill="none" stroke="#bae6fd" stroke-width="6" stroke-dasharray="18 8"/><path d="M72,30 A34,34 0 1,0 72,98 A26,26 0 1,1 72,30 Z" fill="#e0f2fe" stroke="${INK}" stroke-width="3"/>`],
    ['linked_hearts', 116, 80, `<path d="M36,64 C10,44 10,18 26,18 C32,18 36,24 36,28 C36,24 40,18 46,18 C62,18 62,44 36,64 Z" fill="#f43f5e" stroke="${INK}" stroke-width="3.5"/><path d="M80,64 C54,44 54,18 70,18 C76,18 80,24 80,28 C80,24 84,18 90,18 C106,18 106,44 80,64 Z" fill="#f472b6" stroke="${INK}" stroke-width="3.5"/>`],
  ];
  for (const [id, w, h, body] of roleEq) {
    await saveSvgAsset('role_equipment', id, w, h, body);
  }

  // 10 Atmospheric Environment Effects (public/assets/environment/effects/)
  const effects = [
    ['fog_bank', 256, 128, `<defs><radialGradient id="fg"><stop offset="0%" stop-color="#e2e8f0" stop-opacity="0.72"/><stop offset="65%" stop-color="#cbd5e1" stop-opacity="0.28"/><stop offset="100%" stop-color="#cbd5e1" stop-opacity="0"/></radialGradient></defs><ellipse cx="96" cy="70" rx="84" ry="42" fill="url(#fg)"/><ellipse cx="164" cy="60" rx="78" ry="38" fill="url(#fg)"/>`],
    ['cloud_puff', 220, 100, `<g fill="#f8fafc" fill-opacity="0.88"><circle cx="72" cy="56" r="28"/><circle cx="108" cy="44" r="34"/><circle cx="148" cy="56" r="26"/><rect x="68" y="54" width="82" height="28" rx="14"/></g>`],
    ['rain_streak', 24, 64, `<line x1="16" y1="6" x2="8" y2="58" stroke="#bae6fd" stroke-width="3.5" stroke-linecap="round" opacity="0.82"/>`],
    ['wind_gust', 160, 56, `<path d="M12,34 Q68,14 128,28 Q144,32 138,18 Q130,8 118,16" fill="none" stroke="#e2e8f0" stroke-width="4" stroke-linecap="round" opacity="0.75"/>`],
    ['falling_leaf', 36, 36, `<path d="M6,28 Q10,8 30,6 Q28,26 6,28 Z" fill="#f59e0b" stroke="${INK}" stroke-width="2.4"/><line x1="9" y1="25" x2="25" y2="11" stroke="${INK}" stroke-width="1.8"/>`],
    ['firefly_orb', 32, 32, `<defs><radialGradient id="ff"><stop offset="0%" stop-color="#ffffff"/><stop offset="35%" stop-color="#fef08a"/><stop offset="100%" stop-color="#facc15" stop-opacity="0"/></radialGradient></defs><circle cx="16" cy="16" r="14" fill="url(#ff)"/>`],
    ['fire_spark', 28, 28, `<defs><radialGradient id="fs"><stop offset="0%" stop-color="#fef9c3"/><stop offset="45%" stop-color="#f97316"/><stop offset="100%" stop-color="#dc2626" stop-opacity="0"/></radialGradient></defs><circle cx="14" cy="14" r="11" fill="url(#fs)"/>`],
    ['smoke_wisp', 96, 96, `<defs><radialGradient id="sm"><stop offset="0%" stop-color="#e2e8f0" stop-opacity="0.6"/><stop offset="100%" stop-color="#94a3b8" stop-opacity="0"/></radialGradient></defs><circle cx="48" cy="48" r="38" fill="url(#sm)"/>`],
    ['water_ripple', 112, 42, `<path d="M14,22 Q36,12 56,22 T98,22" fill="none" stroke="#e0f2fe" stroke-width="3.5" stroke-linecap="round" opacity="0.8"/><path d="M28,31 Q46,24 66,31" fill="none" stroke="#bae6fd" stroke-width="2.5" stroke-linecap="round" opacity="0.6"/>`],
    ['sunlight_ray', 180, 260, `<defs><linearGradient id="sr" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0%" stop-color="#fef3c7" stop-opacity="0.55"/><stop offset="100%" stop-color="#fef3c7" stop-opacity="0"/></linearGradient></defs><polygon points="20,0 110,0 176,260 64,260" fill="url(#sr)"/>`],
  ];
  for (const [id, w, h, body] of effects) {
    await saveSvgAsset('effects', id, w, h, body);
  }

  // Write JSON manifest + Markdown asset documentation
  await fs.writeFile(
    path.join(OUT_ROOT, 'manifest.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), totalAssets: manifestEntries.length, assets: manifestEntries }, null, 2)
  );

  const aiCount = manifestEntries.filter((e) => e.artSource === 'ai_illustrated').length;
  const varCount = manifestEntries.filter((e) => e.artSource === 'ai_variant').length;
  const vecCount = manifestEntries.filter((e) => e.artSource === 'vector_illustrated').length;

  const md = [
    '# Environment Asset Manifest (70 Assets)',
    '',
    `Total standardized transparent PNG assets: **${manifestEntries.length}**`,
    `- **AI-Illustrated 2D Cartoon Sprites** (extracted from 3 generated 4×2 medieval sheets): **${aiCount}**`,
    `- **Color/Pose Harmonized AI Variants**: **${varCount}**`,
    `- **Bold-Outlined Vector-Illustrated Props & Effects** (small flora, 15 role equipment icons, 10 weather textures): **${vecCount}**`,
    '',
    '| Category | Asset ID | Dimensions | Size | Source | Path |',
    '| :--- | :--- | :---: | :---: | :--- | :--- |',
    ...manifestEntries.map(
      (e) => `| ${e.category} | \`${e.id}\` | ${e.width}×${e.height} | ${e.sizeKB} KB | ${e.artSource} | \`${e.path}\` |`
    ),
    '',
    '## Image Generation Prompt Reference (for optional future standalone upgrades)',
    'For any `vector_illustrated` flora item if upgrading individually later: `"2D cartoon medieval fantasy forest RPG sprite of <asset>, bold dark brown outlines, vibrant stylized colors, slightly angled top-down view, isolated on pure white background, no text"`.',
  ].join('\n');

  await fs.mkdir(path.resolve('docs'), { recursive: true });
  await fs.writeFile(path.resolve('docs/ENVIRONMENT_ASSET_MANIFEST.md'), md);

  // Build quick contact sheet of key extracted hero props for visual inspection
  await fs.mkdir(SCRATCH_DIR, { recursive: true });
  const sampleIds = [
    ['buildings', 'tavern_exterior'],
    ['buildings', 'cottage_timber_a'],
    ['buildings', 'cottage_timber_b'],
    ['buildings', 'village_well'],
    ['buildings', 'wooden_bridge'],
    ['buildings', 'tavern_counter'],
    ['buildings', 'tavern_fireplace'],
    ['buildings', 'judgment_platform'],
    ['nature', 'pine_tree_tall'],
    ['nature', 'broadleaf_oak'],
    ['nature', 'spirit_tree_glow'],
    ['nature', 'mushrooms_glowing'],
    ['campfire', 'campfire_base'],
    ['campfire', 'cooking_cauldron'],
    ['campfire', 'wooden_bench'],
    ['campfire', 'oak_barrel'],
  ];
  const cellS = 140;
  const composites = [];
  for (let i = 0; i < sampleIds.length; i++) {
    const [cat, id] = sampleIds[i];
    const buf = await sharp(path.join(OUT_ROOT, cat, `${id}.png`))
      .resize(cellS - 12, cellS - 12, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    composites.push({
      input: buf,
      left: (i % 4) * cellS + 6,
      top: Math.floor(i / 4) * cellS + 6,
    });
  }
  await sharp({
    create: { width: cellS * 4, height: cellS * 4, channels: 4, background: { r: 30, g: 45, b: 36, alpha: 1 } },
  })
    .composite(composites)
    .png()
    .toFile(path.join(SCRATCH_DIR, 'env_extracted_preview.png'));

  console.log(`✓ Exported ${manifestEntries.length} environment assets (${aiCount} AI-illustrated, ${varCount} AI-variants, ${vecCount} vector-illustrated).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
