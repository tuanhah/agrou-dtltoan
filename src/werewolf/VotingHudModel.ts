import { VOTING_HUD_MANIFEST } from './VotingHudManifest';

export type VoteDisclosureMode = 'anonymous_live' | 'secret_until_reveal';

/**
 * Strictly anonymous candidate row.
 * Contains ONLY target identity and aggregate received vote count — NEVER voter IDs,
 * voter names, avatars, initials, or voter-to-target history.
 */
export interface AnonymousVoteCountRow {
  targetId: string;
  displayName: string;
  count: number;
  leading: boolean;
}

/**
 * Publicly broadcastable aggregate voting payload.
 * Never includes individual voter identities or ballot mappings.
 */
export interface PublicAnonymousVoteBroadcast {
  phaseId: string;
  /** What the vote decides: who hangs, or who becomes Village Chief. */
  kind: 'execution' | 'chief';
  revision: number;
  disclosureMode: VoteDisclosureMode;
  countsAuthorized: boolean;
  counts: AnonymousVoteCountRow[];
  totalVoted: number;
  eligibleVoters: number;
  deadlineMs: number | null;
  durationSeconds: number;
  closed: boolean;
  warningThresholds: {
    amber: number;
    red: number;
  };
}

/**
 * Per-authenticated-client voting snapshot combining the sanitized public aggregate
 * with ONLY that authenticated player's own local vote ack & received tally.
 */
export interface AnonymousVoteSnapshot extends PublicAnonymousVoteBroadcast {
  ownVoteTargetId: string | null;
  ownReceivedVotes: number;
}

export type PersonalWarningLevel = 'none' | 'amber' | 'red';

export interface PersonalWarningState {
  level: PersonalWarningLevel;
  count: number;
  messageVi: string;
}

/**
 * Guarantees ordered, positive warning thresholds even with custom room settings.
 */
export function normalizeWarningThresholds(
  amberMin = VOTING_HUD_MANIFEST.hud.localWarning.amberMinVotes,
  redMin = VOTING_HUD_MANIFEST.hud.localWarning.redMinVotes
): { amber: number; red: number } {
  const amber = Math.max(1, Math.floor(amberMin));
  const red = Math.max(amber + 1, Math.floor(redMin));
  return { amber, red };
}

/**
 * Computes the local personal screen-edge warning strictly for the authenticated player's
 * own received vote count. Never triggers from viewing another high-vote player.
 */
export function computePersonalWarning(
  snapshot: AnonymousVoteSnapshot | null,
  options: {
    isAlive?: boolean;
    isSpectator?: boolean;
    isConnected?: boolean;
    nowMs?: number;
  } = {}
): PersonalWarningState {
  const { isAlive = true, isSpectator = false, isConnected = true, nowMs = Date.now() } = options;
  if (
    !snapshot ||
    snapshot.kind === 'chief' ||
    !snapshot.countsAuthorized ||
    snapshot.closed ||
    !isAlive ||
    isSpectator ||
    !isConnected
  ) {
    return { level: 'none', count: 0, messageVi: '' };
  }
  if (snapshot.deadlineMs !== null && nowMs >= snapshot.deadlineMs) {
    return { level: 'none', count: 0, messageVi: '' };
  }

  const count = Math.max(0, Math.floor(snapshot.ownReceivedVotes));
  const { amber, red } = normalizeWarningThresholds(
    snapshot.warningThresholds.amber,
    snapshot.warningThresholds.red
  );

  if (count >= red) {
    return {
      level: 'red',
      count,
      messageVi: `CẢNH BÁO · Bạn đang có ${count} phiếu`,
    };
  }
  if (count >= amber) {
    return {
      level: 'amber',
      count,
      messageVi: `Bạn đang có ${count} phiếu`,
    };
  }
  return { level: 'none', count, messageVi: '' };
}

/**
 * Formats remaining voting seconds as `MM:SS` matching Voting HUD V2.
 */
export function formatVoteCountdown(remainingSeconds: number): string {
  const clamped = Math.max(0, Math.ceil(remainingSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Computes world-space spotlight opacity from received aggregate vote count using manifest rules.
 * Zero votes -> 0 (no spotlight, no halo, no badge).
 */
export function computeSpotlightOpacity(voteCount: number): number {
  if (voteCount <= 0) return 0;
  const { spotlightOpacityBase, spotlightOpacityPerVote, spotlightOpacityCap } =
    VOTING_HUD_MANIFEST.effects;
  return Math.min(spotlightOpacityCap, spotlightOpacityBase + voteCount * spotlightOpacityPerVote);
}

/**
 * Stale-revision guard: accepts snapshots from a new voting phase or strictly newer revision
 * within the same phase; rejects out-of-order / stale replays.
 */
export function shouldAcceptVoteSnapshot(
  currentPhaseId: string | null,
  currentRevision: number,
  incoming: Pick<PublicAnonymousVoteBroadcast, 'phaseId' | 'revision'>
): boolean {
  if (currentPhaseId !== incoming.phaseId) return true;
  return incoming.revision > currentRevision;
}
