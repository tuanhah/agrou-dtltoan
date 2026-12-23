import { CharacterGender } from '@/multiplayer/PlayerState';

export type CustomizationSlot =
  | 'skinColor'
  | 'hairStyle'
  | 'hairColor'
  | 'eyeStyle'
  | 'shirt'
  | 'pants'
  | 'shoes'
  | 'hat'
  | 'glasses'
  | 'accessory'
  | 'specialVfx';

export interface CharacterAppearanceConfig {
  gender: CharacterGender;
  /** Hex tint override (null preserves exact original reference artwork) */
  skinColor: number | null;
  hairStyle: string;
  hairColor: number | null;
  eyeStyle: string;
  shirt: string;
  shirtColor: number | null;
  pants: string;
  pantsColor: number | null;
  shoes: string;
  shoesColor: number | null;
  hat: string | null;
  glasses: string | null;
  accessory: string | null;
  specialVfx: string | null;
}

export interface CosmeticItemDefinition {
  id: string;
  slot: CustomizationSlot;
  displayName: string;
  textureKey?: string;
  tint?: number;
  offsetX?: number;
  offsetY?: number;
}

/**
 * Default appearance presets matching the V3 character turnaround.
 * All tint overrides are null so original colors remain 100% faithful.
 */
export const DEFAULT_APPEARANCES: Record<CharacterGender, CharacterAppearanceConfig> = {
  male: {
    gender: 'male',
    skinColor: null,
    hairStyle: 'default_male_messy_brown',
    hairColor: null,
    eyeStyle: 'default_chibi_brown',
    shirt: 'default_teal_hoodie',
    shirtColor: null,
    pants: 'default_charcoal_pants',
    pantsColor: null,
    shoes: 'default_cream_sneakers',
    shoesColor: null,
    hat: null,
    glasses: null,
    accessory: null,
    specialVfx: null,
  },
  female: {
    gender: 'female',
    skinColor: null,
    hairStyle: 'default_female_wavy_brown',
    hairColor: null,
    eyeStyle: 'default_chibi_brown_lashes',
    shirt: 'default_rose_collared_sweater',
    shirtColor: null,
    pants: 'default_charcoal_pants',
    pantsColor: null,
    shoes: 'default_cream_sneakers',
    shoesColor: null,
    hat: null,
    glasses: null,
    accessory: null,
    specialVfx: null,
  },
};

export class CharacterCustomization {
  private config: CharacterAppearanceConfig;

  constructor(gender: CharacterGender, overrides?: Partial<CharacterAppearanceConfig>) {
    this.config = {
      ...DEFAULT_APPEARANCES[gender],
      ...overrides,
      gender,
    };
  }

  public getConfig(): Readonly<CharacterAppearanceConfig> {
    return { ...this.config };
  }

  public setSlot<K extends keyof CharacterAppearanceConfig>(
    slot: K,
    value: CharacterAppearanceConfig[K]
  ): void {
    this.config[slot] = value;
  }

  public resetToDefault(gender: CharacterGender = this.config.gender): void {
    this.config = { ...DEFAULT_APPEARANCES[gender] };
  }

  public serialize(): string {
    return JSON.stringify(this.config);
  }
}
