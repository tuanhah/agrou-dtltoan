import { vectorToDirection8 } from '@/characters/MovementMath';
import type { Character } from '@/characters/Character';

export type WerewolfAnimationPhase = 'discussion' | 'vote' | 'night' | 'dawn' | 'werewolf';

/** Presentation only: the game's authoritative phase and player IDs drive this API. */
export class WerewolfAnimationDirector {
  private _phase: WerewolfAnimationPhase = 'discussion';
  private _speaker: Character | null = null;
  public get phase(): WerewolfAnimationPhase { return this._phase; }
  public get speaker(): Character | null { return this._speaker; }
  constructor(public readonly players: readonly Character[]) {}

  public setPhase(phase: WerewolfAnimationPhase, werewolfId?: string): void {
    this._phase = phase;
    this._speaker = null;
    for (const player of this.players) {
      player.setSpeaking(false);
      player.lookAtPlayer(null);
      player.playDirectAnimation(phase === 'night' || phase === 'werewolf' ? 'night_sleep' : phase === 'dawn' ? 'waking_up' : 'campfire_sitting');
    }
    if (phase === 'discussion') this.setSpeaker(this.players[0]?.playerId ?? null);
    if (phase === 'werewolf') {
      const wolf = this.players.find(p => p.playerId === werewolfId) ?? this.players[1];
      if (wolf) {
        wolf.stateMachine.transition('STAND_UP', {
          animation: 'standing_up', durationMs: 1040, force: true,
          onComplete: () => {
            if (this._phase === 'werewolf' && wolf.active) wolf.playDirectAnimation('werewolf_prowl');
          },
        });
      }
    }
  }

  public setSpeaker(playerId: string | null): void {
    if (this._phase !== 'discussion') return;
    this._speaker = this.players.find(p => p.playerId === playerId) ?? null;
    for (const player of this.players) {
      player.setSpeaking(false);
      player.lookAtPlayer(player === this._speaker ? null : this._speaker);
      player.playDirectAnimation(player === this._speaker ? 'discussing' : 'listening');
      if (player === this._speaker) player.setSpeaking(true);
    }
  }

  public vote(playerId: string, raised = true): boolean {
    if (this._phase !== 'vote') return false;
    const player = this.players.find(p => p.playerId === playerId);
    if (!player) return false;
    player.playDirectAnimation(raised ? 'voting' : 'campfire_sitting');
    return true;
  }

  public pointAt(playerId: string, suspectId: string): boolean {
    if (this._phase !== 'discussion' && this._phase !== 'vote') return false;
    const player = this.players.find(p => p.playerId === playerId);
    const suspect = this.players.find(p => p.playerId === suspectId);
    if (!player || !suspect || player === suspect) return false;
    player.lookAtPlayer(suspect);
    player.setDirection(vectorToDirection8(suspect.x-player.x,suspect.y-player.y));
    player.playDirectAnimation('suspect_point');
    return true;
  }

  public dispose(): void {
    for (const player of this.players) { player.setSpeaking(false); player.lookAtPlayer(null); }
    this._speaker = null;
  }
}
