import type { RoleAnimationEvent } from '@/werewolf/RoleAbilitySync';
import type { SeatGhostView } from '@/werewolf/SeatGhostAuthority';
import {
  ActionValidationResult, ClientMatchStateView, MatchPhase, WerewolfServerEngine,
} from '@/werewolf/WerewolfServerEngine';
import { applyCommand } from './applyCommand';
import type { MatchCommand } from './protocol';
import type { RoomNetwork } from './RoomNetwork';

/**
 * What the game screen reads the match from. In a room it only shows what the server sent for
 * this player; in practice it runs the rules here. Commands take the same path in both cases.
 */
export class ClientMatchEngine extends WerewolfServerEngine {
  private readonly lobby = new WerewolfServerEngine('lobby');
  private practice = false;

  constructor(
    private readonly net: RoomNetwork | null,
    ...args: ConstructorParameters<typeof WerewolfServerEngine>
  ) {
    super(...args);
  }

  public get isOnline(): boolean {
    return Boolean(this.net?.inRoom);
  }

  /** Runs a player's command and reports the result: at once in practice, after the server answers in a room. */
  public run(playerId: string, c: MatchCommand, done: (r: ActionValidationResult) => void): void {
    if (this.isOnline) void this.net!.command(c).then(done);
    else done(applyCommand(this, playerId, c, Date.now()));
  }

  public override startMatch(...args: Parameters<WerewolfServerEngine['startMatch']>): void {
    this.practice = true;
    super.startMatch(...args);
  }

  /** Practice is over: the screen shows the lobby again. */
  public endPractice(): void {
    this.practice = false;
  }

  public override getClientView(viewerId: string, nowMs = Date.now()): ClientMatchStateView {
    if (this.isOnline) {
      const view = this.net!.match?.view;
      if (!view) return this.lobby.getClientView(viewerId, nowMs);
      const vote = view.voteSnapshot;
      // The time is up here too, even before the server's word arrives
      if (vote && !vote.closed && vote.deadlineMs !== null && nowMs >= vote.deadlineMs) {
        return { ...view, voteSnapshot: { ...vote, closed: true } };
      }
      return view;
    }
    return this.practice ? super.getClientView(viewerId, nowMs) : this.lobby.getClientView(viewerId, nowMs);
  }

  public override getPhase(): MatchPhase {
    if (this.isOnline) return this.net!.match?.view.phase ?? 'LOBBY';
    // The rules engine reads its own phase while a practice match starts
    return this.practice ? super.getPhase() : 'LOBBY';
  }

  public override getAuthorizedAnimationEvents(viewerId: string): RoleAnimationEvent[] {
    return this.isOnline ? (this.net!.match?.view.animationEvents ?? []) : super.getAuthorizedAnimationEvents(viewerId);
  }

  public override getSeatGhostView(viewerId: string, nowMs = Date.now()): SeatGhostView {
    if (this.isOnline) {
      const { ghosts, match } = this.net!;
      if (!match) return this.lobby.getSeatGhostView(viewerId, nowMs);
      // Ghost positions arrive more often than the rest of the state
      return ghosts ? { ...match.view.seatGhost, ghosts: ghosts.ghosts, permissions: ghosts.permissions } : match.view.seatGhost;
    }
    return this.practice ? super.getSeatGhostView(viewerId, nowMs) : this.lobby.getSeatGhostView(viewerId, nowMs);
  }

  public override submitGhostMove(playerId: string, dx: number, dy: number, dtMs: number, nowMs = Date.now()): boolean {
    if (!this.isOnline) return super.submitGhostMove(playerId, dx, dy, dtMs, nowMs);
    this.net!.sendGhostMove(dx, dy, dtMs);
    return true;
  }

  public override canUseGhostChannel(playerId: string): boolean {
    return this.isOnline ? this.net!.match?.view.seatGhost.viewerStatus === 'dead' : super.canUseGhostChannel(playerId);
  }

  /** In a room only the server closes a vote. */
  public override expireDayVote(nowMs = Date.now()): void {
    if (!this.isOnline) super.expireDayVote(nowMs);
  }
}
