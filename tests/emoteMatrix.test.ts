import { describe, expect, it } from 'vitest';
import { CharacterAnimator } from '@/characters/CharacterAnimator';
import { ALL_CHARACTER_IDS } from '@/characters/CharacterRegistry';
import { CharacterStateMachine } from '@/characters/CharacterStateMachine';
import {
  ALL_UNIVERSAL_HAND_POSES,
  CHARACTER_HAND_PALETTES,
  getCharacterHandTextureKey,
} from '@/characters/HandPoseLibrary';
import {
  CHARACTER_JOINT_OFFSETS,
  UNIVERSAL_EMOTE_LIST,
  UNIVERSAL_MODE_ONLY,
} from '@/characters/UniversalAnimationLibrary';

describe('Universal 12-Character Animation System Verification (VFX Disabled)', () => {
  it('verifies universal mode is active and all 12 characters have unique palettes & joint offsets', () => {
    expect(UNIVERSAL_MODE_ONLY).toBe(true);
    expect(ALL_CHARACTER_IDS.length).toBe(12);
    expect(UNIVERSAL_EMOTE_LIST.length).toBe(10);

    for (const charId of ALL_CHARACTER_IDS) {
      expect(CHARACTER_HAND_PALETTES[charId]).toBeDefined();
      expect(CHARACTER_JOINT_OFFSETS[charId]).toBeDefined();
      for (const pose of ALL_UNIVERSAL_HAND_POSES) {
        expect(getCharacterHandTextureKey(charId, pose)).toBe(`char_${charId}_${pose}`);
      }
    }
  });

  it('verifies all 12 characters x 10 universal emotes (1-0) produce active body + hand motion and return cleanly to IDLE', () => {
    for (const charId of ALL_CHARACTER_IDS) {
      for (const spec of UNIVERSAL_EMOTE_LIST) {
        const sm = new CharacterStateMachine();
        const anim = new CharacterAnimator();
        sm.onStateChange((ev) => anim.setAnimation(ev.animation));

        const ok = sm.transition(spec.state, {
          animation: spec.emote,
          emote: spec.emote,
          durationMs: spec.durationMs,
          force: true,
        });
        expect(ok, `${charId} failed to enter ${spec.emote}`).toBe(true);

        let maxBodyDelta = 0;
        let sawActiveHand = false;
        const steps = Math.ceil(spec.durationMs / 40);
        for (let i = 0; i < steps; i++) {
          sm.update(40);
          const pose = anim.update(40, 0);
          const delta =
            Math.abs(pose.rootX) +
            Math.abs(pose.rootY) +
            Math.abs(pose.rootRot) * 50 +
            Math.abs(pose.torsoRot) * 50;
          if (delta > maxBodyDelta) maxBodyDelta = delta;
          if (pose.leftHand.active || pose.rightHand.active) sawActiveHand = true;
        }

        // Advance past completion to verify clean return to IDLE
        sm.update(120);
        expect(sm.state, `${charId} did not return to IDLE after ${spec.emote}`).toBe('IDLE');
        expect(maxBodyDelta, `${charId} ${spec.emote} body remained static`).toBeGreaterThan(2.0);
        expect(sawActiveHand, `${charId} ${spec.emote} had no active hand pose`).toBe(true);
      }
    }
  });

  it('verifies running has distinct posture & pumping hands compared to walking', () => {
    const walkAnim = new CharacterAnimator();
    walkAnim.setAnimation('walking');
    const runAnim = new CharacterAnimator();
    runAnim.setAnimation('running');

    let walkMaxRot = 0;
    let runMaxRot = 0;
    let runHandsActive = false;

    for (let i = 0; i < 20; i++) {
      const wp = walkAnim.update(33, 0.7);
      const rp = runAnim.update(33, 1.0);
      walkMaxRot = Math.max(walkMaxRot, Math.abs(wp.rootRot));
      runMaxRot = Math.max(runMaxRot, Math.abs(rp.rootRot));
      if (rp.leftHand.active && rp.rightHand.active) runHandsActive = true;
    }

    expect(runMaxRot).toBeGreaterThan(walkMaxRot);
    expect(runHandsActive).toBe(true);
  });
});
