import type { AnonymousVoteCountRow } from './VotingHudModel';

interface Voter {
  playerId: string;
  displayName: string;
  isAlive: boolean;
  isVillageChief: boolean;
}

export interface VoteTally {
  /** Weighted votes per target. */
  totals: Map<string, number>;
  /** People who voted, each counted once. */
  totalVoted: number;
  /** Everybody with the most votes; empty without votes. */
  leaders: string[];
  top: number;
  chiefTargetId: string | null;
}

/** Counts the ballots of the living. The result names no voter. */
export function tallyVotes(ballots: ReadonlyMap<string, string>, players: ReadonlyMap<string, Voter>, chiefWeight: number): VoteTally {
  const totals = new Map<string, number>();
  let totalVoted = 0;
  let chiefTargetId: string | null = null;
  for (const [voterId, targetId] of ballots) {
    const voter = players.get(voterId);
    if (!voter?.isAlive || !players.get(targetId)?.isAlive) continue;
    totalVoted += 1;
    if (voter.isVillageChief) chiefTargetId = targetId;
    totals.set(targetId, (totals.get(targetId) ?? 0) + (voter.isVillageChief ? chiefWeight : 1));
  }
  const top = Math.max(0, ...totals.values());
  const leaders = [...totals].filter(([, count]) => count === top).map(([id]) => id);
  return { totals, totalVoted, leaders, top, chiefTargetId };
}

/** Who hangs: the one with the most votes; on a tie the chief's choice, when it is among them. */
export function condemnedBy({ leaders, chiefTargetId }: VoteTally, chiefBreaksTies: boolean): string | null {
  if (leaders.length === 1) return leaders[0];
  return chiefBreaksTies && chiefTargetId && leaders.includes(chiefTargetId) ? chiefTargetId : null;
}

/** The public board: one row per living player, most votes first. */
export function countRows({ totals, top }: VoteTally, alive: Voter[]): AnonymousVoteCountRow[] {
  return alive
    .map((p) => {
      const count = totals.get(p.playerId) ?? 0;
      return { targetId: p.playerId, displayName: p.displayName, count, leading: top > 0 && count === top };
    })
    .sort((a, b) => b.count - a.count || a.displayName.localeCompare(b.displayName, 'vi'));
}
