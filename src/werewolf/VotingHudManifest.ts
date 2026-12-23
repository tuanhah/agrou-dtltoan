import rawManifest from '../../vendor/agrou-voting-hud-v2/hud-manifest.json';

export interface VotingHudManifestSchema {
  version: string;
  game: string;
  assets: {
    timer: { file: string; width: number; height: number; textArea: number[] };
    voteBoard: { file: string; width: number; height: number; contentArea: number[] };
    voteBadge: { file: string; width: number; height: number; anchor: number[] };
    spotlight: {
      file: string;
      width: number;
      height: number;
      anchor: number[];
      blendModeHint: string;
    };
    groundHalo: {
      file: string;
      width: number;
      height: number;
      anchor: number[];
      blendModeHint: string;
    };
    voteCommit: string;
    targetSelect: string;
  };
  hud: {
    timerPosition: string;
    boardPosition: string;
    timerWarningSeconds: number;
    demoDurationSeconds: number;
    timerSource: string;
    localWarning: {
      source: string;
      amberMinVotes: number;
      redMinVotes: number;
      periodMs: number;
      style: string;
      stop: string;
      reducedMotion: string;
      interactive: boolean;
    };
  };
  voteDisplay: {
    groupBy: string;
    sort: string;
    voteCounts: string;
    voterNames: string;
    zeroVotes: string;
    leader: string;
    ties: string;
    privateBallots: string;
  };
  effects: {
    spotlightOpacityBase: number;
    spotlightOpacityPerVote: number;
    spotlightOpacityCap: number;
    fadeMs: number;
    leaderBrightness: number;
    pulsePeriodMs: number;
    reducedMotion: string;
  };
}

export const VOTING_HUD_MANIFEST = rawManifest as unknown as VotingHudManifestSchema;

export const VOTING_HUD_PATHS = {
  timerWood: '/assets/voting-hud/hud/timer_wood.png',
  voteBoardWood: '/assets/voting-hud/hud/vote_board_wood.png',
  voteBadgeWood: '/assets/voting-hud/hud/vote_badge_wood.png',
  spotlight: '/assets/voting-hud/vfx/vote_spotlight.png',
  groundHalo: '/assets/voting-hud/vfx/vote_ground_halo.png',
  voteCommitSfx: '/assets/voting-hud/sfx/vote_commit.wav',
  targetSelectSfx: '/assets/voting-hud/sfx/target_select.wav',
} as const;

export const VOTING_HUD_TEXTURES = {
  voteBadgeWood: 'vhud_badge_wood',
  spotlight: 'vhud_spotlight',
  groundHalo: 'vhud_ground_halo',
} as const;
