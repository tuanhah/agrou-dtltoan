import type { CharacterId, SpriteAppearanceId } from '@/multiplayer/PlayerState';
import type { RoleId } from './RoleDefinitions';

export type JudgmentGender = 'male' | 'female';

/**
 * DTL Judgment Instant V3 phases — NO escort, NO stair walk!
 * Cuts straight to the wooden judgment stage with both uniformed NPC guards
 * and the hovering eliminated player already positioned on frame 0.
 */
export type JudgmentPhaseId =
  | 'instant_cut'
  | 'ceremonial_lift'
  | 'spirit_transform'
  | 'memorial'
  | 'result';

export type JudgmentOutcomeKind =
  | 'eliminated'
  | 'no_elimination_tie'
  | 'no_elimination_zero'
  | 'revote_required';

export type JudgmentSfxId =
  | 'judgment_bell'
  | 'judgment_hush'
  | 'judgment_spirit_depart';

export interface JudgmentTimelineEntry {
  id: JudgmentPhaseId;
  startMs: number;
  endMs: number;
  labelVi: string;
  sound?: string;
}

export interface JudgmentManifestSchema {
  version: '3.0.0';
  game: 'DTL';
  scene: 'dtl_judgment_instant_v3';
  durationMs: 9000;
  phaseSource: string;
  stage: string;
  guards: {
    idle: string;
    gesture: string;
    width: number;
    height: number;
    npcIds: readonly [string, string];
  };
  character: Record<JudgmentGender, { worried: string; ghost: string }>;
  timeline: readonly JudgmentTimelineEntry[];
  visibility: {
    public: string;
    neverReveal: string;
  };
  reducedMotion: string;
  notes: string;
}

export const JUDGMENT_PUBLIC_BASE = '/assets/judgment-v3';

export const JUDGMENT_STAGE_DIMENSIONS = {
  width: 844,
  height: 721,
} as const;

export const JUDGMENT_GUARD_DIMENSIONS = {
  width: 700,
  height: 860,
} as const;

export const JUDGMENT_GUARD_NPC_IDS = [
  'cinematic_guard_left',
  'cinematic_guard_right',
] as const;

/**
 * Authoritative DTL Judgment Instant V3 timeline & manifest
 * (exact parity with `vendor/dtl-judgment-instant-v3/dtl_judgment_instant_v3/timeline.js`).
 */
export const JUDGMENT_V3_MANIFEST: JudgmentManifestSchema = Object.freeze({
  version: '3.0.0',
  game: 'DTL',
  scene: 'dtl_judgment_instant_v3',
  durationMs: 9000,
  phaseSource: 'server_confirmed_day_vote_elimination',
  stage: `${JUDGMENT_PUBLIC_BASE}/props/stage.png`,
  guards: {
    idle: `${JUDGMENT_PUBLIC_BASE}/guards/guard_idle.png`,
    gesture: `${JUDGMENT_PUBLIC_BASE}/guards/guard_gesture.png`,
    width: JUDGMENT_GUARD_DIMENSIONS.width,
    height: JUDGMENT_GUARD_DIMENSIONS.height,
    npcIds: JUDGMENT_GUARD_NPC_IDS,
  },
  character: {
    male: {
      worried: `${JUDGMENT_PUBLIC_BASE}/characters/male_worried.png`,
      ghost: `${JUDGMENT_PUBLIC_BASE}/characters/male_ghost.png`,
    },
    female: {
      worried: `${JUDGMENT_PUBLIC_BASE}/characters/female_worried.png`,
      ghost: `${JUDGMENT_PUBLIC_BASE}/characters/female_ghost.png`,
    },
  },
  timeline: [
    {
      id: 'instant_cut',
      startMs: 0,
      endMs: 1100,
      labelVi: 'PHÁN QUYẾT CỦA DÂN LÀNG',
      sound: 'judgment_bell.wav',
    },
    {
      id: 'ceremonial_lift',
      startMs: 1100,
      endMs: 3000,
      labelVi: 'PHÁN QUYẾT',
      sound: 'judgment_hush.wav',
    },
    {
      id: 'spirit_transform',
      startMs: 3000,
      endMs: 4800,
      labelVi: 'LINH HỒN XUẤT HIỆN',
      sound: 'spirit_depart.wav',
    },
    {
      id: 'memorial',
      startMs: 4800,
      endMs: 7100,
      labelVi: 'BIA MỘ XUẤT HIỆN',
    },
    {
      id: 'result',
      startMs: 7100,
      endMs: 9000,
      labelVi: 'KẾT QUẢ PHÁN QUYẾT',
    },
  ] as const,
  visibility: {
    public: 'Instant cutaway on wooden stage, uniformed guards, symbolic lift, seat-to-grave memorial',
    neverReveal: 'Individual voter identities, ballots, unauthorized hidden roles, persistent ghosts for living players',
  },
  reducedMotion: 'Disables lift motion, decorative prop motion, guard bobbing, ghost drift, and zoom',
  notes: 'Replaces V1/V2 escort completely. Zero walking/stairs, non-graphic chibi transformation.',
});

/** Canonical alias so all existing consumers use V3 exclusively. */
export const JUDGMENT_MANIFEST = JUDGMENT_V3_MANIFEST;

export const JUDGMENT_TEXTURE_KEYS = {
  stage: 'judgment_v3_stage',
  guardIdle: 'judgment_v3_guard_idle',
  guardGesture: 'judgment_v3_guard_gesture',
  grave: 'judgment_v3_memorial_grave',
  stool: 'judgment_v3_stool',
  maleWorried: 'judgment_v3_male_worried',
  femaleWorried: 'judgment_v3_female_worried',
  maleGhost: 'judgment_v3_male_ghost',
  femaleGhost: 'judgment_v3_female_ghost',
} as const;

export interface JudgmentAssetSpec {
  textureKey: string;
  publicPath: string;
  vendorRelPath: string;
}

export function getAllJudgmentAssetSpecs(): JudgmentAssetSpec[] {
  return [
    {
      textureKey: JUDGMENT_TEXTURE_KEYS.stage,
      publicPath: `${JUDGMENT_PUBLIC_BASE}/props/stage.png`,
      vendorRelPath: 'assets/props/stage.png',
    },
    {
      textureKey: JUDGMENT_TEXTURE_KEYS.guardIdle,
      publicPath: `${JUDGMENT_PUBLIC_BASE}/guards/guard_idle.png`,
      vendorRelPath: 'assets/guards/guard_idle.png',
    },
    {
      textureKey: JUDGMENT_TEXTURE_KEYS.guardGesture,
      publicPath: `${JUDGMENT_PUBLIC_BASE}/guards/guard_gesture.png`,
      vendorRelPath: 'assets/guards/guard_gesture.png',
    },
    {
      textureKey: JUDGMENT_TEXTURE_KEYS.grave,
      publicPath: `${JUDGMENT_PUBLIC_BASE}/props/memorial_grave.png`,
      vendorRelPath: 'assets/props/memorial_grave.png',
    },
    {
      textureKey: JUDGMENT_TEXTURE_KEYS.stool,
      publicPath: `${JUDGMENT_PUBLIC_BASE}/props/stool.png`,
      vendorRelPath: 'assets/props/stool.png',
    },
    {
      textureKey: JUDGMENT_TEXTURE_KEYS.maleWorried,
      publicPath: `${JUDGMENT_PUBLIC_BASE}/characters/male_worried.png`,
      vendorRelPath: 'assets/characters/male_worried.png',
    },
    {
      textureKey: JUDGMENT_TEXTURE_KEYS.femaleWorried,
      publicPath: `${JUDGMENT_PUBLIC_BASE}/characters/female_worried.png`,
      vendorRelPath: 'assets/characters/female_worried.png',
    },
    {
      textureKey: JUDGMENT_TEXTURE_KEYS.maleGhost,
      publicPath: `${JUDGMENT_PUBLIC_BASE}/characters/male_ghost.png`,
      vendorRelPath: 'assets/characters/male_ghost.png',
    },
    {
      textureKey: JUDGMENT_TEXTURE_KEYS.femaleGhost,
      publicPath: `${JUDGMENT_PUBLIC_BASE}/characters/female_ghost.png`,
      vendorRelPath: 'assets/characters/female_ghost.png',
    },
  ];
}

export const JUDGMENT_SFX_PATHS: Record<JudgmentSfxId, string> = {
  judgment_bell: `${JUDGMENT_PUBLIC_BASE}/sfx/judgment_bell.wav`,
  judgment_hush: `${JUDGMENT_PUBLIC_BASE}/sfx/judgment_hush.wav`,
  judgment_spirit_depart: `${JUDGMENT_PUBLIC_BASE}/sfx/spirit_depart.wav`,
};

export const ALL_JUDGMENT_SFX_IDS = Object.keys(JUDGMENT_SFX_PATHS) as JudgmentSfxId[];

export function mapManifestSoundToSfxId(soundFile?: string): JudgmentSfxId | null {
  if (!soundFile) return null;
  if (soundFile.endsWith('judgment_bell.wav') || soundFile === 'judgment_bell') return 'judgment_bell';
  if (soundFile.endsWith('judgment_hush.wav') || soundFile === 'judgment_hush') return 'judgment_hush';
  if (soundFile.endsWith('spirit_depart.wav') || soundFile === 'spirit_depart') return 'judgment_spirit_depart';
  return null;
}

export const JUDGMENT_PHASE_TITLES_VI: Record<JudgmentPhaseId, string> = {
  instant_cut: 'PHÁN QUYẾT CỦA DÂN LÀNG',
  ceremonial_lift: 'PHÁN QUYẾT',
  spirit_transform: 'LINH HỒN XUẤT HIỆN',
  memorial: 'BIA MỘ XUẤT HIỆN',
  result: 'KẾT QUẢ PHÁN QUYẾT',
};

export function isJudgmentStageCutawayPhase(phase: JudgmentPhaseId | null): boolean {
  return phase === 'instant_cut' || phase === 'ceremonial_lift' || phase === 'spirit_transform';
}

export function canViewerSeePersistentGhost(privatePermission: unknown): boolean {
  return privatePermission === true;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function easeSmooth(v: number): number {
  const u = clamp01(v);
  return u * u * (3 - 2 * u);
}

export interface JudgmentTimelineSample {
  ms: number;
  phase: JudgmentPhaseId;
  labelVi: string;
  progress: number;
  finished: boolean;
}

export function sampleJudgmentTimeline(
  elapsedMs: number,
  manifest: JudgmentManifestSchema = JUDGMENT_V3_MANIFEST
): JudgmentTimelineSample {
  const safeMs = Number.isFinite(elapsedMs) ? elapsedMs : 0;
  const ms = Math.max(0, Math.min(manifest.durationMs, safeMs));
  const phase =
    manifest.timeline.find((p) => ms >= p.startMs && ms < p.endMs) ??
    manifest.timeline[manifest.timeline.length - 1];
  const span = Math.max(1, phase.endMs - phase.startMs);
  const progress = clamp01((ms - phase.startMs) / span);
  return {
    ms,
    phase: phase.id,
    labelVi: phase.labelVi,
    progress,
    finished: ms >= manifest.durationMs,
  };
}

/**
 * Exact parity with `timeline.js` `memo(t)`: chair -> grave -> authorized ghost blend weights.
 */
export function sampleJudgmentMemorialBlend(
  elapsedMs: number,
  manifest: JudgmentManifestSchema = JUDGMENT_V3_MANIFEST
): { chair: number; grave: number; ghost: number } {
  const s = sampleJudgmentTimeline(elapsedMs, manifest);
  const f = s.phase === 'memorial' ? easeSmooth(s.progress) : s.phase === 'result' ? 1 : 0;
  return {
    chair: 1 - f,
    grave: f,
    ghost: clamp01((f - 0.2) / 0.8),
  };
}

export interface ScheduledJudgmentCue {
  phaseId: JudgmentPhaseId;
  sfxId: JudgmentSfxId;
  startMs: number;
}

export function getJudgmentSoundsBetween(
  priorMs: number,
  nowMs: number,
  manifest: JudgmentManifestSchema = JUDGMENT_V3_MANIFEST
): ScheduledJudgmentCue[] {
  if (nowMs < priorMs) return [];
  const out: ScheduledJudgmentCue[] = [];
  for (const step of manifest.timeline) {
    if (!step.sound) continue;
    if (step.startMs > priorMs && step.startMs <= nowMs) {
      const sfxId = mapManifestSoundToSfxId(step.sound);
      if (sfxId) {
        out.push({ phaseId: step.id, sfxId, startMs: step.startMs });
      }
    }
  }
  return out;
}

export function resolveJudgmentGender(
  characterId?: CharacterId | string | null,
  appearanceId?: SpriteAppearanceId | string | null,
  fallback: JudgmentGender = 'male'
): JudgmentGender {
  if (appearanceId === 'default-female' || characterId === 'female') return 'female';
  if (appearanceId === 'default-male' || characterId === 'male') return 'male';
  return fallback;
}

/**
 * Strictly public entry for a server-confirmed eliminated player.
 * NEVER contains voter identities, ballots, attacker IDs, or unauthorized hidden roles.
 */
export interface PublicJudgmentTargetEntry {
  playerId: string;
  displayName: string;
  gender: JudgmentGender;
  /** Optional character skin ID so non-default skins render cleanly without falling back to wrong art */
  characterId?: CharacterId;
  /** Optional server-owned fixed seat ID where this player's memorial grave appears */
  seatId?: string | null;
  /** Authorized public final aggregate vote count, or null for non-vote secondary eliminations */
  finalVoteCount: number | null;
  /** Authorized revealed role ONLY when room rules allow reveal on death or GAME_OVER; strictly null otherwise */
  revealedRoleId: RoleId | null;
  /** Public outcome subtitle shown in the result phase */
  outcomeTextVi: string;
  /** Server-defined playback order (0 = primary voted elimination, 1+ = secondary eliminations) */
  order: number;
}

/**
 * Authoritative server-confirmed public judgment event.
 * Broadcast to all room clients after server voting rules resolve.
 * Purely informational for presentation — the server has already applied elimination & phase transition.
 */
export interface PublicJudgmentEvent {
  eventId: string;
  sequenceNo: number;
  matchId: string;
  roundNumber: number;
  sourcePhase: 'DAY_VOTE';
  /** Authoritative phase the server transitioned to immediately on resolution */
  nextPhase: string;
  outcome: JudgmentOutcomeKind;
  /** Ordered server-confirmed eliminated targets (empty on tie / zero-vote / revote!) */
  eliminated: PublicJudgmentTargetEntry[];
  summaryTextVi: string;
  issuedAtMs: number;
  /** Authoritative cutoff timestamp after which late/reconnecting clients must not start the cinematic */
  expiresAtMs: number;
  durationMs: number;
}

/**
 * Strips any unexpected fields so only authorized public judgment data can ever traverse network channels.
 */
export function sanitizePublicJudgmentEvent(event: PublicJudgmentEvent): PublicJudgmentEvent {
  return {
    eventId: String(event.eventId),
    sequenceNo: Number(event.sequenceNo),
    matchId: String(event.matchId),
    roundNumber: Math.max(1, Math.floor(Number(event.roundNumber) || 1)),
    sourcePhase: 'DAY_VOTE',
    nextPhase: String(event.nextPhase),
    outcome: event.outcome,
    eliminated: Array.isArray(event.eliminated)
      ? event.eliminated
          .map((e, idx) => ({
            playerId: String(e.playerId),
            displayName: String(e.displayName).slice(0, 24),
            gender: e.gender === 'female' ? ('female' as const) : ('male' as const),
            ...(typeof e.characterId === 'string' && e.characterId.length > 0
              ? { characterId: e.characterId as CharacterId }
              : {}),
            ...(typeof e.seatId === 'string' ? { seatId: e.seatId } : {}),
            finalVoteCount:
              typeof e.finalVoteCount === 'number' && Number.isFinite(e.finalVoteCount) && e.finalVoteCount >= 0
                ? Math.floor(e.finalVoteCount)
                : null,
            revealedRoleId: e.revealedRoleId ?? null,
            outcomeTextVi: String(e.outcomeTextVi || `${e.displayName} đã bị loại khỏi làng`),
            order: typeof e.order === 'number' && Number.isFinite(e.order) ? e.order : idx,
          }))
          .sort((a, b) => a.order - b.order)
      : [],
    summaryTextVi: String(event.summaryTextVi || ''),
    issuedAtMs: Number(event.issuedAtMs),
    expiresAtMs: Number(event.expiresAtMs),
    durationMs: Math.max(
      1000,
      Number.isFinite(event.durationMs) ? Math.floor(event.durationMs) : JUDGMENT_V3_MANIFEST.durationMs
    ),
  };
}

export interface JudgmentAcceptDecision {
  shouldPlay: boolean;
  reason:
    | 'accepted'
    | 'invalid_event'
    | 'non_elimination_outcome'
    | 'no_eliminated_targets'
    | 'duplicate_event'
    | 'stale_or_expired';
  startEntryIndex: number;
  startElapsedMs: number;
}

/**
 * Client-side idempotency, staleness, late-join, and reconnect guard for PublicJudgmentEvents.
 * Scoped strictly by `(matchId, eventId)` and monotonic sequence per match.
 */
export class JudgmentEventGuard {
  private seenKeys = new Set<string>();
  private lastSequenceByMatch = new Map<string, number>();

  private keyFor(matchId: string, eventId: string): string {
    return `${matchId}::${eventId}`;
  }

  public evaluate(
    event: PublicJudgmentEvent | null | undefined,
    nowMs = Date.now(),
    minRemainingMs = 1100
  ): JudgmentAcceptDecision {
    if (
      !event ||
      typeof event.eventId !== 'string' ||
      event.eventId.trim().length === 0 ||
      typeof event.matchId !== 'string' ||
      event.matchId.trim().length === 0 ||
      !Number.isFinite(event.sequenceNo) ||
      !Number.isFinite(event.issuedAtMs) ||
      !Number.isFinite(event.expiresAtMs) ||
      event.expiresAtMs <= event.issuedAtMs
    ) {
      return {
        shouldPlay: false,
        reason: 'invalid_event',
        startEntryIndex: 0,
        startElapsedMs: 0,
      };
    }

    const dedupKey = this.keyFor(event.matchId, event.eventId);
    if (this.seenKeys.has(dedupKey)) {
      return {
        shouldPlay: false,
        reason: 'duplicate_event',
        startEntryIndex: 0,
        startElapsedMs: 0,
      };
    }

    const prevSeq = this.lastSequenceByMatch.get(event.matchId) ?? 0;
    if (event.sequenceNo <= prevSeq) {
      this.seenKeys.add(dedupKey);
      return {
        shouldPlay: false,
        reason: 'duplicate_event',
        startEntryIndex: 0,
        startElapsedMs: 0,
      };
    }

    this.seenKeys.add(dedupKey);
    this.lastSequenceByMatch.set(event.matchId, event.sequenceNo);

    if (event.outcome !== 'eliminated') {
      return {
        shouldPlay: false,
        reason: 'non_elimination_outcome',
        startEntryIndex: 0,
        startElapsedMs: 0,
      };
    }

    if (!Array.isArray(event.eliminated) || event.eliminated.length === 0) {
      return {
        shouldPlay: false,
        reason: 'no_eliminated_targets',
        startEntryIndex: 0,
        startElapsedMs: 0,
      };
    }

    const perEntryMs = Math.max(1000, event.durationMs || JUDGMENT_V3_MANIFEST.durationMs);
    const totalMs = perEntryMs * event.eliminated.length;
    const elapsedTotal = Math.max(0, nowMs - event.issuedAtMs);
    const remainingByDeadline = event.expiresAtMs - nowMs;
    const remainingByDuration = totalMs - elapsedTotal;

    if (
      nowMs >= event.expiresAtMs ||
      remainingByDeadline < minRemainingMs ||
      remainingByDuration < minRemainingMs
    ) {
      return {
        shouldPlay: false,
        reason: 'stale_or_expired',
        startEntryIndex: 0,
        startElapsedMs: 0,
      };
    }

    const startEntryIndex = Math.min(
      event.eliminated.length - 1,
      Math.floor(elapsedTotal / perEntryMs)
    );
    const startElapsedMs = elapsedTotal - startEntryIndex * perEntryMs;

    return {
      shouldPlay: true,
      reason: 'accepted',
      startEntryIndex,
      startElapsedMs,
    };
  }

  public markSeen(event: PublicJudgmentEvent): void {
    this.seenKeys.add(this.keyFor(event.matchId, event.eventId));
    const prev = this.lastSequenceByMatch.get(event.matchId) ?? 0;
    if (event.sequenceNo > prev) {
      this.lastSequenceByMatch.set(event.matchId, event.sequenceNo);
    }
  }

  public reset(): void {
    this.seenKeys.clear();
    this.lastSequenceByMatch.clear();
  }
}
