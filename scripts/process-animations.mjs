/**
 * Real Sprite-Sheet Animation Processing Pipeline
 * Extracts 4-frame animation strips from assets_src/anim/<charId>/
 * (walk_south.jpg, walk_east.jpg, walk_north.jpg, sit_blink.jpg),
 * removes the cream background cleanly via flood-fill + anti-alias defringing,
 * normalizes every frame to 256x256 with consistent feet-baseline alignment,
 * and packs horizontal Phaser 3 sprite sheets into public/assets/animations/<charId>/.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = process.cwd();
const ANIM_SRC_ROOT = path.join(ROOT, 'assets_src', 'anim');
const ANIM_OUT_ROOT = path.join(ROOT, 'public', 'assets', 'animations');
const CHAR_VIEWS_ROOT = path.join(ROOT, 'public', 'assets', 'characters');

const FRAME_W = 256;
const FRAME_H = 256;
const ANCHOR_X = 128;
const ANCHOR_Y = 241;
const TARGET_H = 216;

function colorDist(r1, g1, b1, r2, g2, b2) {
  return Math.abs(r1 - r2) + Math.abs(g1 - g2) + Math.abs(b1 - b2);
}

function detectHorizontalFrames(data, width, height, bg) {
  const isFg = (x, y) => {
    const i = (y * width + x) * 4;
    return colorDist(data[i], data[i + 1], data[i + 2], bg[0], bg[1], bg[2]) >= 42;
  };
  const spans = [];
  let inSpan = false;
  let start = 0;
  for (let x = 0; x < width; x++) {
    let any = false;
    for (let y = 0; y < height; y++) {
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
      if (x - start > 50) spans.push([start, x - 1]);
    }
  }
  if (inSpan && width - start > 50) spans.push([start, width - 1]);

  return spans.map(([sx, ex]) => {
    let minY = height;
    let maxY = 0;
    for (let y = 0; y < height; y++) {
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

function removeBg(rgba, w, h, bg) {
  const out = Buffer.from(rgba);
  const visited = new Uint8Array(w * h);
  const isBg = new Uint8Array(w * h);
  const q = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const enqueue = (x, y) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const p = y * w + x;
    if (visited[p]) return;
    const i = p * 4;
    if (colorDist(out[i], out[i + 1], out[i + 2], bg[0], bg[1], bg[2]) < 52) {
      visited[p] = 1;
      isBg[p] = 1;
      q[tail++] = p;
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
    const p = q[head++];
    const x = p % w;
    const y = (p - x) / w;
    enqueue(x + 1, y);
    enqueue(x - 1, y);
    enqueue(x, y + 1);
    enqueue(x, y - 1);
  }
  for (let p = 0; p < w * h; p++) {
    if (isBg[p]) out[p * 4 + 3] = 0;
  }

  // Anti-alias outer cream fringe removal
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      if (isBg[p]) continue;
      if (!(isBg[p - 1] || isBg[p + 1] || isBg[p - w] || isBg[p + w])) continue;
      const i = p * 4;
      const d = colorDist(out[i], out[i + 1], out[i + 2], bg[0], bg[1], bg[2]);
      if (d < 98) {
        const f = Math.max(0, (d - 44) / 54);
        out[i + 3] = Math.round(out[i + 3] * f * f);
      }
    }
  }
  return out;
}

async function extractFramesFromStrip(srcPath, flipHorizontal = false, scaleByRefHeight = null) {
  const { data, info } = await sharp(srcPath).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const bg = [data[0], data[1], data[2]];
  const boxes = detectHorizontalFrames(data, info.width, info.height, bg);
  if (boxes.length !== 4) {
    throw new Error(`Expected 4 frames in ${srcPath}, detected ${boxes.length}`);
  }

  // Use consistent scale across all 4 frames in a strip (e.g. seated pose stays proportional to standing!)
  const refH = scaleByRefHeight ?? Math.max(...boxes.map((b) => b.h));
  const scale = TARGET_H / refH;

  const frames = [];
  for (const box of boxes) {
    const pad = 8;
    const ex = Math.max(0, box.x - pad);
    const ey = Math.max(0, box.y - pad);
    const ew = Math.min(info.width - ex, box.w + pad * 2);
    const eh = Math.min(info.height - ey, box.h + pad * 2);

    const cut = await sharp(srcPath)
      .extract({ left: ex, top: ey, width: ew, height: eh })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const clean = removeBg(cut.data, cut.info.width, cut.info.height, bg);

    let minX = ew, minY = eh, maxX = 0, maxY = 0;
    for (let y = 0; y < eh; y++) {
      for (let x = 0; x < ew; x++) {
        if (clean[(y * ew + x) * 4 + 3] > 20) {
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
        tight[d] = clean[s];
        tight[d + 1] = clean[s + 1];
        tight[d + 2] = clean[s + 2];
        tight[d + 3] = clean[s + 3];
      }
    }

    const scaledW = Math.min(FRAME_W - 4, Math.max(1, Math.round(tw * scale)));
    const scaledH = Math.min(FRAME_H - 4, Math.max(1, Math.round(th * scale)));

    let pipe = sharp(tight, { raw: { width: tw, height: th, channels: 4 } });
    if (flipHorizontal) pipe = pipe.flop();
    const resized = await pipe
      .resize(scaledW, scaledH, { kernel: sharp.kernel.lanczos3 })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const left = Math.max(0, Math.min(FRAME_W - resized.info.width, Math.round(ANCHOR_X - resized.info.width / 2)));
    const top = Math.max(0, Math.min(FRAME_H - resized.info.height, ANCHOR_Y - resized.info.height));

    const frameBuf = await sharp({
      create: { width: FRAME_W, height: FRAME_H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .composite([
        {
          input: resized.data,
          raw: { width: resized.info.width, height: resized.info.height, channels: 4 },
          left,
          top,
        },
      ])
      .png()
      .toBuffer();

    frames.push(frameBuf);
  }
  return frames;
}

async function packHorizontalSheet(framePngBuffers, outPath) {
  const composites = framePngBuffers.map((buf, idx) => ({
    input: buf,
    left: idx * FRAME_W,
    top: 0,
  }));
  await sharp({
    create: {
      width: FRAME_W * framePngBuffers.length,
      height: FRAME_H,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite(composites)
    .png()
    .toFile(outPath);
}

async function processCharacterAnimations(charId) {
  const srcDir = path.join(ANIM_SRC_ROOT, charId);
  const outDir = path.join(ANIM_OUT_ROOT, charId);
  await fs.mkdir(outDir, { recursive: true });

  const walkSouth = await extractFramesFromStrip(path.join(srcDir, 'walk_south.jpg'), false);
  const walkEast = await extractFramesFromStrip(path.join(srcDir, 'walk_east.jpg'), false);
  const walkWest = await extractFramesFromStrip(path.join(srcDir, 'walk_east.jpg'), true);
  const walkNorth = await extractFramesFromStrip(path.join(srcDir, 'walk_north.jpg'), false);
  const sitBlink = await extractFramesFromStrip(path.join(srcDir, 'sit_blink.jpg'), false);

  // Open-eye standing idle frame from normalized views/south.png
  const openIdleBuf = await sharp(path.join(CHAR_VIEWS_ROOT, charId, 'views', 'south.png')).png().toBuffer();

  // Pack Phaser 3 horizontal sprite sheets
  await packHorizontalSheet([openIdleBuf, sitBlink[0]], path.join(outDir, 'idle.png'));
  await packHorizontalSheet(walkSouth, path.join(outDir, 'walk_south.png'));
  await packHorizontalSheet(walkEast, path.join(outDir, 'walk_east.png'));
  await packHorizontalSheet(walkWest, path.join(outDir, 'walk_west.png'));
  await packHorizontalSheet(walkNorth, path.join(outDir, 'walk_north.png'));
  // sit.png: [0] standing, [1] sit_down squat, [2] seated_idle 90° knees, [3] stand_up push
  await packHorizontalSheet([openIdleBuf, sitBlink[1], sitBlink[2], sitBlink[3]], path.join(outDir, 'sit.png'));

  console.log(`Packed real Phaser sprite sheets for "${charId}" (idle, walk_south, walk_east, walk_west, walk_north, sit).`);
}

async function main() {
  const entries = await fs.readdir(ANIM_SRC_ROOT, { withFileTypes: true });
  const animatedIds = [];
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    await processCharacterAnimations(ent.name);
    animatedIds.push(ent.name);
  }
  await fs.writeFile(
    path.join(ANIM_OUT_ROOT, 'manifest.json'),
    JSON.stringify({ frameWidth: FRAME_W, frameHeight: FRAME_H, characters: animatedIds }, null, 2),
    'utf8'
  );
  console.log('Animation manifest written:', animatedIds);
}

main().catch((err) => {
  console.error('Animation processing failed:', err);
  process.exit(1);
});
