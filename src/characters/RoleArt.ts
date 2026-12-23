import type { Drawing } from './PuppetMotion';
import type { Source } from './PuppetArt';
import type { Point } from './Skeleton';

type Ctx = CanvasRenderingContext2D;
function line(c: Ctx, points: Point[], color: string, w: number) {
  c.beginPath();
  for (const p of points) c.lineTo(p.x, p.y);
  c.strokeStyle = color;
  c.lineWidth = w;
  c.stroke();
}
const dark = '#291b21';
export function drawEquipment(c: Ctx, d: Drawing, source: Source) {
  if (!d.role?.equip) return;
  const l = d.leftArm.end,
    r = d.rightArm.end;
  const x = (l.x + r.x) / 2,
    y = (l.y + r.y) / 2;
  const sprite = (id: string, x: number, y: number, w: number, h: number, a = 0) => {
    c.save();
    c.translate(x, y);
    c.rotate(a);
    c.drawImage(source('ww_prop_' + id), -w / 2, -h / 2, w, h);
    c.restore();
  };
  switch (d.animation) {
    case 'role_seer_cast':
      sprite('crystal_ball', x, y - 8, 42, 42);
      break;
    case 'role_witch_poison':
    case 'role_witch_heal':
      sprite(
        d.animation === 'role_witch_heal' ? 'potion_heal' : 'potion_poison',
        r.x + 5,
        r.y + 4,
        27,
        33,
        0.23,
      );
      break;
    case 'role_guard_shield':
      sprite('shield', r.x - 4, r.y, 58, 69, -0.08);
      break;
    case 'role_pied_piper_flute': {
      const a = Math.atan2(r.y - l.y, r.x - l.x);
      sprite('flute', x, y - 5, 77, 14, a);
      for (let i = 0; i < 3; i++) {
        c.fillStyle = '#ffbf91';
        c.strokeStyle = dark;
        c.lineWidth = 1;
        c.beginPath();
        c.ellipse(r.x - 8 + i * 5, r.y - 5 + Math.sin(53 * d.beat + i) * 1.6, 2, 4, a, 0, 7);
        c.fill();
        c.stroke();
      }
      break;
    }
    case 'role_chief_vote':
    case 'role_elder_staff': {
      const chief = d.animation === 'role_chief_vote';
      const stick = [
        { x: r.x, y: r.y - 39 },
        { x: r.x, y: Math.min(-4, r.y + 92 - d.seat * 26) },
      ];
      line(c, stick, dark, 7);
      line(c, stick, '#ad6b32', 4);
      sprite(chief ? 'chief_staff' : 'elder_staff', r.x, r.y - 14, chief ? 32 : 27, 86);
      break;
    }
    case 'role_cupid_bow':
    case 'role_hunter_aim': {
      const cupid = d.animation === 'role_cupid_bow';
      const top = { x: r.x - 16, y: r.y - 39 },
        base = { x: r.x - 16, y: r.y + 39 };
      const nocked = d.beat < 0.41 || (cupid && d.beat > 0.47 && d.beat < 0.62);
      const nock = nocked ? l : { x: r.x - 16, y: r.y };
      line(c, [top, nock, base], dark, 2.2);
      line(c, [top, nock, base], cupid ? '#fbcfe8' : '#ffe7c2', 1.1);
      c.beginPath();
      c.moveTo(top.x, top.y);
      c.quadraticCurveTo(r.x + 17, r.y, base.x, base.y);
      c.lineWidth = 7;
      c.strokeStyle = dark;
      c.stroke();
      c.lineWidth = 4;
      c.strokeStyle = cupid ? '#facc15' : '#be6b34';
      c.stroke();
      if (nocked) {
        const a = Math.atan2(r.y - l.y, r.x - l.x);
        line(c, [l, { x: r.x + 15, y: r.y }], dark, 3);
        sprite(cupid ? 'heart_arrow' : 'arrow', r.x + 3, r.y, 49, cupid ? 21 : 16, a);
      }
      break;
    }
  }
}

export function wolfArt(c: Ctx, d: Drawing, layer: 'ears' | 'tail' | 'snout') {
  const t = d.role?.wolf;
  if (!t) return;
  const white = d.animation === 'role_white_wolf_transform',
    fur = white ? '#e1edf5' : '#514a58',
    light = white ? '#fff9ea' : '#b89b8d';
  const shape = (path: string, color: string) => {
    const p = new Path2D(path);
    c.fillStyle = color;
    c.fill(p);
    c.lineWidth = 1.6;
    c.strokeStyle = dark;
    c.stroke(p);
  };
  c.save();
  if (layer === 'tail') {
    c.translate(d.pelvis.x - 13, d.pelvis.y - 8);
    c.rotate(0.19 * Math.sin(d.beat * 19) + 0.7 * (1 - t));
    c.scale(t, t);
    shape('M8 0Q-10 33 -45 24L-38 20Q-67 20 -72 -16Q-54 0 -43 -5L-49 -11Q-21 -10 -6 2Z', fur);
    shape('M-44 -5L-54 2L-44 4L-54 14Q-69 7 -72 -16Q-57 -3 -44 -5Z', light);
  } else {
    c.translate(d.neck.x, d.neck.y);
    c.rotate(d.headAngle);
    if (layer === 'ears') {
      for (const s of [-1, 1]) {
        c.save();
        c.scale(s, 1);
        c.translate(22, -55);
        c.rotate((1 - t) * 1.25);
        c.scale(t, t);
        shape('M-15 0 Q-10 -24 14 -34 Q24 -15 14 6Z', fur);
        shape('M-6 -6L11 -29Q14 -20 10 -8Z', '#cd8880');
        c.restore();
      }
    } else if (!d.back) {
      // Sculpted wolf muzzle + cheek fur tufts + sharp fangs when howling/snarling
      c.translate(d.side > 0.9 ? 26 : 6, -15);
      c.scale(t, t);
      // Cheek fur tufts framing the muzzle
      shape('M-24 -6 L-15 -3 L-21 4 L-11 3', fur);
      if (d.side < 0.9) shape('M24 -6 L15 -3 L21 4 L11 3', fur);
      shape('M-13 -2 Q-11 -8 -4 -8 L4 -8 Q12 -7 14 -1 Q12 9 0 11 Q-12 9 -13 -2Z', light);
      shape('M-5 -8 Q0 -11 5 -8 Q5 -3 0 -2 Q-5 -3 -5 -8Z', dark);
      if (d.mouth > 0.22) {
        shape('M-7 1 Q0 -1 7 1 Q5 10 0 11 Q-5 10 -7 1Z', '#752633');
        // Stylized cartoon wolf fangs
        shape('M-5 1 L-3 6 L-1 1 M1 1 L3 6 L5 1', '#ffffff');
      }
    }
  }
  c.restore();
}
