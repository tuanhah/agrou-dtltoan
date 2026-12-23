import { CharacterId } from '@/multiplayer/PlayerState';

export type UniversalHandPoseId =
  | 'hand_relaxed'
  | 'hand_open'
  | 'hand_fist'
  | 'hand_wave'
  | 'hand_thumbs_up'
  | 'hand_thumbs_down'
  | 'hand_finger_heart'
  | 'hand_clap'
  | 'hand_face_cover'
  | 'hand_point'
  | 'hand_peace'
  | 'hand_grip'
  | 'hand_hold';

export interface CharacterHandPalette {
  skinFill: string;
  skinShadow: string;
  outline: string;
  sleeveFill: string;
  cuffAccent: string;
}

/**
 * Per-character hand palettes matching each of the 12 characters'
 * actual skin tone and sleeve/cuff colors so hands never look pasted from another skin.
 */
export const CHARACTER_HAND_PALETTES: Record<CharacterId, CharacterHandPalette> = {
  male: {
    skinFill: '#f9d5b8',
    skinShadow: '#e2ae88',
    outline: '#3b241c',
    sleeveFill: '#4a7c82',
    cuffAccent: '#365e63',
  },
  female: {
    skinFill: '#fce0cc',
    skinShadow: '#e6b89c',
    outline: '#3d251e',
    sleeveFill: '#c96f73',
    cuffAccent: '#a55256',
  },
  blaze: {
    skinFill: '#f3c69f',
    skinShadow: '#d69c6e',
    outline: '#361f14',
    sleeveFill: '#1e3a5f',
    cuffAccent: '#f97316',
  },
  streamer: {
    skinFill: '#fae0c8',
    skinShadow: '#dfb494',
    outline: '#2b2430',
    sleeveFill: '#1e293b',
    cuffAccent: '#22d3ee',
  },
  nerdy: {
    skinFill: '#fbe2cc',
    skinShadow: '#e3b896',
    outline: '#3b281c',
    sleeveFill: '#d99b26',
    cuffAccent: '#f8fafc',
  },
  frost: {
    skinFill: '#f7e6de',
    skinShadow: '#d9c0b6',
    outline: '#292238',
    sleeveFill: '#433878',
    cuffAccent: '#93c5fd',
  },
  yuna: {
    skinFill: '#fde5d4',
    skinShadow: '#e3bca4',
    outline: '#3f2822',
    sleeveFill: '#e8d7be',
    cuffAccent: '#c9b18f',
  },
  wony: {
    skinFill: '#fde6dc',
    skinShadow: '#e5bdb0',
    outline: '#382234',
    sleeveFill: '#9364b8',
    cuffAccent: '#f5d0fe',
  },
  nova: {
    skinFill: '#f5e2de',
    skinShadow: '#d5b7b6',
    outline: '#221c30',
    sleeveFill: '#27273a',
    cuffAccent: '#22d3ee',
  },
  cr7: {
    skinFill: '#e8b68c',
    skinShadow: '#c78c5e',
    outline: '#331d12',
    sleeveFill: '#dc2626',
    cuffAccent: '#15803d',
  },
  m10: {
    skinFill: '#f2c8a4',
    skinShadow: '#d39f77',
    outline: '#332016',
    sleeveFill: '#60a5fa',
    cuffAccent: '#f8fafc',
  },
  neymar: {
    skinFill: '#e4b082',
    skinShadow: '#c28656',
    outline: '#331e12',
    sleeveFill: '#facc15',
    cuffAccent: '#16a34a',
  },
};

export const ALL_UNIVERSAL_HAND_POSES: readonly UniversalHandPoseId[] = [
  'hand_relaxed',
  'hand_open',
  'hand_fist',
  'hand_wave',
  'hand_thumbs_up',
  'hand_thumbs_down',
  'hand_finger_heart',
  'hand_clap',
  'hand_face_cover',
  'hand_point',
  'hand_peace',
  'hand_grip',
  'hand_hold',
] as const;

export function getCharacterHandTextureKey(characterId: CharacterId, pose: UniversalHandPoseId): string {
  return `char_${characterId}_${pose}`;
}

/**
 * Draws a crisp chibi hand pose + matching clothing cuff onto a 36x36 Canvas2D context.
 */
export function drawChibiHandPose(
  ctx: CanvasRenderingContext2D,
  pose: UniversalHandPoseId,
  palette: CharacterHandPalette
): void {
  const { skinFill, skinShadow, outline, sleeveFill, cuffAccent } = palette;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = outline;
  ctx.lineWidth = 2;

  const drawCuff = (cx: number, cy: number, w = 13, h = 6) => {
    ctx.fillStyle = sleeveFill;
    ctx.beginPath();
    ctx.roundRect(cx - w / 2, cy - h / 2, w, h, 2.5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = cuffAccent;
    ctx.fillRect(cx - w / 2 + 2, cy - 1, w - 4, 2);
  };

  const drawPalmBase = (cx: number, cy: number, rx = 7.5, ry = 7) => {
    ctx.fillStyle = skinFill;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = skinShadow;
    ctx.beginPath();
    ctx.ellipse(cx + 1.2, cy + 2, rx * 0.58, ry * 0.45, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = outline;
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
  };

  switch (pose) {
    case 'hand_relaxed':
      drawCuff(18, 28, 12, 6);
      drawPalmBase(18, 19, 6.8, 7.2);
      ctx.fillStyle = skinFill;
      ctx.beginPath();
      ctx.ellipse(11.5, 19, 2.6, 4.2, -0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;

    case 'hand_open':
      drawCuff(18, 30, 12, 5.5);
      for (const [fx, fy, a] of [
        [11.5, 11.5, -0.28],
        [15.5, 8.5, -0.08],
        [19.8, 8.5, 0.08],
        [24.0, 11.5, 0.28],
      ]) {
        ctx.fillStyle = skinFill;
        ctx.beginPath();
        ctx.ellipse(fx, fy, 2.2, 5.2, a, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      drawPalmBase(18, 20, 7.8, 7);
      ctx.fillStyle = skinFill;
      ctx.beginPath();
      ctx.ellipse(9.5, 20, 2.5, 4.5, -0.65, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;

    case 'hand_fist':
      drawCuff(18, 29, 12, 6);
      drawPalmBase(18, 18.5, 8.2, 7.4);
      // Knuckle creases
      ctx.strokeStyle = outline;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(12, 16);
      ctx.lineTo(24, 16);
      ctx.moveTo(15.5, 12.5);
      ctx.lineTo(15.5, 16.5);
      ctx.moveTo(20.5, 12.5);
      ctx.lineTo(20.5, 16.5);
      ctx.stroke();
      // Folded thumb
      ctx.lineWidth = 2;
      ctx.fillStyle = skinFill;
      ctx.beginPath();
      ctx.ellipse(13, 20.5, 4.5, 2.7, 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;

    case 'hand_wave':
      drawCuff(18, 30, 12, 5.5);
      for (const [fx, fy, a] of [
        [10.5, 11.5, -0.35],
        [15, 8, -0.1],
        [20, 8, 0.1],
        [25, 11.5, 0.35],
      ]) {
        ctx.fillStyle = skinFill;
        ctx.beginPath();
        ctx.ellipse(fx, fy, 2.3, 5.4, a, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      drawPalmBase(18, 20, 8, 7.2);
      ctx.fillStyle = skinFill;
      ctx.beginPath();
      ctx.ellipse(9.2, 20.5, 2.5, 4.4, -0.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;

    case 'hand_thumbs_up':
      drawCuff(14, 29, 11, 5.5);
      // Upright thumb
      ctx.fillStyle = skinFill;
      ctx.beginPath();
      ctx.ellipse(17, 10, 3.3, 6.8, -0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Curled fist body
      drawPalmBase(19, 21.5, 7.8, 6.4);
      ctx.beginPath();
      ctx.moveTo(15, 19);
      ctx.lineTo(25.5, 19);
      ctx.moveTo(15, 22.8);
      ctx.lineTo(25, 22.8);
      ctx.stroke();
      break;

    case 'hand_thumbs_down':
      drawCuff(14, 7.5, 11, 5.5);
      // Downward thumb
      ctx.fillStyle = skinFill;
      ctx.beginPath();
      ctx.ellipse(17, 26, 3.3, 6.8, 0.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Curled fist body
      drawPalmBase(19, 14.5, 7.8, 6.4);
      ctx.beginPath();
      ctx.moveTo(15, 13);
      ctx.lineTo(25, 13);
      ctx.moveTo(15, 16.8);
      ctx.lineTo(25.5, 16.8);
      ctx.stroke();
      break;

    case 'hand_finger_heart':
      // Curved C-shaped half-heart hand (paired left & right form a heart!)
      drawCuff(18, 30, 11, 5.5);
      ctx.fillStyle = skinFill;
      ctx.beginPath();
      ctx.ellipse(19, 13, 6.5, 3.2, -0.42, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      drawPalmBase(18, 21, 7.2, 6.2);
      // Tiny glowing heart accent right at fingertips
      ctx.fillStyle = '#fb7185';
      ctx.strokeStyle = '#9f1239';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(18, 12.5);
      ctx.bezierCurveTo(13, 8.5, 14, 4.5, 18, 7.2);
      ctx.bezierCurveTo(22, 4.5, 23, 8.5, 18, 12.5);
      ctx.fill();
      ctx.stroke();
      break;

    case 'hand_clap':
      drawCuff(18, 30, 12, 5.5);
      ctx.fillStyle = skinFill;
      ctx.beginPath();
      ctx.ellipse(18, 12, 4.2, 7.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      drawPalmBase(18, 21, 6.8, 6.8);
      ctx.fillStyle = skinFill;
      ctx.beginPath();
      ctx.ellipse(12, 20, 2.4, 4.2, -0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;

    case 'hand_face_cover':
      // Curved gentle palm for wiping tears / touching face
      drawCuff(18, 30, 12, 5.5);
      for (const [fx, fy, a] of [
        [13.5, 11, -0.15],
        [17.5, 9.5, 0],
        [21.5, 11, 0.15],
      ]) {
        ctx.fillStyle = skinFill;
        ctx.beginPath();
        ctx.ellipse(fx, fy, 2.4, 5.2, a, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      drawPalmBase(18, 20.5, 7.4, 6.8);
      break;

    case 'hand_point':
      // Chin-touching / pointing hand with clear index finger
      drawCuff(18, 30, 12, 5.5);
      ctx.fillStyle = skinFill;
      ctx.beginPath();
      ctx.ellipse(16.5, 9.5, 2.6, 7.0, -0.08, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      drawPalmBase(18.5, 21, 7.4, 6.6);
      break;

    case 'hand_peace':
      drawCuff(18, 30, 12, 5.5);
      ctx.fillStyle = skinFill;
      ctx.beginPath();
      ctx.ellipse(14, 10, 2.4, 6.5, -0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(22, 10, 2.4, 6.5, 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      drawPalmBase(18, 21, 7.2, 6.4);
      break;

    case 'hand_grip':
    case 'hand_hold':
    default:
      drawCuff(18, 29, 12, 6);
      drawPalmBase(18, 19, 7.8, 7.2);
      ctx.fillStyle = skinFill;
      ctx.beginPath();
      ctx.ellipse(11.5, 19.5, 3, 4.2, -0.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
  }
}
