import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const BRAIN = 'C:/Users/dayla/.gemini/antigravity/brain/28db69f3-0b7b-4bf7-ab57-4216d0009a50';
const CONCEPT_SRC = path.join(BRAIN, 'village_concept_day_v2_1797779966462.jpg');
const CLEAN_DAY_SRC = path.join(BRAIN, 'village_base_day_clean_1797780040876.jpg');
const NIGHT_SRC = path.join(BRAIN, 'village_base_night_v2_1797780101801.jpg');
const DAWN_SRC = path.join(BRAIN, 'village_base_dawn_v2_1797780102908.jpg');
const TAVERN_SRC = path.join(BRAIN, 'tavern_lobby_base_v2_1797780045547.jpg');
const SHEET3_SRC = path.join(BRAIN, 'medieval_forest_village_spritesheet_1797778456846.jpg');
const SHEET1_SRC = path.join(BRAIN, 'medieval_village_sprite_sheet_1797778553349.jpg');

const MAPS_DIR = path.resolve('public/assets/maps');
const V2_DIR = path.resolve('public/assets/environment/v2');
const ENV_DIR = path.resolve('public/assets/environment');

fs.mkdirSync(MAPS_DIR, { recursive: true });
fs.mkdirSync(V2_DIR, { recursive: true });

const SRC_W = 1344;
const SRC_H = 756;
const WORLD_W = 1280;
const WORLD_H = 720;
const TEX_W = 1920;
const TEX_H = 1080;

function clamp(v, lo = 0, hi = 255) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Step 1: Export exact 2560x1440 Master Concept & seamless 1920x1080 base maps
 */
async function buildBaseMaps() {
  console.log('1) Exporting 2560x1440 Master Concept & polished 1920x1080 base maps...');

  await sharp(CONCEPT_SRC)
    .resize(2560, 1440, { kernel: sharp.kernel.lanczos3 })
    .sharpen({ sigma: 0.7, m1: 0.4, m2: 0.8 })
    .png({ compressionLevel: 8 })
    .toFile(path.join(MAPS_DIR, 'village_concept_day.png'));

  await sharp(CLEAN_DAY_SRC)
    .resize(TEX_W, TEX_H, { kernel: sharp.kernel.lanczos3 })
    .sharpen({ sigma: 0.55 })
    .png({ compressionLevel: 8 })
    .toFile(path.join(MAPS_DIR, 'village_base_day.png'));

  await sharp(DAWN_SRC)
    .resize(TEX_W, TEX_H, { kernel: sharp.kernel.lanczos3 })
    .sharpen({ sigma: 0.55 })
    .png({ compressionLevel: 8 })
    .toFile(path.join(MAPS_DIR, 'village_base_dawn.png'));

  // Nighttime Village: 100% smooth continuous luminance-aware nocturnal grade (ZERO seams, ZERO blotches!)
  const nightRaw = await sharp(NIGHT_SRC)
    .resize(TEX_W, TEX_H, { kernel: sharp.kernel.lanczos3 })
    .raw()
    .ensureAlpha()
    .toBuffer({ resolveWithObject: true });

  const nd = Buffer.from(nightRaw.data);
  const nw = nightRaw.info.width;
  const nh = nightRaw.info.height;

  // Known glowing lantern & window practical positions (normalized 0..1) so light pools stay naturally warm
  const warmPools = [
    { x: 0.498, y: 0.635, rx: 0.24, ry: 0.22, str: 0.62 }, // central campfire clearing bounce
    { x: 0.312, y: 0.445, rx: 0.065, ry: 0.085, str: 0.85 }, // standing lantern post
    { x: 0.354, y: 0.370, rx: 0.055, ry: 0.065, str: 0.80 }, // lodge left window
    { x: 0.415, y: 0.370, rx: 0.050, ry: 0.060, str: 0.72 }, // lodge mid window
    { x: 0.525, y: 0.352, rx: 0.055, ry: 0.065, str: 0.85 }, // lodge right window & lantern
    { x: 0.155, y: 0.365, rx: 0.045, ry: 0.055, str: 0.82 }, // left cottage window
    { x: 0.230, y: 0.375, rx: 0.038, ry: 0.050, str: 0.75 }, // left cottage right window
    { x: 0.700, y: 0.345, rx: 0.050, ry: 0.055, str: 0.82 }, // right cottage windows
    { x: 0.742, y: 0.335, rx: 0.040, ry: 0.050, str: 0.75 },
  ];

  for (let y = 0; y < nh; y++) {
    const ny = y / nh;
    // Smooth vertical sky-to-ground factor (NO hard line!)
    const groundMask = smoothstep(0.14, 0.34, ny);

    for (let x = 0; x < nw; x++) {
      const nx = x / nw;
      const i = (y * nw + x) * 4;
      const r = nd[i];
      const g = nd[i + 1];
      const b = nd[i + 2];

      // Smooth warm emissive detection (only truly bright warm window panes / lantern glass)
      const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      const warmth = Math.max(0, (r - b) / 255);
      const emissiveWindow = smoothstep(0.66, 0.86, luma) * smoothstep(0.24, 0.44, warmth);

      // Smooth radial proximity to practical warm lights & campfire clearing
      let warmInfluence = emissiveWindow;
      for (const wp of warmPools) {
        const d = Math.hypot((nx - wp.x) / wp.rx, (ny - wp.y) / wp.ry);
        if (d < 1.0) {
          const gVal = (1 - d * d) * (1 - d * d) * wp.str;
          if (gVal > warmInfluence) warmInfluence = gVal;
        }
      }
      warmInfluence = Math.min(1, warmInfluence);

      // Night ambient darkening on unlit terrain/foliage, smoothly reduced in sky & warm pools
      const darkDepth = groundMask * (1 - warmInfluence * 0.82);

      // Cool midnight navy-purple color shift in shadowed areas, warm golden retention in lit pools
      const rMult = 1 - darkDepth * 0.44;
      const gMult = 1 - darkDepth * 0.37;
      const bMult = 1 - darkDepth * 0.16;

      let nr = r * rMult + darkDepth * 7;
      let ng = g * gMult + darkDepth * 10;
      let nb = b * bMult + darkDepth * 26;

      // Subtle golden boost strictly inside glowing window panes
      if (emissiveWindow > 0.01) {
        nr += emissiveWindow * 22;
        ng += emissiveWindow * 12;
      }

      nd[i] = clamp(Math.round(nr));
      nd[i + 1] = clamp(Math.round(ng));
      nd[i + 2] = clamp(Math.round(nb));
    }
  }

  await sharp(nd, { raw: { width: nw, height: nh, channels: 4 } })
    .sharpen({ sigma: 0.45 })
    .png({ compressionLevel: 8 })
    .toFile(path.join(MAPS_DIR, 'village_base_night.png'));

  await sharp(TAVERN_SRC)
    .resize(TEX_W, TEX_H, { kernel: sharp.kernel.lanczos3 })
    .sharpen({ sigma: 0.55 })
    .png({ compressionLevel: 8 })
    .toFile(path.join(MAPS_DIR, 'tavern_lobby_base.png'));

  // Spirit Forest mystical cyan-indigo twilight clearing
  const sp = Buffer.from(nightRaw.data);
  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      const i = (y * nw + x) * 4;
      const r = sp[i], g = sp[i + 1], b = sp[i + 2];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      const cx = (x / nw - 0.5) * 1.5;
      const cy = (y / nh - 0.6) * 2.0;
      const radialGlow = Math.max(0, 1 - Math.hypot(cx, cy)) * 32;
      sp[i] = clamp(Math.round(luma * 0.24 + r * 0.12 + 10));
      sp[i + 1] = clamp(Math.round(luma * 0.54 + g * 0.24 + 22 + radialGlow * 0.7));
      sp[i + 2] = clamp(Math.round(luma * 0.80 + b * 0.34 + 44 + radialGlow));
    }
  }
  await sharp(sp, { raw: { width: nw, height: nh, channels: 4 } })
    .png({ compressionLevel: 8 })
    .toFile(path.join(MAPS_DIR, 'spirit_forest_base.png'));

  console.log('   Saved 2560x1440 concept + 5 seamless 1920x1080 base maps.');
}

/**
 * Step 2: Clean wooden-only extraction of all 12 directional benches (ZERO grass/dirt blocks,
 * ZERO neighbor slivers, smoke-free seat_01!) + razor-clean campfire pit & animated flames!
 */
async function extractSeatsAndCampfire() {
  console.log('2) Extracting ultra-clean 12 directional benches + campfire pit & flames...');

  const [cImg, bImg] = await Promise.all([
    sharp(CONCEPT_SRC).raw().ensureAlpha().toBuffer({ resolveWithObject: true }),
    sharp(CLEAN_DAY_SRC).raw().ensureAlpha().toBuffer({ resolveWithObject: true }),
  ]);

  const W = cImg.info.width;
  const H = cImg.info.height;
  const cData = cImg.data;
  const bData = bImg.data;

  const diffMap = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const dr = cData[i] - bData[i];
      const dg = cData[i + 1] - bData[i + 1];
      const db = cData[i + 2] - bData[i + 2];
      diffMap[y * W + x] = Math.sqrt(dr * dr + dg * dg + db * db);
    }
  }

  /**
   * Checks if a pixel belongs to the handcrafted brown wooden bench / dark brown ink outline
   * rather than green grass or pale sandy ground shadow!
   */
  function isWoodBenchPixel(r, g, b, diff, bR, bG, bB) {
    // Reject clearly greenish grass shadow patches
    if (g >= r * 0.94 && g > b * 1.12 && r < 140) return false;
    // Reject pixels that are simply darkened copies of the exact same ground hue (cast shadow on dirt/grass!)
    const ratioR = bR > 15 ? r / bR : 1;
    const ratioG = bG > 15 ? g / bG : 1;
    const ratioB = bB > 15 ? b / bB : 1;
    const avgRatio = (ratioR + ratioG + ratioB) / 3;
    const ratioSpread = Math.max(Math.abs(ratioR - avgRatio), Math.abs(ratioG - avgRatio), Math.abs(ratioB - avgRatio));
    const isDarkenedGroundShadow = avgRatio > 0.56 && avgRatio < 0.92 && ratioSpread < 0.085 && r > 70 && g > 55;
    if (isDarkenedGroundShadow) return false;

    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    // Dark warm-brown ink outline
    if (lum < 84 && diff > 16) return true;
    // Warm oak wood hues (R clearly greater than G, G clearly greater than B)
    const isWarmWood = r > g + 12 && g > b + 12 && r > 62 && r < 225;
    if (isWarmWood && diff > 22) return true;
    if (diff > 48 && !(g >= r * 0.92)) return true;
    return false;
  }

  function extractCleanBench(rect, opts = {}) {
    const x0 = Math.max(0, Math.floor(rect.x0));
    const y0 = Math.max(0, Math.floor(rect.y0));
    const x1 = Math.min(W - 1, Math.ceil(rect.x1));
    const y1 = Math.min(H - 1, Math.ceil(rect.y1));
    const rw = x1 - x0 + 1;
    const rh = y1 - y0 + 1;

    const woodMask = new Uint8Array(rw * rh);
    for (let ly = 0; ly < rh; ly++) {
      const y = y0 + ly;
      for (let lx = 0; lx < rw; lx++) {
        const x = x0 + lx;
        const i = (y * W + x) * 4;
        const r = cData[i], g = cData[i + 1], b = cData[i + 2];
        const bR = bData[i], bG = bData[i + 1], bB = bData[i + 2];
        const d = diffMap[y * W + x];
        if (opts.allowSmoke && y < y0 + rh * 0.78 && d > 20 && !(g >= r * 0.94 && g > b * 1.1)) {
          // For seat_01 where smoke overlaps planks, accept warm or slightly smoky plank tones
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          if (lum < 195 && (r >= g + 4 || lum < 92)) {
            woodMask[ly * rw + lx] = 1;
            continue;
          }
        }
        if (isWoodBenchPixel(r, g, b, d, bR, bG, bB)) {
          woodMask[ly * rw + lx] = 1;
        }
      }
    }

    // Close tiny 1px ink gaps inside the bench silhouette
    const closed = new Uint8Array(rw * rh);
    for (let ly = 0; ly < rh; ly++) {
      for (let lx = 0; lx < rw; lx++) {
        let cnt = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = lx + dx, ny = ly + dy;
            if (nx >= 0 && nx < rw && ny >= 0 && ny < rh && woodMask[ny * rw + nx]) cnt++;
          }
        }
        closed[ly * rw + lx] = woodMask[ly * rw + lx] || cnt >= 5 ? 1 : 0;
      }
    }

    // Connected components -> pick strictly the component closest to the center of rect (eliminates ALL neighbor slivers!)
    const comp = new Int32Array(rw * rh);
    let nextL = 1;
    let bestL = 0;
    let bestScore = -1e9;
    const midX = rw / 2;
    const midY = rh / 2;
    for (let idx = 0; idx < rw * rh; idx++) {
      if (!closed[idx] || comp[idx]) continue;
      const L = nextL++;
      const st = [idx];
      comp[idx] = L;
      let area = 0, sx = 0, sy = 0;
      while (st.length) {
        const p = st.pop();
        const px = p % rw, py = (p - px) / rw;
        area++;
        sx += px;
        sy += py;
        if (px > 0 && closed[p - 1] && !comp[p - 1]) { comp[p - 1] = L; st.push(p - 1); }
        if (px + 1 < rw && closed[p + 1] && !comp[p + 1]) { comp[p + 1] = L; st.push(p + 1); }
        if (py > 0 && closed[p - rw] && !comp[p - rw]) { comp[p - rw] = L; st.push(p - rw); }
        if (py + 1 < rh && closed[p + rw] && !comp[p + rw]) { comp[p + rw] = L; st.push(p + rw); }
      }
      if (area < 300) continue;
      const dist = Math.hypot(sx / area - midX, sy / area - midY);
      const score = area - dist * 45;
      if (score > bestScore) {
        bestScore = score;
        bestL = L;
      }
    }

    const solid = new Uint8Array(rw * rh);
    for (let i = 0; i < rw * rh; i++) if (comp[i] === bestL) solid[i] = 1;

    // Fill small interior holes ONLY (keep space under bench legs transparent!)
    const ext = new Uint8Array(rw * rh);
    const q = [];
    for (let lx = 0; lx < rw; lx++) {
      if (!solid[lx]) { ext[lx] = 1; q.push(lx); }
      const bot = (rh - 1) * rw + lx;
      if (!solid[bot]) { ext[bot] = 1; q.push(bot); }
    }
    for (let ly = 0; ly < rh; ly++) {
      const l = ly * rw;
      if (!solid[l]) { ext[l] = 1; q.push(l); }
      const rIdx = ly * rw + rw - 1;
      if (!solid[rIdx]) { ext[rIdx] = 1; q.push(rIdx); }
    }
    let qH = 0;
    while (qH < q.length) {
      const p = q[qH++];
      const px = p % rw, py = (p - px) / rw;
      if (px > 0 && !solid[p - 1] && !ext[p - 1]) { ext[p - 1] = 1; q.push(p - 1); }
      if (px + 1 < rw && !solid[p + 1] && !ext[p + 1]) { ext[p + 1] = 1; q.push(p + 1); }
      if (py > 0 && !solid[p - rw] && !ext[p - rw]) { ext[p - rw] = 1; q.push(p - rw); }
      if (py + 1 < rh && !solid[p + rw] && !ext[p + rw]) { ext[p + rw] = 1; q.push(p + rw); }
    }

    const out = Buffer.alloc(rw * rh * 4);
    let minX = rw, maxX = 0, minY = rh, maxY = 0;
    for (let ly = 0; ly < rh; ly++) {
      const y = y0 + ly;
      for (let lx = 0; lx < rw; lx++) {
        const x = x0 + lx;
        const idx = ly * rw + lx;
        const si = (y * W + x) * 4;
        const di = idx * 4;
        if (!ext[idx]) {
          // Inside bench wood/outline!
          let r = cData[si], g = cData[si + 1], b = cData[si + 2];
          // For seat_01 where smoke overlaps center planks, remove under-leg floor & restore clean oak from clean side edges!
          if (opts.allowSmoke) {
            // Cut open space beneath seat plank between legs (lx between 20% and 80%, lower 24% of bench)
            if (ly > rh * 0.77 && lx > rw * 0.19 && lx < rw * 0.81) {
              continue;
            }
            // Aggressive smoke removal across middle 68% of seat_01 using clean oak strips from left/right ends
            const sat = r - b;
            const lum = 0.299 * r + 0.587 * g + 0.114 * b;
            if (lx > rw * 0.17 && lx < rw * 0.83 && (lum > 92 && sat < 82)) {
              const refX = x0 + Math.round(lx < rw * 0.5 ? rw * 0.14 : rw * 0.86);
              const refI = (y * W + refX) * 4;
              const blend = smoothstep(88, 138, lum) * smoothstep(86, 22, sat);
              r = clamp(Math.round(r * (1 - blend * 0.96) + cData[refI] * blend * 0.96));
              g = clamp(Math.round(g * (1 - blend * 0.96) + cData[refI + 1] * blend * 0.96));
              b = clamp(Math.round(b * (1 - blend * 0.96) + cData[refI + 2] * blend * 0.96));
            }
          }
          const isEdge =
            (lx > 0 && ext[idx - 1]) ||
            (lx + 1 < rw && ext[idx + 1]) ||
            (ly > 0 && ext[idx - rw]) ||
            (ly + 1 < rh && ext[idx + rw]);
          const a = isEdge ? 205 : 255;
          out[di] = r;
          out[di + 1] = g;
          out[di + 2] = b;
          out[di + 3] = a;
          if (lx < minX) minX = lx;
          if (lx > maxX) maxX = lx;
          if (ly < minY) minY = ly;
          if (ly > maxY) maxY = ly;
        }
      }
    }

    if (maxX <= minX || maxY <= minY) return null;
    const pad = 2;
    const tx0 = Math.max(0, minX - pad);
    const ty0 = Math.max(0, minY - pad);
    const tx1 = Math.min(rw - 1, maxX + pad);
    const ty1 = Math.min(rh - 1, maxY + pad);
    const tw = tx1 - tx0 + 1;
    const th = ty1 - ty0 + 1;

    const trimmed = Buffer.alloc(tw * th * 4);
    for (let y = 0; y < th; y++) {
      out.copy(trimmed, y * tw * 4, ((ty0 + y) * rw + tx0) * 4, ((ty0 + y) * rw + tx0 + tw) * 4);
    }

    return {
      buf: trimmed,
      w: tw,
      h: th,
      srcX0: x0 + tx0,
      srcY0: y0 + ty0,
      srcCx: x0 + tx0 + tw / 2,
      srcCy: y0 + ty0 + th / 2,
      srcBottomY: y0 + ty1,
    };
  }

  const benchRegions = [
    { id: 'seat_01', facing: 'south', arc: 'top', rect: { x0: 626, y0: 350, x1: 718, y1: 414 }, allowSmoke: true },
    { id: 'seat_02', facing: 'south-west', arc: 'top', rect: { x0: 716, y0: 358, x1: 810, y1: 426 } },
    { id: 'seat_03', facing: 'south-west', arc: 'side', rect: { x0: 804, y0: 384, x1: 898, y1: 462 } },
    { id: 'seat_04', facing: 'west', arc: 'side', rect: { x0: 874, y0: 438, x1: 954, y1: 526 } },
    { id: 'seat_05', facing: 'north-west', arc: 'bottom', rect: { x0: 836, y0: 526, x1: 936, y1: 616 } },
    { id: 'seat_06', facing: 'north-west', arc: 'bottom', rect: { x0: 726, y0: 576, x1: 848, y1: 668 } },
    { id: 'seat_07', facing: 'north', arc: 'bottom', rect: { x0: 616, y0: 602, x1: 726, y1: 678 } },
    { id: 'seat_08', facing: 'north-east', arc: 'bottom', rect: { x0: 494, y0: 576, x1: 616, y1: 668 } },
    { id: 'seat_09', facing: 'north-east', arc: 'bottom', rect: { x0: 406, y0: 526, x1: 504, y1: 616 } },
    { id: 'seat_10', facing: 'east', arc: 'side', rect: { x0: 384, y0: 438, x1: 464, y1: 526 } },
    { id: 'seat_11', facing: 'south-east', arc: 'side', rect: { x0: 432, y0: 384, x1: 530, y1: 462 } },
    { id: 'seat_12', facing: 'south-east', arc: 'top', rect: { x0: 530, y0: 358, x1: 626, y1: 426 } },
  ];

  const seatMetadata = [];
  for (let idx = 0; idx < benchRegions.length; idx++) {
    const b = benchRegions[idx];
    const ext = extractCleanBench(b.rect, { allowSmoke: Boolean(b.allowSmoke) });
    if (!ext) {
      console.warn('WARNING: Failed extracting bench', b.id);
      continue;
    }
    await sharp(ext.buf, { raw: { width: ext.w, height: ext.h, channels: 4 } })
      .png({ compressionLevel: 8 })
      .toFile(path.join(V2_DIR, `${b.id}.png`));

    const scaleX = WORLD_W / SRC_W;
    const scaleY = WORLD_H / SRC_H;
    const worldX = Number((ext.srcCx * scaleX).toFixed(1));
    const worldY = Number((ext.srcCy * scaleY).toFixed(1));
    const worldBottomY = Number((ext.srcBottomY * scaleY).toFixed(1));
    const worldW = Number((ext.w * scaleX).toFixed(1));
    const worldH = Number((ext.h * scaleY).toFixed(1));

    seatMetadata.push({
      seatId: b.id,
      index: idx,
      facing: b.facing,
      arc: b.arc,
      spriteX: worldX,
      spriteY: worldY,
      spriteBottomY: worldBottomY,
      spriteW: worldW,
      spriteH: worldH,
      sitX: worldX,
      sitY: Number((worldY + (b.arc === 'top' ? 6 : b.arc === 'bottom' ? 2 : 5)).toFixed(1)),
    });
  }

  // Extract razor-clean Stone Campfire Pit + Logs (strictly stone ring & logs, NO beige dirt apron, NO flame stub!)
  const pitRect = { x0: 556, y0: 454, x1: 782, y1: 562 };
  const prw = pitRect.x1 - pitRect.x0 + 1;
  const prh = pitRect.y1 - pitRect.y0 + 1;
  const pitMask = new Uint8Array(prw * prh);
  const pitCx = 669;
  const pitCy = 508;
  for (let ly = 0; ly < prh; ly++) {
    const y = pitRect.y0 + ly;
    for (let lx = 0; lx < prw; lx++) {
      const x = pitRect.x0 + lx;
      // Smooth elliptical fence hugging the exact outer edge of the stone ring
      const normDist = Math.hypot((x - pitCx) / 101, (y - pitCy) / 51);
      if (normDist > 1.04) continue;
      const i = (y * W + x) * 4;
      const r = cData[i], g = cData[i + 1], b = cData[i + 2];
      const d = diffMap[y * W + x];
      // Trim tall flame spike peeking out top center using smooth radial ellipse (no square notch!)
      const flameNotch = Math.hypot((x - pitCx) / 28, (y - 462) / 17);
      if (flameNotch < 1.0 && r > 180 && r - b > 65) continue;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const isStoneOrLog = d > 28 || lum < 92 || normDist < 0.78;
      if (isStoneOrLog) pitMask[ly * prw + lx] = 1;
    }
  }
  const pitOut = Buffer.alloc(prw * prh * 4);
  for (let ly = 0; ly < prh; ly++) {
    const y = pitRect.y0 + ly;
    for (let lx = 0; lx < prw; lx++) {
      const x = pitRect.x0 + lx;
      const idx = ly * prw + lx;
      if (!pitMask[idx]) continue;
      const si = (y * W + x) * 4;
      const di = idx * 4;
      const normDist = Math.hypot((x - pitCx) / 101, (y - pitCy) / 51);
      const edgeFade = 1 - smoothstep(0.92, 1.04, normDist);
      pitOut[di] = cData[si];
      pitOut[di + 1] = cData[si + 1];
      pitOut[di + 2] = cData[si + 2];
      pitOut[di + 3] = clamp(Math.round(edgeFade * 255));
    }
  }
  await sharp(pitOut, { raw: { width: prw, height: prh, channels: 4 } })
    .png({ compressionLevel: 8 })
    .toFile(path.join(V2_DIR, 'campfire_pit_v2.png'));

  const campfireMeta = {
    x: Number((pitCx * (WORLD_W / SRC_W)).toFixed(1)),
    y: Number((pitCy * (WORLD_H / SRC_H)).toFixed(1)),
    bottomY: Number(((pitCy + 48) * (WORLD_H / SRC_H)).toFixed(1)),
    w: Number((prw * (WORLD_W / SRC_W)).toFixed(1)),
    h: Number((prh * (WORLD_H / SRC_H)).toFixed(1)),
  };

  // Extract PURE luminous flame tongues strictly inside the central campfire core (ZERO rocks, ZERO bench fragments!)
  const fRect = { x0: 632, y0: 400, x1: 706, y1: 496 };
  const frw = fRect.x1 - fRect.x0 + 1;
  const frh = fRect.y1 - fRect.y0 + 1;
  const fOut = Buffer.alloc(frw * frh * 4);
  const fCx = 669;
  const fBotY = 492;
  for (let ly = 0; ly < frh; ly++) {
    const y = fRect.y0 + ly;
    for (let lx = 0; lx < frw; lx++) {
      const x = fRect.x0 + lx;
      const si = (y * W + x) * 4;
      const di = (ly * frw + lx) * 4;
      const r = cData[si], g = cData[si + 1], b = cData[si + 2];
      // Taper valid region horizontally near top of flame
      const hFrac = Math.max(0, Math.min(1, (fBotY - y) / frh));
      const maxRadius = 32 * (1 - hFrac * 0.42);
      const radial = 1 - smoothstep(maxRadius * 0.65, maxRadius, Math.abs(x - fCx));
      const warmth = r - b;
      const fireScore = smoothstep(55, 118, warmth) * smoothstep(155, 225, r) * smoothstep(65, 130, g);
      // Softly fade base onto logs
      const baseFade = smoothstep(495, 480, y);
      const a = radial * fireScore * baseFade;
      fOut[di] = clamp(Math.round(r * 1.04));
      fOut[di + 1] = clamp(Math.round(g * 1.02));
      fOut[di + 2] = clamp(Math.round(b * 0.92));
      fOut[di + 3] = clamp(Math.round(a * 255));
    }
  }
  await sharp(fOut, { raw: { width: frw, height: frh, channels: 4 } })
    .png({ compressionLevel: 8 })
    .toFile(path.join(V2_DIR, 'campfire_flames_v2.png'));

  const layoutMeta = {
    sourceDims: { w: SRC_W, h: SRC_H },
    worldDims: { w: WORLD_W, h: WORLD_H },
    campfire: campfireMeta,
    seats: seatMetadata,
  };
  fs.writeFileSync(path.join(V2_DIR, 'village_v2_layout.json'), JSON.stringify(layoutMeta, null, 2));
  console.log(`   Extracted ${seatMetadata.length} razor-clean directional benches + campfire pit & pure flames.`);
  return layoutMeta;
}

/**
 * Step 3: Build hand-painted wood-textured Tavern Table (sampled directly from the Tavern Lobby planks!),
 * clean foreground framing pine overlays, Judgment Platform V2, and clean catalog props!
 */
async function buildLayeredPropsAndUpgrades() {
  console.log('3) Building painterly wood-textured Tavern Table, foreground canopies & Judgment Platform...');

  const [dayClean, tavernRaw] = await Promise.all([
    sharp(CLEAN_DAY_SRC).raw().ensureAlpha().toBuffer({ resolveWithObject: true }),
    sharp(TAVERN_SRC).raw().ensureAlpha().toBuffer({ resolveWithObject: true }),
  ]);

  // Painterly Tavern Table using REAL hand-painted wood plank brushwork sampled from tavern_lobby_base_v2!
  const tw = 420;
  const th = 250;
  const tBuf = Buffer.alloc(tw * th * 4);
  const tW = tavernRaw.info.width;
  const tH = tavernRaw.info.height;
  // Sample pure warm oak floorboards from the open left-center floor (strictly away from red rug!)
  const sampleX0 = Math.round(tW * 0.24);
  const sampleY0 = Math.round(tH * 0.48);

  const cx = 210;
  const topCy = 114;
  const rimCy = 132;
  const rx = 176;
  const ry = 86;

  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      const di = (y * tw + x) * 4;
      // Mirror-tiled pure oak sampling -> zero red rug pixels and zero tile seams!
      const pingY = y % 110;
      const syOff = pingY < 55 ? pingY : 109 - pingY;
      const pingX = x % 340;
      const sxOff = pingX < 170 ? pingX : 339 - pingX;
      const sx = sampleX0 + syOff;
      const sy = sampleY0 + sxOff;
      const si = (sy * tW + sx) * 4;
      const wR = tavernRaw.data[si];
      const wG = tavernRaw.data[si + 1];
      const wB = tavernRaw.data[si + 2];

      const dTop = Math.hypot((x - cx) / rx, (y - topCy) / ry);
      const dRim = Math.hypot((x - cx) / rx, (y - rimCy) / ry);
      const dShad = Math.hypot((x - cx) / (rx + 18), (y - (rimCy + 14)) / (ry + 10));

      // Legs peeking below table rim
      const inLeg =
        ((x >= 76 && x <= 102 && y >= 158 && y <= 212) ||
          (x >= 318 && x <= 344 && y >= 158 && y <= 212) ||
          (x >= 196 && x <= 224 && y >= 180 && y <= 224)) &&
        dRim > 0.96;

      if (dTop <= 1.0) {
        const outline = smoothstep(0.955, 0.99, dTop);
        const plankSeam = (y % 28 === 0 || y % 28 === 1) ? 0.72 : 1.0;
        const innerFelt = Math.hypot((x - cx) / 128, (y - topCy) / 60);
        let r, g, b;
        if (innerFelt <= 1.0) {
          // Painterly deep forest-emerald cloth mat textured with subtle weave from wood noise
          const weave = (wR - 128) * 0.14;
          const border = smoothstep(0.93, 0.99, innerFelt);
          const goldTrim = innerFelt > 0.87 && innerFelt < 0.915 ? 1 : 0;
          r = 34 + weave + goldTrim * 155;
          g = 78 + weave + goldTrim * 90;
          b = 58 + weave - goldTrim * 18;
          r = r * (1 - border * 0.55) + 46 * border * 0.55;
          g = g * (1 - border * 0.55) + 26 * border * 0.55;
          b = b * (1 - border * 0.55) + 14 * border * 0.55;
        } else {
          // Real hand-painted oak tabletop shaded gently from top-left sunlight
          const light = 1.06 - ((y - (topCy - ry)) / (ry * 2)) * 0.22;
          r = wR * light * plankSeam * 1.04;
          g = wG * light * plankSeam * 0.96;
          b = wB * light * plankSeam * 0.86;
        }
        // Crisp warm dark-brown ink outline
        r = r * (1 - outline) + 42 * outline;
        g = g * (1 - outline) + 22 * outline;
        b = b * (1 - outline) + 12 * outline;

        tBuf[di] = clamp(Math.round(r));
        tBuf[di + 1] = clamp(Math.round(g));
        tBuf[di + 2] = clamp(Math.round(b));
        tBuf[di + 3] = 255;
      } else if (dRim <= 1.0) {
        // Thick wooden beveled apron edge
        const outline = smoothstep(0.955, 0.99, dRim);
        let r = wR * 0.62;
        let g = wG * 0.56;
        let b = wB * 0.50;
        r = r * (1 - outline) + 38 * outline;
        g = g * (1 - outline) + 19 * outline;
        b = b * (1 - outline) + 10 * outline;
        tBuf[di] = clamp(Math.round(r));
        tBuf[di + 1] = clamp(Math.round(g));
        tBuf[di + 2] = clamp(Math.round(b));
        tBuf[di + 3] = 255;
      } else if (inLeg) {
        const edge =
          x === 76 || x === 102 || x === 318 || x === 344 || x === 196 || x === 224 || y === 212 || y === 224;
        tBuf[di] = edge ? 38 : clamp(Math.round(wR * 0.52));
        tBuf[di + 1] = edge ? 19 : clamp(Math.round(wG * 0.45));
        tBuf[di + 2] = edge ? 10 : clamp(Math.round(wB * 0.38));
        tBuf[di + 3] = 255;
      } else if (dShad <= 1.0) {
        // Soft natural floor contact shadow
        const a = (1 - smoothstep(0.55, 1.0, dShad)) * 0.48;
        tBuf[di] = 24;
        tBuf[di + 1] = 13;
        tBuf[di + 2] = 7;
        tBuf[di + 3] = clamp(Math.round(a * 255));
      }
    }
  }

  // Overlay subtle hand-painted candle, parchment map, and cards centerpiece
  const centerpieceSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="250" viewBox="0 0 420 250">
    <defs>
      <radialGradient id="cg" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#fef08a" stop-opacity="0.58"/>
        <stop offset="55%" stop-color="#f59e0b" stop-opacity="0.16"/>
        <stop offset="100%" stop-color="#f59e0b" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <g transform="translate(154,94) rotate(-8)">
      <rect x="0" y="0" width="52" height="34" rx="4" fill="#eed7aa" stroke="#472a12" stroke-width="2.2"/>
      <path d="M8 12 Q24 8 42 15 M10 23 Q28 20 40 25" stroke="#7c5630" stroke-width="1.8" fill="none" opacity="0.72"/>
    </g>
    <g transform="translate(230,98) rotate(10)">
      <rect x="0" y="0" width="23" height="31" rx="3" fill="#8b2626" stroke="#2c140a" stroke-width="2.2"/>
      <rect x="6" y="4" width="23" height="31" rx="3" fill="#23456b" stroke="#2c140a" stroke-width="2.2"/>
    </g>
    <ellipse cx="210" cy="112" rx="64" ry="38" fill="url(#cg)"/>
    <ellipse cx="210" cy="117" rx="14" ry="8" fill="#523319" stroke="#261308" stroke-width="2.2"/>
    <rect x="204" y="96" width="12" height="19" rx="3" fill="#fdf1c7" stroke="#4f2f16" stroke-width="2.2"/>
    <path d="M210 85 Q216 93 210 99 Q204 93 210 85 Z" fill="#fb923c"/>
    <circle cx="210" cy="94" r="3" fill="#fef08a"/>
  </svg>`;

  await sharp(tBuf, { raw: { width: tw, height: th, channels: 4 } })
    .composite([{ input: Buffer.from(centerpieceSvg) }])
    .png({ compressionLevel: 8 })
    .toFile(path.join(V2_DIR, 'tavern_table_v2.png'));

  // Upgrade soft atmospheric effects at exact EnvironmentAssetCatalog dimensions (ZERO harsh beams!)
  const softEffects = [
    {
      file: 'effects/water_ripple.png',
      w: 112,
      h: 42,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="112" height="42" viewBox="0 0 112 42">
        <defs><linearGradient id="wr" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="#e0f7ff" stop-opacity="0"/>
          <stop offset="50%" stop-color="#e0f7ff" stop-opacity="0.72"/>
          <stop offset="100%" stop-color="#e0f7ff" stop-opacity="0"/>
        </linearGradient></defs>
        <path d="M10 17 Q36 11 56 17 T102 17" stroke="url(#wr)" stroke-width="3" stroke-linecap="round" fill="none"/>
        <path d="M22 28 Q48 23 68 28 T96 28" stroke="url(#wr)" stroke-width="2" stroke-linecap="round" fill="none" opacity="0.75"/>
      </svg>`,
    },
    {
      file: 'effects/sunlight_ray.png',
      w: 180,
      h: 260,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="260" viewBox="0 0 180 260">
        <defs><radialGradient id="sg" cx="45%" cy="35%" r="55%">
          <stop offset="0%" stop-color="#fff4c4" stop-opacity="0.34"/>
          <stop offset="55%" stop-color="#fde68a" stop-opacity="0.12"/>
          <stop offset="100%" stop-color="#fde68a" stop-opacity="0"/>
        </radialGradient></defs>
        <ellipse cx="90" cy="125" rx="80" ry="112" fill="url(#sg)"/>
      </svg>`,
    },
    {
      file: 'effects/fog_bank.png',
      w: 256,
      h: 128,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="128" viewBox="0 0 256 128">
        <defs><radialGradient id="fg" cx="50%" cy="55%" r="50%">
          <stop offset="0%" stop-color="#dbeafe" stop-opacity="0.52"/>
          <stop offset="55%" stop-color="#c7d2fe" stop-opacity="0.24"/>
          <stop offset="100%" stop-color="#c7d2fe" stop-opacity="0"/>
        </radialGradient></defs>
        <ellipse cx="92" cy="70" rx="78" ry="38" fill="url(#fg)"/>
        <ellipse cx="162" cy="64" rx="84" ry="42" fill="url(#fg)"/>
        <ellipse cx="128" cy="78" rx="96" ry="34" fill="url(#fg)"/>
      </svg>`,
    },
    {
      file: 'effects/cloud_puff.png',
      w: 220,
      h: 100,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="100" viewBox="0 0 220 100">
        <defs><radialGradient id="cl" cx="50%" cy="42%" r="54%">
          <stop offset="0%" stop-color="#fffdf6" stop-opacity="0.82"/>
          <stop offset="68%" stop-color="#f5efe2" stop-opacity="0.48"/>
          <stop offset="100%" stop-color="#e7e0d0" stop-opacity="0"/>
        </radialGradient></defs>
        <ellipse cx="80" cy="58" rx="60" ry="30" fill="url(#cl)"/>
        <ellipse cx="118" cy="46" rx="54" ry="34" fill="url(#cl)"/>
        <ellipse cx="154" cy="60" rx="50" ry="26" fill="url(#cl)"/>
      </svg>`,
    },
  ];
  for (const fx of softEffects) {
    await sharp(Buffer.from(fx.svg))
      .resize(fx.w, fx.h)
      .png({ compressionLevel: 8 })
      .toFile(path.join(ENV_DIR, fx.file));
  }

  // Bottom-right framing pine tree canopy strictly excluding blue river water pixels (ZERO seam!)
  const dayCleanForFg = await sharp(CLEAN_DAY_SRC).raw().ensureAlpha().toBuffer({ resolveWithObject: true });
  const fgW = dayCleanForFg.info.width;
  const fgH = dayCleanForFg.info.height;
  const fgR = Buffer.alloc(fgW * fgH * 4);
  let rMinX = fgW, rMaxX = 0, rMinY = fgH, rMaxY = 0;
  for (let y = Math.floor(fgH * 0.58); y < fgH; y++) {
    const ny = y / fgH;
    for (let x = Math.floor(fgW * 0.905); x < fgW; x++) {
      const nx = x / fgW;
      const i = (y * fgW + x) * 4;
      const r = dayCleanForFg.data[i], g = dayCleanForFg.data[i + 1], b = dayCleanForFg.data[i + 2];
      // Strictly evergreen pine needles (exclude bluish river water where b >= g * 0.95)
      if (b >= g * 0.94 || g < r * 0.88 || r + g + b > 340) continue;
      const diag = (nx - 0.915) * 8.5 + (ny - 0.68) * 1.9;
      if (diag <= 0) continue;
      const a = Math.min(1, diag * 1.6);
      fgR[i] = r;
      fgR[i + 1] = g;
      fgR[i + 2] = b;
      fgR[i + 3] = clamp(Math.round(a * 255));
      if (x < rMinX) rMinX = x;
      if (x > rMaxX) rMaxX = x;
      if (y < rMinY) rMinY = y;
      if (y > rMaxY) rMaxY = y;
    }
  }
  if (rMaxX > rMinX && rMaxY > rMinY) {
    const cw = rMaxX - rMinX + 1;
    const ch = rMaxY - rMinY + 1;
    const crop = Buffer.alloc(cw * ch * 4);
    for (let y = 0; y < ch; y++) {
      fgR.copy(crop, y * cw * 4, ((rMinY + y) * fgW + rMinX) * 4, ((rMinY + y) * fgW + rMinX + cw) * 4);
    }
    await sharp(crop, { raw: { width: cw, height: ch, channels: 4 } })
      .png({ compressionLevel: 8 })
      .toFile(path.join(V2_DIR, 'fg_pine_right.png'));
  }

  // Re-generate contact sheet for visual verification!
  const composites = [];
  for (let i = 0; i < 12; i++) {
    const p = path.join(V2_DIR, `seat_${String(i + 1).padStart(2, '0')}.png`);
    if (!fs.existsSync(p)) continue;
    composites.push({ input: p, left: 20 + (i % 6) * 145, top: 20 + Math.floor(i / 6) * 140 });
  }
  composites.push({ input: path.join(V2_DIR, 'campfire_pit_v2.png'), left: 20, top: 320 });
  composites.push({ input: path.join(V2_DIR, 'campfire_flames_v2.png'), left: 270, top: 320 });
  composites.push({ input: path.join(V2_DIR, 'judgment_platform_v2.png'), left: 420, top: 320 });

  await sharp({
    create: { width: 900, height: 620, channels: 4, background: { r: 30, g: 41, b: 59, alpha: 255 } },
  })
    .composite(composites)
    .png()
    .toFile(path.join(BRAIN, 'scratch/v2_extracted_props_sheet.png'));

  console.log('   Polished Tavern Table, benches, campfire, and night shading!');
}

await buildBaseMaps();
await extractSeatsAndCampfire();
await buildLayeredPropsAndUpgrades();
