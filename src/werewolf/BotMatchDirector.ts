import { BotBrain, BotMove, parseTableTalk } from './BotBrain';
import { PhaseTimings, normalizeTimings } from '../../shared/phaseTimings.mjs';
import type { RoleDeck } from '../../shared/roleDeck.mjs';
import { LAST_WORDS_SECONDS } from '../../shared/roomRules.mjs';
import { StageId, stageFor } from './PhaseSchedule';
import type { RoleActionType, RoleId } from './RoleDefinitions';
import type { ClientMatchStateView, WerewolfServerEngine } from './WerewolfServerEngine';

export const BOT_NAMES: ReadonlyArray<[string, 'male' | 'female']> = [
  // Chosen so no name collides with a common Vietnamese word once accents are stripped
  ['Khoa', 'male'], ['Linh', 'female'], ['Phong', 'male'], ['Vy', 'female'], ['Huy', 'male'],
  ['Ngọc', 'female'], ['Quân', 'male'], ['Nhi', 'female'], ['Kiên', 'male'], ['Yến', 'female'],
  ['Phúc', 'male'],
];

export interface BotMatchHooks {
  /** State changed on the server: re-sync every HUD. */
  changed: () => void;
  resolveNight: () => void;
  startVote: () => void;
  resolveVote: () => void;
  say: (speaker: { playerId: string; displayName: string; gender: 'male' | 'female' }, text: string) => void;
  gameOver: () => void;
  /** Cinematics hold the clock. */
  isBusy?: () => boolean;
}

/** Bots that were waiting for the human still act in the last moments of a call. */
const LAST_CALL_MS = 2_000;

/** Runs one match of a human plus bots: turn order, pacing, timeouts. No DOM, no rendering. */
export class BotMatchDirector {
  public speed = 1;
  public paused = false;
  private active = false;
  private brain: BotBrain;
  /** Match time: runs `speed` times faster than real time and stands still while paused. */
  private clock = 0;
  private stage: StageId | null = null;
  /** Whoever is about to hang, while they say their last words. */
  private speakerId: string | null = null;
  private timings: PhaseTimings = normalizeTimings(undefined);
  private stageKey = '';
  private stageEndsAt = 0;
  private nextAt = 0;
  private queue: string[] = [];
  private lastTick = 0;

  constructor(
    private readonly engine: WerewolfServerEngine,
    private readonly humanId: string,
    private readonly hooks: BotMatchHooks,
    private readonly rng: () => number = Math.random
  ) {
    this.brain = new BotBrain(rng);
  }

  public start(human: { displayName: string; gender: 'male' | 'female' }, seats: number, role?: RoleId, timings?: PhaseTimings, lineUp?: RoleDeck | null): void {
    this.timings = normalizeTimings(timings);
    const deck = this.engine.createDeck(seats, lineUp ?? undefined);
    if (role) {
      let i = deck.indexOf(role);
      if (i < 0) {
        // Role not in this table size: it replaces a same-side card so the balance stays close
        i = deck.indexOf(role === 'white_wolf' || role === 'werewolf' ? 'werewolf' : 'villager');
        if (i < 0) i = deck.findIndex((id) => id !== 'werewolf' && id !== 'white_wolf');
        deck[i] = role;
      }
      [deck[0], deck[i]] = [deck[i], deck[0]];
    }
    this.engine.setStrictNightTurnOrder(true);
    this.engine.rules.callEveryDealtRole = true;
    this.engine.rules.dayVoteDurationSeconds = this.timings.vote;
    this.engine.startMatch([
      { playerId: this.humanId, roleId: deck[0], ...human },
      ...BOT_NAMES.slice(0, seats - 1).map(([displayName, gender], i) => ({
        playerId: `bot_${i + 1}`, displayName, gender, roleId: deck[i + 1],
      })),
    ]);
    this.brain = new BotBrain(this.rng);
    this.stageKey = '';
    this.stage = null;
    this.speakerId = null;
    this.paused = false;
    this.active = true;
  }

  public stop(): void {
    this.active = false;
  }

  public isActive(): boolean {
    return this.active;
  }

  /** Human chat, so bots can react to accusations. */
  public hearHuman(text: string): void {
    const view = this.humanView();
    if (!this.active || !view.selfIsAlive) return;
    this.brain.hear(parseTableTalk(text, this.humanId, view.dayNumber, view.players));
  }

  /** Ends the discussion early. */
  public voteNow(): void {
    if (this.active && this.engine.getPhase() === 'DAY_DISCUSSION') this.hooks.startVote();
  }

  public humanView(): ClientMatchStateView {
    return this.viewOf(this.humanId);
  }

  /** Actions the table is waiting on the human for. */
  public pendingHumanActions(view = this.humanView()): RoleActionType[] {
    if (view.phase === 'DAY_VOTE') {
      return view.selfIsAlive && !view.voteSnapshot?.ownVoteTargetId ? ['vote'] : [];
    }
    return view.availableActions.filter((a) => !view.nightUsedActions.includes(a));
  }

  /** The timed stage now running, for the banner. Null while voting (it has its own clock). */
  public currentStage(): { id: StageId; msLeft: number; seconds: number; speakerId: string | null } | null {
    if (!this.active || !this.stage) return null;
    return {
      id: this.stage,
      msLeft: Math.max(0, this.stageEndsAt - this.clock),
      seconds: this.stage === 'last_words' ? LAST_WORDS_SECONDS : this.timings[this.stage],
      speakerId: this.speakerId,
    };
  }

  /** Every view uses the director's clock, so vote deadlines agree with it. */
  private viewOf(playerId: string): ClientMatchStateView {
    return this.engine.getClientView(playerId, this.lastTick || Date.now());
  }

  private isBot(id: string | null): id is string {
    return Boolean(id?.startsWith('bot_'));
  }

  private after(minMs: number, maxMs: number): void {
    this.nextAt = this.clock + minMs + this.rng() * (maxMs - minMs);
  }

  private shuffled(ids: string[]): string[] {
    return ids
      .map((id) => ({ id, k: this.rng() }))
      .sort((a, b) => a.k - b.k)
      .map((x) => x.id);
  }

  public tick(now: number): void {
    const elapsed = this.lastTick ? now - this.lastTick : 0;
    this.lastTick = now;
    if (!this.active) return;
    // The engine times a vote in real time: keep it in step with this match's own clock
    const waiting = this.paused || Boolean(this.hooks.isBusy?.());
    this.engine.shiftVoteDeadline(waiting ? elapsed : elapsed * (1 - this.speed));
    const view = this.humanView();
    // Another tool (Role Lab, demo...) replaced the match
    if (!view.players.some((p) => this.isBot(p.playerId))) {
      this.active = false;
      return;
    }
    if (waiting) return;
    this.clock += elapsed * this.speed;
    if (view.phase === 'LOBBY' || view.phase === 'ROLE_REVEAL') return;
    if (this.engine.isChiefElectionDue()) {
      this.engine.beginChiefElection(this.timings.election, now);
      return this.hooks.changed();
    }
    if (view.phase === 'GAME_OVER') {
      this.active = false;
      this.stage = null;
      this.hooks.gameOver();
      return;
    }

    const key = [view.phase, view.nightNumber, view.dayNumber, view.nightStep, view.voteSnapshot?.phaseId].join(':');
    if (key !== this.stageKey) {
      this.stageKey = key;
      this.enterStage(view);
      return;
    }

    switch (view.phase) {
      case 'NIGHT':
        return this.tickNight(view);
      case 'DAY_DISCUSSION':
        return this.tickDiscussion(view);
      case 'DAY_VOTE':
        return this.tickVote(view, now);
      default:
        return this.tickLastAct(view);
    }
  }

  private enterStage(view: ClientMatchStateView): void {
    const bots = view.players.filter((p) => p.isAlive && this.isBot(p.playerId)).map((p) => p.playerId);
    this.queue = this.shuffled(bots);
    const stage = stageFor(view.phase, view.nightStep);
    this.stage = stage;
    this.stageEndsAt = this.clock + (stage ? this.timings[stage] * 1000 : 0);
    this.after(3000, 6000);

    if (view.phase === 'NIGHT') {
      this.queue = this.queue.filter((id) => this.viewOf(id).availableActions.length > 0);
    } else if (view.phase === 'DAY_DISCUSSION') {
      const urgent = this.queue.filter((id) => this.brain.isUrgentSpeaker(this.viewOf(id)));
      const rest = this.queue.filter((id) => !urgent.includes(id));
      this.queue = [...urgent, ...rest.slice(0, 5)];
      this.after(2500, 3500);
    } else if (view.phase === 'DAY_VOTE') {
      this.after(900, 1800);
    }
  }

  /** Every call lasts exactly its fixed time, whoever acts and however fast. */
  private tickNight(view: ClientMatchStateView): void {
    const msLeft = this.stageEndsAt - this.clock;
    const pending = this.pendingHumanActions(view);
    if (msLeft <= 0) {
      for (const action of pending) {
        if (!this.engine.skipNightAction(this.humanId, action).ok) {
          this.apply(this.humanId, this.brain.nightMoves(this.humanView()).filter((m) => m.action === action));
        }
      }
    }
    const lastCall = msLeft <= LAST_CALL_MS;
    // The human wolf picks first, so the pack can follow instead of splitting its votes
    const waitForHuman = pending.includes('werewolf_kill') && !lastCall;
    if (this.queue.length > 0 && (lastCall || (!waitForHuman && this.clock >= this.nextAt))) {
      for (const bot of this.queue.splice(0, lastCall ? this.queue.length : 1)) {
        this.apply(bot, this.brain.nightMoves(this.viewOf(bot)));
      }
      this.after(1200, 3000);
      if (msLeft > 0) return this.hooks.changed();
    }
    if (msLeft > 0) return;
    if (this.engine.advanceNightStep().readyToResolve) this.hooks.resolveNight();
    else this.hooks.changed();
  }

  private apply(playerId: string, moves: BotMove[]): void {
    for (const move of moves) {
      const done =
        move.type === 'act' && this.engine.submitNightAction(playerId, move.action, move.targets).ok;
      if (!done) this.engine.skipNightAction(playerId, move.action);
    }
  }

  private tickDiscussion(view: ClientMatchStateView): void {
    if (this.clock >= this.stageEndsAt) return this.hooks.startVote();
    if (this.clock < this.nextAt) return;
    const id = this.queue.shift();
    if (!id) {
      // A living human keeps the full discussion time; spectators move on
      if (!view.selfIsAlive) this.hooks.startVote();
      return;
    }
    const line = this.brain.talk(this.viewOf(id));
    const speaker = view.players.find((p) => p.playerId === id)!;
    if (line) {
      this.brain.hear(line.claims);
      this.hooks.say(speaker, line.text);
      // Someone just got accused by a Seer: let them answer next
      const accused = line.claims.find((c) => c.kind === 'seer_wolf' && this.isBot(c.targetId))?.targetId;
      if (accused) this.queue = [accused, ...this.queue.filter((q) => q !== accused)];
    }
    this.after(2600, 4600);
  }

  private tickVote(view: ClientMatchStateView, now: number): void {
    if (this.speakerId) {
      if (this.clock < this.stageEndsAt) return;
      this.speakerId = null;
      this.stage = null;
      return this.hooks.resolveVote();
    }
    if (this.engine.isDayVoteExpired(now)) return this.endVote(view, now);
    if (this.clock < this.nextAt) return;
    const id = this.queue.shift();
    if (id) {
      const own = this.viewOf(id);
      const target = view.voteSnapshot?.kind === 'chief' ? this.brain.chiefVote(own) : this.brain.vote(own);
      if (target) this.engine.submitDayVote(id, target, undefined, now);
      this.after(900, 2200);
      // Leave a moment to read the final board, and for the human to change their vote
      if (this.queue.length === 0) this.after(3000, 3500);
      this.hooks.changed();
      return;
    }
    if (this.pendingHumanActions(view).length === 0) this.endVote(view, now);
  }

  /** Counts the votes, after the last words of the condemned when the room wants them. */
  private endVote(view: ClientMatchStateView, now: number): void {
    const speaker = view.players.find((p) => p.playerId === (this.engine.rules.lastWords ? this.engine.condemnedNow() : null));
    if (!speaker) {
      if (this.engine.isDayVoteExpired(now)) this.engine.expireDayVote(now);
      return this.hooks.resolveVote();
    }
    this.engine.expireDayVote(now);
    this.speakerId = speaker.playerId;
    this.stage = 'last_words';
    this.stageEndsAt = this.clock + LAST_WORDS_SECONDS * 1000;
    if (this.isBot(speaker.playerId)) this.hooks.say(speaker, this.brain.lastWords());
    this.hooks.changed();
  }

  /** Hunter's last shot or the dead chief naming a successor. */
  private tickLastAct(view: ClientMatchStateView): void {
    const hunter = view.phase === 'HUNTER_REVENGE';
    const actorId = hunter ? view.pendingHunterId : view.pendingChiefId;
    if (!actorId) return;
    if (this.isBot(actorId)) {
      if (this.clock < this.nextAt) return;
      const own = this.viewOf(actorId);
      const target = hunter ? this.brain.hunterShot(own) : this.brain.chiefSuccessor(own);
      const done =
        target !== null &&
        (hunter
          ? this.engine.submitHunterShot(actorId, target).ok
          : this.engine.appointChiefSuccessor(actorId, target).ok);
      if (!done) this.skipLastAct(hunter, actorId);
    } else {
      if (this.clock < this.stageEndsAt) return;
      this.skipLastAct(hunter, actorId);
    }
    this.hooks.changed();
  }

  private skipLastAct(hunter: boolean, actorId: string): void {
    if (hunter) this.engine.skipHunterShot(actorId);
    else this.engine.skipChiefSuccession(actorId);
  }
}
