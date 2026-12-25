import { ROLE_DEFINITIONS, RoleActionType } from './RoleDefinitions';
import type { ClientMatchStateView, ClientPlayerView } from './WerewolfServerEngine';

/**
 * Decisions for practice bots.
 *
 * A bot only ever reads its own `ClientMatchStateView` (what a real player in that seat would see)
 * plus what was said publicly at the table. It never touches private server state.
 */

export type TalkKind = 'seer_wolf' | 'seer_clear' | 'suspect' | 'trust';

export interface TalkClaim {
  speakerId: string;
  targetId: string;
  kind: TalkKind;
  day: number;
}

export type BotMove =
  | { type: 'act'; action: RoleActionType; targets: string[] }
  | { type: 'skip'; action: RoleActionType };

export interface BotLine {
  text: string;
  claims: TalkClaim[];
}

const CERTAIN = 100;
const NEVER = -1000;

const plain = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/gi, 'd').toLowerCase();

/** Reads simple Vietnamese table talk, with or without accents ("toi soi Khoa la soi"). */
export function parseTableTalk(
  text: string,
  speakerId: string,
  day: number,
  players: Array<Pick<ClientPlayerView, 'playerId' | 'displayName' | 'isAlive'>>
): TalkClaim[] {
  const said = plain(text);
  const mentioned = players.filter((p) => {
    if (!p.isAlive || p.playerId === speakerId) return false;
    const name = plain(p.displayName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^a-z0-9])${name}($|[^a-z0-9])`).test(said);
  });
  if (mentioned.length === 0) return [];

  const clears =
    /(khong|ko|k) phai (la )?(ma )?soi|vo toi|trong sach|la dan/.test(said) ||
    (/(^| )tin /.test(said) && !/soi|nghi|treo|vote|bau/.test(said));
  const asSeer = /tien tri|(toi|minh|t|m|da|dem qua) soi /.test(said);
  const accuses = /soi|nghi|vote|bau|treo|giet/.test(said);
  const kind: TalkKind | null = clears
    ? asSeer
      ? 'seer_clear'
      : 'trust'
    : asSeer && /la (ma )?soi/.test(said)
      ? 'seer_wolf'
      : accuses
        ? 'suspect'
        : null;
  return kind ? mentioned.map((p) => ({ speakerId, targetId: p.playerId, kind, day })) : [];
}

export class BotBrain {
  private claims: TalkClaim[] = [];
  private hunches = new Map<string, number>();

  constructor(private readonly rng: () => number = Math.random) {}

  public hear(claims: TalkClaim[]): void {
    this.claims.push(...claims);
  }

  private pick<T>(items: readonly T[]): T | undefined {
    return items[Math.floor(this.rng() * items.length)];
  }

  private others(view: ClientMatchStateView): ClientPlayerView[] {
    return view.players.filter((p) => p.isAlive && p.playerId !== view.viewerId);
  }

  private isWolf(view: ClientMatchStateView): boolean {
    return view.selfRole === 'werewolf' || view.selfRole === 'white_wolf';
  }

  /** Living players who publicly claimed Seer results, most recent first. */
  private seerClaimants(view: ClientMatchStateView): string[] {
    const alive = new Set(this.others(view).map((p) => p.playerId));
    return this.claims
      .filter((c) => (c.kind === 'seer_wolf' || c.kind === 'seer_clear') && alive.has(c.speakerId))
      .map((c) => c.speakerId)
      .reverse();
  }

  /** Higher means "more likely to be my enemy", from this bot's own point of view. */
  public suspicion(view: ClientMatchStateView, targetId: string): number {
    const target = view.players.find((p) => p.playerId === targetId);
    if (!target) return NEVER;
    if (targetId === view.selfLoverPartnerId) return NEVER;
    if (this.isWolf(view) && target.visibleRoleId) return NEVER;

    const seen = view.seerResults.find((r) => r.targetId === targetId);
    if (seen) return seen.isWerewolfFaction ? CERTAIN : -50;

    const key = `${view.viewerId}>${targetId}@${view.dayNumber}`;
    if (!this.hunches.has(key)) this.hunches.set(key, this.rng() * 20);
    let score = this.hunches.get(key)!;

    for (const peek of view.littleGirlPeekResults) {
      if (peek.suspectIds.includes(targetId)) score += 35;
    }
    for (const c of this.claims) {
      if (c.speakerId === view.viewerId) continue;
      if (c.targetId === targetId) {
        if (c.kind === 'seer_wolf') score += 45;
        else if (c.kind === 'seer_clear') score -= 30;
        else if (c.day === view.dayNumber) score += c.kind === 'suspect' ? 6 : -8;
      }
      // Whoever "saw" me as a wolf is lying (or, for wolves, dangerous)
      if (c.targetId === view.viewerId && c.speakerId === targetId && c.kind === 'seer_wolf') score += 50;
    }
    const votes = view.voteSnapshot?.counts.find((r) => r.targetId === targetId)?.count ?? 0;
    return score + Math.min(votes, 4) * 3;
  }

  private mostSuspicious(view: ClientMatchStateView): string | undefined {
    const ranked = this.others(view)
      .map((p) => ({ id: p.playerId, score: this.suspicion(view, p.playerId) }))
      .sort((a, b) => b.score - a.score);
    // Only a lover or wolf mates left: still name somebody rather than freeze
    return ranked[0]?.id;
  }

  /** All moves this bot wants to make in the current night step. */
  public nightMoves(view: ClientMatchStateView): BotMove[] {
    return view.availableActions
      .filter((a) => !view.nightUsedActions.includes(a))
      .map((action) => {
        const targets = this.nightTargets(view, action);
        return targets ? { type: 'act', action, targets } : { type: 'skip', action };
      });
  }

  private nightTargets(view: ClientMatchStateView, action: RoleActionType): string[] | null {
    const others = this.others(view);
    const ids = others.map((p) => p.playerId);
    const one = (id: string | undefined) => (id ? [id] : null);

    switch (action) {
      case 'cupid_link': {
        const pool = view.players.filter((p) => p.isAlive).map((p) => p.playerId);
        const a = this.pick(pool)!;
        return [a, this.pick(pool.filter((id) => id !== a))!];
      }
      case 'seer_inspect': {
        const known = new Set(view.seerResults.map((r) => r.targetId));
        const fresh = ids.filter((id) => !known.has(id));
        return one(this.pick(fresh));
      }
      case 'guard_protect': {
        const allowed = [view.viewerId, ...ids].filter((id) => id !== view.guardBlockedTargetId);
        const seer = this.seerClaimants(view).find((id) => allowed.includes(id));
        return one(seer && this.rng() < 0.8 ? seer : this.pick(allowed));
      }
      case 'werewolf_kill': {
        const prey = others.filter((p) => !p.visibleRoleId && p.playerId !== view.selfLoverPartnerId);
        const preyIds = prey.map((p) => p.playerId);
        // Agree with the pack first: a tie means nobody is bitten
        if (view.wolfPackTargetId && preyIds.includes(view.wolfPackTargetId)) return [view.wolfPackTargetId];
        const seer = this.seerClaimants(view).find((id) => preyIds.includes(id));
        return one(seer && this.rng() < 0.75 ? seer : this.pick(preyIds));
      }
      case 'white_wolf_kill': {
        const pack = others.filter((p) => p.visibleRoleId === 'werewolf' && p.playerId !== view.selfLoverPartnerId);
        const eager = others.length <= 6 || this.rng() < 0.35;
        return eager ? one(this.pick(pack)?.playerId) : null;
      }
      case 'witch_heal': {
        const victim = view.witchWolfVictimId;
        const matters = victim === view.viewerId || victim === view.selfLoverPartnerId;
        return victim && (matters || this.rng() < 0.6) ? [victim] : null;
      }
      case 'witch_poison': {
        const top = this.mostSuspicious(view);
        if (!top) return null;
        const score = this.suspicion(view, top);
        const chance = score >= 45 ? 0.6 : view.nightNumber >= 3 && score > 15 ? 0.25 : 0;
        return this.rng() < chance ? [top] : null;
      }
      case 'little_girl_peek':
        return this.rng() < 0.4 ? [] : null;
      case 'pied_piper_charm': {
        const fresh = others.filter((p) => !p.isCharmedVisible).map((p) => p.playerId);
        const first = this.pick(fresh);
        const second = this.pick(fresh.filter((id) => id !== first));
        return first ? (second ? [first, second] : [first]) : null;
      }
      default:
        return null;
    }
  }

  /** Says nothing about the role: that would be a clue. */
  public lastWords(): string {
    return this.pick(['Mọi người treo nhầm rồi, nhớ lời mình nhé.', 'Tạm biệt cả làng, ở lại nhớ cảnh giác.', 'Mình đi đây, đừng tin ai quá nhé.'])!;
  }

  public vote(view: ClientMatchStateView): string | null {
    return this.mostSuspicious(view) ?? null;
  }

  public hunterShot(view: ClientMatchStateView): string | null {
    return this.mostSuspicious(view) ?? null;
  }

  /** Somebody who looks trustworthy; bots do not all agree on who that is. */
  public chiefVote(view: ClientMatchStateView): string | null {
    const ranked = this.others(view)
      .map((p) => ({ id: p.playerId, score: this.suspicion(view, p.playerId) + this.rng() * 30 }))
      .sort((a, b) => a.score - b.score);
    return ranked[0]?.id ?? null;
  }

  /** The least suspicious player inherits the title. */
  public chiefSuccessor(view: ClientMatchStateView): string | null {
    const ranked = this.others(view).sort(
      (a, b) => this.suspicion(view, a.playerId) - this.suspicion(view, b.playerId)
    );
    return ranked[0]?.playerId ?? null;
  }

  /** True when the bot has something it must say today (seer hit, or defending itself). */
  public isUrgentSpeaker(view: ClientMatchStateView): boolean {
    return this.unreportedWolf(view) !== null || this.accuserOf(view) !== null;
  }

  private unreportedWolf(view: ClientMatchStateView): ClientPlayerView | null {
    return (
      this.others(view).find(
        (p) =>
          p.playerId !== view.selfLoverPartnerId &&
          view.seerResults.some((r) => r.targetId === p.playerId && r.isWerewolfFaction) &&
          !this.claims.some(
            (c) => c.speakerId === view.viewerId && c.targetId === p.playerId && c.day === view.dayNumber
          )
      ) ?? null
    );
  }

  private accuserOf(view: ClientMatchStateView): ClientPlayerView | null {
    const claim = this.claims.find(
      (c) => c.targetId === view.viewerId && c.kind === 'seer_wolf' && c.day === view.dayNumber
    );
    return this.others(view).find((p) => p.playerId === claim?.speakerId) ?? null;
  }

  /** What the bot says when it gets the floor. The caller publishes the line and its claims. */
  public talk(view: ClientMatchStateView): BotLine | null {
    const day = view.dayNumber;
    const claim = (targetId: string, kind: TalkKind): TalkClaim => ({
      speakerId: view.viewerId, targetId, kind, day,
    });
    const say = (lines: string[], claims: TalkClaim[] = []): BotLine => ({ text: this.pick(lines)!, claims });

    const wolf = this.unreportedWolf(view);
    if (wolf) {
      const n = wolf.displayName;
      return say(
        [`Mình là Tiên Tri. Mình đã soi ${n}: là Sói!`, `Tin mình đi, mình soi ra ${n} là Sói. Treo ${n}!`],
        [claim(wolf.playerId, 'seer_wolf')]
      );
    }

    const accuser = this.accuserOf(view);
    if (accuser) {
      const n = accuser.displayName;
      return say(
        [`Mình không phải Sói! ${n} mới đáng nghi.`, `${n} nói dối đấy, đừng tin.`],
        [claim(accuser.playerId, 'suspect')]
      );
    }

    if (view.selfRole === 'tanner') {
      return say(['Mình thấy mình hơi giống Sói nhỉ 😏', 'Ai muốn treo mình thì cứ treo.', 'Đêm qua mình có dậy đấy, thì sao?']);
    }

    const peek = view.littleGirlPeekResults.at(-1);
    if (peek && this.rng() < 0.6) {
      const suspects = this.others(view).filter(
        (p) => peek.suspectIds.includes(p.playerId) && p.playerId !== view.selfLoverPartnerId
      );
      if (suspects.length > 0) {
        return say(
          [`Mình nghi ${suspects.map((p) => p.displayName).join(' hoặc ')}.`],
          suspects.map((p) => claim(p.playerId, 'suspect'))
        );
      }
    }

    const id = this.mostSuspicious(view);
    const target = view.players.find((p) => p.playerId === id);
    if (!target || this.suspicion(view, target.playerId) <= NEVER || this.rng() < 0.25) {
      return say(['Mình chưa rõ ai là Sói, nghe thêm đã.', 'Mọi người nói xem đêm qua có gì lạ?', 'Đừng vội treo nhầm người nhé.']);
    }
    const n = target.displayName;
    const backing = this.claims.some((c) => c.kind === 'seer_wolf' && c.targetId === target.playerId);
    return say(
      backing
        ? [`Mình tin Tiên Tri, treo ${n} đi.`, `${n} bị soi ra rồi, còn gì nữa.`]
        : [`Mình thấy ${n} đáng nghi.`, `${n} im lặng quá, mình nghi ${n}.`, `Mình sẽ bầu ${n}.`],
      [claim(target.playerId, 'suspect')]
    );
  }
}

/** Did this viewer win? Mixed-faction lovers only win as a couple. */
export function didViewerWin(view: ClientMatchStateView): boolean {
  const winner = view.victory?.winner;
  if (!winner || winner === 'none' || !view.selfRole) return false;
  const faction = ROLE_DEFINITIONS[view.selfRole].faction;
  const partner = view.players.find((p) => p.playerId === view.selfLoverPartnerId);
  const mixed = Boolean(
    partner?.visibleRoleId && ROLE_DEFINITIONS[partner.visibleRoleId].faction !== faction
  );
  if (winner === 'lovers') return mixed && view.selfIsAlive;
  if (mixed) return false;
  if (winner === 'villager') return faction === 'villager';
  return view.selfRole === winner;
}
