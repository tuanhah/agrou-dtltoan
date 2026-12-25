import type { MatchPhase, NightStepId } from './WerewolfServerEngine';

/** A timed part of the match, in the order the narrator calls them. */
export type TimedStageId = NightStepId | 'election' | 'discussion' | 'hunter' | 'chief';
/** `last_words` has a fixed length; the others are set per room. */
export type StageId = TimedStageId | 'last_words';

export interface StageInfo {
  titleVi: string;
  /** What the narrator says to the whole table. */
  callVi: string;
  icon: string;
}

const ITEMS = '/assets/role-effects/items';
const ICONS = '/assets/skill-hud-v2/icons';

/** Texts and icons. The seconds live in `shared/phaseTimings.mjs` and can be set per room. */
export const STAGES: Record<StageId, StageInfo> = {
  cupid: {
    titleVi: 'Thần Tình Yêu', icon: `${ITEMS}/cupid_charm.png`,
    callVi: 'Thần Tình Yêu dậy đi, hãy ghép đôi hai người.',
  },
  seer: {
    titleVi: 'Tiên Tri', icon: `${ITEMS}/seer_orb.png`,
    callVi: 'Tiên Tri dậy đi, hãy soi một người.',
  },
  guard: {
    titleVi: 'Bảo Vệ', icon: `${ITEMS}/guardian_shield.png`,
    callVi: 'Bảo Vệ dậy đi, hãy chọn người để che chở.',
  },
  werewolves: {
    titleVi: 'Ma Sói', icon: `${ITEMS}/wolf_token.png`,
    callVi: 'Ma Sói dậy đi, hãy cùng chọn con mồi.',
  },
  white_wolf: {
    titleVi: 'Sói Trắng', icon: `${ICONS}/white_wolf.png`,
    callVi: 'Sói Trắng dậy đi, có muốn cắn một Ma Sói không?',
  },
  witch: {
    titleVi: 'Phù Thủy', icon: `${ITEMS}/heal_potion.png`,
    callVi: 'Phù Thủy dậy đi, có muốn dùng thuốc không?',
  },
  pied_piper: {
    titleVi: 'Thổi Sáo', icon: `${ICONS}/magic_flute.png`,
    callVi: 'Kẻ Thổi Sáo dậy đi, hãy mê hoặc hai người.',
  },
  election: {
    titleVi: 'Bầu Trưởng Làng', icon: `${ICONS}/elder_staff.png`,
    callVi: 'Cả làng hãy bầu một Trưởng Làng, phiếu của người đó tính 2.',
  },
  discussion: {
    titleVi: 'Thảo luận', icon: '/assets/chat-voice-v1/chat.png',
    callVi: 'Trời sáng rồi, cả làng hãy cùng tìm Ma Sói.',
  },
  last_words: {
    titleVi: 'Lời trăn trối', icon: '/assets/chat-voice-v1/chat.png',
    callVi: 'Hãy nghe lời cuối của người sắp rời làng.',
  },
  hunter: {
    titleVi: 'Thợ Săn', icon: `${ITEMS}/hunter_bow.png`,
    callVi: 'Thợ Săn đã ngã xuống, hãy bắn phát súng cuối.',
  },
  chief: {
    titleVi: 'Trưởng Làng', icon: `${ICONS}/elder_staff.png`,
    callVi: 'Trưởng Làng đã ngã xuống, hãy chọn người kế nhiệm.',
  },
};

/** The timed stage for a phase; null when nothing here times it (voting has its own clock). */
export function stageFor(phase: MatchPhase, nightStep: NightStepId | null): TimedStageId | null {
  switch (phase) {
    case 'NIGHT':
      return nightStep;
    case 'DAY_DISCUSSION':
      return 'discussion';
    case 'HUNTER_REVENGE':
      return 'hunter';
    case 'CHIEF_SUCCESSION':
      return 'chief';
    default:
      return null;
  }
}
