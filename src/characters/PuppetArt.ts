import { drawEquipment, wolfArt } from './RoleArt';
import type { CharacterId } from '@/multiplayer/PlayerState';
import type { Drawing, Hand } from './PuppetMotion';
import type { Limb, Point } from './Skeleton';

type Ctx = CanvasRenderingContext2D;
type Paint = string | CanvasGradient;
export type Source = (key: string) => CanvasImageSource;
const ink = '#2b1b1a';
const skin = '#ffc493';
const cached = new Map<string, Path2D>();
export function paint(c: Ctx, d: string, color: Paint = '', stroke = ink, w = 1.5) {
  let path = cached.get(d);
  if (!path) {
    path = new Path2D(d);
    cached.set(d, path);
  }
  if (color) {
    c.fillStyle = color;
    c.fill(path);
  }
  if (stroke) {
    c.strokeStyle = stroke;
    c.lineWidth = w;
    c.stroke(path);
  }
}
export function at(c: Ctx, p: Point, a = 0) {
  c.save();
  c.translate(p.x, p.y);
  c.rotate(a);
}
function shade(c: Ctx, x: number, y: number, r: number, b: number, light: string, dark: string) {
  const g = c.createLinearGradient(x, y, r, b);
  g.addColorStop(0, light);
  g.addColorStop(0.62, light);
  g.addColorStop(1, dark);
  return g;
}
// Sleeve, ribbing, trouser, sneaker and skin swatches. Decorative panels on
// the alternative outfits are rigid inserts, entirely inside their seams.
const palette: Record<CharacterId, string[]> = {
  male: ['#45646b', '#324952', '#38303e', '#fff1da', skin],
  female: ['#ad5d56', '#853e3c', '#393240', '#fff1da', skin],
  blaze: ['#ffbf8f', '#2b3856', '#2d405e', '#e8732e', skin],
  streamer: ['#263354', '#376e7d', '#354052', '#487580', skin],
  nerdy: ['#dbab6c', '#be8850', '#45322c', '#67402e', skin],
  frost: ['#4d5180', '#aaa1cf', '#322c40', '#383145', '#ffe0ce'],
  yuna: ['#f0d4b4', '#d2ac8d', '#513830', '#543b32', '#ffcfaa'],
  wony: ['#c493ce', '#674a81', '#413754', '#c39aca', '#ffdecc'],
  nova: ['#383750', '#1f2037', '#303044', '#2f2f49', '#ffd7c0'],
  cr7: ['#c22d27', '#992323', '#982423', '#392b24', '#ffb67d'],
  m10: ['#80b7e9', '#538dbe', '#293348', '#333444', '#ffbf8e'],
  neymar: ['#ffba1d', '#19644b', '#17543e', '#392f26', '#e79854'],
};

function hand(c: Ctx, kind: Hand, tone: string) {
  const palm =
    'M-6 -5 Q-8 -2 -8 6 L-9 13 C-9 16 -6 17 -5 14 L-4 8 L-4 18 C-4 21 0 21 0 18 L0 9 L1 20 C2 23 5 22 5 19 L5 9 L7 16 C8 19 11 18 11 15 L9 5 L13 9 C16 11 18 8 15 5 L9 -2 Q7 -5 6 -6Z';
  const fist = 'M-6 -5 C-10 0 -10 7 -7 10 Q-4 14 -1 12 Q3 14 5 11 Q10 11 10 6 Q11 0 6 -5Z';
  if (kind === 'palm' || kind === 'claw') {
    paint(c, palm, tone, ink, 1.35);
    paint(c, 'M8 0 Q4 3 6 7 M-6 3 Q-3 2 0 4', '', '#b96b49', 0.9);
    if (kind === 'claw') paint(c, 'M-4 16L-3 24L0 18M1 19L4 27L5 19M7 16L11 22L11 16', '#f4eedb', ink, 1);
  } else if (kind === 'point' || kind === 'peace') {
    if (kind === 'peace') paint(c, 'M-1 4L-7 19Q-10 22 -11 18L-8 4Z', tone);
    paint(c, 'M-6 -5 Q-11 0 -9 9 Q-8 13 -5 11 Q-4 15 0 12 L2 11 L3 20 Q5 24 8 20 L9 3 Q9 -2 6 -5Z', tone);
    paint(c, 'M-6 7 Q-4 8 -5 11 M-2 7 L0 11 M2 3 Q10 5 8 0', '', ink, 1);
  } else if (kind === 'grip') {
    paint(c, fist, tone);
    paint(c, 'M-6 7 L-5 11 M-2 7 L-1 11 M8 6 Q4 2 0 5 Q-3 3 0 1 L6 1', '', ink, 1);
  } else {
    paint(c, 'M-6 -6 C-9 -1 -10 8 -6 12 Q-4 15 -1 14 Q4 17 6 11 Q10 12 10 6 Q10 0 6 -6Z', tone);
    paint(c, 'M-5 6 Q-5 12 -2 14 M0 7 Q0 12 3 13 M5 10 Q3 2 7 4', '', ink, 1);
  }
}

// One continuous outline per limb. Round joins form the elbow/knee cap,
// with a second ink pass on the cloth crease, never a hinge disc or a gap.
function tube(c: Ctx, l: Limb, width: number, color: string, far: boolean, arm: boolean) {
  const { root: r, joint: j, end: e } = l;
  const a = Math.atan2(e.y - j.y, e.x - j.x);
  const cut = Math.min(arm ? 11 : 10, Math.hypot(e.x - j.x, e.y - j.y) * 0.65);
  const path = new Path2D();
  path.moveTo(r.x, r.y);
  path.lineTo(j.x, j.y);
  path.lineTo(e.x - cut * Math.cos(a), e.y - cut * Math.sin(a));
  c.lineWidth = width + 2.9;
  c.strokeStyle = ink;
  c.stroke(path);
  c.lineWidth = width;
  c.strokeStyle = shade(c, r.x - 9, r.y - 8, e.x + 7, e.y, color, '#241b2a');
  c.stroke(path);
  c.save();
  c.translate(-1.1, -0.6);
  c.lineWidth = width - 3.6;
  c.strokeStyle = color;
  c.stroke(path);
  c.restore();
  c.lineWidth = width;
  c.strokeStyle = far ? '#120d2433' : '#140d2411';
  c.stroke(path);
  at(c, j, a - Math.PI / 2);
  if (arm) paint(c, 'M-10 -3 Q-6 -1 -4 4 Q-7 1 -10 2Z', '#25152a44', '');
  else paint(c, 'M-10 3 Q-6 0 0 2 Q-7 2 -9 6Z', '#1e132a66', '');
  c.restore();
}
function sleeve(
  c: Ctx,
  l: Limb,
  kind: Hand,
  s: number,
  p: string[],
  kit: boolean,
  far: boolean,
  gestureOnly = false,
) {
  const a = Math.atan2(l.joint.x - l.end.x, l.end.y - l.joint.y);
  if (!gestureOnly) {
    if (kit) {
      tube(c, l, 15, p[4], far, true);
      const half = {
        ...l,
        joint: { x: (l.root.x + l.joint.x) / 2, y: (l.root.y + l.joint.y) / 2 },
        end: l.joint,
      };
      tube(c, half, 21, p[0], far, true);
    } else tube(c, l, 21, p[0], far, true);
  }
  const drawHand = () => {
    at(c, l.end, l.angle);
    c.scale(-s, 1);
    hand(c, kind, p[4]);
    c.restore();
  };
  if (kind !== 'grip' || kit) drawHand();
  if (kit) return;
  at(c, l.end, a);
  paint(c, 'M-11 -10 Q-13 -14 -10 -18 Q-8 -14 2 -15 L10 -16 Q14 -11 10 -7 L8 -3 L-9 -3Z', p[0], ink, 1.25);
  paint(c, 'M-11 -11 Q-7 -16 4 -12 Q10 -11 11 -15 Q13 -11 9 -7 L-9 -5Z', '#120b2028', '');
  paint(c, 'M-9 -8 Q-1 -11 9 -8 L9 -1 Q0 -4 -9 -1Z', p[1], ink, 1.3);
  c.restore();
  if (kind === 'grip') drawHand();
}
function shoe(c: Ctx, l: Limb, color: string, profile: boolean, back: boolean, s: number) {
  at(c, l.end, l.angle);
  if (!profile) c.scale(s, 1);
  const trim = '#985d43';
  if (back && !profile) {
    paint(c, 'M-12 -5Q0 -10 12 -5L13 7 Q0 11 -13 7Z', color);
    paint(c, 'M-12 3Q0 6 12 3L13 8Q0 11 -13 8Z', '#e6c3a0', ink, 1.2);
  } else if (profile) {
    paint(c, 'M-12 -9 L5 -11 Q10 -10 15 -6 Q27 -5 28 5 L27 8 Q8 11 -12 8 Q-15 4 -12 -9Z', color);
    paint(c, 'M-13 3 Q5 6 28 3 L27 8 Q5 11 -12 8Z', '#f8dfc1', ink, 1.25);
    paint(c, 'M4 -8 L12 4 M11 3 Q12 -4 22 -4 M6 -5 L13 -8 M8 -2 L16 -5 M11 0 L18 -3', '', trim, 1.05);
  } else {
    paint(c, 'M-11 -5 Q-9 -12 3 -11 Q14 -10 14 6 Q10 11 -12 8 Q-14 3 -11 -5Z', color);
    paint(c, 'M-12 3 Q0 6 14 3 L14 7Q4 11 -12 8Z', '#f8dfc1', ink, 1.2);
    paint(c, 'M-10 0Q0 -8 12 0 M-5 -6Q0 -8 6 -6 M-5 -8Q0 -11 5 -8', '', trim, 1);
  }
  c.restore();
}
function leg(c: Ctx, l: Limb, d: Drawing, s: number, p: string[], kit: boolean, far: boolean) {
  tube(c, l, 23, p[2], far, false);
  const angle = Math.atan2(l.joint.x - l.end.x, l.end.y - l.joint.y);
  at(c, l.end, angle);
  if (kit) {
    paint(c, 'M-11 -39L11 -39L10 -22L-10 -22Z', p[4]);
    paint(c, 'M-11 -27Q0 -23 11 -27L10 -3L-10 -3Z', '#faf1e2');
    paint(c, 'M-10 -22Q0 -18 10 -22', '', p[1], 2);
  } else {
    paint(c, 'M-11 -22 Q-15 -17 -12 -13 Q-16 -8 -11 -6 Q-1 -9 11 -5 Q15 -8 11 -12 L11 -22', p[2], ink, 1.3);
    paint(c, 'M-11 -14Q-5 -21 7 -14Q-7 -17 -10 -11Z', '#180f22', '');
    paint(c, 'M-10 -6Q0 -3 11 -8L11 -5Q0 0 -10 -5Z', '#1c0e2450', '');
  }
  c.restore();
  shoe(
    c,
    l,
    p[3],
    d.side > 0.8 ||
      (!d.back && s > 0 && !['walking', 'running', 'werewolf_prowl'].includes(d.animation)) ||
      (d.side > 0.3 && s > 0),
    d.back,
    s,
  );
}
function hoodie(c: Ctx, d: Drawing, p: string[]) {
  const profile = d.side > 0.8;
  const color = shade(c, -16, -8, 21, 61, '#4c6e75', '#354e59');
  paint(c, 'M-23 60Q-2 56 24 58 L25 65Q0 70 -24 65Z', p[1]);
  paint(
    c,
    'M-21 5 Q-17 -5 2 -5 Q24 -5 25 13 L22 39 Q31 49 25 55 L23 59Q2 63 -25 58Q-30 55 -24 46L-26 41Q-21 31 -25 16Z',
    color,
  );
  paint(c, 'M-21 32Q-17 44 6 38Q-10 49 -21 43L-24 47Z M-25 55 Q-17 59 22 55Q14 62 -24 57Z', '#17263866', '');
  if (!d.back) {
    c.save();
    c.translate(profile ? 14 : d.side * 5 + 3, 0);
    c.scale(profile ? 0.5 : 1, 1);
    paint(c, 'M-16 39L15 38Q16 45 21 49L20 55Q0 58 -20 54L-21 50Q-17 48 -16 39Z', '#45626b', '#211c25', 1.2);
    paint(c, 'M-19 51Q-12 47 -13 41 M13 41Q13 47 18 50', '', '#65828a', 1);
    c.restore();
    // Seamless skin neck bridging jaw into hoodie collar (eliminates dark crescent gap under chin!)
    paint(c, 'M-15 -10 Q0 -12 15 -10 L17 4 L5 14 L-15 6Z', skin, '');
    paint(c, 'M-14 -2 Q0 4 12 -2 L10 5 Q0 10 -12 4Z', '#e49f71', '');
    paint(c, 'M-19 1Q-7 10 13 3L5 14L-16 7Z', '#fff7df');
    if (profile) {
      paint(c, 'M-27 22Q-39 20 -31 6Q-35 -5 -18 -6Q-2 -7 13 5 Q-9 7 -16 19Z', p[0]);
    } else {
      paint(c, 'M-28 16Q-39 -5 -16 -6Q-8 -5 5 9L8 15Q-12 3 -28 16Z M6 12L13 -4Q26 -6 26 7L15 6Z', p[0]);
      paint(c, 'M-29 4Q-19 -4 -1 9 M14 1L11 6', '', '#789095', 1);
    }
    c.save();
    c.translate(profile ? 18 : 6 + d.side * 4, 0);
    paint(c, 'M-8 10L-5 26Q-7 30 -9 27L-11 10Z M6 10L9 26Q8 30 5 27L3 11Z', '#fff0cf', ink, 1.25);
    c.restore();
  } else {
    paint(c, 'M-26 2 Q-25 -8 0 -6Q26 -9 26 3Q19 24 1 28Q-13 27 -26 2Z', p[0]);
    paint(c, 'M-22 2Q0 17 22 1Q2 24 -22 2 M-17 17Q1 29 16 16 Q0 35 -17 17', '#253647', '');
  }
}
function torso(c: Ctx, d: Drawing, id: CharacterId, src: CanvasImageSource, p: string[]) {
  at(c, d.neck, d.chestAngle);
  if (id === 'male') hoodie(c, d, p);
  else {
    paint(
      c,
      'M-22 5 Q-12 -7 20 1Q27 7 23 38L26 62Q0 66 -26 62L-23 34Q-29 19 -22 5Z',
      id === 'blaze' ? '#f18a38' : p[0],
    );
    if (id === 'wony') paint(c, 'M-24 49L24 49L32 83Q0 92 -31 83Z', p[2]);
    if (id === 'yuna' || id === 'frost') paint(c, 'M-25 16L25 16L33 93L12 98L1 57 L-11 99L-31 92Z', p[0]);
    c.save();
    c.beginPath();
    c.roundRect(-21, -5, 42, id === 'yuna' || id === 'frost' ? 96 : 65, 6);
    c.clip();
    c.drawImage(src, -128, -103);
    c.restore();
  }
  c.restore();
}
function head(c: Ctx, d: Drawing, id: CharacterId, src: CanvasImageSource, source: Source) {
  at(c, d.neck, d.headAngle);
  c.translate(-128, -103);
  const long = ['yuna', 'wony', 'female', 'nova'].includes(id);
  const h = id === 'male' ? 101 : long ? 106 : 103;
  // The head is a single rigid cel. The neck is under the jaw. No points on
  // the face or hair are skinned to the shoulders, eyelids or mouth.
  c.drawImage(src, 0, 0, 256, h, 0, 0, 256, h);
  if (id === 'male' && !d.back) {
    if (d.eyeOpen < 0.45) {
      if (d.side < 0.9) c.drawImage(source('puppet_blink'), 256 + 108, 64, 46, 20, 108, 64, 46, 20);
      else {
        paint(c, 'M141 67Q148 62 154 68L153 81L142 82Z', '#ffc08e', '');
        paint(c, 'M142 74Q148 79 153 74', '', ink, 1.7);
      }
    }
    // Expressive cartoon eyebrows & mouth acting (clean chibi line weight, never distorting the original face!)
    if (d.side < 0.9 && d.expression !== 'neutral') {
      if (d.expression === 'fierce') {
        paint(c, 'M111 59 L126 65 M153 59 L138 65', '', ink, 2.4);
      } else if (d.expression === 'focused') {
        paint(c, 'M112 60 L125 63 M152 60 L139 63', '', ink, 2.1);
      } else if (d.expression === 'sad') {
        paint(c, 'M111 64 L125 59 M153 64 L139 59', '', ink, 2.1);
      } else if (d.expression === 'surprised') {
        paint(c, 'M113 56 Q120 52 126 56 M139 56 Q146 52 153 56', '', ink, 2.0);
      }
    }
    if (d.mouth > 0.16) {
      c.save();
      c.translate(d.side > 0.9 ? 155 : 134, 88);
      if (d.expression === 'surprised') {
        paint(c, 'M-4 -3 Q0 -6 4 -3 Q6 2 0 5 Q-6 2 -4 -3Z', '#692d2a', ink, 1.2);
      } else {
        c.scale(d.side > 0.9 ? 0.55 : 1, 0.54 + d.mouth * 0.72);
        paint(c, 'M-6 -1Q-3 6 2 5Q6 4 6 -1Q0 1 -6 -1Z', '#692d2a', ink, 1);
        paint(c, 'M-3 3 Q1 1 4 3 Q1 6 -3 3', '#ef8277', '');
      }
      c.restore();
    } else if (d.expression === 'sad' && d.side < 0.9) {
      paint(c, 'M129 89 Q134 85 139 89', '', ink, 1.4);
    }
  }
  c.restore();
}
export function drawPuppet(c: Ctx, d: Drawing, id: CharacterId, source: Source) {
  const p = palette[id],
    kit = ['cr7', 'm10', 'neymar'].includes(id);
  const view = id === 'male' || id === 'female' ? d.direction.replace('west', 'east') : 'south';
  const src = source('char_' + id + '_view_' + view);
  c.save();
  c.scale(d.mirror, 1);
  c.lineJoin = 'round';
  c.lineCap = 'round';
  const nearLeft = d.side > 0.45 && !d.back;
  const legs = nearLeft ? [d.rightLeg, d.leftLeg] : [d.leftLeg, d.rightLeg];
  const sign = nearLeft ? 1 : -1;
  if (id === 'yuna' || id === 'wony' || id === 'frost') {
    at(c, d.neck, d.headAngle);
    if (id === 'frost') paint(c, 'M-25 2L-49 107L-39 113L-30 92L39 93L46 113L31 8Z', '#37315b');
    else paint(c, 'M-33 -40Q-59 41 -33 37L30 36Q54 40 37 -32Z', id === 'yuna' ? '#5d3b30' : '#453049');
    c.restore();
  }
  wolfArt(c, d, 'tail');
  leg(c, legs[0], d, sign, p, kit, d.side > 0.3);
  leg(c, legs[1], d, -sign, p, kit, false);
  const arm = (i: number, far = false) =>
    sleeve(c, i ? d.rightArm : d.leftArm, d.hands[i], 2 * i - 1, p, kit, far);
  const farIndex = nearLeft ? 1 : 0;
  const behind = d.side > 0.45;
  const walkingFront = d.side < 0.3 && ['walking', 'running'].includes(d.animation);
  const trail = d.leftArm.end.y > d.rightArm.end.y ? 0 : 1;
  if (walkingFront) arm(d.back ? 1 - trail : trail, true);
  if (behind) arm(farIndex, true);
  torso(c, d, id, src, p);
  // Knees rise in front of the hem in foreshortened seated views.
  if (!d.back && d.side < 0.9 && d.seat > 0.12) {
    for (const l of [d.leftLeg, d.rightLeg]) {
      at(c, l.joint);
      c.translate(0, (1 - d.seat) * 9 + 4);
      paint(c, 'M-11 4Q-14 -9 -5 -12Q11 -17 11 1L11 6', p[2], ink, 1.35);
      paint(c, 'M-7 -7Q-3 -12 6 -9Q-1 -9 -7 -5Z', '#ffffff20', '');
      c.restore();
    }
  }
  if (walkingFront) arm(d.back ? trail : 1 - trail);
  else {
    if (!behind) arm(farIndex);
    arm(1 - farIndex);
  }
  if (id === 'male' && d.side < 0.3 && !d.back && !walkingFront) {
    // Soften the inside armhole seam into the body of the sweatshirt.
    for (const [l, s] of [
      [d.leftArm, -1],
      [d.rightArm, 1],
    ] as const) {
      if (Math.hypot(l.end.x - l.root.x, l.end.y - l.root.y) < 32) continue;
      at(c, l.root);
      c.scale(s, 1);
      paint(c, 'M-14 -3Q-7 -9 0 -7L1 -1L-10 5Z', '#45646b', '');
      paint(c, 'M-8 -6Q-3 -9 3 -7', '', '#6c868a', 0.95);
      c.restore();
    }
  }
  wolfArt(c, d, 'ears');
  if ((id === 'male' || id === 'female') && d.headDirection && d.headDirection !== d.direction) {
    const look = d.headDirection;
    const sign = look.includes('west') ? -1 : 1;
    const flip = sign * d.mirror;
    c.save();
    c.translate(d.neck.x, 0);
    c.scale(flip, 1);
    c.translate(-d.neck.x, 0);
    head(
      c,
      {
        ...d,
        headAngle: d.headAngle * flip,
        back: look.startsWith('north'),
        side: look === 'east' || look === 'west' ? 1 : 0,
      },
      id,
      source('char_' + id + '_view_' + look.replace('west', 'east')),
      source,
    );
    c.restore();
  } else head(c, d, id, src, source);
  wolfArt(c, d, 'snout');
  drawEquipment(c, d, source);
  c.restore();
}
