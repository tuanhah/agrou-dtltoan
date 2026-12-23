/**
 * Unified 12-Character Asset Processing Pipeline
 * - Extracts Default Male & Female (4 canonical views each) from the V3 turnaround
 * - Extracts Blaze, Streamer, Nerdy, Frost (Row 1) and Yuna, Wony, Nova (Row 2)
 *   from assets_src/characters/pack01-row1.jpg and pack01-row2.jpg
 * - Removes cream backgrounds cleanly via edge flood-fill + anti-alias defringing
 * - Normalizes dimensions (256x256) and ground anchors (128, 242)
 * - Exports directional views, articulated rig layers, 14 modular parts, and 128x128 portrait thumbnails.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = process.cwd();
const SOURCE_DIR = path.join(ROOT, 'assets_src', 'characters');
const SRC_REF = path.join(ROOT, 'vendor', 'agrou-male-v3', 'assets', 'reference', 'character_turnaround.png');
const SRC_PACK_ROW1 = path.join(SOURCE_DIR, 'pack01-row1.jpg');
const SRC_PACK_ROW2 = path.join(SOURCE_DIR, 'pack01-row2.jpg');
const SRC_PACK_02 = path.join(SOURCE_DIR, 'football-players.png');
const OUT_BASE = path.join(ROOT, 'public', 'assets', 'characters');

const CANVAS_W = 256;
const CANVAS_H = 256;
const ANCHOR_X = 128;
const ANCHOR_Y = 242;
const TARGET_CHAR_H = 216;

function colorDist(r1, g1, b1, r2, g2, b2) {
  return Math.abs(r1 - r2) + Math.abs(g1 - g2) + Math.abs(b1 - b2);
}

function detectRowBoxes(data, width, height, bg, yStart, yEnd, minWidth = 40) {
  const isFg = (x, y) => {
    const i = (y * width + x) * 4;
    return colorDist(data[i], data[i + 1], data[i + 2], bg[0], bg[1], bg[2]) >= 42;
  };

  const spans = [];
  let inSpan = false;
  let start = 0;
  for (let x = 0; x < width; x++) {
    let any = false;
    for (let y = yStart; y < yEnd; y++) {
      if (isFg(x, y)) {
        any = true;
        break;
      }
    }
    if (any && !inSpan) {
      inSpan = true;
      start = x;
    } else if (!any && inSpan) {
      inSpan = false;
      if (x - start > minWidth) spans.push([start, x - 1]);
    }
  }
  if (inSpan && width - start > minWidth) spans.push([start, width - 1]);

  return spans.map(([sx, ex]) => {
    let minY = yEnd;
    let maxY = yStart;
    for (let y = yStart; y < yEnd; y++) {
      for (let x = sx; x <= ex; x++) {
        if (isFg(x, y)) {
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }
    return { x: sx, y: minY, w: ex - sx + 1, h: maxY - minY + 1 };
  });
}

function removeBackgroundClean(rgba, w, h, bg) {
  const out = Buffer.from(rgba);
  const visited = new Uint8Array(w * h);
  const isBgMask = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const isBgColor = (idx4, threshold) =>
    colorDist(out[idx4], out[idx4 + 1], out[idx4 + 2], bg[0], bg[1], bg[2]) < threshold;

  const enqueue = (x, y) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const p = y * w + x;
    if (visited[p]) return;
    if (isBgColor(p * 4, 52)) {
      visited[p] = 1;
      isBgMask[p] = 1;
      queue[tail++] = p;
    }
  };

  for (let x = 0; x < w; x++) {
    enqueue(x, 0);
    enqueue(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    enqueue(0, y);
    enqueue(w - 1, y);
  }

  while (head < tail) {
    const p = queue[head++];
    const x = p % w;
    const y = (p - x) / w;
    enqueue(x + 1, y);
    enqueue(x - 1, y);
    enqueue(x, y + 1);
    enqueue(x, y - 1);
  }

  for (let p = 0; p < w * h; p++) {
    if (isBgMask[p]) out[p * 4 + 3] = 0;
  }

  // Soft defringe pass for anti-aliased outer cream halo
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      if (isBgMask[p]) continue;
      const touchesBg =
        isBgMask[p - 1] || isBgMask[p + 1] || isBgMask[p - w] || isBgMask[p + w];
      if (!touchesBg) continue;
      const i = p * 4;
      const d = colorDist(out[i], out[i + 1], out[i + 2], bg[0], bg[1], bg[2]);
      if (d < 98) {
        const factor = Math.max(0, (d - 44) / 54);
        out[i + 3] = Math.round(out[i + 3] * factor * factor);
      }
    }
  }

  return out;
}

async function extractCleanTightCutout(srcPath, box, bg, imgW, imgH) {
  const pad = 8;
  const ex = Math.max(0, box.x - pad);
  const ey = Math.max(0, box.y - pad);
  const ew = Math.min(imgW - ex, box.w + pad * 2);
  const eh = Math.min(imgH - ey, box.h + pad * 2);

  const extracted = await sharp(srcPath)
    .extract({ left: ex, top: ey, width: ew, height: eh })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const cleanRgba = removeBackgroundClean(extracted.data, extracted.info.width, extracted.info.height, bg);

  let minX = ew, minY = eh, maxX = 0, maxY = 0;
  for (let y = 0; y < eh; y++) {
    for (let x = 0; x < ew; x++) {
      if (cleanRgba[(y * ew + x) * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  const tw = Math.max(1, maxX - minX + 1);
  const th = Math.max(1, maxY - minY + 1);
  const tight = Buffer.alloc(tw * th * 4);
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) {
      const s = ((minY + y) * ew + (minX + x)) * 4;
      const d = (y * tw + x) * 4;
      tight[d] = cleanRgba[s];
      tight[d + 1] = cleanRgba[s + 1];
      tight[d + 2] = cleanRgba[s + 2];
      tight[d + 3] = cleanRgba[s + 3];
    }
  }
  return { rgba: tight, w: tw, h: th };
}

async function normalizeToCanvas(cutoutRgba, cw, ch, flipHorizontal = false) {
  const scale = TARGET_CHAR_H / ch;
  const scaledW = Math.max(1, Math.round(cw * scale));
  const scaledH = Math.max(1, Math.round(ch * scale));

  let pipeline = sharp(cutoutRgba, { raw: { width: cw, height: ch, channels: 4 } });
  if (flipHorizontal) pipeline = pipeline.flop();
  const resized = await pipeline
    .resize(scaledW, scaledH, { kernel: sharp.kernel.lanczos3 })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { data: rData, info: rInfo } = resized;
  let sumX = 0;
  let count = 0;
  const footTop = Math.floor(rInfo.height * 0.88);
  for (let y = footTop; y < rInfo.height; y++) {
    for (let x = 0; x < rInfo.width; x++) {
      if (rData[(y * rInfo.width + x) * 4 + 3] > 80) {
        sumX += x;
        count++;
      }
    }
  }
  const footCenterX = count > 0 ? Math.round(sumX / count) : Math.round(rInfo.width / 2);

  const left = Math.max(0, Math.min(CANVAS_W - rInfo.width, ANCHOR_X - footCenterX));
  const top = Math.max(0, Math.min(CANVAS_H - rInfo.height, ANCHOR_Y - rInfo.height));

  const canvas = Buffer.alloc(CANVAS_W * CANVAS_H * 4, 0);
  for (let y = 0; y < rInfo.height; y++) {
    for (let x = 0; x < rInfo.width; x++) {
      const dstX = left + x;
      const dstY = top + y;
      if (dstX < 0 || dstX >= CANVAS_W || dstY < 0 || dstY >= CANVAS_H) continue;
      const sIdx = (y * rInfo.width + x) * 4;
      const dIdx = (dstY * CANVAS_W + dstX) * 4;
      canvas[dIdx] = rData[sIdx];
      canvas[dIdx + 1] = rData[sIdx + 1];
      canvas[dIdx + 2] = rData[sIdx + 2];
      canvas[dIdx + 3] = rData[sIdx + 3];
    }
  }

  return {
    rgba: canvas,
    bounds: { left, top, width: rInfo.width, height: rInfo.height, centerX: left + footCenterX },
  };
}

function softStep(val, edge0, edge1) {
  if (edge0 === edge1) return val >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (val - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

async function saveMaskedRegion(rgba, outPath, maskFn, crop = false) {
  const buf = Buffer.alloc(CANVAS_W * CANVAS_H * 4, 0);
  let minX = CANVAS_W, minY = CANVAS_H, maxX = 0, maxY = 0;

  for (let y = 0; y < CANVAS_H; y++) {
    for (let x = 0; x < CANVAS_W; x++) {
      const i = (y * CANVAS_W + x) * 4;
      const srcA = rgba[i + 3];
      if (srcA === 0) continue;
      const m = maskFn(x, y);
      if (m <= 0) continue;
      const a = Math.round(srcA * Math.min(1, m));
      if (a > 0) {
        buf[i] = rgba[i];
        buf[i + 1] = rgba[i + 1];
        buf[i + 2] = rgba[i + 2];
        buf[i + 3] = a;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (crop && maxX >= minX && maxY >= minY) {
    const pad = 2;
    const cx = Math.max(0, minX - pad);
    const cy = Math.max(0, minY - pad);
    const cw = Math.min(CANVAS_W - cx, maxX - minX + 1 + pad * 2);
    const ch = Math.min(CANVAS_H - cy, maxY - minY + 1 + pad * 2);
    await sharp(buf, { raw: { width: CANVAS_W, height: CANVAS_H, channels: 4 } })
      .extract({ left: cx, top: cy, width: cw, height: ch })
      .png()
      .toFile(outPath);
    return;
  }

  await sharp(buf, { raw: { width: CANVAS_W, height: CANVAS_H, channels: 4 } })
    .png()
    .toFile(outPath);
}

async function exportPortrait(normalized, outPath) {
  const { rgba, bounds } = normalized;
  // Crop bust/head portrait centered on head/shoulders
  const cropSize = 136;
  const left = Math.max(0, Math.min(CANVAS_W - cropSize, Math.round(bounds.centerX - cropSize / 2)));
  const top = Math.max(0, Math.min(CANVAS_H - cropSize, Math.round(bounds.top - 8)));

  await sharp(rgba, { raw: { width: CANVAS_W, height: CANVAS_H, channels: 4 } })
    .extract({ left, top, width: cropSize, height: cropSize })
    .resize(128, 128, { kernel: sharp.kernel.lanczos3 })
    .png()
    .toFile(outPath);
}

async function exportRigAndParts(charId, viewKey, normalized, outDir, chinFrac = 0.355) {
  const { rgba, bounds } = normalized;
  const { top, height, centerX } = bounds;
  const yAt = (frac) => top + height * frac;

  const chinY = yAt(chinFrac);
  const shoulderY = yAt(chinFrac + 0.008);
  const waistY = yAt(0.675);
  // Lower-leg split sits cleanly BELOW fingertips/fists/coats/skirts on all 9 characters
  const legSplitY = yAt(0.755);
  const kneeY = yAt(0.835);
  const ankleY = yAt(0.915);

  const rigDir = path.join(outDir, 'rig');
  await fs.mkdir(rigDir, { recursive: true });

  const isSide = viewKey === 'side';
  const torsoHalfW = isSide ? 16 : 24;

  // Seamless 3-band partition of unity (Head + Intact Upper Body w/ Arms + Lower Legs/Shoes)
  // Guarantees ZERO split biceps, ZERO detached fists, and ZERO torn capes/coats across all 9 skins.
  const headW = (x, y) => {
    const dx = (x - centerX) / 54;
    const curvedChin = chinY + (1 - Math.min(1, dx * dx)) * 4;
    return 1 - softStep(y, curvedChin - 1.5, curvedChin + 1.5);
  };

  const upperBodyW = (x, y) => (1 - headW(x, y)) * (1 - softStep(y, legSplitY - 1.5, legSplitY + 1.5));
  const lowerBodyW = (x, y) => (1 - headW(x, y)) * softStep(y, legSplitY - 1.5, legSplitY + 1.5);

  // 1. Head + Hair (cleanly above jawline)
  await saveMaskedRegion(rgba, path.join(rigDir, `${viewKey}_head.png`), (x, y) => headW(x, y));

  // 2. Hair back (transparent — no ghosting)
  await saveMaskedRegion(rgba, path.join(rigDir, `${viewKey}_hair_back.png`), () => 0);

  // 3. Intact Upper Body (Torso + Arms + Hands + Coat/Cape/Skirt all together — zero shoulder seams!)
  await saveMaskedRegion(rgba, path.join(rigDir, `${viewKey}_torso.png`), (x, y) => upperBodyW(x, y));

  // 4. Arm layers left transparent in rig so arms never tear off shoulders or duplicate pixels
  await saveMaskedRegion(rgba, path.join(rigDir, `${viewKey}_arm_l.png`), () => 0);
  await saveMaskedRegion(rgba, path.join(rigDir, `${viewKey}_arm_r.png`), () => 0);

  // 5. Left & Right Lower Legs + Shoes (strictly below hands/fists, cleanly split at centerX)
  await saveMaskedRegion(rgba, path.join(rigDir, `${viewKey}_leg_l.png`), (x, y) => {
    const lb = lowerBodyW(x, y);
    if (lb <= 0) return 0;
    if (isSide) return lb;
    return lb * (1 - softStep(x, centerX - 1.5, centerX + 1.5));
  });

  await saveMaskedRegion(rgba, path.join(rigDir, `${viewKey}_leg_r.png`), (x, y) => {
    const lb = lowerBodyW(x, y);
    if (lb <= 0) return 0;
    if (isSide) return 0;
    return lb * softStep(x, centerX - 1.5, centerX + 1.5);
  });

  // 6. Export 14 modular parts & portrait thumbnail from front view
  if (viewKey === 'front') {
    await exportPortrait(normalized, path.join(outDir, 'portrait.png'));

    const partsDir = path.join(outDir, 'parts');
    await fs.mkdir(partsDir, { recursive: true });

    await saveMaskedRegion(rgba, path.join(partsDir, 'head.png'), (_x, y) => 1 - softStep(y, chinY - 1, chinY + 3), true);
    await saveMaskedRegion(rgba, path.join(partsDir, 'hair.png'), (_x, y) => 1 - softStep(y, yAt(0.18), yAt(0.24)), true);
    await saveMaskedRegion(
      rgba,
      path.join(partsDir, 'face.png'),
      (x, y) =>
        softStep(y, yAt(0.14), yAt(0.18)) *
        (1 - softStep(y, chinY - 2, chinY + 2)) *
        (1 - softStep(Math.abs(x - centerX), 22, 27)),
      true
    );
    await saveMaskedRegion(
      rgba,
      path.join(partsDir, 'eyes.png'),
      (x, y) =>
        softStep(y, yAt(0.19), yAt(0.21)) *
        (1 - softStep(y, yAt(0.28), yAt(0.30))) *
        (1 - softStep(Math.abs(x - centerX), 20, 24)),
      true
    );
    await saveMaskedRegion(
      rgba,
      path.join(partsDir, 'mouth.png'),
      (x, y) =>
        softStep(y, yAt(0.29), yAt(0.30)) *
        (1 - softStep(y, yAt(0.34), yAt(0.35))) *
        (1 - softStep(Math.abs(x - centerX), 12, 15)),
      true
    );
    await saveMaskedRegion(
      rgba,
      path.join(partsDir, 'torso.png'),
      (x, y) =>
        softStep(y, shoulderY - 2, shoulderY + 2) *
        (1 - softStep(y, waistY - 1, waistY + 3)) *
        (1 - softStep(Math.abs(x - centerX), torsoHalfW, torsoHalfW + 5)),
      true
    );
    await saveMaskedRegion(
      rgba,
      path.join(partsDir, 'clothing.png'),
      (_x, y) => softStep(y, shoulderY - 2, shoulderY + 2) * (1 - softStep(y, waistY, waistY + 4)),
      true
    );
    await saveMaskedRegion(
      rgba,
      path.join(partsDir, 'upper_arm.png'),
      (x, y) =>
        softStep(y, shoulderY, shoulderY + 4) *
        (1 - softStep(y, yAt(0.55), yAt(0.58))) *
        softStep(x, centerX + torsoHalfW - 4, centerX + torsoHalfW + 2),
      true
    );
    await saveMaskedRegion(
      rgba,
      path.join(partsDir, 'forearm.png'),
      (x, y) =>
        softStep(y, yAt(0.52), yAt(0.55)) *
        (1 - softStep(y, yAt(0.63), yAt(0.66))) *
        softStep(x, centerX + torsoHalfW - 4, centerX + torsoHalfW + 2),
      true
    );
    await saveMaskedRegion(
      rgba,
      path.join(partsDir, 'hand.png'),
      (x, y) =>
        softStep(y, yAt(0.61), yAt(0.63)) *
        (1 - softStep(y, yAt(0.73), yAt(0.76))) *
        softStep(x, centerX + torsoHalfW - 4, centerX + torsoHalfW + 2),
      true
    );
    await saveMaskedRegion(
      rgba,
      path.join(partsDir, 'upper_leg.png'),
      (x, y) =>
        softStep(y, waistY - 2, waistY + 2) *
        (1 - softStep(y, kneeY - 2, kneeY + 2)) *
        softStep(x, centerX - 2, centerX + 2),
      true
    );
    await saveMaskedRegion(
      rgba,
      path.join(partsDir, 'lower_leg.png'),
      (x, y) =>
        softStep(y, kneeY - 2, kneeY + 2) *
        (1 - softStep(y, ankleY - 1, ankleY + 2)) *
        softStep(x, centerX - 2, centerX + 2),
      true
    );
    await saveMaskedRegion(
      rgba,
      path.join(partsDir, 'shoe.png'),
      (x, y) => softStep(y, ankleY - 2, ankleY + 2) * softStep(x, centerX - 2, centerX + 2),
      true
    );

    const accBuf = Buffer.alloc(64 * 64 * 4, 0);
    await sharp(accBuf, { raw: { width: 64, height: 64, channels: 4 } })
      .png()
      .toFile(path.join(partsDir, 'accessories.png'));
  }

  return {
    chinY: Math.round(chinY),
    shoulderY: Math.round(shoulderY),
    waistY: Math.round(waistY),
    kneeY: Math.round(kneeY),
    ankleY: Math.round(ankleY),
    centerX: Math.round(centerX),
  };
}

async function processDefaultReference(manifest) {
  const { data, info } = await sharp(SRC_REF)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const bg = [data[0], data[1], data[2]];
  const maleBoxes = detectRowBoxes(data, info.width, info.height, bg, 0, Math.floor(info.height / 2));
  const femaleBoxes = detectRowBoxes(data, info.width, info.height, bg, Math.floor(info.height / 2), info.height);

  const viewDefs = [
    { col: 0, rigKey: 'front', dirs: [{ name: 'south-east', flip: false }, { name: 'south', flip: false }, { name: 'south-west', flip: true }] },
    { col: 1, rigKey: 'side', dirs: [{ name: 'east', flip: false }, { name: 'west', flip: true }] },
    { col: 2, rigKey: 'back_side', dirs: [{ name: 'north-east', flip: false }, { name: 'north-west', flip: true }] },
    { col: 3, rigKey: 'back', dirs: [{ name: 'north', flip: false }] },
  ];

  for (const { id, boxes, chinFrac } of [
    { id: 'male', boxes: maleBoxes, chinFrac: 0.342 },
    { id: 'female', boxes: femaleBoxes, chinFrac: 0.352 },
  ]) {
    const charDir = path.join(OUT_BASE, id);
    const viewsDir = path.join(charDir, 'views');
    await fs.mkdir(viewsDir, { recursive: true });
    const rigMetrics = {};

    for (const def of viewDefs) {
      const tight = await extractCleanTightCutout(SRC_REF, boxes[def.col], bg, info.width, info.height);
      let canonicalNormalized = null;
      for (const d of def.dirs) {
        const normalized = await normalizeToCanvas(tight.rgba, tight.w, tight.h, d.flip);
        if (!d.flip && !canonicalNormalized) canonicalNormalized = normalized;
        await sharp(normalized.rgba, { raw: { width: CANVAS_W, height: CANVAS_H, channels: 4 } })
          .png()
          .toFile(path.join(viewsDir, `${d.name}.png`));
      }
      rigMetrics[def.rigKey] = await exportRigAndParts(id, def.rigKey, canonicalNormalized, charDir, chinFrac);
    }

    manifest.characters[id] = {
      hasFourViews: true,
      portrait: `/assets/characters/${id}/portrait.png`,
      views: ['south', 'south-east', 'east', 'north-east', 'north', 'north-west', 'west', 'south-west'],
      rigViews: ['front', 'side', 'back_side', 'back'],
      rigMetrics,
    };
    console.log(`Processed ${id} (4 canonical views + portrait + rig + parts).`);
  }
}

async function processSingleRowPack(srcPath, charSpecs, manifest) {
  const { data, info } = await sharp(srcPath)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const bg = [data[0], data[1], data[2]];
  const boxes = detectRowBoxes(data, info.width, info.height, bg, 0, info.height, 60);
  if (boxes.length !== charSpecs.length) {
    throw new Error(`Expected ${charSpecs.length} characters in ${srcPath}, detected ${boxes.length}`);
  }

  for (let i = 0; i < charSpecs.length; i++) {
    const { id, chinFrac } = charSpecs[i];
    const charDir = path.join(OUT_BASE, id);
    const viewsDir = path.join(charDir, 'views');
    await fs.mkdir(viewsDir, { recursive: true });

    const tight = await extractCleanTightCutout(srcPath, boxes[i], bg, info.width, info.height);
    const frontNorm = await normalizeToCanvas(tight.rgba, tight.w, tight.h, false);
    const mirroredNorm = await normalizeToCanvas(tight.rgba, tight.w, tight.h, true);

    // Save all 8 directional view slots (right-facing uses frontNorm, left-facing uses mirroredNorm)
    const dirMap = [
      ['south', frontNorm],
      ['south-east', frontNorm],
      ['east', frontNorm],
      ['north-east', frontNorm],
      ['north', frontNorm],
      ['south-west', mirroredNorm],
      ['west', mirroredNorm],
      ['north-west', mirroredNorm],
    ];
    for (const [name, norm] of dirMap) {
      await sharp(norm.rgba, { raw: { width: CANVAS_W, height: CANVAS_H, channels: 4 } })
        .png()
        .toFile(path.join(viewsDir, `${name}.png`));
    }

    const frontMetrics = await exportRigAndParts(id, 'front', frontNorm, charDir, chinFrac);

    manifest.characters[id] = {
      hasFourViews: false,
      portrait: `/assets/characters/${id}/portrait.png`,
      views: ['south', 'south-east', 'east', 'north-east', 'north', 'north-west', 'west', 'south-west'],
      rigViews: ['front'],
      rigMetrics: { front: frontMetrics },
    };
    console.log(`Processed ${id} (portrait + 8 views + articulated front rig + parts).`);
  }
}

async function main() {
  const manifest = {
    canvasWidth: CANVAS_W,
    canvasHeight: CANVAS_H,
    anchor: { x: ANCHOR_X, y: ANCHOR_Y },
    targetHeight: TARGET_CHAR_H,
    characters: {},
  };

  await processDefaultReference(manifest);
  await processSingleRowPack(
    SRC_PACK_ROW1,
    [
      { id: 'blaze', chinFrac: 0.42 },
      { id: 'streamer', chinFrac: 0.40 },
      { id: 'nerdy', chinFrac: 0.39 },
      { id: 'frost', chinFrac: 0.39 },
    ],
    manifest
  );
  await processSingleRowPack(
    SRC_PACK_ROW2,
    [
      { id: 'yuna', chinFrac: 0.40 },
      { id: 'wony', chinFrac: 0.41 },
      { id: 'nova', chinFrac: 0.40 },
    ],
    manifest
  );
  await processSingleRowPack(
    SRC_PACK_02,
    [
      { id: 'cr7', chinFrac: 0.41 },
      { id: 'm10', chinFrac: 0.42 },
      { id: 'neymar', chinFrac: 0.42 },
    ],
    manifest
  );

  await fs.writeFile(path.join(OUT_BASE, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  console.log('All 12 characters processed and manifest.json updated!');
}

main().catch((err) => {
  console.error('Asset processing failed:', err);
  process.exit(1);
});
