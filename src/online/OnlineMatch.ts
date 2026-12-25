import { PhaseTimings, normalizeTimings } from '../../shared/phaseTimings.mjs';
import type { RoleDeck } from '../../shared/roleDeck.mjs';
import { LAST_WORDS_SECONDS, engineRules } from '../../shared/roomRules.mjs';
import type { RoomRules } from '../../shared/roomRules.mjs';
import type { PublicJudgmentEvent } from '../werewolf/JudgmentRuntime';
import { stageFor } from '../werewolf/PhaseSchedule';
import { ActionValidationResult, WerewolfServerEngine } from '../werewolf/WerewolfServerEngine';
import { applyCommand } from './applyCommand';
import type { MatchCommand, MatchSnapshot } from './protocol';

export interface OnlineMatchPlayer {
  playerId: string;
  displayName: string;
  gender: 'male' | 'female';
}

export interface OnlineMatchHooks {
  /** Public result of a vote, sent before the new state. */
  judgment: (ev: PublicJudgmentEvent) => void;
}

/** Longest time to read the role card before Night 1. */
export const REVEAL_SECONDS = 25;
/** Time to read the result before the room returns to its lobby. */
export const RESULT_SECONDS = 30;
/** Time to look at the final board once everyone has voted. */
const VOTE_GRACE_MS = 3_000;
/** The village stops waiting for the vote of somebody away this long. */
export const ABSENT_MS = 15_000;
/** Away this long at the end of the match, and gone while alive: no win and no coins. */
export const FORFEIT_MS = 60_000;
/** This share of the living has to be ready to end the discussion early. */
const READY_SHARE = 2 / 3;

/**
 * Runs one match of real players on the server: turn order, clock and timeouts.
 * The rules stay in `WerewolfServerEngine`; players who are away simply do nothing.
 */
export class OnlineMatch {
  public readonly engine: WerewolfServerEngine;
  private readonly timings: PhaseTimings;
  private readonly ids: string[];
  private stage: MatchSnapshot['stage'] = null;
  private stageKey = '';
  /** The hanging scene plays: the next stage starts its clock after it. */
  private holdUntil = 0;
  private everyoneVotedAt: number | null = null;
  private finished = false;
  /** Whoever is about to hang, while they say their last words. */
  private speakerId: string | null = null;
  private readonly readyToVote = new Set<string>();
  /** Since when somebody is away, and whether they were still alive then. */
  private readonly away = new Map<string, { since: number; alive: boolean }>();
  /** Players who deserted the match; decided once, when it ends. */
  private forfeits: ReadonlySet<string> = new Set();

  constructor(
    matchId: string,
    players: OnlineMatchPlayer[],
    config: { timings?: PhaseTimings; deck?: RoleDeck | null; rules?: RoomRules },
    private readonly hooks: OnlineMatchHooks,
    now: number,
    private readonly rng: () => number = Math.random
  ) {
    this.timings = normalizeTimings(config.timings);
    this.ids = players.map((p) => p.playerId);
    this.engine = new WerewolfServerEngine(
      matchId,
      { strictNightTurnOrder: true, callEveryDealtRole: true, dayVoteDurationSeconds: this.timings.vote, ...engineRules(config.rules) },
      rng
    );
    const deck = this.engine.createDeck(players.length, config.deck ?? undefined);
    this.engine.startMatch(players.map((p, i) => ({ ...p, roleId: deck[i] })));
    this.setStage('reveal', REVEAL_SECONDS, now);
  }

  public has(playerId: string): boolean {
    return this.ids.includes(playerId);
  }

  public isAlive(playerId: string): boolean {
    return this.has(playerId) && this.engine.getSeatGhostView(playerId).viewerStatus !== 'dead';
  }

  /** The result has been shown long enough: back to the lobby. */
  public isFinished(): boolean {
    return this.finished;
  }

  public snapshotFor(playerId: string, now: number): MatchSnapshot {
    const view = this.engine.getClientView(playerId, now);
    if (view.scoreboard) {
      view.scoreboard.entries = view.scoreboard.entries.map((e) =>
        this.forfeits.has(e.playerId) ? { ...e, won: false, rewardCoins: 0, highlights: ['Bỏ ván'] } : e);
    }
    return { view, stage: this.stage, ready: this.readyState(playerId) };
  }

  public command(playerId: string, c: MatchCommand, now: number): ActionValidationResult {
    if (!this.has(playerId)) return { ok: false, error: 'Bạn không ở trong ván này.' };
    if (c.cmd === 'readyToVote') return this.setReadyToVote(playerId, c.on === true);
    return applyCommand(this.engine, playerId, c, now);
  }

  /** The only person who may speak now; null when the usual rules apply. */
  public soleSpeaker(): string | null {
    return this.speakerId;
  }

  public hasForfeited(playerId: string): boolean {
    return this.forfeits.has(playerId);
  }

  private livingIds(): string[] {
    return this.ids.filter((id) => this.isAlive(id));
  }

  private setReadyToVote(playerId: string, on: boolean): ActionValidationResult {
    if (this.engine.getPhase() !== 'DAY_DISCUSSION' || !this.isAlive(playerId)) {
      return { ok: false, error: 'Chỉ người còn sống được chọn, trong lúc thảo luận.' };
    }
    if (on) this.readyToVote.add(playerId);
    else this.readyToVote.delete(playerId);
    return { ok: true };
  }

  private readyState(playerId: string): MatchSnapshot['ready'] {
    if (this.engine.getPhase() !== 'DAY_DISCUSSION') return null;
    const present = this.livingIds().filter((id) => !this.away.has(id));
    const count = present.filter((id) => this.readyToVote.has(id)).length;
    return { count, needed: Math.max(1, Math.ceil(present.length * READY_SHARE)), mine: this.readyToVote.has(playerId) };
  }

  private isTalkOver(): boolean {
    const ready = this.readyState('');
    return ready !== null && ready.count >= ready.needed;
  }

  private noteAbsences(now: number, isOnline: (playerId: string) => boolean): void {
    for (const id of this.ids) {
      if (isOnline(id)) this.away.delete(id);
      else if (!this.away.has(id)) this.away.set(id, { since: now, alive: this.isAlive(id) });
    }
  }

  private deserters(now: number, hasLeft: (playerId: string) => boolean): Set<string> {
    return new Set([...this.away].filter(([id, a]) => a.alive && (hasLeft(id) || now - a.since >= FORFEIT_MS)).map(([id]) => id));
  }

  /**
   * Moves the match forward. Returns true when players must get a new state.
   * `hasLeft`: gave up the place in the room, not just the connection.
   */
  public tick(now: number, isOnline: (playerId: string) => boolean, hasLeft: (playerId: string) => boolean = () => false): boolean {
    if (this.finished) return false;
    this.noteAbsences(now, isOnline);
    if (this.engine.getPhase() === 'GAME_OVER' && this.stage?.id !== 'over') this.forfeits = this.deserters(now, hasLeft);
    if (this.enterStage(now)) return true;
    const timeUp = this.stage !== null && now >= this.stage.endsAtMs;
    switch (this.engine.getPhase()) {
      case 'ROLE_REVEAL': {
        const waiting = this.ids.some((id) => isOnline(id) && !this.engine.getClientView(id, now).selfRoleConfirmed);
        if (waiting && !timeUp) return false;
        this.engine.beginNight();
        break;
      }
      case 'NIGHT':
        if (!timeUp) return false;
        this.closeCall(now);
        if (this.engine.advanceNightStep().readyToResolve) this.engine.resolveNight();
        break;
      case 'DAY_DISCUSSION':
        if (!timeUp && !this.isTalkOver()) return false;
        this.engine.beginDayVote(now);
        break;
      case 'DAY_VOTE':
        if (this.speakerId ? !timeUp && isOnline(this.speakerId) : !this.isVoteOver(now)) return false;
        if (!this.speakerId && this.openLastWords(now, isOnline)) return true;
        this.speakerId = null;
        this.resolveVote(now);
        break;
      case 'HUNTER_REVENGE':
      case 'CHIEF_SUCCESSION': {
        if (!timeUp) return false;
        const { pendingHunterId, pendingChiefId } = this.engine.getClientView(this.ids[0], now);
        if (pendingHunterId) this.engine.skipHunterShot(pendingHunterId);
        else if (pendingChiefId) this.engine.skipChiefSuccession(pendingChiefId);
        break;
      }
      case 'GAME_OVER':
        if (!timeUp) return false;
        this.finished = true;
        return true;
      default:
        return false;
    }
    if (this.engine.getPhase() === 'GAME_OVER') this.forfeits = this.deserters(now, hasLeft);
    this.enterStage(now);
    return true;
  }

  private setStage(id: NonNullable<MatchSnapshot['stage']>['id'], seconds: number, now: number): void {
    this.stage = { id, seconds, endsAtMs: Math.max(now, this.holdUntil) + seconds * 1000 };
  }

  /** Starts the clock of a new part of the match, also when a player's own action caused it. */
  private enterStage(now: number): boolean {
    if (this.engine.isChiefElectionDue()) this.engine.beginChiefElection(this.timings.election, now);
    const view = this.engine.getClientView(this.ids[0], now);
    const key = [view.phase, view.nightNumber, view.dayNumber, view.nightStep].join(':');
    if (key === this.stageKey) return false;
    this.stageKey = key;
    this.everyoneVotedAt = null;
    this.readyToVote.clear();
    if (view.phase === 'ROLE_REVEAL') return true;
    const id = stageFor(view.phase, view.nightStep);
    if (view.phase === 'GAME_OVER') this.setStage('over', RESULT_SECONDS, now);
    else if (id) this.setStage(id, this.timings[id], now);
    else this.stage = null;
    return true;
  }

  /** End of a night call: whoever did not act has skipped. Cupid must link, so fate picks. */
  private closeCall(now: number): void {
    for (const id of this.ids) {
      const view = this.engine.getClientView(id, now);
      for (const action of view.availableActions) {
        if (view.nightUsedActions.includes(action) || this.engine.skipNightAction(id, action).ok) continue;
        if (action !== 'cupid_link') continue;
        const alive = view.players.filter((p) => p.isAlive).map((p) => p.playerId);
        const first = alive.splice(Math.floor(this.rng() * alive.length), 1)[0];
        const second = alive[Math.floor(this.rng() * alive.length)];
        this.engine.submitNightAction(id, 'cupid_link', [first, second]);
      }
    }
  }

  private isVoteOver(now: number): boolean {
    if (this.engine.isDayVoteExpired(now)) {
      this.engine.expireDayVote(now);
      return true;
    }
    const absent = (id: string) => now - (this.away.get(id)?.since ?? now) >= ABSENT_MS;
    if (this.livingIds().some((id) => !this.engine.hasVoted(id) && !absent(id))) {
      this.everyoneVotedAt = null;
      return false;
    }
    this.everyoneVotedAt ??= now;
    return now - this.everyoneVotedAt >= VOTE_GRACE_MS;
  }

  /** Locks the vote and gives the condemned the floor. False when there is nobody to hear. */
  private openLastWords(now: number, isOnline: (playerId: string) => boolean): boolean {
    const id = this.engine.rules.lastWords ? this.engine.condemnedNow() : null;
    if (!id || !isOnline(id)) return false;
    this.engine.expireDayVote(now);
    this.speakerId = id;
    this.stage = { id: 'last_words', seconds: LAST_WORDS_SECONDS, endsAtMs: now + LAST_WORDS_SECONDS * 1000, speakerId: id };
    return true;
  }

  private resolveVote(now: number): void {
    const { judgmentEvent } = this.engine.resolveDayVote(now);
    if (!judgmentEvent) return;
    if (judgmentEvent.outcome === 'eliminated') this.holdUntil = judgmentEvent.expiresAtMs;
    this.hooks.judgment(judgmentEvent);
  }
}
