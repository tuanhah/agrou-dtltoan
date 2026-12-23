export type WorldMapId =
  | 'classic'
  | 'lobby'
  | 'village_day'
  | 'village_night'
  | 'village_dawn'
  | 'judgment_plaza'
  | 'spirit_forest'
  | 'victory_villager'
  | 'victory_werewolf'
  | 'victory_neutral';

export type TimeOfDayPhase = 'day' | 'sunset' | 'night' | 'dawn';

export interface WeatherConfig {
  fog: boolean;
  clouds: boolean;
  rain: boolean;
  windLeaves: boolean;
  fireflies: boolean;
  sunRays: boolean;
}

/**
 * 15-layer hybrid environment rendering hierarchy depth constants.
 * Layers 01–06 render the seamless illustrated terrain/mountains/river/paths + water ripples.
 * Layers 07–11 interleave shadows, interactive furniture (12 benches, campfire, judgment stage,
 * tavern table), buildings/occluders, and all 12 player characters via exact Y-depth sorting.
 * Layers 12–15 render foreground framing vegetation, soft practical lighting, subtle weather, and UI.
 */
export const ENV_DEPTH = {
  /** Layer 01: Sky backdrop */
  SKY: 10,
  /** Layer 02: Distant mountains */
  MOUNTAINS: 110,
  /** Layer 03: Distant forest & horizon silhouettes */
  DISTANT_FOREST: 160,
  /** Layer 04: Continuous hand-painted ground terrain & paths */
  GROUND: 210,
  /** Layer 05: Animated river ripples & moon/sun water reflections */
  RIVER: 260,
  /** Layer 06: Low ground decorations, bridges, rugs, cobbles */
  LOW_DECOR: 310,
  /** Layer 07: Soft ambient occlusion & furniture contact shadows */
  BUILDING_SHADOWS: 360,
  /** Layers 08–11: Buildings, interactive furniture, 12 benches, campfire & 12 characters (Y-sorted!) */
  Y_SORT_OFFSET: 400,
  /** Layer 12: Foreground framing pine canopies & ferns (gentle sway, never blocking seats) */
  FOREGROUND: 1320,
  /** Layer 13: Soft practical lighting (campfire bounce, warm cottage windows, lanterns, moonlight glaze) */
  LIGHTING: 1420,
  /** Layer 14: Subtle weather & atmospheric animations (clouds, mist, fireflies, butterflies, leaves, smoke) */
  WEATHER: 1560,
  /** Layer 15: World-space banners, nameplates & prompts (DOM HUD overlays canvas) */
  WORLD_UI: 1800,
} as const;

export interface MapDescriptor {
  id: WorldMapId;
  code: string;
  name: string;
  subtitle: string;
  defaultPhase: TimeOfDayPhase;
  defaultWeather: WeatherConfig;
  usesSharedVillageLayout: boolean;
}

export const WORLD_MAP_DESCRIPTORS: Record<WorldMapId, MapDescriptor> = {
  classic: {
    id: 'classic',
    code: 'ORIG',
    name: 'Original Classic Room',
    subtitle: 'Original indoor board-game test room (kept for reference comparison)',
    defaultPhase: 'day',
    defaultWeather: { fog: false, clouds: false, rain: false, windLeaves: false, fireflies: false, sunRays: false },
    usesSharedVillageLayout: false,
  },
  lobby: {
    id: 'lobby',
    code: 'MAP 01',
    name: 'Medieval Tavern Lobby',
    subtitle: 'Hand-painted cozy wooden lodge with roaring hearth, bar counter, bookshelves, 12 movable stools',
    defaultPhase: 'sunset',
    defaultWeather: { fog: false, clouds: false, rain: false, windLeaves: false, fireflies: false, sunRays: false },
    usesSharedVillageLayout: false,
  },
  village_day: {
    id: 'village_day',
    code: 'MAP 02',
    name: 'Daytime Village',
    subtitle: 'Hand-painted cozy forest clearing with central stone campfire, 12 wooden stools, cottages, winding river & bridge',
    defaultPhase: 'day',
    defaultWeather: { fog: false, clouds: true, rain: false, windLeaves: true, fireflies: false, sunRays: true },
    usesSharedVillageLayout: true,
  },
  village_night: {
    id: 'village_night',
    code: 'MAP 03',
    name: 'Nighttime Village',
    subtitle: 'Pixel-locked village geometry under navy-purple moonlight, glowing windows, campfire warmth, mist & fireflies',
    defaultPhase: 'night',
    defaultWeather: { fog: true, clouds: true, rain: false, windLeaves: false, fireflies: true, sunRays: false },
    usesSharedVillageLayout: true,
  },
  village_dawn: {
    id: 'village_dawn',
    code: 'MAP 04',
    name: 'Dawn & Morning Reveal',
    subtitle: 'Pixel-locked sunrise state with rosy-peach sky, golden light, morning mist & symbolic elimination reveal',
    defaultPhase: 'dawn',
    defaultWeather: { fog: true, clouds: true, rain: false, windLeaves: true, fireflies: false, sunRays: true },
    usesSharedVillageLayout: true,
  },
  judgment_plaza: {
    id: 'judgment_plaza',
    code: 'MAP 05',
    name: 'Village Judgment State',
    subtitle: 'Same village with wooden judgment platform, stairs, village banners & lanterns beside the west path',
    defaultPhase: 'sunset',
    defaultWeather: { fog: false, clouds: true, rain: false, windLeaves: true, fireflies: false, sunRays: true },
    usesSharedVillageLayout: true,
  },
  spirit_forest: {
    id: 'spirit_forest',
    code: 'MAP 06',
    name: 'Spirit Forest (Spectator)',
    subtitle: 'Ethereal moonlit blue spectator forest for eliminated players with strict channel isolation',
    defaultPhase: 'night',
    defaultWeather: { fog: true, clouds: false, rain: false, windLeaves: false, fireflies: true, sunRays: false },
    usesSharedVillageLayout: false,
  },
  victory_villager: {
    id: 'victory_villager',
    code: 'MAP 07A',
    name: 'Victory — Villagers',
    subtitle: 'Golden sunrise celebration across the saved medieval forest village',
    defaultPhase: 'dawn',
    defaultWeather: { fog: false, clouds: true, rain: false, windLeaves: true, fireflies: false, sunRays: true },
    usesSharedVillageLayout: true,
  },
  victory_werewolf: {
    id: 'victory_werewolf',
    code: 'MAP 07B',
    name: 'Victory — Werewolves',
    subtitle: 'Crimson moonlit midnight across the conquered village',
    defaultPhase: 'night',
    defaultWeather: { fog: true, clouds: true, rain: false, windLeaves: false, fireflies: false, sunRays: false },
    usesSharedVillageLayout: true,
  },
  victory_neutral: {
    id: 'victory_neutral',
    code: 'MAP 07C',
    name: 'Victory — Neutral Roles',
    subtitle: 'Violet & gold twilight celebration for Tanner, Pied Piper, or Lovers',
    defaultPhase: 'sunset',
    defaultWeather: { fog: true, clouds: false, rain: false, windLeaves: false, fireflies: true, sunRays: false },
    usesSharedVillageLayout: true,
  },
};
