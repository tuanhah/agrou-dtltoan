import Phaser from 'phaser';
import { CharacterId } from '@/multiplayer/PlayerState';
import { Character, CharacterConfig } from './Character';
import {
  ALL_CHARACTER_IDS,
  DEFAULT_SPRITE_PAIR_ONLY_MODE,
  getCharacterDefinition,
  resolveActiveCharacterId,
} from './CharacterRegistry';

const SIMULATED_NAMES = [
  'CR7 (Bot)',
  'M10 (Bot)',
  'Neymar (Bot)',
  'Blaze (Bot)',
  'Streamer (Bot)',
  'Nerdy (Bot)',
  'Frost (Bot)',
  'Yuna (Bot)',
  'Wony (Bot)',
  'Nova (Bot)',
  'Alex (Bot)',
  'Maya (Bot)',
];

export class CharacterFactory {
  public static createPlayer(
    scene: Phaser.Scene,
    characterId: CharacterId,
    x: number,
    y: number,
    playerId = 'player_001',
    displayName = 'You'
  ): Character {
    const resolvedId = resolveActiveCharacterId(characterId);
    const def = getCharacterDefinition(resolvedId);
    return new Character(scene, {
      playerId,
      characterId: resolvedId,
      x,
      y,
      displayName,
      isSimulated: false,
      scale: def.scale,
    });
  }

  public static createSimulatedPlayer(
    scene: Phaser.Scene,
    index: number,
    x: number,
    y: number
  ): Character {
    const rosterOrder: CharacterId[] = [
      'cr7',
      'm10',
      'neymar',
      'blaze',
      'streamer',
      'nerdy',
      'frost',
      'yuna',
      'wony',
      'nova',
      'male',
      'female',
    ];
    const requested = DEFAULT_SPRITE_PAIR_ONLY_MODE
      ? (index % 2 === 0 ? 'male' : 'female')
      : (rosterOrder[index % rosterOrder.length] ?? ALL_CHARACTER_IDS[0]);
    const characterId = resolveActiveCharacterId(requested);
    const def = getCharacterDefinition(characterId);
    const id = `sim_${String(index + 1).padStart(3, '0')}`;
    const config: CharacterConfig = {
      playerId: id,
      characterId,
      x,
      y,
      displayName: DEFAULT_SPRITE_PAIR_ONLY_MODE
        ? `Player ${index + 1} (${characterId === 'female' ? 'Nữ' : 'Nam'})`
        : SIMULATED_NAMES[index % SIMULATED_NAMES.length],
      isSimulated: true,
      scale: def.scale * 0.96,
    };
    return new Character(scene, config);
  }
}
