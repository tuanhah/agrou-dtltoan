import { RoleId, getRoleDefinition } from './RoleDefinitions';
import type { ServerPlayerRecord, VictoryResult } from './WerewolfServerEngine';

/** Coins awarded to winning players (non-MVP). */
export const MATCH_WIN_COINS = 5;
/** Coins awarded to the match MVP. */
export const MATCH_MVP_COINS = 10;

export const SCORE_WEIGHTS = Object.freeze({
  win: 40,
  survived: 20,
  villageChief: 10,
  correctDayVote: 15,
  correctDayVoteCap: 45,
  voteParticipation: 4,
  voteParticipationCap: 12,
  guardBlock: 25,
  witchHeal: 22,
  witchPoisonEnemy: 22,
  seerFoundWolf: 18,
  seerCleared: 8,
  hunterHitEnemy: 22,
  wolfKill: 12,
  wolfKillCap: 36,
  whiteWolfKill: 20,
  cupidLink: 10,
  littleGirlSafePeek: 12,
  piedPiperCharm: 10,
  piedPiperCharmCap: 30,
  elderSurvive: 12,
  tannerBaited: 35,
});

export interface PlayerContributionRecord {
  validVotesCast: number;
  correctDayVotes: number;
  wasVillageChief: boolean;
  guardBlocks: number;
  witchHeals: number;
  witchEnemyPoisons: number;
  seerWolfFinds: number;
  seerClears: number;
  hunterEnemyHits: number;
  wolfKills: number;
  whiteWolfKills: number;
  cupidLinks: number;
  littleGirlSafePeeks: number;
  piedPiperCharms: number;
  elderSurvives: number;
  tannerBaited: boolean;
}

export interface MatchScoreEntry {
  playerId: string;
  displayName: string;
  roleId: RoleId;
  isAlive: boolean;
  won: boolean;
  isMvp: boolean;
  score: number;
  skillScore: number;
  correctDayVotes: number;
  rewardCoins: number;
  /** Top concise Vietnamese achievement badges explaining the score */
  highlights: string[];
}

export interface MatchScoreboard {
  winner: VictoryResult['winner'];
  mvpPlayerId: string | null;
  winRewardCoins: number;
  mvpRewardCoins: number;
  entries: MatchScoreEntry[];
}

export function createEmptyContribution(): PlayerContributionRecord {
  return {
    validVotesCast: 0,
    correctDayVotes: 0,
    wasVillageChief: false,
    guardBlocks: 0,
    witchHeals: 0,
    witchEnemyPoisons: 0,
    seerWolfFinds: 0,
    seerClears: 0,
    hunterEnemyHits: 0,
    wolfKills: 0,
    whiteWolfKills: 0,
    cupidLinks: 0,
    littleGirlSafePeeks: 0,
    piedPiperCharms: 0,
    elderSurvives: 0,
    tannerBaited: false,
  };
}

/**
 * Checks whether `voter` and `target` are opponents in day voting / targeting.
 * Mixed-faction lovers treat everyone outside the couple as opponents.
 */
export function areOpponentsForScoring(
  actor: ServerPlayerRecord,
  target: ServerPlayerRecord,
  players: ReadonlyMap<string, ServerPlayerRecord>
): boolean {
  if (actor.playerId === target.playerId) return false;
  const actorFaction = getRoleDefinition(actor.roleId).faction;
  const targetFaction = getRoleDefinition(target.roleId).faction;

  if (actor.loverPartnerId) {
    const partner = players.get(actor.loverPartnerId);
    if (partner && getRoleDefinition(partner.roleId).faction !== actorFaction) {
      return target.playerId !== partner.playerId;
    }
  }

  if (actor.roleId === 'white_wolf') {
    return true;
  }
  if (actor.roleId === 'pied_piper' || actor.roleId === 'tanner') {
    return true;
  }
  if (actorFaction === 'villager') {
    return targetFaction !== 'villager';
  }
  if (actorFaction === 'werewolf') {
    return targetFaction !== 'werewolf';
  }
  return actorFaction !== targetFaction;
}

/**
 * Authoritative win check per player, matching `didViewerWin` rules exactly:
 * Mixed-faction lovers only win together via `'lovers'`.
 */
export function didPlayerRecordWin(
  player: ServerPlayerRecord,
  players: ReadonlyMap<string, ServerPlayerRecord>,
  victory: VictoryResult
): boolean {
  const winner = victory.winner;
  if (!winner || winner === 'none') return false;
  const faction = getRoleDefinition(player.roleId).faction;
  const partner = player.loverPartnerId ? players.get(player.loverPartnerId) : undefined;
  const mixed = Boolean(
    partner && getRoleDefinition(partner.roleId).faction !== faction
  );
  if (winner === 'lovers') return mixed && player.isAlive;
  if (mixed) return false;
  if (winner === 'villager') return faction === 'villager';
  return player.roleId === winner;
}

/**
 * Computes the end-of-match ranked scoreboard, deterministic MVP, and coin rewards.
 * Must ONLY be exposed to clients once `phase === 'GAME_OVER'`.
 */
export function computeMatchScoreboard(
  players: ReadonlyMap<string, ServerPlayerRecord>,
  contributions: ReadonlyMap<string, PlayerContributionRecord>,
  victory: VictoryResult
): MatchScoreboard {
  const rawEntries: MatchScoreEntry[] = [];

  for (const player of players.values()) {
    const c = contributions.get(player.playerId) ?? createEmptyContribution();
    const won = didPlayerRecordWin(player, players, victory);
    const highlights: Array<{ text: string; weight: number }> = [];

    let skillScore = 0;

    if (c.tannerBaited) {
      skillScore += SCORE_WEIGHTS.tannerBaited;
      highlights.push({ text: 'Đánh lừa cả làng', weight: 100 });
    }
    if (c.guardBlocks > 0) {
      const pts = c.guardBlocks * SCORE_WEIGHTS.guardBlock;
      skillScore += pts;
      highlights.push({
        text: c.guardBlocks > 1 ? `Chặn đòn Sói ×${c.guardBlocks}` : 'Chặn đòn Sói',
        weight: 95,
      });
    }
    if (c.witchHeals > 0) {
      skillScore += c.witchHeals * SCORE_WEIGHTS.witchHeal;
      highlights.push({ text: 'Cứu nạn nhân', weight: 92 });
    }
    if (c.witchEnemyPoisons > 0) {
      skillScore += c.witchEnemyPoisons * SCORE_WEIGHTS.witchPoisonEnemy;
      highlights.push({ text: 'Độc hạ đối thủ', weight: 91 });
    }
    if (c.hunterEnemyHits > 0) {
      skillScore += c.hunterEnemyHits * SCORE_WEIGHTS.hunterHitEnemy;
      highlights.push({ text: 'Bắn trúng đối thủ', weight: 90 });
    }
    if (c.whiteWolfKills > 0) {
      skillScore += c.whiteWolfKills * SCORE_WEIGHTS.whiteWolfKill;
      highlights.push({ text: 'Sói Trắng săn Sói', weight: 88 });
    }
    if (c.seerWolfFinds > 0) {
      skillScore += c.seerWolfFinds * SCORE_WEIGHTS.seerFoundWolf;
      highlights.push({
        text: c.seerWolfFinds > 1 ? `Soi trúng Sói ×${c.seerWolfFinds}` : 'Soi trúng Sói',
        weight: 86,
      });
    }
    if (c.seerClears > 0) {
      skillScore += c.seerClears * SCORE_WEIGHTS.seerCleared;
      if (c.seerWolfFinds === 0) {
        highlights.push({ text: 'Soi dân làng', weight: 60 });
      }
    }
    if (c.wolfKills > 0) {
      skillScore += Math.min(SCORE_WEIGHTS.wolfKillCap, c.wolfKills * SCORE_WEIGHTS.wolfKill);
      highlights.push({
        text: c.wolfKills > 1 ? `Săn mồi ×${c.wolfKills}` : 'Săn mồi đêm',
        weight: 80,
      });
    }
    if (c.littleGirlSafePeeks > 0) {
      skillScore += c.littleGirlSafePeeks * SCORE_WEIGHTS.littleGirlSafePeek;
      highlights.push({ text: 'Nhìn trộm an toàn', weight: 78 });
    }
    if (c.piedPiperCharms > 0) {
      skillScore += Math.min(
        SCORE_WEIGHTS.piedPiperCharmCap,
        c.piedPiperCharms * SCORE_WEIGHTS.piedPiperCharm
      );
      highlights.push({ text: `Thôi miên ${c.piedPiperCharms} người`, weight: 76 });
    }
    if (c.elderSurvives > 0) {
      skillScore += c.elderSurvives * SCORE_WEIGHTS.elderSurvive;
      highlights.push({ text: 'Chống đòn Ma Sói', weight: 74 });
    }
    if (c.cupidLinks > 0) {
      skillScore += c.cupidLinks * SCORE_WEIGHTS.cupidLink;
      highlights.push({ text: 'Se duyên', weight: 70 });
    }

    const voteScore =
      Math.min(SCORE_WEIGHTS.correctDayVoteCap, c.correctDayVotes * SCORE_WEIGHTS.correctDayVote) +
      Math.min(SCORE_WEIGHTS.voteParticipationCap, c.validVotesCast * SCORE_WEIGHTS.voteParticipation);

    if (c.correctDayVotes > 0) {
      highlights.push({
        text: c.correctDayVotes > 1 ? `Bỏ phiếu chuẩn ×${c.correctDayVotes}` : 'Bỏ phiếu chuẩn',
        weight: 68,
      });
    }

    const chiefScore = c.wasVillageChief || player.isVillageChief ? SCORE_WEIGHTS.villageChief : 0;
    if (chiefScore > 0) {
      highlights.push({ text: 'Trưởng Làng', weight: 64 });
    }

    const winScore = won ? SCORE_WEIGHTS.win : 0;
    const survivalScore = player.isAlive ? SCORE_WEIGHTS.survived : 0;

    if (won) {
      highlights.push({ text: 'Chiến thắng', weight: 50 });
    }
    if (player.isAlive) {
      highlights.push({ text: 'Sống sót', weight: 45 });
    }

    const score = winScore + survivalScore + chiefScore + voteScore + skillScore;
    highlights.sort((a, b) => b.weight - a.weight);

    rawEntries.push({
      playerId: player.playerId,
      displayName: player.displayName,
      roleId: player.roleId,
      isAlive: player.isAlive,
      won,
      isMvp: false,
      score,
      skillScore,
      correctDayVotes: c.correctDayVotes,
      rewardCoins: 0,
      highlights: highlights.slice(0, 3).map((h) => h.text),
    });
  }

  // Deterministic ranking: highest score first, then winning side, alive, skillScore, votes, id
  rawEntries.sort(
    (a, b) =>
      b.score - a.score ||
      Number(b.won) - Number(a.won) ||
      Number(b.isAlive) - Number(a.isAlive) ||
      b.skillScore - a.skillScore ||
      b.correctDayVotes - a.correctDayVotes ||
      a.playerId.localeCompare(b.playerId)
  );

  // Pick MVP from the winning side (if a winner exists)
  let mvpPlayerId: string | null = null;
  if (victory.winner !== 'none' && rawEntries.length > 0) {
    const winningCandidates = rawEntries.filter((e) => e.won);
    const pool = winningCandidates.length > 0 ? winningCandidates : rawEntries;
    const mvp = pool[0];
    if (mvp) {
      mvp.isMvp = true;
      mvpPlayerId = mvp.playerId;
    }
  }

  // Assign authoritative coin rewards: MVP = 10 xu, Win = 5 xu, Loss/Draw = 0 xu
  for (const entry of rawEntries) {
    if (entry.isMvp) {
      entry.rewardCoins = MATCH_MVP_COINS;
    } else if (entry.won) {
      entry.rewardCoins = MATCH_WIN_COINS;
    } else {
      entry.rewardCoins = 0;
    }
  }

  // Ensure MVP always sits at rank #1 visually when selected
  rawEntries.sort(
    (a, b) =>
      Number(b.isMvp) - Number(a.isMvp) ||
      b.score - a.score ||
      Number(b.won) - Number(a.won) ||
      Number(b.isAlive) - Number(a.isAlive) ||
      b.skillScore - a.skillScore ||
      a.playerId.localeCompare(b.playerId)
  );

  return {
    winner: victory.winner,
    mvpPlayerId,
    winRewardCoins: MATCH_WIN_COINS,
    mvpRewardCoins: MATCH_MVP_COINS,
    entries: rawEntries,
  };
}
