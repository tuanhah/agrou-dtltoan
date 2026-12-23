import { V2_VILLAGE_BENCHES, V2_WORLD_HEIGHT, V2_WORLD_WIDTH } from '@/world/VillageV2Layout';
import layout from '@/world/map-layout.json';

/**
 * AGROU Seat & Ghost V1 — authoritative seat ownership, public memorials and ghost movement.
 *
 * Lives on the server side of the match (owned by `WerewolfServerEngine`). Clients only ever
 * receive `SeatGhostView` projections filtered per viewer:
 * - Seat assignment and memorials (graves) are public.
 * - Ghost transforms are sent ONLY to eliminated viewers. Living viewers never receive them.
 * - Ghost movement is validated here (dead + reveal finished, bounded, speed-capped by server clock).
 *
 * Coordinates are world units (the 1280×720 village); the pack manifest uses 1672×941 design pixels.
 */

const DESIGN_TO_WORLD_X = V2_WORLD_WIDTH / layout.sourceSize[0];
const DESIGN_TO_WORLD_Y = V2_WORLD_HEIGHT / layout.sourceSize[1];

export const SEAT_GHOST_MANIFEST = {
  basePath: '/assets/seat-ghost-v1',
  textures: {
    grave: 'sg_memorial_grave',
    ghostMale: 'sg_ghost_male',
    ghostFemale: 'sg_ghost_female',
  },
  paths: {
    grave: '/assets/seat-ghost-v1/props/memorial_grave.png',
    ghostMale: '/assets/seat-ghost-v1/characters/male_ghost.png',
    ghostFemale: '/assets/seat-ghost-v1/characters/female_ghost.png',
    departSfx: '/assets/seat-ghost-v1/sfx/spirit_depart.wav',
  },
  grave: {
    width: 480,
    height: 552,
    anchor: { x: 0.5, y: 0.99 },
    widthMultiplierForSeat: 1.13,
    nameplate: { x: 0.5, y: 0.475, maxWidthRatio: 0.51 },
  },
  ghostNative: { male: [333, 534], female: [331, 534] } as Record<'male' | 'female', [number, number]>,
  /** 2.2s public memorial transition windows (ms). */
  transition: {
    durationMs: 2200,
    chairFade: [0, 836] as [number, number],
    graveFade: [616, 1452] as [number, number],
    ghostFade: [1056, 1826] as [number, number],
    ghostMoveAfterMs: 2200,
  },
  ghostMotion: {
    speed: 185 * DESIGN_TO_WORLD_X,
    drawHeight: 152 * DESIGN_TO_WORLD_Y,
    hover: 24 * DESIGN_TO_WORLD_Y,
    bobAmplitude: 6 * DESIGN_TO_WORLD_Y,
    bounds: {
      minX: 240 * DESIGN_TO_WORLD_X,
      maxX: 1400 * DESIGN_TO_WORLD_X,
      minY: 280 * DESIGN_TO_WORLD_Y,
      maxY: 820 * DESIGN_TO_WORLD_Y,
    },
    /** Longest step the server accepts from a single move message. */
    maxStepMs: 250,
  },
} as const;

/** Existing campfire seating order: participant index -> stool index (local player front-centre). */
export const SEAT_ASSIGNMENT_ORDER = [6, 8, 9, 11, 0, 2, 3, 5, 7, 10, 1, 4] as const;

export type SeatGhostGender = 'male' | 'female';
export type MemorialSource = 'night' | 'judgment' | 'hunter';

export interface SeatAnchor {
  seatId: string;
  x: number;
  y: number;
}

export const DEFAULT_SEAT_ANCHORS: SeatAnchor[] = V2_VILLAGE_BENCHES.map((b) => ({
  seatId: b.seatId,
  x: b.sitX,
  y: b.sitY,
}));

export interface SeatGhostParticipant {
  playerId: string;
  displayName: string;
  gender: SeatGhostGender;
}

export interface SeatAssignmentView {
  seatId: string;
  playerId: string | null;
  displayName: string | null;
  gender: SeatGhostGender | null;
}

export interface MemorialView {
  deathId: string;
  playerId: string;
  seatId: string;
  displayName: string;
  gender: SeatGhostGender;
  source: MemorialSource;
  revision: number;
  revealedAtMs: number;
}

export interface GhostView {
  playerId: string;
  displayName: string;
  gender: SeatGhostGender;
  x: number;
  y: number;
  facing: 'east' | 'west';
  readyAtMs: number;
}

export interface SeatGhostPermissions {
  /** Living players never get client locomotion during a round. */
  locomotion: false;
  ghostControl: boolean;
  vote: boolean;
  skills: boolean;
  ghostChannel: boolean;
}

export interface SeatGhostView {
  roundId: string | null;
  revision: number;
  viewerId: string;
  viewerStatus: 'alive' | 'dead' | 'none';
  seats: SeatAssignmentView[];
  memorials: MemorialView[];
  /** Populated ONLY for eliminated viewers. */
  ghosts: GhostView[];
  permissions: SeatGhostPermissions;
}

export interface PublishDeathsInput {
  deathId: string;
  playerIds: string[];
  source: MemorialSource;
  atMs: number;
}

interface PlayerSeatRecord extends SeatGhostParticipant {
  seatId: string;
  status: 'alive' | 'dead';
  memorial: MemorialView | null;
  ghost: { x: number; y: number; facing: 'east' | 'west'; lastMoveAtMs: number } | null;
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export class SeatGhostAuthority {
  private roundId: string | null = null;
  private revision = 0;
  private seats: SeatAnchor[] = [];
  private players = new Map<string, PlayerSeatRecord>();
  private seenDeathIds = new Set<string>();
  private centerX = 0;

  /** Assigns one fixed seat per participant for the whole round. Throws on invalid input. */
  public startRound(
    roundId: string,
    participants: SeatGhostParticipant[],
    seats: SeatAnchor[] = DEFAULT_SEAT_ANCHORS,
  ): void {
    if (participants.length > seats.length) throw new Error('More participants than seats');
    if (new Set(participants.map((p) => p.playerId)).size !== participants.length) {
      throw new Error('Duplicate participant');
    }
    if (new Set(seats.map((s) => s.seatId)).size !== seats.length) throw new Error('Duplicate seat');

    this.roundId = roundId;
    this.revision = 0;
    this.seats = seats.map((s) => ({ ...s }));
    this.players.clear();
    this.seenDeathIds.clear();
    this.centerX = seats.reduce((sum, s) => sum + s.x, 0) / Math.max(1, seats.length);

    participants.forEach((p, idx) => {
      const seatIndex =
        seats.length === SEAT_ASSIGNMENT_ORDER.length ? SEAT_ASSIGNMENT_ORDER[idx] : idx;
      this.players.set(p.playerId, {
        playerId: p.playerId,
        displayName: p.displayName,
        gender: p.gender === 'female' ? 'female' : 'male',
        seatId: seats[seatIndex].seatId,
        status: 'alive',
        memorial: null,
        ghost: null,
      });
    });
  }

  /** Clears every seat, grave and ghost (match reset / back to lobby). */
  public endRound(): void {
    this.roundId = null;
    this.revision = 0;
    this.players.clear();
    this.seenDeathIds.clear();
  }

  public getRoundId(): string | null {
    return this.roundId;
  }

  public getRevision(): number {
    return this.revision;
  }

  public getSeatId(playerId: string): string | null {
    return this.players.get(playerId)?.seatId ?? null;
  }

  /** Seat changes requested by clients are always refused while a round is active. */
  public requestSeatChange(_playerId: string, _seatId: string): boolean {
    return this.roundId === null;
  }

  /** Living locomotion requests are always refused while a round is active. */
  public requestLivingMove(playerId: string): boolean {
    const p = this.players.get(playerId);
    return !p && this.roundId === null;
  }

  /**
   * Publishes a server-final, publicly announceable death batch. Idempotent by `deathId`;
   * players who are unknown or already dead are skipped. Returns the created memorials.
   */
  public publishDeaths(input: PublishDeathsInput): MemorialView[] {
    if (!this.roundId || !input || typeof input.deathId !== 'string' || !input.deathId) return [];
    if (this.seenDeathIds.has(input.deathId) || !Number.isFinite(input.atMs)) return [];
    const ids = [...new Set(input.playerIds ?? [])].filter(
      (id) => this.players.get(id)?.status === 'alive',
    );
    if (ids.length === 0) return [];

    this.seenDeathIds.add(input.deathId);
    this.revision += 1;
    const created: MemorialView[] = [];
    for (const id of ids) {
      const p = this.players.get(id)!;
      const seat = this.seats.find((s) => s.seatId === p.seatId)!;
      p.status = 'dead';
      p.memorial = {
        deathId: input.deathId,
        playerId: p.playerId,
        seatId: p.seatId,
        displayName: p.displayName,
        gender: p.gender,
        source: input.source,
        revision: this.revision,
        revealedAtMs: input.atMs,
      };
      p.ghost = {
        x: seat.x,
        y: seat.y,
        facing: seat.x > this.centerX ? 'west' : 'east',
        lastMoveAtMs: input.atMs + SEAT_GHOST_MANIFEST.transition.ghostMoveAfterMs,
      };
      created.push({ ...p.memorial });
    }
    return created;
  }

  public isDead(playerId: string): boolean {
    return this.players.get(playerId)?.status === 'dead';
  }

  public isGhostReady(playerId: string, nowMs: number): boolean {
    const p = this.players.get(playerId);
    return Boolean(
      p &&
        p.status === 'dead' &&
        p.memorial &&
        nowMs >= p.memorial.revealedAtMs + SEAT_GHOST_MANIFEST.transition.ghostMoveAfterMs,
    );
  }

  /**
   * Validates one ghost movement intent (direction only — never an absolute position).
   * Distance is capped by the server clock, so flooding messages cannot speed a ghost up.
   */
  public moveGhost(playerId: string, dx: number, dy: number, dtMs: number, nowMs: number): boolean {
    const p = this.players.get(playerId);
    if (!p || !p.ghost || !this.isGhostReady(playerId, nowMs)) return false;
    if (![dx, dy, dtMs, nowMs].every(Number.isFinite) || dtMs <= 0) return false;
    const len = Math.hypot(dx, dy);
    if (len < 1e-5) return false;

    const { speed, bounds, maxStepMs } = SEAT_GHOST_MANIFEST.ghostMotion;
    const elapsed = Math.max(0, nowMs - p.ghost.lastMoveAtMs);
    const stepMs = Math.min(dtMs, elapsed, maxStepMs);
    p.ghost.lastMoveAtMs = Math.max(p.ghost.lastMoveAtMs, nowMs);
    if (stepMs <= 0) return false;

    const step = (speed * stepMs) / 1000;
    const nx = dx / Math.max(1, len);
    const ny = dy / Math.max(1, len);
    p.ghost.x = clamp(p.ghost.x + nx * step, bounds.minX, bounds.maxX);
    p.ghost.y = clamp(p.ghost.y + ny * step, bounds.minY, bounds.maxY);
    if (Math.abs(nx) > 0.1) p.ghost.facing = nx > 0 ? 'east' : 'west';
    return true;
  }

  public canUseGhostChannel(playerId: string): boolean {
    return this.isDead(playerId);
  }

  public canParticipate(playerId: string): boolean {
    return this.players.get(playerId)?.status === 'alive';
  }

  /** Per-viewer projection. Ghost data is omitted entirely for living or unknown viewers. */
  public getView(viewerId: string, nowMs: number): SeatGhostView {
    const viewer = this.players.get(viewerId);
    const viewerStatus: SeatGhostView['viewerStatus'] = viewer ? viewer.status : 'none';
    const byId = new Map<string, PlayerSeatRecord>();
    for (const p of this.players.values()) byId.set(p.seatId, p);

    const seats: SeatAssignmentView[] = this.roundId
      ? this.seats.map((s) => {
          const p = byId.get(s.seatId);
          return {
            seatId: s.seatId,
            playerId: p?.playerId ?? null,
            displayName: p?.displayName ?? null,
            gender: p?.gender ?? null,
          };
        })
      : [];

    const all = [...this.players.values()];
    const memorials = all
      .filter((p) => p.memorial)
      .map((p) => ({ ...p.memorial! }))
      .sort((a, b) => a.revision - b.revision);

    const ghosts: GhostView[] =
      viewerStatus === 'dead'
        ? all
            .filter((p) => p.status === 'dead' && p.ghost && p.memorial)
            .map((p) => ({
              playerId: p.playerId,
              displayName: p.displayName,
              gender: p.gender,
              x: p.ghost!.x,
              y: p.ghost!.y,
              facing: p.ghost!.facing,
              readyAtMs: p.memorial!.revealedAtMs + SEAT_GHOST_MANIFEST.transition.ghostMoveAfterMs,
            }))
        : [];

    return {
      roundId: this.roundId,
      revision: this.revision,
      viewerId,
      viewerStatus,
      seats,
      memorials,
      ghosts,
      permissions: {
        locomotion: false,
        ghostControl: viewerStatus === 'dead' && this.isGhostReady(viewerId, nowMs),
        vote: viewerStatus === 'alive',
        skills: viewerStatus === 'alive',
        ghostChannel: viewerStatus === 'dead',
      },
    };
  }
}

/** Visual timeline of the memorial transition (0..1 opacities) for a given elapsed time. */
export function memorialTransitionState(elapsedMs: number): {
  progress: number;
  chair: number;
  avatar: number;
  grave: number;
  ghost: number;
} {
  const t = SEAT_GHOST_MANIFEST.transition;
  const win = ([a, b]: [number, number]) => clamp((elapsedMs - a) / (b - a), 0, 1);
  return {
    progress: clamp(elapsedMs / t.durationMs, 0, 1),
    chair: 1 - win(t.chairFade),
    avatar: 1 - win([88, 880]),
    grave: win(t.graveFade),
    ghost: win(t.ghostFade),
  };
}
