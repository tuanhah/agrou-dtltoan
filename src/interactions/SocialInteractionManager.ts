import { Character } from '@/characters/Character';
import { vectorToDirection8 } from '@/characters/MovementMath';
import { VFXManager } from '@/effects/VFXManager';
import { AnimationName } from '@/multiplayer/PlayerState';

export interface SocialRequestResult {
  status: 'accepted_paired' | 'solo_preview' | 'pending';
  partnerName?: string;
}

/**
 * Coordinates two-player social animations (handshake, high five, friendly hug,
 * fist bump, dance together, take selfie, etc.) with partner consent,
 * facing synchronization, spacing alignment, and synchronized start timing.
 */
export class SocialInteractionManager {
  private vfx: VFXManager;

  constructor(vfx: VFXManager) {
    this.vfx = vfx;
  }

  public requestSocialInteraction(
    initiator: Character,
    anim: AnimationName,
    candidates: Character[],
    maxDistance = 150
  ): SocialRequestResult {
    // Find nearest eligible partner
    let partner: Character | null = null;
    let bestDist = maxDistance;
    for (const c of candidates) {
      if (c === initiator || !c.active || c.stateMachine.isSeated) continue;
      const d = Math.hypot(c.x - initiator.x, c.y - initiator.y);
      if (d <= bestDist) {
        bestDist = d;
        partner = c;
      }
    }

    if (!partner) {
      // No nearby partner -> play solo friendly gesture preview
      initiator.playDirectAnimation(anim);
      return { status: 'solo_preview' };
    }

    const chosen = partner;
    this.vfx.showChatBubble(initiator, `Invite: ${anim.replace(/_/g, ' ')}?`, 1000);

    // Simulated partners accept after a short natural consent beat (real multiplayer will await network accept)
    initiator.scene.time.delayedCall(380, () => {
      if (!initiator.active || !chosen.active) return;
      this.vfx.showChatBubble(chosen, 'Sure! ✨', 950);

      // Synchronize facing directions toward each other
      const dx = chosen.x - initiator.x;
      const dy = chosen.y - initiator.y;
      initiator.setDirection(vectorToDirection8(dx, dy, initiator.direction));
      chosen.setDirection(vectorToDirection8(-dx, -dy, chosen.direction));

      // Align spacing cleanly (58px apart along midpoint)
      const dist = Math.hypot(dx, dy);
      if (dist > 64) {
        const nx = dx / dist;
        const ny = dy / dist;
        chosen.setPosition(initiator.x + nx * 58, initiator.y + ny * 58);
      }

      // Synchronized animation start on both participants
      initiator.playDirectAnimation(anim);
      chosen.playDirectAnimation(anim);
    });

    return { status: 'accepted_paired', partnerName: chosen.displayName };
  }
}
