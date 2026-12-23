import { BindSkeleton, length, REST, SkeletonPose, solveLimb } from './Skeleton';

export interface SkinProfile {
  character: string;
  side: number;
  bind: BindSkeleton;
}

/** Authored front and profile art have different shoulder/hip locations. */
export function skinProfile(textureKey: string): SkinProfile {
  const character = textureKey.split('_')[1];
  const hasProfile = character === 'male' || character === 'female';
  const side = hasProfile && textureKey.endsWith('_east') && !textureKey.endsWith('-east') ? 1
    : hasProfile && textureKey.endsWith('_west') && !textureKey.endsWith('-west') ? -1 : 0;
  const bind: BindSkeleton = structuredClone(REST);
  if (side) {
    bind.rightArm = { root: { x: 0, y: -126 }, joint: { x: -4 * side, y: -100 }, end: { x: -3 * side, y: -77 } };
    bind.leftArm = { root: { x: 16 * side, y: -126 }, joint: { x: 21 * side, y: -100 }, end: { x: 23 * side, y: -77 } };
    bind.leftLeg = { root: { x: -4 * side, y: -73 }, joint: { x: -4 * side, y: -40 }, end: { x: -5 * side, y: -10 } };
    bind.rightLeg = { root: { x: 7 * side, y: -73 }, joint: { x: 6 * side, y: -40 }, end: { x: 10 * side, y: -10 } };
  }
  return { character, side, bind };
}

export function retargetSkeleton(pose: Readonly<SkeletonPose>, profile: SkinProfile): SkeletonPose {
  if (!profile.side) return pose as SkeletonPose;
  const out = { ...pose };
  for (const key of ['leftArm', 'rightArm', 'leftLeg', 'rightLeg'] as const) {
    const original = REST[key], bind = profile.bind[key], input = pose[key];
    const root = { x: bind.root.x + input.root.x - original.root.x, y: input.root.y };
    const goal = { x: bind.end.x + input.end.x - original.end.x, y: input.end.y };
    const bend = key.endsWith('Arm') ? profile.side : (key === 'leftLeg' ? 1 : -1);
    out[key] = solveLimb(root, goal, length(bind.root, bind.joint), length(bind.joint, bind.end), bend, input.angle, input.contact);
    if (key.endsWith('Arm')) {
      const authoredWrist = input.angle - (Math.atan2(input.end.y - input.joint.y, input.end.x - input.joint.x) - Math.atan2(original.end.y - original.joint.y, original.end.x - original.joint.x));
      const projected = out[key];
      projected.angle = authoredWrist + Math.atan2(projected.end.y - projected.joint.y, projected.end.x - projected.joint.x) - Math.atan2(bind.end.y - bind.joint.y, bind.end.x - bind.joint.x);
    }
  }
  return out;
}
