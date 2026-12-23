import { RoleDeck, dealList, suggestedDeck } from '../../shared/roleDeck.mjs';
import { FactionId, RoleActionType, RoleId, getRoleDefinition } from './RoleDefinitions';
import {
  JUDGMENT_MANIFEST,
  JudgmentGender,
  PublicJudgmentEvent,
  PublicJudgmentTargetEntry,
  sanitizePublicJudgmentEvent,
} from './JudgmentRuntime';
import {
  AbilityOutcome,
  AbilityVisibility,
  RoleAbilityId,
  RoleAnimationEvent,
  projectAnimationEventsForClient,
} from './RoleAbilitySync';
import { RoleSkillEffectId, mapAbilityIdToSkillEffectId } from './RoleEffectsManifest';
import {
  AnonymousVoteCountRow,
  AnonymousVoteSnapshot,
  PublicAnonymousVoteBroadcast,
  normalizeWarningThresholds,
} from './VotingHudModel';
import { DEFAULT_WEREWOLF_RULES, WerewolfRulesConfig } from './WerewolfRules';
import { MemorialSource, SeatGhostAuthority, SeatGhostView } from './SeatGhostAuthority';
import {
  MatchScoreboard,
  PlayerContributionRecord,
  areOpponentsForScoring,
  computeMatchScoreboard,
  createEmptyContribution,
} from './MatchScoring';

export type MatchPhase =
  | 'LOBBY'
  | 'ROLE_REVEAL'
  | 'NIGHT'
  | 'DAY_DISCUSSION'
  | 'DAY_VOTE'
  | 'HUNTER_REVENGE'
  /** A dead Village Chief names a successor before the match continues */
  | 'CHIEF_SUCCESSION'
  | 'GAME_OVER';

export type NightStepId =
  | 'cupid'
  | 'guard'
  | 'werewolves'
  | 'white_wolf'
  | 'seer'
  | 'witch'
  | 'pied_piper';

export const CANONICAL_NIGHT_ORDER: readonly NightStepId[] = [
  'cupid',
  'seer',
  'guard',
  'werewolves',
  'white_wolf',
  'witch',
  'pied_piper',
] as const;

export const NIGHT_STEP_LABELS_VI: Record<NightStepId, string> = {
  cupid: 'Thần Tình Yêu (Đêm 1)',
  guard: 'Bảo Vệ',
  werewolves: 'Ma Sói (+ Cô Bé nhìn trộm)',
  white_wolf: 'Sói Trắng (Đêm chẵn)',
  seer: 'Tiên Tri',
  witch: 'Phù Thủy',
  pied_piper: 'Kẻ Thổi Sáo',
};

export type EliminationCause =
  | 'werewolf'
  | 'white_wolf'
  | 'witch_poison'
  | 'village_vote'
  | 'hunter_shot'
  | 'lover_heartbreak';

export interface ServerPlayerRecord {
  playerId: string;
  displayName: string;
  gender: JudgmentGender;
  roleId: RoleId;
  isAlive: boolean;
  isVillageChief: boolean;
  loverPartnerId: string | null;
  isCharmed: boolean;
  elderLivesRemaining: number;
  witchHealUsed: boolean;
  witchPoisonUsed: boolean;
  guardLastProtectedId: string | null;
  roleConfirmed: boolean;
  revealedPublicly: boolean;
  eliminationCause: EliminationCause | null;
}

/**
 * Sanitized per-player state sent to a specific client.
 * Hidden roles of other alive players are strictly `null` so unauthorized clients
 * can NEVER inspect another player's secret role.
 */
export interface ClientPlayerView {
  playerId: string;
  displayName: string;
  gender: JudgmentGender;
  isAlive: boolean;
  isVillageChief: boolean;
  /** Server-owned fixed seat for the whole round (public). */
  seatId: string | null;
  /** Only populated for self, revealed dead players, or authorized faction teammates */
  visibleRoleId: RoleId | null;
  /** Visible only to self or partner */
  isLoverWithViewer: boolean;
  /** Visible only to Pied Piper or self */
  isCharmedVisible: boolean;
  eliminationCause: EliminationCause | null;
}

export interface SeerInspectionResult {
  night: number;
  targetId: string;
  isWerewolfFaction: boolean;
}

export interface LittleGirlPeekResult {
  night: number;
  /** Shuffled names, exactly one of which is a wolf. The server never says which one. */
  suspectIds: string[];
  detectedByWolves: boolean;
}

export interface VictoryResult {
  winner: 'villager' | 'werewolf' | 'white_wolf' | 'tanner' | 'pied_piper' | 'lovers' | 'none';
  reasonVi: string;
}

export interface ClientMatchStateView {
  matchId: string;
  /** Unique per started match/round on this engine instance (changes on every startMatch) */
  matchInstanceId: string;
  /** Monotonic server revision for private role/title/lover assignments in this match */
  roleAssignmentRevision: number;
  phase: MatchPhase;
  nightNumber: number;
  dayNumber: number;
  /** Current authoritative night step (null when free/simultaneous night order is active) */
  nightStep: NightStepId | null;
  strictNightTurnOrder: boolean;
  activeNightSteps: NightStepId[];
  /** True during NIGHT when Werewolves are currently awake (gating Little Girl peek) */
  isWerewolfAwakeNow: boolean;
  viewerId: string;
  selfRole: RoleId | null;
  selfIsAlive: boolean;
  selfIsVillageChief: boolean;
  selfLoverPartnerId: string | null;
  selfIsCharmed: boolean;
  selfRoleConfirmed: boolean;
  villagerPowersDisabled: boolean;
  availableActions: RoleActionType[];
  /** Actions already committed by this viewer during the current night */
  nightUsedActions: RoleActionType[];
  /** Actions explicitly skipped by this viewer during the current night */
  nightSkippedActions: RoleActionType[];
  /** Strictly visible ONLY to Elder viewer */
  elderLivesRemaining: number;
  /** Strictly visible ONLY to White Wolf viewer */
  whiteWolfEvenNightActive: boolean;
  /** Strictly visible ONLY to alive Werewolf/White Wolf during NIGHT */
  wolfPackTargetId: string | null;
  /** Strictly visible ONLY to Cupid viewer */
  cupidLinkedPairIds: [string, string] | null;
  /** Strictly visible ONLY to Pied Piper viewer */
  charmedAliveCount: number;
  charmedTargetTotal: number;
  witchHealAvailable: boolean;
  witchPoisonAvailable: boolean;
  /** Strictly visible ONLY to alive Witch with heal potion available during NIGHT */
  witchWolfVictimId: string | null;
  guardBlockedTargetId: string | null;
  /** Strictly visible ONLY to alive Guard during NIGHT while shield is active */
  guardActiveProtectedId: string | null;
  pendingHunterId: string | null;
  /** Dead Village Chief currently naming a successor (the title is public) */
  pendingChiefId: string | null;
  seerResults: SeerInspectionResult[];
  littleGirlPeekResults: LittleGirlPeekResult[];
  /** Only populated for Werewolf teammates if Little Girl was caught peeking */
  wolfAlertMessageVi: string | null;
  players: ClientPlayerView[];
  publicLog: string[];
  victory: VictoryResult | null;
  /** End-of-match ranked scoreboard, MVP, and coin rewards. Strictly null until GAME_OVER. */
  scoreboard: MatchScoreboard | null;
  /** Strictly anonymous aggregate voting snapshot (only active during DAY_VOTE) */
  voteSnapshot: AnonymousVoteSnapshot | null;
  /** Strictly sanitized public judgment outcome event (server-confirmed only; zero voter leaks) */
  lastJudgmentEvent: PublicJudgmentEvent | null;
  /** Strictly viewer-filtered authoritative animation events */
  animationEvents: RoleAnimationEvent[];
  /** Seat & Ghost V1 projection: public seats/graves; ghosts only for eliminated viewers */
  seatGhost: SeatGhostView;
}

/** Public facts and per-player results of a finished match, for the match history. */
export interface MatchRecord {
  winner: VictoryResult['winner'];
  reasonVi: string;
  nights: number;
  log: string[];
  players: Array<{
    playerId: string;
    displayName: string;
    roleId: RoleId;
    isAlive: boolean;
    won: boolean;
    isMvp: boolean;
    score: number;
    highlights: string[];
    wasChief: boolean;
    wolfFinds: number;
    witchSaves: number;
    guardBlocks: number;
    correctVotes: number;
  }>;
}

export interface ActionValidationResult {
  ok: boolean;
  error?: string;
  duplicate?: boolean;
  event?: RoleAnimationEvent;
}

interface NightQueue {
  wolfVotes: Map<string, string>; // wolfId -> targetId
  whiteWolfTarget: string | null;
  guardTarget: string | null;
  seerTarget: string | null;
  witchHealUsedTonight: boolean;
  witchHealTargetId: string | null;
  witchPoisonTarget: string | null;
  cupidPair: [string, string] | null;
  piedPiperTargets: string[];
  littleGirlPeeked: boolean;
  /** Little Girl caught peeking tonight: she dies instead of the pack's victim */
  caughtLittleGirlId: string | null;
  skippedActions: Map<string, Set<RoleActionType>>;
}

/**
 * Authoritative server-side Werewolf game state & security validator.
 *
 * Security guarantees:
 * 1. All hidden role assignments live exclusively inside private server state.
 * 2. `getClientView(viewerId)` filters every field per viewer so no client ever receives
 *    another alive player's secret role unless authorized (e.g. Werewolf teammates).
 * 3. Every nighttime ability, day vote, and Hunter revenge shot is strictly validated
 *    server-side against phase, alive status, role ownership, and rule limits.
 */
export class WerewolfServerEngine {
  public readonly matchId: string;
  public readonly rules: WerewolfRulesConfig;

  private phase: MatchPhase = 'LOBBY';
  private nightNumber = 0;
  private dayNumber = 0;
  private currentNightStep: NightStepId | null = null;
  private cupidLinkedPair: [string, string] | null = null;
  private players = new Map<string, ServerPlayerRecord>();
  private villagerPowersDisabled = false;
  private pendingHunterId: string | null = null;
  private pendingChiefId: string | null = null;
  private voteKind: 'execution' | 'chief' = 'execution';
  private voteDurationSeconds = 0;
  /** The village chose its first chief (or left the title vacant). */
  private chiefElectionHeld = false;
  private elderPenaltyUnannounced = false;
  private nextPhaseAfterDeaths: 'NIGHT' | 'DAY_DISCUSSION' = 'DAY_DISCUSSION';
  private dayVotes = new Map<string, string>(); // voterId -> targetId (STRICTLY SERVER-ONLY!)
  private votePhaseId: string | null = null;
  private voteRevision = 0;
  private voteDeadlineMs: number | null = null;
  private voteClosed = false;
  private voteRevealed = false;
  private voteRevoteUsed = false;
  private lastJudgmentEvent: PublicJudgmentEvent | null = null;
  private nextJudgmentSeq = 1;
  private seerHistory = new Map<string, SeerInspectionResult[]>();
  private peekHistory = new Map<string, LittleGirlPeekResult[]>();
  private wolfAlertMessageVi: string | null = null;
  private publicLog: string[] = [];
  private victory: VictoryResult | null = null;
  private contributions = new Map<string, PlayerContributionRecord>();
  private cachedScoreboard: MatchScoreboard | null = null;
  private animationEvents: RoleAnimationEvent[] = [];
  private processedRequestIds = new Set<string>();
  private nextEventSeq = 1;
  private nightQueue: NightQueue = this.createEmptyNightQueue();
  private rng: () => number;
  private readonly seatGhost = new SeatGhostAuthority();
  private roundSeq = 0;
  private roleAssignmentRevision = 0;
  private deathSeq = 0;

  constructor(
    matchId = `match_${Date.now()}`,
    rules: Partial<WerewolfRulesConfig> = {},
    rng: () => number = Math.random
  ) {
    this.matchId = matchId;
    this.rules = { ...DEFAULT_WEREWOLF_RULES, ...rules };
    this.rng = rng;
  }

  private createEmptyNightQueue(): NightQueue {
    return {
      wolfVotes: new Map(),
      whiteWolfTarget: null,
      guardTarget: null,
      seerTarget: null,
      witchHealUsedTonight: false,
      witchHealTargetId: null,
      witchPoisonTarget: null,
      cupidPair: null,
      piedPiperTargets: [],
      littleGirlPeeked: false,
      caughtLittleGirlId: null,
      skippedActions: new Map(),
    };
  }

  private hasActorSkipped(actorId: string, action: RoleActionType): boolean {
    return Boolean(this.nightQueue.skippedActions.get(actorId)?.has(action));
  }

  private getRequiredNightStepForAction(action: RoleActionType): NightStepId | null {
    switch (action) {
      case 'cupid_link':
        return 'cupid';
      case 'guard_protect':
        return 'guard';
      case 'werewolf_kill':
      case 'little_girl_peek':
        return 'werewolves';
      case 'white_wolf_kill':
        return 'white_wolf';
      case 'seer_inspect':
        return 'seer';
      case 'witch_heal':
      case 'witch_poison':
        return 'witch';
      case 'pied_piper_charm':
        return 'pied_piper';
      default:
        return null;
    }
  }

  /** Night calls based only on public facts: the dealt roles and the night number. */
  private getDealtNightSteps(): NightStepId[] {
    const dealt = new Set(Array.from(this.players.values(), (p) => p.roleId));
    return CANONICAL_NIGHT_ORDER.filter((step) => {
      if (step === 'werewolves') return true;
      if (!dealt.has(step)) return false;
      if (step === 'cupid') return this.nightNumber === 1;
      if (step === 'white_wolf') return !this.rules.whiteWolfEvenNightsOnly || this.nightNumber % 2 === 0;
      return true;
    });
  }

  public getActiveNightSteps(): NightStepId[] {
    if (this.rules.callEveryDealtRole) return this.getDealtNightSteps();
    const alive = Array.from(this.players.values()).filter((p) => p.isAlive);
    const steps: NightStepId[] = [];
    for (const step of CANONICAL_NIGHT_ORDER) {
      switch (step) {
        case 'cupid':
          if (
            this.nightNumber === 1 &&
            !this.villagerPowersDisabled &&
            alive.some((p) => p.roleId === 'cupid')
          ) {
            steps.push('cupid');
          }
          break;
        case 'guard':
          if (!this.villagerPowersDisabled && alive.some((p) => p.roleId === 'guard')) {
            steps.push('guard');
          }
          break;
        case 'werewolves':
          if (
            alive.some((p) => p.roleId === 'werewolf' || p.roleId === 'white_wolf') ||
            (!this.villagerPowersDisabled && alive.some((p) => p.roleId === 'little_girl'))
          ) {
            steps.push('werewolves');
          }
          break;
        case 'white_wolf':
          if (
            (!this.rules.whiteWolfEvenNightsOnly || this.nightNumber % 2 === 0) &&
            alive.some((p) => p.roleId === 'white_wolf') &&
            alive.some((p) => p.roleId === 'werewolf')
          ) {
            steps.push('white_wolf');
          }
          break;
        case 'seer':
          if (!this.villagerPowersDisabled && alive.some((p) => p.roleId === 'seer')) {
            steps.push('seer');
          }
          break;
        case 'witch':
          if (
            !this.villagerPowersDisabled &&
            alive.some((p) => p.roleId === 'witch' && (!p.witchHealUsed || !p.witchPoisonUsed))
          ) {
            steps.push('witch');
          }
          break;
        case 'pied_piper': {
          const piper = alive.find((p) => p.roleId === 'pied_piper');
          if (
            piper &&
            alive.some((p) => p.playerId !== piper.playerId && !p.isCharmed)
          ) {
            steps.push('pied_piper');
          }
          break;
        }
      }
    }
    return steps;
  }

  public isWerewolfWakeWindowActive(): boolean {
    if (this.phase !== 'NIGHT') return false;
    if (this.getAliveWolfIds().length === 0) return false;
    if (this.rules.strictNightTurnOrder) {
      return this.currentNightStep === 'werewolves';
    }
    return this.currentNightStep === null || this.currentNightStep === 'werewolves';
  }

  /** Living wolves may talk among themselves during their own call, when there is somebody to talk to. */
  public canUseWolfVoice(playerId: string): boolean {
    if (this.phase !== 'NIGHT' || this.currentNightStep !== 'werewolves') return false;
    const pack = this.getAliveWolfIds();
    return pack.length > 1 && pack.includes(playerId);
  }

  public canActionExecuteInCurrentNightStep(action: RoleActionType): boolean {
    if (this.phase !== 'NIGHT') return false;
    const reqStep = this.getRequiredNightStepForAction(action);
    if (!reqStep) return false;
    if (!this.rules.strictNightTurnOrder && this.currentNightStep === null) {
      return true;
    }
    return this.currentNightStep === reqStep;
  }

  public setStrictNightTurnOrder(enabled: boolean): void {
    this.rules.strictNightTurnOrder = enabled;
    if (this.phase === 'NIGHT') {
      const steps = this.getActiveNightSteps();
      if (enabled) {
        if (!this.currentNightStep || !steps.includes(this.currentNightStep)) {
          this.currentNightStep = steps[0] ?? 'werewolves';
        }
      } else {
        this.currentNightStep = null;
      }
    }
  }

  public setNightStep(step: NightStepId | null): ActionValidationResult {
    if (this.phase !== 'NIGHT') {
      return { ok: false, error: 'Chỉ có thể chuyển bước đêm khi đang ở pha Ban Đêm.' };
    }
    this.currentNightStep = step;
    return { ok: true };
  }

  public advanceNightStep(): { step: NightStepId | null; readyToResolve: boolean } {
    if (this.phase !== 'NIGHT') {
      return { step: null, readyToResolve: false };
    }
    const steps = this.getActiveNightSteps();
    if (steps.length === 0) {
      this.currentNightStep = null;
      return { step: null, readyToResolve: true };
    }
    if (this.currentNightStep === null) {
      this.currentNightStep = steps[0];
      return { step: this.currentNightStep, readyToResolve: false };
    }
    // The current step may have dropped out of the active list while it ran (e.g. the Witch just
    // used her last potion), so look for the next active step in canonical order.
    const position = CANONICAL_NIGHT_ORDER.indexOf(this.currentNightStep);
    const next = steps.find((s) => CANONICAL_NIGHT_ORDER.indexOf(s) > position);
    if (!next) {
      return { step: this.currentNightStep, readyToResolve: true };
    }
    this.currentNightStep = next;
    return { step: this.currentNightStep, readyToResolve: false };
  }

  public getCurrentNightStep(): NightStepId | null {
    return this.currentNightStep;
  }

  private getCurrentWolfVictimId(): string | null {
    if (this.nightQueue.wolfVotes.size === 0) return null;
    const tally = new Map<string, number>();
    for (const tid of this.nightQueue.wolfVotes.values()) {
      tally.set(tid, (tally.get(tid) ?? 0) + 1);
    }
    let bestCount = 0;
    let victimId: string | null = null;
    for (const [tid, c] of tally.entries()) {
      if (c > bestCount) {
        bestCount = c;
        victimId = tid;
      } else if (c === bestCount) {
        victimId = null; // The pack disagrees: nobody is bitten
      }
    }
    return victimId;
  }

  /** Victim the Witch may heal. A caught Little Girl replaces the pack's victim and cannot be saved. */
  private getHealableVictimId(): string | null {
    return this.nightQueue.caughtLittleGirlId ? null : this.getCurrentWolfVictimId();
  }

  /**
   * Starts a match with explicit or balanced shuffled roles for up to 12 players.
   */
  public startMatch(
    participants: Array<{
      playerId: string;
      displayName: string;
      roleId?: RoleId;
      isVillageChief?: boolean;
      gender?: JudgmentGender;
    }>
  ): void {
    this.players.clear();
    this.seerHistory.clear();
    this.peekHistory.clear();
    this.dayVotes.clear();
    this.votePhaseId = null;
    this.voteRevision = 0;
    this.voteDeadlineMs = null;
    this.voteClosed = false;
    this.voteRevealed = false;
    this.voteRevoteUsed = false;
    this.lastJudgmentEvent = null;
    this.nextJudgmentSeq = 1;
    this.publicLog = [];
    this.victory = null;
    this.contributions.clear();
    this.cachedScoreboard = null;
    this.animationEvents = [];
    this.processedRequestIds.clear();
    this.nextEventSeq = 1;
    this.villagerPowersDisabled = false;
    this.pendingHunterId = null;
    this.pendingChiefId = null;
    this.elderPenaltyUnannounced = false;
    this.wolfAlertMessageVi = null;
    this.currentNightStep = null;
    this.cupidLinkedPair = null;
    this.nightQueue = this.createEmptyNightQueue();

    const defaultDeck = this.createDeck(participants.length);

    participants.forEach((p, idx) => {
      const assignedRole = p.roleId ?? defaultDeck[idx] ?? 'villager';
      this.players.set(p.playerId, {
        playerId: p.playerId,
        displayName: p.displayName,
        gender: p.gender === 'female' ? 'female' : 'male',
        roleId: assignedRole,
        isAlive: true,
        isVillageChief: Boolean(p.isVillageChief),
        loverPartnerId: null,
        isCharmed: false,
        elderLivesRemaining: assignedRole === 'elder' ? this.rules.elderExtraLives : 0,
        witchHealUsed: false,
        witchPoisonUsed: false,
        guardLastProtectedId: null,
        roleConfirmed: false,
        revealedPublicly: false,
        eliminationCause: null,
      });
      const contrib = createEmptyContribution();
      contrib.wasVillageChief = Boolean(p.isVillageChief);
      this.contributions.set(p.playerId, contrib);
    });

    this.voteKind = 'execution';
    this.chiefElectionHeld = participants.some((p) => p.isVillageChief);
    this.roundSeq += 1;
    this.roleAssignmentRevision = 1;
    this.deathSeq = 0;
    this.seatGhost.startRound(
      `${this.matchId}_round_${this.roundSeq}`,
      Array.from(this.players.values()).map((p) => ({
        playerId: p.playerId,
        displayName: p.displayName,
        gender: p.gender,
      }))
    );

    this.phase = 'ROLE_REVEAL';
    this.nightNumber = 0;
    this.dayNumber = 0;
    this.publicLog.push('Ván chơi Ma Sói bắt đầu! Hãy xem lá bài vai trò bí mật của bạn.');
  }

  /** Shuffled role deck: the given line-up, or the suggested one for the table size. */
  public createDeck(count: number, lineUp: RoleDeck = suggestedDeck(count)): RoleId[] {
    const deck: RoleId[] = dealList(lineUp, count);
    // Fisher-Yates shuffle using injectable RNG
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
  }

  private getContribution(playerId: string): PlayerContributionRecord {
    let rec = this.contributions.get(playerId);
    if (!rec) {
      rec = createEmptyContribution();
      this.contributions.set(playerId, rec);
    }
    return rec;
  }

  public assignVillageChief(playerId: string): ActionValidationResult {
    const target = this.players.get(playerId);
    if (!target || !target.isAlive) {
      return { ok: false, error: 'Người chơi không hợp lệ để nhận danh hiệu Trưởng Làng.' };
    }
    this.setVillageChief(playerId);
    this.getContribution(playerId).wasVillageChief = true;
    this.roleAssignmentRevision += 1;
    this.publicLog.push(`${target.displayName} được bầu làm Trưởng Làng!`);
    return { ok: true };
  }

  private setVillageChief(playerId: string | null): void {
    this.players.forEach((p) => {
      p.isVillageChief = p.playerId === playerId;
    });
  }

  /** The dead Village Chief passes the title to a living player, then the match continues. */
  public appointChiefSuccessor(
    chiefId: string,
    targetId: string,
    requestId?: string
  ): ActionValidationResult {
    if (requestId && this.processedRequestIds.has(requestId)) {
      return { ok: false, duplicate: true, error: 'Yêu cầu đã được xử lý.' };
    }
    if (this.phase !== 'CHIEF_SUCCESSION' || this.pendingChiefId !== chiefId) {
      return { ok: false, error: 'Hiện không phải lượt chọn Trưởng Làng kế nhiệm.' };
    }
    const target = this.players.get(targetId);
    if (!target || !target.isAlive) {
      return { ok: false, error: 'Người kế nhiệm phải còn sống.' };
    }
    if (requestId) this.processedRequestIds.add(requestId);
    this.pendingChiefId = null;
    this.setVillageChief(targetId);
    this.getContribution(targetId).wasVillageChief = true;
    this.roleAssignmentRevision += 1;
    this.publicLog.push(`${target.displayName} được trao lại chức Trưởng Làng!`);
    this.continueAfterDeaths();
    return { ok: true };
  }

  /** Leaves the title vacant (chief declined or did not answer). */
  public skipChiefSuccession(chiefId: string, requestId?: string): ActionValidationResult {
    if (requestId && this.processedRequestIds.has(requestId)) {
      return { ok: false, duplicate: true, error: 'Yêu cầu đã được xử lý.' };
    }
    if (this.phase !== 'CHIEF_SUCCESSION' || this.pendingChiefId !== chiefId) {
      return { ok: false, error: 'Hiện không phải lượt chọn Trưởng Làng kế nhiệm.' };
    }
    if (requestId) this.processedRequestIds.add(requestId);
    this.pendingChiefId = null;
    this.setVillageChief(null);
    this.roleAssignmentRevision += 1;
    this.publicLog.push('Làng tạm thời không có Trưởng Làng.');
    this.continueAfterDeaths();
    return { ok: true };
  }

  /**
   * Shared flow after any batch of deaths:
   * Hunter's last shot -> victory check -> chief succession -> next phase.
   */
  private continueAfterDeaths(): void {
    if (this.pendingHunterId) {
      this.currentNightStep = null;
      this.phase = 'HUNTER_REVENGE';
      return;
    }
    this.evaluateAndApplyVictory();
    if (this.victory) return;
    if (this.pendingChiefId) {
      this.currentNightStep = null;
      this.phase = 'CHIEF_SUCCESSION';
      return;
    }
    if (this.nextPhaseAfterDeaths === 'NIGHT') this.beginNight();
    else this.beginDayDiscussion();
  }

  /** Announced after the deaths themselves so the public log reads in order. */
  private announceElderPenalty(): void {
    if (!this.elderPenaltyUnannounced) return;
    this.elderPenaltyUnannounced = false;
    this.publicLog.push('Già Làng đã chết vì chính dân làng! Phe Dân Làng mất toàn bộ kỹ năng đặc biệt.');
  }

  public confirmRoleReveal(playerId: string): ActionValidationResult {
    const p = this.players.get(playerId);
    if (!p) return { ok: false, error: 'Không tìm thấy người chơi.' };
    p.roleConfirmed = true;
    return { ok: true };
  }

  public beginNight(): void {
    if (this.phase === 'GAME_OVER') return;
    this.nightNumber += 1;
    this.phase = 'NIGHT';
    this.dayVotes.clear();
    this.votePhaseId = null;
    this.voteDeadlineMs = null;
    this.voteClosed = false;
    this.voteRevealed = false;
    this.wolfAlertMessageVi = null;
    this.nightQueue = this.createEmptyNightQueue();
    const activeSteps = this.getActiveNightSteps();
    this.currentNightStep = this.rules.strictNightTurnOrder ? (activeSteps[0] ?? 'werewolves') : null;
    this.publicLog.push(`Đêm thứ ${this.nightNumber} buông xuống. Cả làng chìm vào giấc ngủ...`);
  }

  public beginDayDiscussion(): void {
    if (this.phase === 'GAME_OVER') return;
    this.dayNumber += 1;
    this.phase = 'DAY_DISCUSSION';
    this.currentNightStep = null;
    this.dayVotes.clear();
    this.votePhaseId = null;
    this.voteDeadlineMs = null;
    this.voteClosed = false;
    this.voteRevealed = false;
    this.publicLog.push(`Ngày thứ ${this.dayNumber} bắt đầu. Cả làng thảo luận tìm Ma Sói.`);
  }

  public beginDayVote(nowMs = Date.now()): void {
    if (this.phase === 'GAME_OVER') return;
    this.openVote('execution', this.rules.dayVoteDurationSeconds, nowMs);
    this.publicLog.push('Bắt đầu bỏ phiếu ẩn danh!');
  }

  /** Day 1, before the discussion: the village still has to choose its chief. */
  public isChiefElectionDue(): boolean {
    return this.phase === 'DAY_DISCUSSION' && this.dayNumber === 1 && !this.chiefElectionHeld;
  }

  /** Runs like a day vote, but the winner gets the title and the discussion follows. */
  public beginChiefElection(durationSeconds: number, nowMs = Date.now()): void {
    if (!this.isChiefElectionDue()) return;
    this.chiefElectionHeld = true;
    this.openVote('chief', durationSeconds, nowMs);
    this.publicLog.push('Cả làng bầu Trưởng Làng!');
  }

  private openVote(kind: 'execution' | 'chief', seconds: number, nowMs: number): void {
    this.voteKind = kind;
    this.voteDurationSeconds = seconds;
    this.phase = 'DAY_VOTE';
    this.currentNightStep = null;
    this.dayVotes.clear();
    this.votePhaseId = `${this.matchId}_day_${Math.max(1, this.dayNumber)}_vote_${this.voteRevision + 1}`;
    this.voteRevision += 1;
    this.voteDeadlineMs = nowMs + seconds * 1000;
    this.voteClosed = false;
    this.voteRevealed = false;
    this.voteRevoteUsed = false;
  }

  /** Most votes gets the title; a tie is drawn by lot; no votes leaves the village without a chief. */
  private resolveChiefElection(leaders: string[]): void {
    const chosen = leaders[Math.floor(this.rng() * leaders.length)];
    if (chosen) {
      if (leaders.length > 1) this.publicLog.push('Hòa phiếu, Trưởng Làng được chọn bằng bốc thăm.');
      this.assignVillageChief(chosen);
    } else {
      this.publicLog.push('Không ai bỏ phiếu, làng không có Trưởng Làng.');
    }
    this.dayVotes.clear();
    this.votePhaseId = null;
    this.voteDeadlineMs = null;
    this.voteKind = 'execution';
    this.phase = 'DAY_DISCUSSION';
  }

  public isDayVoteExpired(nowMs = Date.now()): boolean {
    if (this.phase !== 'DAY_VOTE') return true;
    if (this.voteClosed) return true;
    return this.voteDeadlineMs !== null && nowMs >= this.voteDeadlineMs;
  }

  /**
   * Authoritatively locks voting upon server timer expiry without auto-eliminating any player.
   */
  public expireDayVote(nowMs = Date.now()): void {
    if (this.phase !== 'DAY_VOTE' || this.voteClosed) return;
    this.voteClosed = true;
    this.voteDeadlineMs = Math.min(this.voteDeadlineMs ?? nowMs, nowMs);
    this.voteRevision += 1;
    this.publicLog.push('Đã hết giờ bỏ phiếu! Chờ máy chủ xử lý kết quả.');
  }

  /**
   * Authorizes disclosing aggregate counts for `secret_until_reveal` rooms.
   */
  public revealSecretVotes(): void {
    if (this.phase !== 'DAY_VOTE') return;
    this.voteRevealed = true;
    this.voteRevision += 1;
  }

  private emitAnimationEvent(params: {
    roleId: RoleId;
    abilityId: RoleAbilityId;
    skillEffectId?: RoleSkillEffectId;
    eventKind?: 'action_confirmed' | 'outcome_confirmed';
    actorId: string;
    targetIds: string[];
    outcome: AbilityOutcome;
    visibility: AbilityVisibility;
    authorizedViewerIds: 'ALL' | string[];
    resultTextVi?: string;
    voteWeight?: number;
  }): RoleAnimationEvent {
    const seq = this.nextEventSeq++;
    const resolvedSkillEffectId =
      params.skillEffectId ?? mapAbilityIdToSkillEffectId(params.abilityId) ?? undefined;
    const ev: RoleAnimationEvent = {
      eventId: `${this.matchId}_ev_${seq}`,
      sequenceNo: seq,
      ...params,
      skillEffectId: resolvedSkillEffectId,
      eventKind: params.eventKind ?? 'action_confirmed',
      phase: this.phase,
      roundId: this.phase === 'NIGHT' ? this.nightNumber : Math.max(1, this.dayNumber),
      issuedAtMs: Date.now(),
      ttlMs: 12_000,
    };
    this.animationEvents.push(ev);
    if (this.animationEvents.length > 80) {
      this.animationEvents.splice(0, this.animationEvents.length - 80);
    }
    return ev;
  }

  private emitPublicSpiritEvents(eliminatedIds: Iterable<string>): void {
    for (const victimId of eliminatedIds) {
      const victim = this.players.get(victimId);
      if (!victim) continue;
      // Strictly sanitized public announcement: NEVER leaks cause of death, attacker, or hidden role
      this.emitAnimationEvent({
        roleId: 'villager',
        abilityId: 'public_spirit',
        skillEffectId: 'public_spirit',
        eventKind: 'outcome_confirmed',
        actorId: victim.playerId,
        targetIds: [victim.playerId],
        outcome: 'eliminated',
        visibility: 'public',
        authorizedViewerIds: 'ALL',
        resultTextVi: `${victim.displayName} đã rời khỏi ngôi làng.`,
      });
    }
  }

  private getAliveWolfIds(): string[] {
    return Array.from(this.players.values())
      .filter((p) => p.isAlive && (p.roleId === 'werewolf' || p.roleId === 'white_wolf'))
      .map((p) => p.playerId);
  }

  public getAuthorizedAnimationEvents(viewerId: string): RoleAnimationEvent[] {
    return projectAnimationEventsForClient(viewerId, this.animationEvents);
  }

  // =========================================================================
  // SERVER-SIDE VALIDATED ACTIONS (prevents unauthorized role execution)
  // =========================================================================

  public submitNightAction(
    actorId: string,
    action: RoleActionType,
    targetIds: string[],
    requestId?: string
  ): ActionValidationResult {
    if (requestId) {
      if (this.processedRequestIds.has(requestId)) {
        return { ok: false, duplicate: true, error: 'Yêu cầu này đã được xử lý.' };
      }
    }
    if (this.phase !== 'NIGHT') {
      return { ok: false, error: 'Hành động đêm chỉ hợp lệ trong pha Ban Đêm.' };
    }
    const actor = this.players.get(actorId);
    if (!actor || !actor.isAlive) {
      return { ok: false, error: 'Người chơi không tồn tại hoặc đã bị loại.' };
    }
    const def = getRoleDefinition(actor.roleId);
    if (!def.availableActions.includes(action)) {
      return { ok: false, error: 'Bạn không có quyền thực hiện kỹ năng của vai trò khác.' };
    }

    // If Elder penalty disabled villager powers, block special villager night powers
    if (
      this.villagerPowersDisabled &&
      def.faction === 'villager' &&
      action !== 'vote'
    ) {
      return { ok: false, error: 'Năng lực Phe Dân Làng đã bị vô hiệu hóa vì Già Làng chết bởi chính dân làng.' };
    }

    // Enforce canonical night turn order when active (or when a specific night step is focused)
    if (!this.canActionExecuteInCurrentNightStep(action)) {
      const reqStep = this.getRequiredNightStepForAction(action);
      if (action === 'little_girl_peek') {
        return { ok: false, error: 'Chỉ có thể Nhìn trộm trong thời điểm Ma Sói đang thức!' };
      }
      return {
        ok: false,
        error: reqStep
          ? `Chưa đến lượt hoạt động: ${NIGHT_STEP_LABELS_VI[reqStep]}.`
          : 'Chưa đến lượt hoạt động của kỹ năng này.',
      };
    }

    if (this.hasActorSkipped(actorId, action)) {
      return { ok: false, error: 'Bạn đã chọn bỏ qua kỹ năng này trong đêm nay.' };
    }

    const markProcessed = () => {
      if (requestId) this.processedRequestIds.add(requestId);
    };

    switch (action) {
      case 'werewolf_kill': {
        if (actor.roleId !== 'werewolf' && actor.roleId !== 'white_wolf') {
          return { ok: false, error: 'Chỉ Ma Sói mới được chọn nạn nhân cắn.' };
        }
        const target = this.players.get(targetIds[0]);
        if (!target || !target.isAlive) return { ok: false, error: 'Mục tiêu không hợp lệ.' };
        if (target.roleId === 'werewolf' || target.roleId === 'white_wolf') {
          return { ok: false, error: 'Không thể chọn đồng đội Sói trong lượt cắn tập thể.' };
        }
        markProcessed();
        this.nightQueue.wolfVotes.set(actorId, target.playerId);
        const event = this.emitAnimationEvent({
          roleId: actor.roleId,
          abilityId: 'werewolf_attack',
          skillEffectId: 'wolf_attack',
          eventKind: 'action_confirmed',
          actorId,
          targetIds: [target.playerId],
          outcome: 'success',
          visibility: 'private_faction',
          authorizedViewerIds: this.getAliveWolfIds(),
        });
        return { ok: true, event };
      }

      case 'white_wolf_kill': {
        if (actor.roleId !== 'white_wolf') {
          return { ok: false, error: 'Chỉ Sói Trắng mới có quyền cắn đồng đội Sói.' };
        }
        if (this.nightQueue.whiteWolfTarget !== null) {
          return { ok: false, error: 'Sói Trắng đã chọn cắn một Ma Sói trong đêm nay rồi.' };
        }
        if (this.rules.whiteWolfEvenNightsOnly && this.nightNumber % 2 !== 0) {
          return { ok: false, error: 'Sói Trắng chỉ được cắn một Sói khác vào đêm chẵn (Đêm 2, 4, 6...).' };
        }
        const target = this.players.get(targetIds[0]);
        if (!target || !target.isAlive || target.playerId === actorId || target.roleId !== 'werewolf') {
          return { ok: false, error: 'Mục tiêu phải là một Ma Sói khác còn sống.' };
        }
        markProcessed();
        this.nightQueue.whiteWolfTarget = target.playerId;
        const event = this.emitAnimationEvent({
          roleId: 'white_wolf',
          abilityId: 'white_wolf_attack',
          eventKind: 'action_confirmed',
          actorId,
          targetIds: [target.playerId],
          outcome: 'eliminated',
          visibility: 'private_actor',
          authorizedViewerIds: [actorId],
          resultTextVi: `Sói Trắng đã chọn cắn ${target.displayName} (Đêm chẵn ${this.nightNumber})!`,
        });
        return { ok: true, event };
      }

      case 'guard_protect': {
        if (actor.roleId !== 'guard') return { ok: false, error: 'Chỉ Bảo Vệ mới được bảo vệ.' };
        if (this.nightQueue.guardTarget !== null) {
          return { ok: false, error: 'Bạn đã dựng khiên bảo vệ trong đêm nay rồi.' };
        }
        const target = this.players.get(targetIds[0]);
        if (!target || !target.isAlive) return { ok: false, error: 'Mục tiêu không hợp lệ.' };
        if (!this.rules.guardCanProtectSelf && target.playerId === actorId) {
          return { ok: false, error: 'Luật phòng không cho phép Bảo Vệ tự bảo vệ bản thân.' };
        }
        if (this.rules.guardNoConsecutiveSameTarget && actor.guardLastProtectedId === target.playerId) {
          return { ok: false, error: 'Không thể bảo vệ cùng một người trong 2 đêm liên tiếp.' };
        }
        markProcessed();
        this.nightQueue.guardTarget = target.playerId;
        const event = this.emitAnimationEvent({
          roleId: 'guard',
          abilityId: 'guard_protect',
          skillEffectId: 'guard_cast',
          eventKind: 'action_confirmed',
          actorId,
          targetIds: [target.playerId],
          outcome: 'protected',
          visibility: 'private_actor',
          authorizedViewerIds: [actorId],
        });
        return { ok: true, event };
      }

      case 'seer_inspect': {
        if (actor.roleId !== 'seer') return { ok: false, error: 'Chỉ Tiên Tri mới được soi.' };
        if (this.nightQueue.seerTarget !== null) {
          return { ok: false, error: 'Bạn đã sử dụng quyền soi trong đêm nay rồi.' };
        }
        const target = this.players.get(targetIds[0]);
        if (!target || !target.isAlive || target.playerId === actorId) {
          return { ok: false, error: 'Hãy chọn 1 người chơi khác còn sống để soi.' };
        }
        markProcessed();
        this.nightQueue.seerTarget = target.playerId;
        const isWolf = target.roleId === 'werewolf' || target.roleId === 'white_wolf';
        const seerRec = this.getContribution(actorId);
        if (isWolf) seerRec.seerWolfFinds += 1;
        else seerRec.seerClears += 1;
        const list = this.seerHistory.get(actorId) ?? [];
        list.push({ night: this.nightNumber, targetId: target.playerId, isWerewolfFaction: isWolf });
        this.seerHistory.set(actorId, list);
        const event = this.emitAnimationEvent({
          roleId: 'seer',
          abilityId: 'seer_inspect',
          skillEffectId: 'seer_inspect',
          eventKind: 'action_confirmed',
          actorId,
          targetIds: [target.playerId],
          outcome: 'success',
          visibility: 'private_actor',
          authorizedViewerIds: [actorId],
          resultTextVi: isWolf ? `${target.displayName} là PHE MA SÓI!` : `${target.displayName} không phải Ma Sói.`,
        });
        return { ok: true, event };
      }

      case 'witch_heal': {
        if (actor.roleId !== 'witch') return { ok: false, error: 'Chỉ Phù Thủy mới được dùng Bình Cứu.' };
        if (actor.witchHealUsed) return { ok: false, error: 'Bình Cứu đã hết (chỉ dùng 1 lần mỗi trận).' };
        const wolfVictim = this.getHealableVictimId();
        if (!wolfVictim) {
          return { ok: false, error: 'Chưa có nạn nhân của Ma Sói để cứu.' };
        }
        const healTargetId = targetIds[0] ?? wolfVictim;
        const healTarget = this.players.get(healTargetId);
        if (!healTarget || !healTarget.isAlive) {
          return { ok: false, error: 'Mục tiêu cứu không hợp lệ.' };
        }
        if (healTargetId !== wolfVictim) {
          return { ok: false, error: 'Bình Cứu chỉ có thể dùng cho người đang bị Ma Sói chọn đêm nay.' };
        }
        markProcessed();
        this.nightQueue.witchHealUsedTonight = true;
        this.nightQueue.witchHealTargetId = healTarget.playerId;
        actor.witchHealUsed = true;
        const event = this.emitAnimationEvent({
          roleId: 'witch',
          abilityId: 'witch_heal',
          skillEffectId: 'witch_heal',
          eventKind: 'action_confirmed',
          actorId,
          targetIds: [healTarget.playerId],
          outcome: 'protected',
          visibility: 'private_actor',
          authorizedViewerIds: [actorId],
        });
        return { ok: true, event };
      }

      case 'witch_poison': {
        if (actor.roleId !== 'witch') return { ok: false, error: 'Chỉ Phù Thủy mới được dùng Bình Độc.' };
        if (actor.witchPoisonUsed) return { ok: false, error: 'Bình Độc đã hết (chỉ dùng 1 lần mỗi trận).' };
        const target = this.players.get(targetIds[0]);
        if (!target || !target.isAlive) return { ok: false, error: 'Mục tiêu không hợp lệ.' };
        markProcessed();
        this.nightQueue.witchPoisonTarget = target.playerId;
        actor.witchPoisonUsed = true;
        const event = this.emitAnimationEvent({
          roleId: 'witch',
          abilityId: 'witch_poison',
          skillEffectId: 'witch_poison',
          eventKind: 'action_confirmed',
          actorId,
          targetIds: [target.playerId],
          outcome: 'eliminated',
          visibility: 'private_actor',
          authorizedViewerIds: [actorId],
        });
        return { ok: true, event };
      }

      case 'cupid_link': {
        if (actor.roleId !== 'cupid') return { ok: false, error: 'Chỉ Thần Tình Yêu mới được ghép đôi.' };
        if (this.nightNumber !== 1) return { ok: false, error: 'Thần Tình Yêu chỉ ghép đôi vào Đêm 1.' };
        if (this.nightQueue.cupidPair !== null) {
          return { ok: false, error: 'Thần Tình Yêu đã ghép đôi rồi.' };
        }
        if (targetIds.length !== 2 || targetIds[0] === targetIds[1]) {
          return { ok: false, error: 'Cần chọn đúng 2 người chơi khác nhau.' };
        }
        const a = this.players.get(targetIds[0]);
        const b = this.players.get(targetIds[1]);
        if (!a || !b || !a.isAlive || !b.isAlive) {
          return { ok: false, error: 'Cả hai người được ghép phải còn sống.' };
        }
        markProcessed();
        this.nightQueue.cupidPair = [a.playerId, b.playerId];
        this.cupidLinkedPair = [a.playerId, b.playerId];
        a.loverPartnerId = b.playerId;
        b.loverPartnerId = a.playerId;
        this.getContribution(actorId).cupidLinks += 1;
        this.roleAssignmentRevision += 1;
        const event = this.emitAnimationEvent({
          roleId: 'cupid',
          abilityId: 'cupid_link',
          skillEffectId: 'cupid_link',
          eventKind: 'action_confirmed',
          actorId,
          targetIds: [a.playerId, b.playerId],
          outcome: 'success',
          visibility: 'private_lovers',
          authorizedViewerIds: Array.from(new Set([actorId, a.playerId, b.playerId])),
        });
        return { ok: true, event };
      }

      case 'little_girl_peek': {
        if (actor.roleId !== 'little_girl') return { ok: false, error: 'Chỉ Cô Bé mới được nhìn trộm.' };
        if (this.nightQueue.littleGirlPeeked) {
          return { ok: false, error: 'Bạn đã nhìn trộm trong đêm nay rồi.' };
        }
        const aliveWolves = Array.from(this.players.values()).filter(
          (p) => p.isAlive && (p.roleId === 'werewolf' || p.roleId === 'white_wolf')
        );
        if (aliveWolves.length === 0) {
          return { ok: false, error: 'Hiện không có Ma Sói nào còn sống để nhìn trộm.' };
        }
        markProcessed();
        this.nightQueue.littleGirlPeeked = true;
        const wolfId = aliveWolves[Math.floor(this.rng() * aliveWolves.length)].playerId;
        const decoys = Array.from(this.players.values()).filter(
          (p) =>
            p.isAlive && p.playerId !== actorId && p.roleId !== 'werewolf' && p.roleId !== 'white_wolf'
        );
        const suspectIds = [wolfId];
        if (decoys.length > 0) {
          suspectIds.push(decoys[Math.floor(this.rng() * decoys.length)].playerId);
          if (this.rng() < 0.5) suspectIds.reverse();
        }
        const detected = this.rng() < this.rules.littleGirlPeekRiskChance;
        const list = this.peekHistory.get(actorId) ?? [];
        list.push({ night: this.nightNumber, suspectIds: [...suspectIds], detectedByWolves: detected });
        this.peekHistory.set(actorId, list);
        if (detected) {
          this.nightQueue.caughtLittleGirlId = actorId;
          this.wolfAlertMessageVi = `Đàn Sói bắt gặp ${actor.displayName} đang nhìn trộm! Người này sẽ chết thay nạn nhân đêm nay.`;
        } else {
          this.getContribution(actorId).littleGirlSafePeeks += 1;
        }
        const suspectNames = suspectIds
          .map((id) => this.players.get(id)?.displayName ?? id)
          .join(' hoặc ');
        const event = this.emitAnimationEvent({
          roleId: 'little_girl',
          abilityId: 'little_girl_peek',
          eventKind: 'action_confirmed',
          actorId,
          targetIds: suspectIds,
          outcome: detected ? 'failed' : 'success',
          visibility: 'private_actor',
          authorizedViewerIds: [actorId],
          resultTextVi: detected
            ? `Ma Sói là ${suspectNames} — nhưng bạn đã bị bắt gặp!`
            : `Ma Sói là ${suspectNames}!`,
        });
        return { ok: true, event };
      }

      case 'pied_piper_charm': {
        if (actor.roleId !== 'pied_piper') return { ok: false, error: 'Chỉ Kẻ Thổi Sáo mới được thôi miên.' };
        if (this.nightQueue.piedPiperTargets.length > 0) {
          return { ok: false, error: 'Bạn đã sử dụng tiếng sáo thôi miên trong đêm nay rồi.' };
        }
        const unique = Array.from(new Set(targetIds)).slice(0, this.rules.piedPiperCharmPerNight);
        if (unique.length === 0) return { ok: false, error: 'Hãy chọn ít nhất 1 người để thôi miên.' };
        for (const tid of unique) {
          const t = this.players.get(tid);
          if (!t || !t.isAlive || tid === actorId || t.isCharmed) {
            return { ok: false, error: 'Mục tiêu thôi miên không hợp lệ hoặc đã bị thôi miên.' };
          }
        }
        markProcessed();
        this.nightQueue.piedPiperTargets = unique;
        const targetNames = unique.map((id) => this.players.get(id)?.displayName ?? id).join(', ');
        const event = this.emitAnimationEvent({
          roleId: 'pied_piper',
          abilityId: 'pied_piper_charm',
          eventKind: 'action_confirmed',
          actorId,
          targetIds: unique,
          outcome: 'success',
          visibility: 'private_actor',
          authorizedViewerIds: [actorId],
          resultTextVi: `Tiếng sáo đã thôi miên: ${targetNames}.`,
        });
        return { ok: true, event };
      }

      default:
        return { ok: false, error: 'Hành động không hợp lệ trong ban đêm.' };
    }
  }

  /**
   * Authoritative server-validated Skip action for optional nighttime abilities.
   * Consumes zero potions/uses and never leaks private choices to other players.
   */
  public skipNightAction(
    actorId: string,
    action: RoleActionType,
    requestId?: string
  ): ActionValidationResult {
    if (requestId && this.processedRequestIds.has(requestId)) {
      return { ok: false, duplicate: true, error: 'Yêu cầu bỏ qua đã được xử lý.' };
    }
    if (this.phase !== 'NIGHT') {
      return { ok: false, error: 'Chỉ có thể bỏ qua kỹ năng đêm trong pha Ban Đêm.' };
    }
    const actor = this.players.get(actorId);
    if (!actor || !actor.isAlive) {
      return { ok: false, error: 'Người chơi không tồn tại hoặc đã bị loại.' };
    }
    const def = getRoleDefinition(actor.roleId);
    if (!def.availableActions.includes(action) || action === 'vote' || action === 'hunter_shoot') {
      return { ok: false, error: 'Kỹ năng này không thuộc vai trò của bạn.' };
    }
    if (action === 'cupid_link' && this.nightNumber === 1 && this.rules.cupidMandatoryNight1) {
      return { ok: false, error: 'Thần Tình Yêu bắt buộc phải ghép 2 người vào Đêm 1.' };
    }
    if (!this.canActionExecuteInCurrentNightStep(action)) {
      return { ok: false, error: 'Chưa đến lượt hoạt động của kỹ năng này.' };
    }
    if (this.computeNightUsedActions(actor).includes(action)) {
      return { ok: false, error: 'Bạn đã sử dụng kỹ năng này trong đêm nay rồi.' };
    }
    if (requestId) this.processedRequestIds.add(requestId);
    let skipped = this.nightQueue.skippedActions.get(actorId);
    if (!skipped) {
      skipped = new Set<RoleActionType>();
      this.nightQueue.skippedActions.set(actorId, skipped);
    }
    skipped.add(action);
    return { ok: true };
  }

  /**
   * Authoritative server-validated Skip for Hunter revenge shot (if room rules permit).
   */
  public skipHunterShot(hunterId: string, requestId?: string): ActionValidationResult {
    if (requestId && this.processedRequestIds.has(requestId)) {
      return { ok: false, duplicate: true, error: 'Yêu cầu đã được xử lý.' };
    }
    if (this.phase !== 'HUNTER_REVENGE' || this.pendingHunterId !== hunterId) {
      return { ok: false, error: 'Hiện không phải lượt bắn trả của Thợ Săn.' };
    }
    if (!this.rules.hunterCanSkipShot) {
      return { ok: false, error: 'Luật phòng yêu cầu Thợ Săn bắt buộc phải bắn 1 mục tiêu.' };
    }
    if (requestId) this.processedRequestIds.add(requestId);
    this.pendingHunterId = null;
    this.publicLog.push('Thợ Săn đã chọn hạ cung, không bắn ai trước khi rời làng.');
    this.continueAfterDeaths();
    return { ok: true };
  }

  public resolveNight(): { eliminatedIds: string[] } {
    const eliminated = new Set<string>();

    // 1. Update Guard's last protected player
    const guard = Array.from(this.players.values()).find((p) => p.roleId === 'guard' && p.isAlive);
    if (guard) {
      guard.guardLastProtectedId = this.nightQueue.guardTarget;
    }

    // 2. Collective Werewolf targeting (majority tally)
    //    A caught Little Girl is devoured instead; neither Guard nor Witch can save her.
    const caughtLittleGirlId = this.nightQueue.caughtLittleGirlId;
    const wolfVictimId = caughtLittleGirlId ? null : this.getCurrentWolfVictimId();
    if (caughtLittleGirlId) {
      this.eliminatePlayer(caughtLittleGirlId, 'werewolf', eliminated);
      for (const wolfId of this.getAliveWolfIds()) {
        this.getContribution(wolfId).wolfKills += 1;
      }
    }

    if (wolfVictimId) {
      const victim = this.players.get(wolfVictimId);
      const isGuarded = this.nightQueue.guardTarget === wolfVictimId;
      const isHealed =
        this.nightQueue.witchHealUsedTonight &&
        (this.nightQueue.witchHealTargetId === null || this.nightQueue.witchHealTargetId === wolfVictimId);
      if (victim && victim.isAlive && isGuarded && guard) {
        this.getContribution(guard.playerId).guardBlocks += 1;
        // Authoritative server-confirmed shield block (ONLY when Guard actually protected the attacked target!)
        this.emitAnimationEvent({
          roleId: 'guard',
          abilityId: 'guard_block',
          skillEffectId: 'guard_block',
          eventKind: 'outcome_confirmed',
          actorId: guard.playerId,
          targetIds: [victim.playerId],
          outcome: 'protected',
          visibility: 'private_actor',
          authorizedViewerIds: [guard.playerId],
          resultTextVi: `Khiên của bạn đã chặn đòn tấn công nhắm vào ${victim.displayName}!`,
        });
      } else if (victim && victim.isAlive && isHealed) {
        const witch = Array.from(this.players.values()).find((p) => p.roleId === 'witch');
        if (witch) this.getContribution(witch.playerId).witchHeals += 1;
      } else if (victim && victim.isAlive && !isGuarded && !isHealed) {
        if (victim.roleId === 'elder' && victim.elderLivesRemaining > 0) {
          victim.elderLivesRemaining -= 1;
          this.getContribution(victim.playerId).elderSurvives += 1;
          this.emitAnimationEvent({
            roleId: 'elder',
            abilityId: 'elder_aura',
            eventKind: 'outcome_confirmed',
            actorId: victim.playerId,
            targetIds: [],
            outcome: 'elder_survived',
            visibility: 'private_actor',
            authorizedViewerIds: [victim.playerId],
            resultTextVi: 'Khiên bảo hộ Già Làng đã cứu bạn (đã tiêu hao mạng phụ)!',
          });
        } else {
          this.eliminatePlayer(victim.playerId, 'werewolf', eliminated);
          for (const [wolfId, votedTarget] of this.nightQueue.wolfVotes.entries()) {
            if (votedTarget === wolfVictimId) {
              this.getContribution(wolfId).wolfKills += 1;
            }
          }
        }
      }
    }

    // 3. White Wolf even-night kill
    if (this.nightQueue.whiteWolfTarget) {
      const wwTarget = this.players.get(this.nightQueue.whiteWolfTarget);
      if (wwTarget && wwTarget.isAlive) {
        this.eliminatePlayer(wwTarget.playerId, 'white_wolf', eliminated);
        const whiteWolf = Array.from(this.players.values()).find((p) => p.roleId === 'white_wolf');
        if (whiteWolf) this.getContribution(whiteWolf.playerId).whiteWolfKills += 1;
      }
    }

    // 4. Witch poison (bypasses Guard & Elder extra life)
    if (this.nightQueue.witchPoisonTarget) {
      const pTarget = this.players.get(this.nightQueue.witchPoisonTarget);
      if (pTarget && pTarget.isAlive) {
        const witch = Array.from(this.players.values()).find((p) => p.roleId === 'witch');
        if (witch && areOpponentsForScoring(witch, pTarget, this.players)) {
          this.getContribution(witch.playerId).witchEnemyPoisons += 1;
        }
        this.eliminatePlayer(pTarget.playerId, 'witch_poison', eliminated);
      }
    }

    // 5. Pied Piper charms
    let newlyCharmed = 0;
    for (const cid of this.nightQueue.piedPiperTargets) {
      const target = this.players.get(cid);
      if (target && target.isAlive && !target.isCharmed) {
        target.isCharmed = true;
        newlyCharmed += 1;
      }
    }
    if (newlyCharmed > 0) {
      const piper = Array.from(this.players.values()).find((p) => p.roleId === 'pied_piper');
      if (piper) this.getContribution(piper.playerId).piedPiperCharms += newlyCharmed;
    }

    if (eliminated.size === 0) {
      this.publicLog.push(`Đêm ${this.nightNumber} bình yên, không có ai bị loại.`);
    } else {
      const names = Array.from(eliminated)
        .map((id) => this.players.get(id)?.displayName ?? id)
        .join(', ');
      this.publicLog.push(`Đêm ${this.nightNumber} kết thúc. Người rời làng: ${names}.`);
      this.emitPublicSpiritEvents(eliminated);
      this.publishPublicDeaths(eliminated, 'night', Date.now());
    }

    this.announceElderPenalty();

    this.nextPhaseAfterDeaths = 'DAY_DISCUSSION';
    this.continueAfterDeaths();
    return { eliminatedIds: Array.from(eliminated) };
  }

  public submitDayVote(
    voterId: string,
    targetId: string,
    requestId?: string,
    nowMs = Date.now()
  ): ActionValidationResult {
    if (requestId && this.processedRequestIds.has(requestId)) {
      return { ok: false, duplicate: true, error: 'Phiếu bầu này đã được ghi nhận.' };
    }
    if (this.phase !== 'DAY_VOTE') {
      return { ok: false, error: 'Hiện không phải pha bỏ phiếu ban ngày.' };
    }
    if (this.isDayVoteExpired(nowMs)) {
      this.expireDayVote(nowMs);
      return { ok: false, error: 'Đã hết thời gian bỏ phiếu.' };
    }
    const voter = this.players.get(voterId);
    const target = this.players.get(targetId);
    if (!voter || !voter.isAlive) return { ok: false, error: 'Chỉ người chơi còn sống mới được bỏ phiếu.' };
    if (!target || !target.isAlive) return { ok: false, error: 'Mục tiêu bỏ phiếu không hợp lệ.' };
    if (!this.rules.voteAllowSelf && voterId === targetId) {
      return { ok: false, error: 'Luật phòng không cho phép tự bỏ phiếu cho bản thân.' };
    }
    if (this.voteKind === 'execution' && voter.loverPartnerId === targetId) {
      return { ok: false, error: 'Cặp Đôi không được bỏ phiếu cho nhau.' };
    }
    if (!this.rules.voteAllowChange && this.dayVotes.has(voterId)) {
      return { ok: false, error: 'Luật phòng không cho phép đổi phiếu sau khi đã chốt.' };
    }

    const previousTarget = this.dayVotes.get(voterId);
    if (requestId) this.processedRequestIds.add(requestId);
    this.dayVotes.set(voterId, targetId);
    if (previousTarget !== targetId) {
      this.voteRevision += 1;
    }

    // STRICT ANONYMITY: send vote confirmation event ONLY to the authenticated voter!
    // Never broadcast voterId paired with targetId to other clients.
    const event = this.emitAnimationEvent({
      roleId: voter.isVillageChief ? 'village_chief' : 'villager',
      abilityId: voter.isVillageChief ? 'chief_vote' : 'villager_vote',
      skillEffectId: 'vote_commit',
      eventKind: 'action_confirmed',
      actorId: voterId,
      targetIds: [targetId],
      outcome: 'success',
      visibility: 'private_actor',
      authorizedViewerIds: [voterId],
      voteWeight: voter.isVillageChief ? this.rules.villageChiefVoteWeight : 1,
    });
    return { ok: true, event };
  }

  public withdrawDayVote(
    voterId: string,
    requestId?: string,
    nowMs = Date.now()
  ): ActionValidationResult {
    if (requestId && this.processedRequestIds.has(requestId)) {
      return { ok: false, duplicate: true, error: 'Yêu cầu rút phiếu này đã được xử lý.' };
    }
    if (this.phase !== 'DAY_VOTE') {
      return { ok: false, error: 'Hiện không phải pha bỏ phiếu ban ngày.' };
    }
    if (this.isDayVoteExpired(nowMs)) {
      this.expireDayVote(nowMs);
      return { ok: false, error: 'Đã hết thời gian bỏ phiếu.' };
    }
    if (!this.rules.voteAllowWithdraw) {
      return { ok: false, error: 'Luật phòng không cho phép rút phiếu.' };
    }
    const voter = this.players.get(voterId);
    if (!voter || !voter.isAlive) {
      return { ok: false, error: 'Chỉ người chơi còn sống mới được rút phiếu.' };
    }
    if (!this.dayVotes.has(voterId)) {
      return { ok: false, error: 'Bạn chưa bỏ phiếu để rút.' };
    }
    if (requestId) this.processedRequestIds.add(requestId);
    this.dayVotes.delete(voterId);
    this.voteRevision += 1;
    return { ok: true };
  }

  /**
   * Produces the strictly anonymous public aggregate vote broadcast payload.
   * ZERO voter IDs, ZERO voter names, ZERO ballot mappings, ZERO per-voter timestamps.
   */
  public getPublicVoteBroadcast(nowMs = Date.now()): PublicAnonymousVoteBroadcast | null {
    if (this.phase !== 'DAY_VOTE' || !this.votePhaseId) return null;
    if (!this.voteClosed && this.voteDeadlineMs !== null && nowMs >= this.voteDeadlineMs) {
      this.expireDayVote(nowMs);
    }

    const alivePlayers = Array.from(this.players.values()).filter((p) => p.isAlive);
    const countsAuthorized =
      this.rules.voteDisclosureMode === 'anonymous_live' || this.voteClosed || this.voteRevealed;

    const totals = new Map<string, number>();
    let totalVoted = 0;
    for (const [voterId, targetId] of this.dayVotes.entries()) {
      const voter = this.players.get(voterId);
      const target = this.players.get(targetId);
      if (!voter || !voter.isAlive || !target || !target.isAlive) continue;
      totalVoted += 1;
      const weight = voter.isVillageChief ? this.rules.villageChiefVoteWeight : 1;
      totals.set(targetId, (totals.get(targetId) ?? 0) + weight);
    }

    let counts: AnonymousVoteCountRow[] = [];
    if (countsAuthorized) {
      let highest = 0;
      for (const p of alivePlayers) {
        const c = totals.get(p.playerId) ?? 0;
        if (c > highest) highest = c;
      }
      counts = alivePlayers
        .map((p) => {
          const count = totals.get(p.playerId) ?? 0;
          return {
            targetId: p.playerId,
            displayName: p.displayName,
            count,
            leading: highest > 0 && count === highest,
          };
        })
        .sort((a, b) => b.count - a.count || a.displayName.localeCompare(b.displayName, 'vi'));
    }

    return {
      phaseId: this.votePhaseId,
      kind: this.voteKind,
      revision: this.voteRevision,
      disclosureMode: this.rules.voteDisclosureMode,
      countsAuthorized,
      counts,
      totalVoted,
      eligibleVoters: alivePlayers.length,
      deadlineMs: this.voteDeadlineMs,
      durationSeconds: this.voteDurationSeconds,
      closed: this.voteClosed,
      warningThresholds: normalizeWarningThresholds(
        this.rules.voteWarningAmberMin,
        this.rules.voteWarningRedMin
      ),
    };
  }

  public resolveDayVote(nowMs = Date.now()): {
    executedId: string | null;
    eliminatedIds: string[];
    judgmentEvent: PublicJudgmentEvent | null;
  } {
    if (this.phase !== 'DAY_VOTE') {
      return { executedId: null, eliminatedIds: [], judgmentEvent: null };
    }

    const scores = new Map<string, number>();
    let chiefTargetId: string | null = null;

    for (const [voterId, targetId] of this.dayVotes.entries()) {
      const voter = this.players.get(voterId);
      const target = this.players.get(targetId);
      if (!voter || !voter.isAlive || !target || !target.isAlive) continue;
      const contrib = this.getContribution(voterId);
      contrib.validVotesCast += 1;
      if (this.voteKind === 'execution' && areOpponentsForScoring(voter, target, this.players)) {
        contrib.correctDayVotes += 1;
      }
      const weight = voter.isVillageChief ? this.rules.villageChiefVoteWeight : 1;
      if (voter.isVillageChief) chiefTargetId = targetId;
      scores.set(targetId, (scores.get(targetId) ?? 0) + weight);
    }

    let maxScore = 0;
    let leaders: string[] = [];
    for (const [tid, sc] of scores.entries()) {
      if (sc > maxScore) {
        maxScore = sc;
        leaders = [tid];
      } else if (sc === maxScore) {
        leaders.push(tid);
      }
    }

    if (this.voteKind === 'chief') {
      this.resolveChiefElection(leaders);
      return { executedId: null, eliminatedIds: [], judgmentEvent: null };
    }

    const roundNumber = Math.max(1, this.dayNumber);
    const matchInstanceId =
      this.roundSeq > 0 ? `${this.matchId}_r${this.roundSeq}` : this.matchId;
    const makeJudgmentEvent = (
      outcome: PublicJudgmentEvent['outcome'],
      eliminatedEntries: PublicJudgmentTargetEntry[],
      summaryTextVi: string
    ): PublicJudgmentEvent => {
      const seq = this.nextJudgmentSeq++;
      const durationMs = JUDGMENT_MANIFEST.durationMs;
      const totalWindowMs =
        eliminatedEntries.length > 0 ? durationMs * eliminatedEntries.length + 1800 : 4000;
      const ev = sanitizePublicJudgmentEvent({
        eventId: `${matchInstanceId}_judgment_${roundNumber}_${seq}`,
        sequenceNo: seq,
        matchId: matchInstanceId,
        roundNumber,
        sourcePhase: 'DAY_VOTE',
        nextPhase: this.phase,
        outcome,
        eliminated: eliminatedEntries,
        summaryTextVi,
        issuedAtMs: nowMs,
        expiresAtMs: nowMs + totalWindowMs,
        durationMs,
      });
      this.lastJudgmentEvent = ev;
      return ev;
    };

    let executedId: string | null = null;
    if (leaders.length === 1 && maxScore > 0) {
      executedId = leaders[0];
    } else if (
      leaders.length > 1 &&
      maxScore > 0 &&
      this.rules.villageChiefTieBreaker &&
      chiefTargetId &&
      leaders.includes(chiefTargetId)
    ) {
      executedId = chiefTargetId;
    }

    // Handle tie revote rule before eliminating anyone
    if (!executedId && leaders.length > 1 && this.rules.voteTiePolicy === 'revote' && !this.voteRevoteUsed) {
      this.voteRevoteUsed = true;
      this.dayVotes.clear();
      this.voteRevision += 1;
      this.voteClosed = false;
      this.voteRevealed = false;
      this.voteDeadlineMs = nowMs + this.rules.dayVoteDurationSeconds * 1000;
      this.publicLog.push('Hòa phiếu! Cả làng tiến hành bỏ phiếu lại.');
      const judgmentEvent = makeJudgmentEvent(
        'revote_required',
        [],
        'Hòa phiếu — tiến hành bỏ phiếu lại!'
      );
      return { executedId: null, eliminatedIds: [], judgmentEvent };
    }

    const eliminated = new Set<string>();
    if (executedId) {
      const victim = this.players.get(executedId);
      if (victim && victim.isAlive) {
        this.eliminatePlayer(executedId, 'village_vote', eliminated);
        this.publicLog.push(`Làng đã bỏ phiếu treo cổ ${victim.displayName}!`);
        this.emitPublicSpiritEvents(eliminated);
        this.publishPublicDeaths(eliminated, 'judgment', nowMs);

        // Tanner instant victory on village execution!
        if (victim.roleId === 'tanner') {
          this.getContribution(victim.playerId).tannerBaited = true;
          this.victory = {
            winner: 'tanner',
            reasonVi: `${victim.displayName} (Thằng Ngố) đã bị làng treo cổ và giành chiến thắng!`,
          };
          this.cachedScoreboard = null;
          this.emitAnimationEvent({
            roleId: 'tanner',
            abilityId: 'tanner_win',
            actorId: victim.playerId,
            targetIds: [],
            outcome: 'tanner_win',
            visibility: 'public',
            authorizedViewerIds: 'ALL',
            resultTextVi: 'THẰNG NGỐ CHIẾN THẮNG!',
          });
          this.phase = 'GAME_OVER';
        } else {
          this.announceElderPenalty();
        }
      }
    } else if (maxScore === 0) {
      this.publicLog.push('Không có phiếu bầu nào, hôm nay không ai bị loại.');
    } else {
      this.publicLog.push('Hòa phiếu, hôm nay không ai bị treo cổ.');
    }

    // Authoritative phase transition NEVER waits for the client cinematic!
    if (this.phase !== 'GAME_OVER') {
      this.nextPhaseAfterDeaths = 'NIGHT';
      this.continueAfterDeaths();
    }

    if (eliminated.size === 0) {
      const outcome = maxScore === 0 ? 'no_elimination_zero' : 'no_elimination_tie';
      const summary =
        maxScore === 0
          ? 'Không có phiếu bầu nào — hôm nay không ai bị loại.'
          : 'Hòa phiếu — hôm nay không ai bị loại.';
      const judgmentEvent = makeJudgmentEvent(outcome, [], summary);
      return { executedId: null, eliminatedIds: [], judgmentEvent };
    }

    // Build strictly public, ordered elimination entries (primary voted victim first, secondary heartbreak next)
    const canRevealRole = this.rules.revealRoleOnDeath || this.phase === 'GAME_OVER';
    const entries: PublicJudgmentTargetEntry[] = Array.from(eliminated).map((pid, order) => {
      const rec = this.players.get(pid)!;
      const isPrimaryVote = pid === executedId;
      return {
        playerId: rec.playerId,
        displayName: rec.displayName,
        gender: rec.gender,
        seatId: this.seatGhost.getSeatId(rec.playerId),
        finalVoteCount: isPrimaryVote ? maxScore : null,
        revealedRoleId: canRevealRole ? rec.roleId : null,
        outcomeTextVi: isPrimaryVote
          ? `${rec.displayName} đã bị loại khỏi làng`
          : `${rec.displayName} đã rời làng theo nửa kia`,
        order,
      };
    });

    const summaryNames = entries.map((e) => e.displayName).join(', ');
    const judgmentEvent = makeJudgmentEvent(
      'eliminated',
      entries,
      `${summaryNames} đã bị loại khỏi làng.`
    );
    return { executedId, eliminatedIds: Array.from(eliminated), judgmentEvent };
  }

  public submitHunterShot(
    hunterId: string,
    targetId: string,
    requestId?: string
  ): ActionValidationResult {
    if (requestId && this.processedRequestIds.has(requestId)) {
      return { ok: false, duplicate: true, error: 'Phát bắn đã được ghi nhận.' };
    }
    if (this.phase !== 'HUNTER_REVENGE' || this.pendingHunterId !== hunterId) {
      return { ok: false, error: 'Hiện không phải lượt bắn trả của Thợ Săn.' };
    }
    const target = this.players.get(targetId);
    if (!target || !target.isAlive) {
      return { ok: false, error: 'Mục tiêu của Thợ Săn phải còn sống.' };
    }
    if (requestId) this.processedRequestIds.add(requestId);
    this.pendingHunterId = null;
    const hunter = this.players.get(hunterId);
    if (hunter && areOpponentsForScoring(hunter, target, this.players)) {
      this.getContribution(hunterId).hunterEnemyHits += 1;
    }
    const eliminated = new Set<string>();
    this.eliminatePlayer(targetId, 'hunter_shot', eliminated);
    this.publicLog.push(`Thợ Săn đã bắn hạ ${target.displayName} trước khi ngã xuống!`);
    const event = this.emitAnimationEvent({
      roleId: 'hunter',
      abilityId: 'hunter_shoot',
      skillEffectId: 'hunter_release',
      eventKind: 'action_confirmed',
      actorId: hunterId,
      targetIds: [targetId],
      outcome: 'eliminated',
      visibility: 'public',
      authorizedViewerIds: 'ALL',
    });
    this.emitPublicSpiritEvents(eliminated);
    this.publishPublicDeaths(eliminated, 'hunter', Date.now());

    this.announceElderPenalty();
    this.continueAfterDeaths();
    return { ok: true, event };
  }

  /**
   * Turns a server-final, publicly announced elimination batch into seat memorials.
   * Called only where the public death announcement happens (dawn, judgment, hunter shot).
   */
  private publishPublicDeaths(eliminated: Set<string>, source: MemorialSource, atMs: number): void {
    if (eliminated.size === 0) return;
    this.deathSeq += 1;
    this.seatGhost.publishDeaths({
      deathId: `${this.seatGhost.getRoundId()}_death_${this.deathSeq}`,
      playerIds: Array.from(eliminated),
      source,
      atMs,
    });
  }

  /** Seat & Ghost projection for one viewer (ghost transforms only reach eliminated viewers). */
  public getSeatGhostView(viewerId: string, nowMs = Date.now()): SeatGhostView {
    return this.seatGhost.getView(viewerId, nowMs);
  }

  /** Validated ghost movement intent from an eliminated player. Living players are always refused. */
  public submitGhostMove(playerId: string, dx: number, dy: number, dtMs: number, nowMs = Date.now()): boolean {
    return this.seatGhost.moveGhost(playerId, dx, dy, dtMs, nowMs);
  }

  /** Living players may never move or change seats on their own during an active round. */
  public requestSeatChange(playerId: string, seatId: string): boolean {
    return this.phase === 'LOBBY' && this.seatGhost.requestSeatChange(playerId, seatId);
  }

  public canUseGhostChannel(playerId: string): boolean {
    return this.phase !== 'LOBBY' && this.seatGhost.canUseGhostChannel(playerId);
  }

  private eliminatePlayer(
    playerId: string,
    cause: EliminationCause,
    eliminatedSet: Set<string>
  ): void {
    const p = this.players.get(playerId);
    if (!p || !p.isAlive) return;
    p.isAlive = false;
    p.revealedPublicly = true;
    p.eliminationCause = cause;
    eliminatedSet.add(playerId);

    // Poison leaves the Hunter no time to shoot
    if (p.roleId === 'hunter' && cause !== 'witch_poison' && !this.villagerPowersDisabled) {
      this.pendingHunterId = p.playerId;
    }
    if (p.isVillageChief) {
      this.pendingChiefId = p.playerId;
    }
    // The village pays when its own side kills the Elder (vote, Witch poison, Hunter shot)
    if (
      p.roleId === 'elder' &&
      this.rules.elderVillageKillPenalty === 'lose_powers' &&
      (cause === 'village_vote' || cause === 'witch_poison' || cause === 'hunter_shot') &&
      !this.villagerPowersDisabled
    ) {
      this.villagerPowersDisabled = true;
      this.elderPenaltyUnannounced = true;
    }

    // Linked Lovers heartbreak elimination
    if (p.loverPartnerId) {
      const partner = this.players.get(p.loverPartnerId);
      if (partner && partner.isAlive) {
        this.publicLog.push(`${partner.displayName} đau buồn chết theo nửa kia ${p.displayName}!`);
        this.emitAnimationEvent({
          roleId: 'lovers',
          abilityId: 'lovers_heartbreak',
          actorId: p.playerId,
          targetIds: [partner.playerId],
          outcome: 'eliminated',
          visibility: 'public',
          authorizedViewerIds: 'ALL',
        });
        this.eliminatePlayer(partner.playerId, 'lover_heartbreak', eliminatedSet);
      }
    }
  }

  private evaluateAndApplyVictory(): void {
    const alive = Array.from(this.players.values()).filter((p) => p.isAlive);
    if (alive.length === 0) {
      this.victory = { winner: 'none', reasonVi: 'Không còn ai sống sót trong làng. Không phe nào chiến thắng.' };
      this.phase = 'GAME_OVER';
      return;
    }

    // 1. Mixed-faction Lovers victory (2 alive and they are partners)
    if (
      this.rules.loversMixedFactionSoloWin &&
      alive.length === 2 &&
      alive[0].loverPartnerId === alive[1].playerId
    ) {
      const f0 = getRoleDefinition(alive[0].roleId).faction;
      const f1 = getRoleDefinition(alive[1].roleId).faction;
      if (f0 !== f1) {
        this.victory = {
          winner: 'lovers',
          reasonVi: `Cặp Đôi ${alive[0].displayName} & ${alive[1].displayName} đã sống sót cùng nhau!`,
        };
        this.phase = 'GAME_OVER';
        return;
      }
    }

    // 2. Pied Piper victory (alive and every other alive player is charmed)
    const piper = alive.find((p) => p.roleId === 'pied_piper');
    if (piper && alive.every((p) => p.playerId === piper.playerId || p.isCharmed)) {
      this.victory = {
        winner: 'pied_piper',
        reasonVi: `${piper.displayName} (Kẻ Thổi Sáo) đã thôi miên toàn bộ người sống sót!`,
      };
      this.phase = 'GAME_OVER';
      return;
    }

    // 3. White Wolf solo victory (sole survivor)
    if (this.rules.whiteWolfSoloWin && alive.length === 1 && alive[0].roleId === 'white_wolf') {
      this.victory = {
        winner: 'white_wolf',
        reasonVi: `${alive[0].displayName} (Sói Trắng) trở thành kẻ sống sót duy nhất!`,
      };
      this.phase = 'GAME_OVER';
      return;
    }

    const aliveWolves = alive.filter((p) => p.roleId === 'werewolf' || p.roleId === 'white_wolf');
    const aliveNonWolves = alive.filter((p) => p.roleId !== 'werewolf' && p.roleId !== 'white_wolf');

    // 4. Villager victory (all wolves eliminated)
    if (aliveWolves.length === 0) {
      this.victory = {
        winner: 'villager',
        reasonVi: 'Toàn bộ Ma Sói đã bị tiêu diệt! Phe Dân Làng chiến thắng!',
      };
      this.phase = 'GAME_OVER';
      return;
    }

    // 5. Werewolf pack victory: everyone else is dead, or the pack reaches parity.
    // Parity is suspended while a solo White Wolf or a mixed-faction couple is alive,
    // otherwise the match would end before either of them could ever win.
    const packOnly = aliveNonWolves.length === 0 && alive.some((p) => p.roleId === 'werewolf');
    const soloWhiteWolfAlive =
      this.rules.whiteWolfSoloWin && alive.some((p) => p.roleId === 'white_wolf');
    const mixedCoupleAlive =
      this.rules.loversMixedFactionSoloWin &&
      alive.some((p) => {
        const partner = p.loverPartnerId ? this.players.get(p.loverPartnerId) : undefined;
        return (
          partner?.isAlive &&
          getRoleDefinition(partner.roleId).faction !== getRoleDefinition(p.roleId).faction
        );
      });
    const parity =
      aliveWolves.length >= aliveNonWolves.length && !soloWhiteWolfAlive && !mixedCoupleAlive;
    if (packOnly || parity) {
      this.victory = {
        winner: 'werewolf',
        reasonVi: 'Phe Ma Sói đã áp đảo số lượng và chiếm lấy ngôi làng!',
      };
      this.phase = 'GAME_OVER';
    }
  }

  /**
   * Computes (and caches) the end-of-match ranked scoreboard, MVP, and coin rewards.
   * Strictly returns `null` before `GAME_OVER` so no secret role or vote data ever leaks mid-match.
   */
  public getScoreboard(): MatchScoreboard | null {
    if (this.phase !== 'GAME_OVER' || !this.victory) return null;
    if (!this.cachedScoreboard) {
      this.cachedScoreboard = computeMatchScoreboard(this.players, this.contributions, this.victory);
    }
    return {
      ...this.cachedScoreboard,
      entries: this.cachedScoreboard.entries.map((entry) => ({
        ...entry,
        highlights: [...entry.highlights],
      })),
    };
  }

  /** Everything worth keeping of a finished match. Null before `GAME_OVER`: it names every role. */
  public getMatchRecord(): MatchRecord | null {
    const board = this.getScoreboard();
    if (!board || !this.victory) return null;
    return {
      winner: this.victory.winner,
      reasonVi: this.victory.reasonVi,
      nights: this.nightNumber,
      log: [...this.publicLog],
      players: board.entries.map(({ playerId, displayName, roleId, isAlive, won, isMvp, score, highlights }) => {
        const c = this.contributions.get(playerId) ?? createEmptyContribution();
        return {
          playerId, displayName, roleId, isAlive, won, isMvp, score, highlights,
          wasChief: c.wasVillageChief || Boolean(this.players.get(playerId)?.isVillageChief),
          wolfFinds: c.seerWolfFinds, witchSaves: c.witchHeals, guardBlocks: c.guardBlocks, correctVotes: c.correctDayVotes,
        };
      }),
    };
  }

  /**
   * Projects authoritative server state into a strictly sanitized view for `viewerId`.
   * Unauthorized clients NEVER receive other alive players' hidden roles or who voted for whom.
   */
  public getClientView(viewerId: string, nowMs = Date.now()): ClientMatchStateView {
    const viewer = this.players.get(viewerId);
    const viewerIsWolf = viewer?.roleId === 'werewolf' || viewer?.roleId === 'white_wolf';
    const viewerIsPiper = viewer?.roleId === 'pied_piper';
    const gameOver = this.phase === 'GAME_OVER';

    const players: ClientPlayerView[] = Array.from(this.players.values()).map((p) => {
      const isSelf = p.playerId === viewerId;
      const isWolfMate = viewerIsWolf && (p.roleId === 'werewolf' || p.roleId === 'white_wolf');
      const revealedByRules = this.rules.revealRoleOnDeath && p.revealedPublicly;
      const canSeeRole = isSelf || revealedByRules || gameOver || isWolfMate;

      return {
        playerId: p.playerId,
        displayName: p.displayName,
        gender: p.gender,
        isAlive: p.isAlive,
        isVillageChief: p.isVillageChief,
        seatId: this.seatGhost.getSeatId(p.playerId),
        visibleRoleId: canSeeRole ? p.roleId : null,
        isLoverWithViewer: Boolean(viewer?.loverPartnerId && viewer.loverPartnerId === p.playerId),
        isCharmedVisible: (isSelf || viewerIsPiper || gameOver) && p.isCharmed,
        // Never leak elimination cause during live match — only reveal on GAME_OVER
        eliminationCause: gameOver ? p.eliminationCause : null,
      };
    });

    const availableActions = this.computeAvailableActionsForViewer(viewer);
    const nightUsedActions = this.computeNightUsedActions(viewer);
    const nightSkippedActions =
      viewer && this.phase === 'NIGHT'
        ? Array.from(this.nightQueue.skippedActions.get(viewer.playerId) ?? [])
        : [];
    const canWitchSeeWolfVictim = Boolean(
      this.phase === 'NIGHT' && viewer?.roleId === 'witch' && viewer.isAlive && !viewer.witchHealUsed
    );
    const canGuardSeeShield = Boolean(
      this.phase === 'NIGHT' && viewer?.roleId === 'guard' && viewer.isAlive
    );
    const aliveOthersForPiper =
      viewerIsPiper && viewer
        ? Array.from(this.players.values()).filter((p) => p.isAlive && p.playerId !== viewer.playerId)
        : [];
    const charmedAliveCount = aliveOthersForPiper.filter((p) => p.isCharmed).length;
    const charmedTargetTotal = aliveOthersForPiper.length;

    const publicVote = this.getPublicVoteBroadcast(nowMs);
    let voteSnapshot: AnonymousVoteSnapshot | null = null;
    if (publicVote) {
      const ownVoteTargetId = viewer && viewer.isAlive ? (this.dayVotes.get(viewerId) ?? null) : null;
      const ownRow = publicVote.countsAuthorized
        ? publicVote.counts.find((r) => r.targetId === viewerId)
        : undefined;
      voteSnapshot = {
        ...publicVote,
        counts: publicVote.counts.map((r) => ({ ...r })),
        ownVoteTargetId,
        ownReceivedVotes: ownRow?.count ?? 0,
      };
    }

    return {
      matchId: this.matchId,
      matchInstanceId: this.roundSeq > 0 ? `${this.matchId}_r${this.roundSeq}` : this.matchId,
      roleAssignmentRevision: this.roleAssignmentRevision,
      phase: this.phase,
      nightNumber: this.nightNumber,
      dayNumber: this.dayNumber,
      nightStep: this.phase === 'NIGHT' ? this.currentNightStep : null,
      strictNightTurnOrder: this.rules.strictNightTurnOrder,
      activeNightSteps: this.phase === 'NIGHT' ? this.getActiveNightSteps() : [],
      isWerewolfAwakeNow: this.isWerewolfWakeWindowActive(),
      viewerId,
      selfRole: viewer?.roleId ?? null,
      selfIsAlive: viewer?.isAlive ?? false,
      selfIsVillageChief: viewer?.isVillageChief ?? false,
      selfLoverPartnerId: viewer?.loverPartnerId ?? null,
      selfIsCharmed: Boolean(viewer?.isCharmed),
      selfRoleConfirmed: viewer?.roleConfirmed ?? false,
      villagerPowersDisabled: this.villagerPowersDisabled,
      availableActions,
      nightUsedActions,
      nightSkippedActions,
      elderLivesRemaining: viewer?.roleId === 'elder' ? viewer.elderLivesRemaining : 0,
      whiteWolfEvenNightActive: Boolean(
        viewer?.roleId === 'white_wolf' &&
          this.phase === 'NIGHT' &&
          (!this.rules.whiteWolfEvenNightsOnly || this.nightNumber % 2 === 0)
      ),
      wolfPackTargetId:
        viewerIsWolf && viewer?.isAlive && this.phase === 'NIGHT'
          ? this.getCurrentWolfVictimId()
          : null,
      cupidLinkedPairIds:
        viewer?.roleId === 'cupid' && this.cupidLinkedPair ? [...this.cupidLinkedPair] : null,
      charmedAliveCount,
      charmedTargetTotal,
      witchHealAvailable: Boolean(viewer?.roleId === 'witch' && !viewer.witchHealUsed),
      witchPoisonAvailable: Boolean(viewer?.roleId === 'witch' && !viewer.witchPoisonUsed),
      witchWolfVictimId: canWitchSeeWolfVictim ? this.getHealableVictimId() : null,
      guardBlockedTargetId: viewer?.roleId === 'guard' ? viewer.guardLastProtectedId : null,
      guardActiveProtectedId: canGuardSeeShield ? this.nightQueue.guardTarget : null,
      pendingHunterId: this.pendingHunterId,
      pendingChiefId: this.phase === 'CHIEF_SUCCESSION' ? this.pendingChiefId : null,
      seerResults: viewer?.roleId === 'seer' ? [...(this.seerHistory.get(viewerId) ?? [])] : [],
      littleGirlPeekResults:
        viewer?.roleId === 'little_girl' ? [...(this.peekHistory.get(viewerId) ?? [])] : [],
      wolfAlertMessageVi: viewerIsWolf ? this.wolfAlertMessageVi : null,
      players,
      publicLog: [...this.publicLog],
      victory: this.victory,
      scoreboard: this.getScoreboard(),
      voteSnapshot,
      lastJudgmentEvent: this.lastJudgmentEvent
        ? sanitizePublicJudgmentEvent(this.lastJudgmentEvent)
        : null,
      animationEvents: this.getAuthorizedAnimationEvents(viewerId),
      seatGhost: this.seatGhost.getView(viewerId, nowMs),
    };
  }

  private computeNightUsedActions(viewer?: ServerPlayerRecord): RoleActionType[] {
    if (!viewer || this.phase !== 'NIGHT') return [];
    const used: RoleActionType[] = [];
    if (viewer.roleId === 'guard' && this.nightQueue.guardTarget !== null) used.push('guard_protect');
    if (viewer.roleId === 'seer' && this.nightQueue.seerTarget !== null) used.push('seer_inspect');
    if (viewer.roleId === 'witch' && this.nightQueue.witchHealUsedTonight) used.push('witch_heal');
    if (viewer.roleId === 'witch' && this.nightQueue.witchPoisonTarget !== null) used.push('witch_poison');
    if (viewer.roleId === 'cupid' && this.nightQueue.cupidPair !== null) used.push('cupid_link');
    if (
      (viewer.roleId === 'werewolf' || viewer.roleId === 'white_wolf') &&
      this.nightQueue.wolfVotes.has(viewer.playerId)
    ) {
      used.push('werewolf_kill');
    }
    if (viewer.roleId === 'white_wolf' && this.nightQueue.whiteWolfTarget !== null) {
      used.push('white_wolf_kill');
    }
    if (viewer.roleId === 'little_girl' && this.nightQueue.littleGirlPeeked) {
      used.push('little_girl_peek');
    }
    if (viewer.roleId === 'pied_piper' && this.nightQueue.piedPiperTargets.length > 0) {
      used.push('pied_piper_charm');
    }
    return used;
  }

  private computeAvailableActionsForViewer(viewer?: ServerPlayerRecord): RoleActionType[] {
    if (!viewer) return [];
    if (this.phase === 'HUNTER_REVENGE') {
      return this.pendingHunterId === viewer.playerId ? ['hunter_shoot'] : [];
    }
    if (this.phase === 'CHIEF_SUCCESSION') {
      return this.pendingChiefId === viewer.playerId ? ['chief_appoint'] : [];
    }
    if (!viewer.isAlive) return [];
    if (this.phase === 'DAY_VOTE') return ['vote'];
    if (this.phase !== 'NIGHT') return [];

    const def = getRoleDefinition(viewer.roleId);
    if (this.villagerPowersDisabled && def.faction === 'villager') return [];

    return def.availableActions.filter((a) => {
      if (a === 'vote' || a === 'hunter_shoot') return false;
      if (this.hasActorSkipped(viewer.playerId, a)) return false;
      if (!this.canActionExecuteInCurrentNightStep(a)) return false;
      if (a === 'cupid_link') return this.nightNumber === 1 && this.nightQueue.cupidPair === null;
      if (a === 'white_wolf_kill') {
        const hasOtherAliveWolf = Array.from(this.players.values()).some(
          (p) => p.isAlive && p.playerId !== viewer.playerId && p.roleId === 'werewolf'
        );
        return (
          hasOtherAliveWolf &&
          (!this.rules.whiteWolfEvenNightsOnly || this.nightNumber % 2 === 0) &&
          this.nightQueue.whiteWolfTarget === null
        );
      }
      if (a === 'guard_protect') return this.nightQueue.guardTarget === null;
      if (a === 'seer_inspect') return this.nightQueue.seerTarget === null;
      if (a === 'witch_heal') return !viewer.witchHealUsed && this.getHealableVictimId() !== null;
      if (a === 'witch_poison') return !viewer.witchPoisonUsed;
      if (a === 'little_girl_peek') {
        return !this.nightQueue.littleGirlPeeked && this.isWerewolfWakeWindowActive();
      }
      if (a === 'pied_piper_charm') {
        const hasUncharmed = Array.from(this.players.values()).some(
          (p) => p.isAlive && p.playerId !== viewer.playerId && !p.isCharmed
        );
        return this.nightQueue.piedPiperTargets.length === 0 && hasUncharmed;
      }
      return true;
    });
  }

  public getPhase(): MatchPhase {
    return this.phase;
  }

  public getPlayerFaction(playerId: string): FactionId | null {
    const p = this.players.get(playerId);
    return p ? getRoleDefinition(p.roleId).faction : null;
  }

  // =========================================================================
  // ROLE LAB AUTHORITATIVE TESTING CONTROLS
  // =========================================================================

  /**
   * Jumps cleanly into NIGHT with a chosen night number (1, 2, 3, 4...) for Role Lab verification.
   */
  public setNightNumberForLab(nightNumber: number, focusStep?: NightStepId | null): void {
    const n = Math.max(1, Math.floor(nightNumber));
    this.victory = null;
    this.cachedScoreboard = null;
    this.pendingHunterId = null;
    this.pendingChiefId = null;
    this.nightNumber = n;
    this.phase = 'NIGHT';
    this.dayVotes.clear();
    this.votePhaseId = null;
    this.voteDeadlineMs = null;
    this.voteClosed = false;
    this.voteRevealed = false;
    this.wolfAlertMessageVi = null;
    this.nightQueue = this.createEmptyNightQueue();
    const steps = this.getActiveNightSteps();
    if (focusStep !== undefined) {
      this.currentNightStep = focusStep;
    } else {
      this.currentNightStep = this.rules.strictNightTurnOrder ? (steps[0] ?? 'werewolves') : null;
    }
    this.publicLog.push(`[Role Lab] Chuyển sang Đêm ${n}.`);
  }

  /**
   * Sets a player's alive/dead status in Role Lab (optionally re-evaluating victory).
   */
  public setPlayerAliveForLab(
    playerId: string,
    isAlive: boolean,
    opts: { evaluateVictory?: boolean; triggerHeartbreak?: boolean } = {}
  ): ActionValidationResult {
    const p = this.players.get(playerId);
    if (!p) return { ok: false, error: 'Không tìm thấy người chơi.' };
    if (isAlive) {
      p.isAlive = true;
      p.revealedPublicly = false;
      p.eliminationCause = null;
      if (this.phase === 'GAME_OVER') {
        this.victory = null;
        this.cachedScoreboard = null;
        this.phase = this.nightNumber > 0 ? 'NIGHT' : 'DAY_DISCUSSION';
      }
      if (this.pendingHunterId === playerId) {
        this.pendingHunterId = null;
      }
      if (this.pendingChiefId === playerId) {
        this.pendingChiefId = null;
      }
    } else {
      const eliminated = new Set<string>();
      if (opts.triggerHeartbreak) {
        this.eliminatePlayer(playerId, 'werewolf', eliminated);
      } else {
        p.isAlive = false;
        p.revealedPublicly = true;
        p.eliminationCause = 'werewolf';
      }
    }
    if (opts.evaluateVictory) {
      this.evaluateAndApplyVictory();
    }
    return { ok: true };
  }

  public setLoversForLab(playerAId: string, playerBId: string): ActionValidationResult {
    const a = this.players.get(playerAId);
    const b = this.players.get(playerBId);
    if (!a || !b || a.playerId === b.playerId) {
      return { ok: false, error: 'Cần chọn 2 người chơi khác nhau để ghép Cặp Đôi.' };
    }
    this.clearLoversForLab();
    a.loverPartnerId = b.playerId;
    b.loverPartnerId = a.playerId;
    this.cupidLinkedPair = [a.playerId, b.playerId];
    this.roleAssignmentRevision += 1;
    return { ok: true };
  }

  public clearLoversForLab(): void {
    this.players.forEach((p) => {
      p.loverPartnerId = null;
    });
    this.cupidLinkedPair = null;
    this.roleAssignmentRevision += 1;
  }

  public setPlayerCharmedForLab(playerId: string, isCharmed: boolean): ActionValidationResult {
    const p = this.players.get(playerId);
    if (!p) return { ok: false, error: 'Không tìm thấy người chơi.' };
    p.isCharmed = isCharmed;
    return { ok: true };
  }

  public setElderLivesForLab(playerId: string, lives: number): ActionValidationResult {
    const p = this.players.get(playerId);
    if (!p) return { ok: false, error: 'Không tìm thấy người chơi.' };
    p.elderLivesRemaining = Math.max(0, Math.floor(lives));
    return { ok: true };
  }

  public setVillagerPowersDisabledForLab(disabled: boolean): void {
    this.villagerPowersDisabled = disabled;
  }

  public triggerHunterRevengeForLab(hunterId: string): ActionValidationResult {
    const hunter = this.players.get(hunterId);
    if (!hunter || hunter.roleId !== 'hunter') {
      return { ok: false, error: 'Người chơi được chọn không phải Thợ Săn.' };
    }
    hunter.isAlive = false;
    hunter.revealedPublicly = true;
    hunter.eliminationCause = 'werewolf';
    this.victory = null;
    this.cachedScoreboard = null;
    this.pendingHunterId = hunter.playerId;
    this.nextPhaseAfterDeaths = 'DAY_DISCUSSION';
    this.currentNightStep = null;
    this.phase = 'HUNTER_REVENGE';
    this.publicLog.push(`[Role Lab] Kích hoạt lượt bắn trả cho Thợ Săn ${hunter.displayName}.`);
    return { ok: true };
  }

  public evaluateVictoryNowForLab(): VictoryResult | null {
    this.victory = null;
    this.cachedScoreboard = null;
    this.evaluateAndApplyVictory();
    return this.victory;
  }
}
