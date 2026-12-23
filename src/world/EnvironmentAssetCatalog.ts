export type EnvironmentAssetCategory =
  | 'nature'
  | 'buildings'
  | 'campfire'
  | 'role_equipment'
  | 'effects';

export interface EnvironmentAssetSpec {
  id: string;
  category: EnvironmentAssetCategory;
  name: string;
  path: string;
  textureKey: string;
  width: number;
  height: number;
  anchorX: number;
  anchorY: number;
  prompt: string;
}

const makeSpec = (
  category: EnvironmentAssetCategory,
  id: string,
  name: string,
  width: number,
  height: number,
  anchorY = 0.9,
  prompt = ''
): EnvironmentAssetSpec => ({
  id,
  category,
  name,
  path: `/assets/environment/${category}/${id}.png`,
  textureKey: `env_${category}_${id}`,
  width,
  height,
  anchorX: 0.5,
  anchorY,
  prompt:
    prompt ||
    `2D cartoon medieval fantasy forest game sprite of ${name}, bold dark brown outlines, slightly angled top-down RPG view, clean transparent background, no text`,
});

/**
 * Complete 70-item environmental asset collection:
 * - 20 Nature assets
 * - 15 Buildings & structures
 * - 10 Campfire props
 * - 15 Role equipment items
 * - 10 Environment effects
 */
export const ENVIRONMENT_ASSET_CATALOG: readonly EnvironmentAssetSpec[] = [
  // ================= NATURE (20) =================
  makeSpec('nature', 'pine_tree_tall', 'Tall Forest Pine Tree', 180, 230, 0.92),
  makeSpec('nature', 'pine_tree_wide', 'Wide Evergreen Pine', 176, 210, 0.92),
  makeSpec('nature', 'pine_tree_sapling', 'Young Pine Sapling', 110, 148, 0.92),
  makeSpec('nature', 'pine_tree_snow_tip', 'Highland Misty Pine', 176, 224, 0.92),
  makeSpec('nature', 'broadleaf_oak', 'Broadleaf Oak Tree', 196, 226, 0.92),
  makeSpec('nature', 'broadleaf_autumn', 'Golden Autumn Birch', 182, 218, 0.92),
  makeSpec('nature', 'spirit_tree_glow', 'Glowing Spirit Forest Tree', 192, 232, 0.92),
  makeSpec('nature', 'bush_lush', 'Lush Forest Bush', 112, 86, 0.88),
  makeSpec('nature', 'bush_berries', 'Berry Forest Bush', 112, 86, 0.88),
  makeSpec('nature', 'bush_flowering', 'Flowering Shrub', 110, 84, 0.88),
  makeSpec('nature', 'grass_tuft_a', 'Grass Cluster A', 80, 52, 0.88),
  makeSpec('nature', 'grass_tuft_b', 'Tall Meadow Grass B', 84, 58, 0.88),
  makeSpec('nature', 'flowers_wild', 'Wildflower Patch', 78, 56, 0.88),
  makeSpec('nature', 'flowers_moonlit', 'Moonlight Blossoms', 78, 56, 0.88),
  makeSpec('nature', 'mushrooms_red', 'Forest Red Mushrooms', 72, 62, 0.9),
  makeSpec('nature', 'mushrooms_glowing', 'Glowing Spirit Mushrooms', 84, 74, 0.9),
  makeSpec('nature', 'rock_boulder', 'Mossy Forest Boulder', 120, 86, 0.85),
  makeSpec('nature', 'rock_cluster', 'River Stone Cluster', 106, 74, 0.85),
  makeSpec('nature', 'fallen_branch', 'Mossy Fallen Branch', 124, 56, 0.8),
  makeSpec('nature', 'tree_stump', 'Carved Forest Tree Stump', 84, 72, 0.84),

  // ================= BUILDINGS & STRUCTURES (15) =================
  makeSpec('buildings', 'cottage_timber_a', 'Timber Village Cottage A', 256, 240, 0.88),
  makeSpec('buildings', 'cottage_timber_b', 'Steep-Roof Cottage B', 256, 244, 0.88),
  makeSpec('buildings', 'cottage_chimney', 'Hearthstone Cottage', 260, 248, 0.88),
  makeSpec('buildings', 'tavern_exterior', 'Medieval Forest Tavern', 310, 270, 0.88),
  makeSpec('buildings', 'tavern_counter', 'Tavern Wooden Counter', 240, 128, 0.86),
  makeSpec('buildings', 'tavern_fireplace', 'Stone Hearth Fireplace', 176, 192, 0.92),
  makeSpec('buildings', 'tavern_bookshelf', 'Tavern Oak Bookshelf', 132, 168, 0.92),
  makeSpec('buildings', 'wooden_bridge', 'Arched Wooden River Bridge', 220, 146, 0.55),
  makeSpec('buildings', 'fence_horizontal', 'Wooden Village Fence', 148, 72, 0.86),
  makeSpec('buildings', 'fence_post', 'Corner Fence Lantern Post', 72, 118, 0.92),
  makeSpec('buildings', 'village_well', 'Stone Village Well', 148, 174, 0.86),
  makeSpec('buildings', 'signpost', 'Wooden Village Signpost', 94, 134, 0.92),
  makeSpec('buildings', 'stone_path_tile', 'Cobblestone Path Slab', 132, 74, 0.5),
  makeSpec('buildings', 'judgment_platform', 'Medieval Judgment Platform', 310, 186, 0.65),
  makeSpec('buildings', 'storage_shed', 'Wooden Village Granary Shed', 208, 196, 0.88),

  // ================= CAMPFIRE PROPS (10) =================
  makeSpec('campfire', 'campfire_base', 'Stone Ring Campfire Base', 164, 108, 0.56),
  makeSpec('campfire', 'campfire_flames', 'Stylized Campfire Flames', 112, 128, 0.82),
  makeSpec('campfire', 'campfire_embers', 'Glowing Coal Embers', 132, 82, 0.52),
  makeSpec('campfire', 'firewood_stack', 'Stacked Split Firewood', 102, 74, 0.84),
  makeSpec('campfire', 'wooden_bench', 'Curved Campfire Wooden Bench', 116, 68, 0.72),
  makeSpec('campfire', 'stump_seat', 'Tree Stump Seat', 76, 64, 0.78),
  makeSpec('campfire', 'oak_barrel', 'Iron-Banded Oak Barrel', 74, 90, 0.86),
  makeSpec('campfire', 'supply_crate', 'Wooden Supply Crate', 78, 78, 0.86),
  makeSpec('campfire', 'woven_blanket', 'Cozy Woven Camp Blanket', 108, 66, 0.55),
  makeSpec('campfire', 'cooking_cauldron', 'Campfire Tripod & Kettle', 118, 118, 0.86),

  // ================= ROLE EQUIPMENT (15) =================
  makeSpec('role_equipment', 'potion_heal', 'Green Healing Potion', 72, 86, 0.5),
  makeSpec('role_equipment', 'potion_poison', 'Purple Poison Potion', 72, 86, 0.5),
  makeSpec('role_equipment', 'guard_shield', 'Guard Pine Shield', 96, 112, 0.5),
  makeSpec('role_equipment', 'crystal_ball', 'Seer Crystal Ball', 88, 88, 0.5),
  makeSpec('role_equipment', 'hunter_bow', 'Hunter Recurve Bow', 72, 136, 0.5),
  makeSpec('role_equipment', 'hunter_arrow', 'Fletched Hunter Arrow', 96, 32, 0.5),
  makeSpec('role_equipment', 'cupid_bow', 'Golden Cupid Bow', 76, 136, 0.5),
  makeSpec('role_equipment', 'heart_projectile', 'Heart-Tipped Arrow', 100, 44, 0.5),
  makeSpec('role_equipment', 'elder_staff', 'Elder Wooden Staff', 56, 172, 0.5),
  makeSpec('role_equipment', 'chief_staff', 'Village Chief Ceremonial Staff', 68, 176, 0.5),
  makeSpec('role_equipment', 'chief_crown', 'Golden Chief Crown', 68, 44, 0.5),
  makeSpec('role_equipment', 'pied_piper_flute', 'Magical Golden Flute', 112, 28, 0.5),
  makeSpec('role_equipment', 'wolf_claw', 'Werewolf Claw Effect', 128, 128, 0.5),
  makeSpec('role_equipment', 'silver_moon_magic', 'White Wolf Silver Moon Magic', 128, 128, 0.5),
  makeSpec('role_equipment', 'linked_hearts', 'Lovers Linked Hearts Effect', 116, 80, 0.5),

  // ================= ENVIRONMENT EFFECTS (10) =================
  makeSpec('effects', 'fog_bank', 'Soft Drifting Forest Fog', 256, 128, 0.5),
  makeSpec('effects', 'cloud_puff', 'Stylized Sky Cloud', 220, 100, 0.5),
  makeSpec('effects', 'rain_streak', 'Stylized Raindrop Streak', 24, 64, 0.5),
  makeSpec('effects', 'wind_gust', 'Curved Wind Swirl', 160, 56, 0.5),
  makeSpec('effects', 'falling_leaf', 'Forest Falling Leaf', 36, 36, 0.5),
  makeSpec('effects', 'firefly_orb', 'Warm Glowing Firefly', 32, 32, 0.5),
  makeSpec('effects', 'fire_spark', 'Campfire Rising Ember Spark', 28, 28, 0.5),
  makeSpec('effects', 'smoke_wisp', 'Soft Chimney/Campfire Smoke', 96, 96, 0.5),
  makeSpec('effects', 'water_ripple', 'Animated River Water Ripple', 112, 42, 0.5),
  makeSpec('effects', 'sunlight_ray', 'Diagonal Golden Sunbeam', 180, 260, 0.2),
] as const;

export function getEnvironmentAssetsByCategory(cat: EnvironmentAssetCategory): EnvironmentAssetSpec[] {
  return ENVIRONMENT_ASSET_CATALOG.filter((a) => a.category === cat);
}

export function getEnvironmentAsset(id: string): EnvironmentAssetSpec | undefined {
  return ENVIRONMENT_ASSET_CATALOG.find((a) => a.id === id);
}
