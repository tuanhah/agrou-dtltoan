import { BindSkeleton, clamp, mix, Point, REST, SkeletonPose, smooth } from './Skeleton';
import type { SkinProfile } from './SkinProfiles';
export type Region = 'head' | 'hair' | 'garment' | 'torso' | 'leftArm' | 'rightArm' | 'leftLeg' | 'rightLeg';
export interface Binding { x: number; y: number; region: Region }
interface Matrix { a: number; b: number; tx: number; ty: number }
const matrix = (origin: Point, next: Point, angle: number): Matrix => {
  const a = Math.cos(angle), b = Math.sin(angle);
  return { a, b, tx: next.x - a * origin.x + b * origin.y, ty: next.y - b * origin.x - a * origin.y };
};
const apply = (m: Matrix, p: Point): Point => ({ x: m.a * p.x - m.b * p.y + m.tx, y: m.b * p.x + m.a * p.y + m.ty });
export function prepareSkinning(pose: Readonly<SkeletonPose>, rest: BindSkeleton = REST) {
  const chains = {} as Record<'leftArm' | 'rightArm' | 'leftLeg' | 'rightLeg', { upper: Matrix; lower: Matrix; terminal: Matrix }>;
  for (const key of ['leftArm', 'rightArm', 'leftLeg', 'rightLeg'] as const) {
    const r = rest[key], n = pose[key];
    chains[key] = {
      upper: matrix(r.root, n.root, Math.atan2(n.joint.y - n.root.y, n.joint.x - n.root.x) - Math.atan2(r.joint.y - r.root.y, r.joint.x - r.root.x)),
      lower: matrix(r.joint, n.joint, Math.atan2(n.end.y - n.joint.y, n.end.x - n.joint.x) - Math.atan2(r.end.y - r.joint.y, r.end.x - r.joint.x)),
      terminal: matrix(r.end, n.end, n.angle),
    };
  }
  return { rest, chains, hair: matrix(rest.neck, pose.neck, pose.headAngle * 0.3 + pose.chestAngle * 0.5), head: matrix(rest.neck, pose.neck, pose.headAngle), chest: matrix(rest.neck, pose.neck, pose.chestAngle), pelvis: matrix(rest.pelvis, pose.pelvis, pose.pelvisAngle) };
}

export function bindRegion(x: number, y: number, profile?: SkinProfile): Region {
  if (y < -135) return 'head';
  if (profile) {
    // Continuous authored silhouette regions are intentional. Per-pixel color
    // classification fragments outlines and clothing into disconnected triangles.
    if (profile.character === 'female' && y < -124 && Math.abs(x) > 20) return 'hair';
    if (profile.character === 'yuna' && y < -104 && (x < -33 || x > 32)) return 'hair';
    const coat = profile.character === 'yuna' || profile.character === 'frost';
    if (coat && y > -85 && y < -59 && Math.abs(x) > 32 && Math.abs(x) < 44) return x < 0 ? 'leftArm' : 'rightArm';
    if (profile.character === 'frost' && y > -89 && Math.abs(x) > 24) return 'garment';
    if (profile.character === 'frost' && y < -105) return 'torso';
    if (profile.character === 'yuna' && y > -80 && y < -35 && (x < -5 || x > 18)) return 'garment';
    if (profile.character === 'wony' && y > -80 && y < -50 && Math.abs(x) < 40) return 'garment';
  }
  if (profile?.side) {
    const xFacing = x * profile.side;
    if (y < -67 && y > -130 && xFacing < 3) return 'rightArm';
    if (y < -67 && y > -130 && xFacing > 24) return 'leftArm';
    if (y > -70) return xFacing < 4 ? 'leftLeg' : 'rightLeg';
    return 'torso';
  }
  // Shoulders overlap the torso; below the armpit, limb topology is independent.
  const boundary = mix(23, 28, clamp((y + 126) / 50, 0, 1));
  if (y < -64 && y > -130 && Math.abs(x) > boundary) return x < 0 ? 'leftArm' : 'rightArm';
  if (y > -70) return x < 0 ? 'leftLeg' : 'rightLeg';
  return 'torso';
}

export function deformVertex(binding: Binding, pose: Readonly<SkeletonPose>, skin = prepareSkinning(pose)): Point {
  const p: Point = binding;
  if (binding.region === 'hair') return apply(skin.hair, p);
  if (binding.region === 'garment') {
    const top = apply(skin.chest, p), bottom = apply(skin.pelvis, p);
    const weight = smooth((p.y + 90) / 30);
    return { x: mix(top.x, bottom.x, weight), y: mix(top.y, bottom.y, weight) };
  }
  if (binding.region === 'head') {
    let y = p.y;
    const eyeDx = Math.min(Math.abs(p.x + 12), Math.abs(p.x - 15));
    const dy = y + 165;
    if (eyeDx < 11 && Math.abs(dy) < 14) {
      const a = Math.abs(dy);
      const compressed = a <= 8 ? a * 0.08 : mix(0.64, 14, (a - 8) / 6);
      const weight = (1 - pose.eyeOpen) * (1 - smooth((eyeDx - 7) / 4));
      y = mix(y, -165 + Math.sign(dy) * compressed, weight);
    }
    return apply(skin.head, { x: p.x, y });
  }
  if (binding.region === 'torso') {
    const hipWeight = smooth((p.y + 118) / 45);
    const top = apply(skin.chest, p);
    const bottom = apply(skin.pelvis, p);
    const out = { x: mix(top.x, bottom.x, hipWeight), y: mix(top.y, bottom.y, hipWeight) };
    // A short connected neck blend avoids a cut seam under head rotations.
    const headWeight = 1 - smooth((p.y + 135) / 9);
    const head = apply(skin.head, p);
    return { x: mix(out.x, head.x, headWeight), y: mix(out.y, head.y, headWeight) };
  }
  const rest = skin.rest[binding.region];
  const matrices = skin.chains[binding.region];
  const upper = apply(matrices.upper, p);
  const lower = apply(matrices.lower, p);
  const bendWeight = smooth((p.y - rest.joint.y + 5) / 10);
  const out = { x: mix(upper.x, lower.x, bendWeight), y: mix(upper.y, lower.y, bendWeight) };
  const terminalWeight = smooth((p.y - rest.end.y + 5) / 8);
  const terminal = apply(matrices.terminal, p);
  const limbOut = { x: mix(out.x, terminal.x, terminalWeight), y: mix(out.y, terminal.y, terminalWeight) };
  // The shoulder cap and trouser waistband remain part of the trunk. Blending
  // those shared attachment vertices closes seams without adding cover effects.
  const isArm = binding.region.endsWith('Arm');
  const attachmentWeight = 1 - smooth((p.y - rest.root.y + (isArm ? 2 : -3)) / (isArm ? 15 : 11));
  const trunk = apply(isArm ? skin.chest : skin.pelvis, p);
  return { x: mix(limbOut.x, trunk.x, attachmentWeight), y: mix(limbOut.y, trunk.y, attachmentWeight) };
}
