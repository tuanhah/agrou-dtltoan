import type { AnimationName } from '@/multiplayer/PlayerState';
import type { ExpressionKind, Hand } from './PuppetMotion';
import { smooth } from './Skeleton';

type Cue = { x: number; y: number; hand: Hand; pole: number; weight: number };
export interface RolePose {
  lean: number;
  tilt: number;
  shift: number;
  drop: number;
  mouth: number;
  eyes: number;
  expression?: ExpressionKind;
  arms: [Cue?, Cue?];
  wolf: number;
  equip: boolean;
}

export function roleActing(a: AnimationName, u: number, side: number, seat: number): RolePose | undefined {
  const r: RolePose = {
    lean: 0,
    tilt: 0,
    shift: 0,
    drop: 0,
    mouth: 0,
    eyes: 1,
    arms: [],
    wolf: 0,
    equip: false,
  };
  const tween = (start: number, end: number) => smooth((u - start) / (end - start));
  const pulse = (a0: number, a1: number, b0: number, b1: number) => tween(a0, a1) * (1 - tween(b0, b1));
  const hold = pulse(0, 0.16, 0.8, 1);
  const accent = pulse(0.16, 0.32, 0.44, 0.74);
  const sway = Math.sin(18 * u);
  const cue = (i: 0 | 1, x: number, y: number, hand: Hand = 'grip', pole = i ? 1 : -1, weight = hold) => {
    r.arms[i] = { x, y, hand, pole, weight };
  };
  r.equip = u >= 0.11 && u < 0.89;

  switch (a) {
    case 'role_witch_heal':
    case 'role_witch_poison': {
      // Smooth outside retrieval -> clear back-right windup (never crossing inward over chin!) -> crisp whip throw -> relaxed follow-through
      const retrieve = pulse(0.02, 0.14, 0.16, 0.28);
      const draw = pulse(0.14, 0.31, 0.33, 0.42);
      const release = pulse(0.33, 0.43, 0.52, 0.78);
      const activeArm = pulse(0, 0.12, 0.62, 0.88);
      r.equip = u >= 0.08 && u < 0.42;
      r.expression = a === 'role_witch_poison' ? 'fierce' : 'focused';
      r.shift = -4 * draw + 6 * release;
      r.drop = 4 * retrieve + 3 * draw + 5 * release;
      r.lean = 0.06 * retrieve - 0.11 * draw + 0.15 * release;
      r.tilt = 0.06 * retrieve - 0.08 * draw + 0.05 * release;
      // Right throwing arm stays naturally OUTSIDE the shoulder line during windup & throw
      cue(
        1,
        36 + 18 * draw + 30 * release,
        24 - 46 * draw - 36 * release + 10 * retrieve,
        u > 0.41 ? 'palm' : 'grip',
        1,
        activeArm,
      );
      // Left counterbalance arm extends gently down-left with outward-down elbow (pole = 1)
      cue(0, -36 - 14 * release - 6 * draw, 36 - 6 * draw - 6 * release, 'rest', 1, activeArm);
      break;
    }

    case 'role_guard_shield': {
      // Firm heroic defensive stance: right arm raises shield cleanly at chest front with downward elbow, left arm balances cleanly outside
      const raise = pulse(0.1, 0.32, 0.72, 0.9);
      const brace = pulse(0.42, 0.5, 0.54, 0.68);
      r.expression = 'focused';
      r.shift = 3 * raise - 5 * brace;
      r.drop = 7 * raise + 5 * brace;
      r.lean = 0.06 * raise - 0.07 * brace;
      r.tilt = -0.05 * raise;
      // Right arm holds shield clearly in front-right; elbow stays cleanly below shoulder (pole = 1)
      cue(1, 32 + 12 * raise - 6 * brace, 24 - 28 * raise + 4 * brace, 'grip', 1, hold);
      // Left arm braces cleanly out-left with downward/outward elbow (pole = 1)
      cue(0, -38 - 6 * raise - 3 * brace, 34 - 8 * raise + 3 * brace, 'grip', 1, hold);
      break;
    }

    case 'role_seer_cast': {
      // Gentle two-handed cradling around crystal ball at chest height with smooth orbital weave & mystical focus
      const lift = pulse(0.14, 0.34, 0.7, 0.88);
      const orbitX = Math.sin(u * 11) * 4.5 * lift + side * 14;
      const orbitY = 26 - 24 * lift + Math.cos(u * 11) * 2.5 * lift;
      r.expression = 'focused';
      r.tilt = 0.08 * hold - 0.05 * lift;
      r.lean = 0.045 * hold;
      r.shift = orbitX * 0.2 * hold;
      cue(0, orbitX - 20, orbitY + 4, 'palm', -1, hold);
      cue(1, orbitX + 20, orbitY + 4, 'palm', 1, hold);
      break;
    }

    case 'role_hunter_aim':
    case 'role_cupid_bow': {
      // Extended bow arm -> crisp bowstring draw to cheek -> clean release recoil -> smooth bow lowering
      const cupid = a === 'role_cupid_bow';
      const aim = pulse(0.08, 0.26, 0.64, 0.88);
      const draw1 = pulse(0.14, 0.34, 0.4, 0.45);
      const draw2 = cupid ? pulse(0.47, 0.56, 0.61, 0.66) : 0;
      const draw = draw1 + draw2;
      const recoil = pulse(0.41, 0.46, 0.52, 0.62) + (cupid ? pulse(0.62, 0.67, 0.72, 0.8) : 0);
      r.expression = cupid ? 'joy' : 'focused';
      r.lean = -0.07 * draw + 0.05 * aim - 0.05 * recoil;
      r.shift = -4 * draw + 3 * aim - 3 * recoil;
      r.drop = 5 * aim;
      r.tilt = -0.04 * aim - 0.03 * recoil;
      // Lead bow arm extends clearly forward and slightly up on recoil, lowering smoothly at end
      cue(1, 34 + 30 * aim - side * 10, 22 - 28 * aim - 5 * recoil, 'grip', 1, hold);
      // Draw hand pulls bowstring cleanly back toward chest/cheek, then snaps open outward on release
      cue(0, 6 - 30 * draw - 14 * recoil, 16 - 22 * aim - 4 * draw, draw > 0.25 ? 'grip' : 'palm', -1, hold);
      break;
    }

    case 'role_elder_staff':
    case 'role_chief_vote': {
      // Ceremonial staff raised cleanly outside the torso -> grounded slam/authority hold -> smooth relax
      const slam = a === 'role_elder_staff';
      const lift = slam ? pulse(0.06, 0.22, 0.24, 0.31) : pulse(0.1, 0.32, 0.64, 0.86);
      const impact = slam ? pulse(0.24, 0.32, 0.48, 0.76) : pulse(0.28, 0.4, 0.64, 0.84);
      r.expression = slam ? 'focused' : 'joy';
      r.lean = -0.06 * lift + 0.12 * impact;
      r.tilt = -0.09 * lift + 0.08 * impact;
      r.shift = 4 * impact - 2 * lift;
      r.drop = 7 * impact + 2 * hold;
      // Staff hand stays well outside shoulder (x = 46..52) so sleeve never puffs inward over chest
      cue(1, 46 + 6 * lift, 18 - 44 * lift + 10 * impact, 'grip', 1, hold);
      // Off-hand rests naturally at side/hip with outward-down elbow (pole = 1)
      cue(0, -37 - 4 * impact, 36 - 4 * lift + 3 * impact, 'rest', 1, hold);
      break;
    }

    case 'role_pied_piper_flute': {
      // Natural transverse flute playing: BOTH elbows hang comfortably DOWNWARD & OUTWARD (left pole = -1, right pole = 1!)
      // Zero upward chicken-wing elbow flipping!
      const play = pulse(0.08, 0.26, 0.72, 0.9);
      r.lean = sway * 0.045 * play;
      r.shift = 3 * sway * play;
      r.tilt = 0.08 * play + 0.03 * sway;
      r.eyes = u > 0.36 && u < 0.62 ? 0 : 1;
      const x = side > 0.85 ? 24 : 10;
      const y = 18 - 32 * play;
      // Left hand holds near mouth end, right hand holds further right along the flute body — both with natural downward elbows!
      cue(0, x - 14, y + 1.5 * sway, 'grip', -1, hold);
      cue(1, x + 26, y - 1.5 * sway, 'grip', 1, hold);
      break;
    }

    case 'role_little_girl_peek': {
      const peek = pulse(0.15, 0.31, 0.4, 0.56) - pulse(0.5, 0.64, 0.75, 0.9);
      r.expression = 'peek';
      r.shift = 8 * peek;
      r.lean = 0.085 * peek;
      r.tilt = 0.18 * peek;
      r.drop = 8 * hold;
      r.eyes = 1 - pulse(0.04, 0.1, 0.18, 0.26) - pulse(0.42, 0.46, 0.48, 0.52);
      cue(0, -34 + peek * 4, 8 - 8 * peek, 'rest', -1, hold);
      cue(1, 34 + peek * 4, 4 + 8 * peek, 'rest', 1, hold);
      break;
    }

    case 'role_lovers_bond': {
      r.expression = 'joy';
      r.tilt = -0.12 * accent;
      r.lean = 0.04 * hold;
      r.shift = -3 * accent;
      r.eyes = 1 - pulse(0.24, 0.33, 0.48, 0.56);
      cue(0, -14, 16 + 2.5 * sway, 'palm', -1, hold);
      cue(1, 14, 16 + 2.5 * sway, 'palm', 1, hold);
      break;
    }

    case 'role_tanner_celebrate':
    case 'role_tanner_surprised': {
      const cheer = a === 'role_tanner_celebrate';
      const rhythm = cheer ? Math.sin(u * 30) : 0;
      r.expression = cheer ? 'joy' : 'surprised';
      r.shift = (cheer ? 6 : 2) * sway * hold;
      r.drop = hold * (cheer ? 4 + 5 * Math.abs(rhythm) : -2);
      r.lean = (cheer ? 0.075 * sway : -0.11) * hold;
      r.tilt = (cheer ? -0.1 : -0.14) * hold;
      r.mouth = hold * (cheer ? 0.95 : 0.72);
      cue(0, -48 - (cheer ? 4 * rhythm : 0), cheer ? -28 + 12 * rhythm : -10, 'palm', -1, hold);
      cue(1, 48 + (cheer ? 4 * rhythm : 0), cheer ? -28 - 12 * rhythm : -10, 'palm', 1, hold);
      break;
    }

    case 'role_werewolf_transform':
    case 'role_white_wolf_transform':
    case 'werewolf_howl':
    case 'werewolf_attack':
    case 'werewolf_prowl': {
      // Dynamic predatory transformation: deep crouched coil -> sweeping claw lunge -> fierce upward howl -> clean recovery
      // Arms sweep WIDE and FORWARD (never pinched into chest like penguin flippers!)
      const white = a === 'role_white_wolf_transform';
      const howl = a === 'werewolf_howl';
      const prowl = a === 'werewolf_prowl';
      const coil = pulse(0.02, 0.16, 0.2, 0.34);
      const strike = howl ? 0 : pulse(0.28, 0.42, 0.52, 0.72);
      const swipe = white ? pulse(0.48, 0.59, 0.66, 0.82) : 0;
      const howlPeak = howl ? pulse(0.22, 0.38, 0.62, 0.84) : pulse(0.56, 0.68, 0.76, 0.9);
      r.wolf = prowl ? 1 : pulse(0.08, 0.22, 0.8, 0.96);
      r.expression = 'fierce';
      if (prowl) return r;

      r.tilt = 0.2 * coil + 0.18 * strike - (howl ? 0.32 : 0.22) * howlPeak;
      r.shift = -6 * coil + 11 * strike - 9 * swipe;
      r.lean = 0.16 * coil + 0.22 * strike - 0.14 * swipe - (howl ? 0.18 : 0.1) * howlPeak;
      r.drop = (white ? 14 : 18) * coil + 12 * strike + 8 * swipe + 4 * howlPeak;
      r.mouth = Math.min(1, 0.35 * coil + 0.85 * strike + 1.0 * howlPeak + 0.7 * swipe);

      // Left claw: wide predatory guard -> high counter-slash (white wolf) -> wide howl raise
      cue(
        0,
        -44 - 16 * coil - 14 * swipe - 8 * howlPeak,
        14 * coil - 18 * swipe - 24 * howlPeak + 8 * strike,
        'claw',
        -1,
        hold,
      );
      // Right claw: coiled wide back -> sweeping forward lunge -> fierce upward howl
      cue(
        1,
        46 + 10 * coil + 24 * strike - 10 * swipe + 8 * howlPeak,
        10 * coil - 26 * strike + 22 * swipe - 28 * howlPeak,
        'claw',
        1,
        hold,
      );
      break;
    }

    case 'role_villager_vote':
      r.expression = 'focused';
      r.lean = 0.06 * accent;
      r.shift = 2 * accent;
      cue(1, 48 + 20 * accent, -34 + 28 * accent, accent > 0.5 ? 'point' : 'palm', 1, hold);
      break;

    default:
      return undefined;
  }

  r.drop *= 1 - seat * 0.72;
  return r;
}
