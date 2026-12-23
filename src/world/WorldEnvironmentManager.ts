import { walkingRoute } from './MapRoute';
import Phaser from 'phaser';
import { AmbientSoundManager } from '@/audio/AmbientSoundManager';
import { Character } from '@/characters/Character';
import { ObstacleEllipse, RoomBounds, vectorToDirection8 } from '@/characters/MovementMath';
import { ParticleManager, VFXQuality } from '@/effects/ParticleManager';
import { Direction8 } from '@/multiplayer/PlayerState';
import { DayNightController, rgbToHex } from './DayNightController';
import {
  ENV_DEPTH,
  TimeOfDayPhase,
  WORLD_MAP_DESCRIPTORS,
  WeatherConfig,
  WorldMapId,
} from './EnvironmentLayers';
import {
  DirectionalBenchSpec,
  buildings,
  sized,
  point,
  judgment,
  V2_RIVER_RIPPLE_PATH,
  V2_TAVERN_BENCHES,
  V2_TAVERN_BOUNDS,
  V2_TAVERN_CENTER,
  V2_TAVERN_OBSTACLES,
  V2_VILLAGE_BENCHES,
  V2_VILLAGE_BOUNDS,
  V2_VILLAGE_CENTER,
  V2_VILLAGE_CHIMNEYS,
  V2_VILLAGE_OBSTACLES,
  V2_VILLAGE_WARM_LIGHTS,
  V2_WORLD_HEIGHT,
  V2_WORLD_WIDTH,
} from './VillageV2Layout';

import layout from './map-layout.json';

export const mapLayers = [
  'Terrain',
  'Water',
  'Shadows',
  'Objects',
  'Stools',
  'Fire',
  'Lighting',
  'Weather',
  'Foreground',
] as const;
export type MapLayer = (typeof mapLayers)[number];

interface DriftObject {
  sprite: Phaser.GameObjects.Image;
  vx: number;
  minX: number;
  maxX: number;
  baseAlpha: number;
  kind: 'cloud' | 'fog';
}

interface PracticalLight {
  glow: Phaser.GameObjects.Image;
  baseAlpha: number;
  phase: number;
  nightOnly: boolean;
}

export interface WorldMapSeatLayout {
  seatId: string;
  index: number;
  x: number;
  y: number;
  standX: number;
  standY: number;
  facing: Direction8;
  facingCenter: boolean;
}

export interface WorldMapLayoutResult {
  mapId: WorldMapId;
  roomBounds: RoomBounds;
  obstacles: ObstacleEllipse[];
  seatPositions: WorldMapSeatLayout[];
  centerFocus: { x: number; y: number };
}

export class WorldEnvironmentManager {
  private scene: Phaser.Scene;
  private particles: ParticleManager;
  public readonly dayNight: DayNightController;
  public readonly ambientAudio: AmbientSoundManager;

  public currentMap: WorldMapId = 'village_day';
  public weather: WeatherConfig = { ...WORLD_MAP_DESCRIPTORS.village_day.defaultWeather };
  public quality: VFXQuality = 'HIGH';
  public reducedMotion = false;
  public lightingEnabled = true;
  public animationsEnabled = true;

  private activeObjects: Phaser.GameObjects.GameObject[] = [];
  private driftObjects: DriftObject[] = [];
  private practicalLights: PracticalLight[] = [];
  private tintableProps: Phaser.GameObjects.Image[] = [];
  private bases: Phaser.GameObjects.Image[] = [];
  private fronts: Phaser.GameObjects.Image[] = [];
  private flows: Phaser.GameObjects.Image[] = [];
  private ripples: Phaser.GameObjects.Image[] = [];
  private sun?: Phaser.GameObjects.Image;
  private flame?: Phaser.GameObjects.Image;
  private judgmentLight?: Phaser.GameObjects.Image;
  private stageProp?: Phaser.GameObjects.Image;
  private stageShadow?: Phaser.GameObjects.Image;
  private mapStageSuppressed = false;
  private victoryTintOverlay?: Phaser.GameObjects.Rectangle;
  private hiddenLayers = new Set<MapLayer>();
  private splashMs = 0;

  private campfireLight?: Phaser.GameObjects.Image;
  private campfireLightCore?: Phaser.GameObjects.Image;
  private debugOverlay?: Phaser.GameObjects.Graphics;

  private currentObstacles: ObstacleEllipse[] = [];
  private currentSeats: WorldMapSeatLayout[] = [];
  private currentBenchSpecs: DirectionalBenchSpec[] = [];
  private stoolBySeat = new Map<string, Phaser.GameObjects.Image>();
  /** Per-seat stool opacity (Seat & Ghost memorials). Survives map rebuilds. */
  private seatPropAlpha = new Map<string, number>();
  /** Seats currently rendered by a one-piece DTL Seating V3 composite PNG (separate stool stays hidden). */
  private compositeSeatedIds = new Set<string>();
  private propTint = 0xffffff;
  private currentBounds: RoomBounds = { ...V2_VILLAGE_BOUNDS };

  private showDebugCollisions = false;
  private showDebugSeats = false;
  private weatherTimerMs = 0;
  private smokeTimerMs = 0;
  private elapsedSec = 0;
  private campfirePos: { x: number; y: number } | null = null;
  private chimneyPositions: Array<{ x: number; y: number }> = [];

  public readonly worldWidth = V2_WORLD_WIDTH;
  public readonly worldHeight = V2_WORLD_HEIGHT;
  public readonly centerCx = V2_VILLAGE_CENTER.x;
  public readonly centerCy = V2_VILLAGE_CENTER.y;

  constructor(scene: Phaser.Scene, particles = new ParticleManager(scene, 96)) {
    this.scene = scene;
    this.particles = particles;
    this.particles.enabled = true;
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.particles.destroy());
    this.dayNight = new DayNightController();
    this.ambientAudio = new AmbientSoundManager();
  }

  public setQuality(q: VFXQuality): void {
    this.quality = q;
    this.particles.setQuality(q);
  }

  public setReducedMotion(enabled: boolean): void {
    this.reducedMotion = enabled;
    if (enabled) this.particles.clearAll();
  }

  public setLightingEnabled(enabled: boolean): void {
    this.lightingEnabled = enabled;
    this.applyLightingImmediate();
  }

  public setAnimationsEnabled(enabled: boolean): void {
    this.animationsEnabled = enabled;
    if (!enabled) this.particles.clearAll();
  }

  public isLayerVisible(layer: MapLayer) {
    return !this.hiddenLayers.has(layer);
  }

  public setLayerVisible(layer: MapLayer, visible: boolean) {
    if (visible) this.hiddenLayers.delete(layer);
    else this.hiddenLayers.add(layer);
    for (const obj of this.activeObjects)
      if (obj.getData('layer') === layer) {
        (obj as Phaser.GameObjects.Image).setVisible(visible);
      }
    if (this.mapStageSuppressed) {
      this.stageProp?.setVisible(false);
      this.stageShadow?.setVisible(false);
    }
    if (layer === 'Stools') {
      this.syncStoolVisibility();
    }
    if (!visible) this.particles.clearAll();
  }

  /**
   * Temporarily suppresses the background village's angled stage prop while the focused
   * Judgment Scene V1 cutaway displays the centered gallows stage, preventing overlapping props.
   */
  public setMapStageVisible(visible: boolean): void {
    this.mapStageSuppressed = !visible;
    const objectsVisible = this.isLayerVisible('Objects');
    const shadowsVisible = this.isLayerVisible('Shadows');
    this.stageProp?.setVisible(visible && objectsVisible);
    this.stageShadow?.setVisible(visible && shadowsVisible);
    if (!visible) {
      this.judgmentLight?.setAlpha(0);
    } else {
      this.applyLightingImmediate();
    }
  }

  public getParticleCount() {
    return this.particles.getActiveCount();
  }

  /** Cool moonlight with warm fill near the fire. Nameplates stay neutral. */
  public lightCharacter(actor: Character) {
    const state = this.dayNight.getState();
    const night =
      this.bases.length && this.lightingEnabled && this.isLayerVisible('Lighting')
        ? state.nightBaseAlpha * Math.min(1, this.dayNight.ambientScale)
        : 0;
    if (!night) {
      actor.setBodyTint(0xffffff);
      return;
    }
    const dx = actor.x - this.centerCx,
      dy = (actor.y - this.centerCy) * 1.7;
    const warmth = Math.max(0, 1 - Math.hypot(dx, dy) / 445) * this.dayNight.campfireScale;
    actor.setBodyTint(
      rgbToHex({
        r: Math.min(255, Math.round(255 + night * (-63 + warmth * 108))),
        g: Math.min(255, Math.round(255 + night * (-56 + warmth * 49))),
        b: Math.round(255 - night * (13 + warmth * 43)),
      }),
    );
  }

  public getSeats() {
    return this.currentSeats;
  }

  /** Stool sprite geometry of the current map (graves replace stools at exactly this spot). */
  public getBenchSpec(seatId: string): DirectionalBenchSpec | undefined {
    return this.currentBenchSpecs.find((b) => b.seatId === seatId);
  }

  /** Fades one stool prop (a seat holds exactly one final prop: empty stool, V3 composite, or grave). */
  public setSeatPropAlpha(seatId: string, alpha: number): void {
    const a = Phaser.Math.Clamp(alpha, 0, 1);
    if (a >= 1) this.seatPropAlpha.delete(seatId);
    else this.seatPropAlpha.set(seatId, a);
    this.syncStoolVisibility();
  }

  /**
   * DTL Seating V3 atomic single-branch stool visibility:
   * Hides the separate wooden stool for every seat currently rendered by a one-piece
   * composite V3 sprite (character + stool baked together), preventing duplicate stools.
   */
  public setCompositeSeatedIds(seatIds: ReadonlySet<string>): void {
    this.compositeSeatedIds = new Set(seatIds);
    this.syncStoolVisibility();
  }

  private syncStoolVisibility(): void {
    const layerShown = this.isLayerVisible('Stools');
    for (const [id, img] of this.stoolBySeat) {
      const alpha = this.seatPropAlpha.get(id) ?? 1;
      const hiddenByComposite = this.compositeSeatedIds.has(id);
      img.setAlpha(alpha);
      img.setVisible(layerShown && !hiddenByComposite && alpha > 0.001);
    }
  }

  /** Lists seatIds whose separate empty wooden stool prop is currently visible (telemetry & verification). */
  public getVisibleStoolIds(): string[] {
    const out: string[] = [];
    for (const [id, img] of this.stoolBySeat) {
      if (img.visible && img.alpha > 0.01) out.push(id);
    }
    return out;
  }

  public resetSeatProps(): void {
    this.seatPropAlpha.clear();
    this.compositeSeatedIds.clear();
    this.syncStoolVisibility();
  }

  /** Current time-of-day tint applied to world props. */
  public getPropTint(): number {
    return this.propTint;
  }

  public setWeather(partial: Partial<WeatherConfig>): void {
    this.weather = { ...this.weather, ...partial };
  }

  public setDebugVisualization(opts: { collisions?: boolean; seats?: boolean }): void {
    if (opts.collisions !== undefined) this.showDebugCollisions = opts.collisions;
    if (opts.seats !== undefined) this.showDebugSeats = opts.seats;
    this.redrawDebugOverlay();
  }

  public getActiveObjectCount(): number {
    return this.activeObjects.length;
  }

  public getLayerCount(): number {
    return mapLayers.length;
  }

  /**
   * Switches seamlessly between all Werewolf maps.
   * Moving between Daytime Village, Nighttime Village, Dawn Reveal, Judgment State,
   * and Victory Village preserves the EXACT same physical village layout, bench
   * coordinates, and camera perspective with ZERO layout shift!
   */
  public loadMap(mapId: WorldMapId, immediateTransition = false): WorldMapLayoutResult {
    this.presentation?.cancel();
    if (mapId === 'classic') {
      this.currentMap = 'classic';
      this.clearMapObjects();
      return {
        mapId: 'classic',
        roomBounds: { minX: 96, maxX: 1184, minY: 138, maxY: 680 },
        obstacles: [{ cx: 640, cy: 430, rx: 190, ry: 110 }],
        seatPositions: [],
        centerFocus: { x: 640, y: 430 },
      };
    }

    const prevDesc = WORLD_MAP_DESCRIPTORS[this.currentMap];
    const nextDesc = WORLD_MAP_DESCRIPTORS[mapId];
    const keepSharedVillage =
      this.activeObjects.length > 0 &&
      Boolean(this.bases[0]) &&
      prevDesc.usesSharedVillageLayout &&
      nextDesc.usesSharedVillageLayout;

    this.currentMap = mapId;
    this.weather = { ...nextDesc.defaultWeather };

    if (immediateTransition) {
      this.dayNight.setPhaseImmediate(nextDesc.defaultPhase);
    } else {
      this.dayNight.transitionTo(nextDesc.defaultPhase, 1200);
    }

    this.ambientAudio.syncToMap(mapId, nextDesc.defaultPhase);

    if (!keepSharedVillage) {
      this.clearMapObjects();
      if (mapId === 'lobby') {
        this.buildMap01TavernLobby();
      } else if (nextDesc.usesSharedVillageLayout) {
        this.buildSharedVillage();
      } else if (mapId === 'spirit_forest') {
        this.buildMap06SpiritForest();
      }
    }

    if (nextDesc.usesSharedVillageLayout) {
      this.configureVillageState(mapId);
    }

    this.redrawDebugOverlay();
    this.applyLightingImmediate();

    const centerFocus =
      mapId === 'lobby'
        ? { x: V2_TAVERN_CENTER.x, y: V2_TAVERN_CENTER.y }
        : { x: V2_VILLAGE_CENTER.x, y: V2_VILLAGE_CENTER.y };

    return {
      mapId,
      roomBounds: { ...this.currentBounds },
      obstacles: [...this.currentObstacles],
      seatPositions: [...this.currentSeats],
      centerFocus,
    };
  }

  public transitionTimeOfDay(phase: TimeOfDayPhase, durationMs = 1500): void {
    if (this.bases.length) {
      const id =
        phase === 'sunset'
          ? 'judgment_plaza'
          : phase === 'night'
            ? 'village_night'
            : phase === 'dawn'
              ? 'village_dawn'
              : 'village_day';
      this.weather = { ...WORLD_MAP_DESCRIPTORS[id].defaultWeather };
    }
    this.dayNight.transitionTo(phase, durationMs);
    this.ambientAudio.syncToMap(this.currentMap, phase);
  }

  private track<T extends Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Visible>(
    obj: T,
    layer?: MapLayer,
  ): T {
    if (layer) {
      obj.setData('layer', layer);
      obj.setVisible(this.isLayerVisible(layer));
    }
    this.activeObjects.push(obj);
    return obj;
  }

  private placeImg(
    key: string,
    x: number,
    y: number,
    scale = 1,
    depth?: number,
    originY = 0.9,
  ): Phaser.GameObjects.Image | null {
    if (!this.scene.textures.exists(key)) return null;
    const img = this.scene.add.image(x, y, key).setOrigin(0.5, originY).setScale(scale);
    img.setDepth(depth ?? ENV_DEPTH.Y_SORT_OFFSET + y);
    return this.track(img, depth && depth >= ENV_DEPTH.WEATHER - 30 ? 'Weather' : 'Objects');
  }

  private clearMapObjects(): void {
    for (const obj of this.activeObjects) {
      obj.destroy();
    }
    this.activeObjects = [];
    this.driftObjects = [];
    this.practicalLights = [];
    this.tintableProps = [];
    this.currentBenchSpecs = [];
    this.stoolBySeat.clear();
    this.compositeSeatedIds.clear();
    this.flows = [];
    this.ripples = [];
    this.bases = [];
    this.fronts = [];
    this.sun = undefined;
    this.flame = undefined;
    this.judgmentLight = undefined;
    this.stageProp = undefined;
    this.stageShadow = undefined;
    this.particles.clearAll();
    this.victoryTintOverlay = undefined;
    this.campfireLight = undefined;
    this.campfireLightCore = undefined;
    this.debugOverlay = undefined;
    this.campfirePos = null;
    this.chimneyPositions = [];
    this.currentObstacles = [];
    this.currentSeats = [];
  }

  private createBaseImage(key: string, depth: number, alpha = 1, layer: MapLayer = 'Terrain') {
    return this.track(
      this.scene.add
        .image(this.worldWidth / 2, this.worldHeight / 2, key)
        .setDisplaySize(this.worldWidth, this.worldHeight)
        .setDepth(depth)
        .setAlpha(alpha),
      layer,
    );
  }

  private addSoftGlow(
    x: number,
    y: number,
    diameter: number,
    tint: number,
    alpha: number,
    depth: number,
  ): Phaser.GameObjects.Image {
    const key = this.scene.textures.exists('vfx_glow') ? 'vfx_glow' : 'vfx_dust';
    return this.track(
      this.scene.add
        .image(x, y, key)
        .setDisplaySize(diameter, diameter)
        .setTint(tint)
        .setAlpha(alpha)
        .setDepth(depth)
        .setBlendMode(Phaser.BlendModes.ADD),
      'Lighting',
    );
  }

  private addPracticalLight(x: number, y: number, radius: number, baseAlpha: number, nightOnly = true): void {
    const glow = this.addSoftGlow(x, y, radius * 2.4, 0xfbbf24, 0, ENV_DEPTH.LIGHTING + 4);
    this.practicalLights.push({
      glow,
      baseAlpha: baseAlpha * 1.15,
      phase: x * 0.07 + y * 0.05,
      nightOnly,
    });
  }

  private shadow(x: number, y: number, w: number, h: number): Phaser.GameObjects.Image {
    return this.track(
      this.scene.add
        .image(x, y, 'vfx_glow')
        .setTint(0x100d18)
        .setDisplaySize(w, h)
        .setAlpha(0.78)
        .setDepth(ENV_DEPTH.BUILDING_SHADOWS),
      'Shadows',
    );
  }

  private placeDirectionalBenches(specs: readonly DirectionalBenchSpec[], tint = 0xffffff): void {
    this.currentBenchSpecs = specs.map((b) => ({ ...b }));
    this.currentSeats = specs.map((b) => {
      this.shadow(b.spriteX, b.spriteBottomY - 5, b.spriteW * 1.48, b.spriteH * 0.65);
      const img = this.track(
        this.scene.add
          .image(b.spriteX, b.spriteY, b.textureKey)
          .setDisplaySize(b.spriteW, b.spriteH)
          .setDepth(ENV_DEPTH.Y_SORT_OFFSET + b.spriteBottomY - 2)
          .setTint(tint)
          .setAlpha(this.seatPropAlpha.get(b.seatId) ?? 1),
        'Stools',
      );
      this.stoolBySeat.set(b.seatId, img);
      this.tintableProps.push(img);
      return {
        seatId: b.seatId,
        index: b.index,
        x: b.sitX,
        y: b.sitY,
        standX: b.standX,
        standY: b.standY,
        facing: b.facing,
        facingCenter: true,
      };
    });
    this.syncStoolVisibility();
  }

  private buildSharedVillage(): void {
    this.currentBounds = { ...V2_VILLAGE_BOUNDS };
    this.currentObstacles = [...V2_VILLAGE_OBSTACLES];
    for (const [index, id] of ['day', 'dawn', 'night'].entries()) {
      const alpha = index === 0 ? 1 : 0;
      this.bases.push(this.createBaseImage('map_' + id, ENV_DEPTH.GROUND + index, alpha));
      this.fronts.push(
        this.createBaseImage('map_' + id + '-front', ENV_DEPTH.FOREGROUND + index, alpha, 'Foreground'),
      );
    }
    const bridge = sized(layout.bridge);
    for (const id of ['bridge', 'rail']) {
      const rail = id === 'rail';
      const layer = this.track(
        this.scene.add
          .image(bridge.x, bridge.y, 'map_' + id)
          .setOrigin(0.5, 1)
          .setDisplaySize(bridge.w, bridge.h)
          .setDepth(rail ? ENV_DEPTH.FOREGROUND : ENV_DEPTH.LOW_DECOR),
        rail ? 'Foreground' : 'Objects',
      );
      this.tintableProps.push(layer);
    }

    const falls = sized(layout.waterfall);
    const waterfall = this.track(
      this.scene.add
        .image(falls.x, falls.y, 'map_waterfall')
        .setOrigin(0.5, 1)
        .setDisplaySize(falls.w, falls.h)
        .setDepth(ENV_DEPTH.RIVER),
      'Water',
    );
    this.tintableProps.push(waterfall);
    // Two moving strips of highlights over the fixed lips of the falls.
    for (const [y, h] of [
      [30, 77],
      [145, 115],
    ]) {
      const flow = this.track(
        this.scene.add
          .image(falls.x, falls.y, 'map_waterfall')
          .setOrigin(0.5, 1)
          .setDisplaySize(falls.w, falls.h)
          .setCrop(0, y, 373, h)
          .setDepth(ENV_DEPTH.RIVER + 1)
          .setBlendMode(Phaser.BlendModes.ADD),
        'Water',
      );
      this.flows.push(flow);
    }
    for (const [index, wp] of V2_RIVER_RIPPLE_PATH.entries()) {
      const sprite = this.track(
        this.scene.add
          .image(wp.x, wp.y, 'env_effects_water_ripple')
          .setScale(0.28 + index * 0.029)
          .setDepth(ENV_DEPTH.RIVER + 2)
          .setAlpha(0.34),
        'Water',
      );
      this.ripples.push(sprite);
    }

    for (const obj of buildings) {
      const pit = obj.id === 'pit';
      const depth = ENV_DEPTH.Y_SORT_OFFSET + (obj.id === 'stage' ? judgment.y - 2 : obj.ground);
      const sh = this.shadow(obj.x, obj.y - obj.h * 0.085, obj.w * 1.5, obj.h * (pit ? 1.5 : 0.46));
      const prop = this.track(
        this.scene.add
          .image(obj.x, obj.y, 'map_' + obj.id)
          .setOrigin(0.5, 1)
          .setDisplaySize(obj.w, obj.h)
          .setDepth(depth),
        'Objects',
      );
      this.tintableProps.push(prop);
      if (obj.id === 'stage') {
        this.stageProp = prop;
        this.stageShadow = sh;
        if (this.mapStageSuppressed) {
          prop.setVisible(false);
          sh.setVisible(false);
        }
      }
    }
    this.placeDirectionalBenches(V2_VILLAGE_BENCHES);
    const f = sized(layout.flame);
    this.campfirePos = { x: f.x, y: f.y };
    this.flame = this.track(
      this.scene.add
        .image(f.x, f.y, 'map_flames', 0)
        .setOrigin(0.5, 351 / 380)
        .setDisplaySize((f.w * 320) / 380, f.h)
        .setDepth(ENV_DEPTH.Y_SORT_OFFSET + V2_VILLAGE_CENTER.y + 8),
      'Fire',
    );
    this.campfireLight = this.addSoftGlow(f.x, f.y, 400, 0xff9329, 0, ENV_DEPTH.LIGHTING + 2);
    this.campfireLight.setDisplaySize(490, 270);
    this.campfireLightCore = this.addSoftGlow(f.x, f.y - 15, 185, 0xffbb4d, 0, ENV_DEPTH.LIGHTING + 3);
    this.judgmentLight = this.addSoftGlow(
      judgment.x,
      judgment.y - 25,
      230,
      0xffb954,
      0,
      ENV_DEPTH.LIGHTING + 2,
    );
    this.sun = this.track(
      this.scene.add
        .image(74, 65, 'env_effects_sunlight_ray')
        .setScale(1.4)
        .setDepth(ENV_DEPTH.LIGHTING)
        .setBlendMode(Phaser.BlendModes.ADD),
      'Lighting',
    );
    for (const p of V2_VILLAGE_WARM_LIGHTS) this.addPracticalLight(p.x, p.y, 31, 0.42);
    this.victoryTintOverlay = this.track(
      this.scene.add
        .rectangle(this.worldWidth / 2, this.worldHeight / 2, this.worldWidth, this.worldHeight, 0x7f1d1d, 0)
        .setDepth(ENV_DEPTH.LIGHTING + 1)
        .setBlendMode(Phaser.BlendModes.MULTIPLY),
      'Lighting',
    );
    // Layer 14: Subtle soft drifting clouds & low river/valley mist (ZERO harsh beams!)
    for (let i = 0; i < 3; i++) {
      const cl = this.placeImg(
        'env_effects_cloud_puff',
        180 + i * 420,
        44 + (i % 2) * 26,
        0.72 + (i % 2) * 0.14,
        ENV_DEPTH.WEATHER - 30,
        0.5,
      );
      if (cl) {
        cl.setAlpha(0.26);
        this.driftObjects.push({
          sprite: cl,
          vx: 8 + i * 2.5,
          minX: -140,
          maxX: 1420,
          baseAlpha: 0.26,
          kind: 'cloud',
        });
      }
    }

    for (let i = 0; i < 4; i++) {
      const fog = this.placeImg(
        'env_effects_fog_bank',
        180 + i * 320,
        245 + (i % 2) * 330,
        1.35,
        ENV_DEPTH.WEATHER - 12,
        0.5,
      );
      if (fog) {
        fog.setAlpha(0);
        this.driftObjects.push({
          sprite: fog,
          vx: (i % 2 === 0 ? 1 : -1) * (10 + i * 2),
          minX: -180,
          maxX: 1460,
          baseAlpha: 0.26,
          kind: 'fog',
        });
      }
    }

    this.chimneyPositions = [...V2_VILLAGE_CHIMNEYS];
    this.debugOverlay = this.track(this.scene.add.graphics().setDepth(ENV_DEPTH.WORLD_UI + 20));
  }

  private configureVillageState(mapId: WorldMapId): void {
    if (this.victoryTintOverlay) {
      if (mapId === 'victory_werewolf') {
        this.victoryTintOverlay.setFillStyle(0x7f1d1d, 0.28);
      } else if (mapId === 'victory_neutral') {
        this.victoryTintOverlay.setFillStyle(0x4c1d95, 0.22);
      } else {
        this.victoryTintOverlay.setFillStyle(0x000000, 0);
      }
    }
  }

  private buildMap01TavernLobby(): void {
    this.currentBounds = { ...V2_TAVERN_BOUNDS };
    this.currentObstacles = [...V2_TAVERN_OBSTACLES];
    this.createBaseImage('map_lobby', ENV_DEPTH.GROUND);
    this.createBaseImage('map_lobby-front', ENV_DEPTH.FOREGROUND, 1, 'Foreground');
    this.placeDirectionalBenches(V2_TAVERN_BENCHES);
    for (const p of layout.lobby.lights.map(point)) this.addPracticalLight(p.x, p.y, 40, 0.31, false);
    const hearth = point(layout.lobby.hearth);
    this.campfirePos = hearth;
    this.campfireLight = this.addSoftGlow(hearth.x, hearth.y, 180, 0xff9224, 0.2, ENV_DEPTH.LIGHTING + 2);
    this.flame = this.track(
      this.scene.add
        .image(hearth.x, hearth.y, 'map_flames', 0)
        .setOrigin(0.5, 351 / 380)
        .setDisplaySize(78, 93)
        .setAlpha(0.78)
        .setDepth(ENV_DEPTH.GROUND + 3),
      'Fire',
    );
    this.debugOverlay = this.track(this.scene.add.graphics().setDepth(ENV_DEPTH.WORLD_UI + 20));
  }

  private buildMap06SpiritForest(): void {
    this.currentBounds = { minX: 78, maxX: 1202, minY: 160, maxY: 678 };
    this.createBaseImage('map_v2_spirit_forest', ENV_DEPTH.GROUND, 1);

    // Ethereal glowing spirit trees framing the clearing perimeter
    const spiritTrees: Array<[number, number, number]> = [
      [158, 306, 0.76],
      [1122, 306, 0.76],
      [126, 560, 0.8],
      [1156, 560, 0.8],
    ];
    for (const [x, y, s] of spiritTrees) {
      const tr = this.placeImg('env_nature_spirit_tree_glow', x, y, s, ENV_DEPTH.Y_SORT_OFFSET + y, 0.92);
      if (tr) {
        tr.setAlpha(0.92);
      }
    }

    for (const [mx, my] of [
      [310, 412],
      [965, 412],
      [320, 610],
      [950, 610],
    ]) {
      this.placeImg('env_nature_mushrooms_glowing', mx, my, 0.78, ENV_DEPTH.Y_SORT_OFFSET + my, 0.9);
    }

    // Soft cyan pond aura and moonlit seats
    this.track(
      this.scene.add
        .ellipse(V2_VILLAGE_CENTER.x, V2_VILLAGE_CENTER.y, 260, 130, 0x38bdf8, 0.16)
        .setDepth(ENV_DEPTH.LOW_DECOR + 6)
        .setBlendMode(Phaser.BlendModes.ADD),
    );

    this.placeDirectionalBenches(V2_VILLAGE_BENCHES, 0x99d6f2);
    this.currentObstacles = [{ cx: V2_VILLAGE_CENTER.x, cy: V2_VILLAGE_CENTER.y, rx: 112, ry: 56 }];
    this.debugOverlay = this.track(this.scene.add.graphics().setDepth(ENV_DEPTH.WORLD_UI + 20));
  }

  // =========================================================================
  // CINEMATIC SEQUENCES (MAP 04 DAWN REVEAL & MAP 05 JUDGMENT)
  // =========================================================================

  /**
   * Symbolic Non-Graphic Night Elimination Sequence:
   * Soft light above player, translucent silhouette, gently rising spirit orb,
   * authorized announcement (never exposes attacker or hidden role).
   */
  public playDawnEliminationReveal(target: Character, announcementVi: string): void {
    const beam = this.scene.add
      .image(target.x, target.y - 78, 'vfx_glow')
      .setDisplaySize(96, 210)
      .setTint(0xfef3c7)
      .setAlpha(0)
      .setDepth(ENV_DEPTH.LIGHTING + 12)
      .setBlendMode(Phaser.BlendModes.ADD);

    this.scene.tweens.add({
      targets: beam,
      alpha: 0.34,
      duration: 600,
      yoyo: true,
      hold: 1300,
      onComplete: () => beam.destroy(),
    });

    this.scene.tweens.add({
      targets: target,
      alpha: 0.36,
      duration: 950,
      ease: 'Sine.easeInOut',
    });

    const spirit = this.scene.add
      .image(target.x, target.y - 68, 'vfx_glow')
      .setTint(0xbae6fd)
      .setScale(0.72)
      .setDepth(ENV_DEPTH.WEATHER + 10)
      .setBlendMode(Phaser.BlendModes.ADD);
    const halo = this.scene.add
      .image(target.x, target.y - 68, 'vfx_glow')
      .setTint(0x38bdf8)
      .setScale(1.4)
      .setDepth(ENV_DEPTH.WEATHER + 9)
      .setBlendMode(Phaser.BlendModes.ADD);

    this.scene.tweens.add({
      targets: [spirit, halo],
      y: target.y - 220,
      alpha: 0,
      scale: 0.55,
      duration: 2100,
      ease: 'Sine.easeIn',
      onComplete: () => {
        spirit.destroy();
        halo.destroy();
      },
    });

    this.announcement(target, announcementVi, '#fef3c7');
    this.scene.time.delayedCall(2800, () => {
      if (target.active) target.setAlpha(1);
    });
  }

  private presentation?: { actor: Character; cancel: () => void };

  public isPresenting(actor: Character) {
    return this.presentation?.actor === actor;
  }

  public playJudgmentSequence(
    actor: Character,
    observers: Character[],
    isEliminated: boolean,
    resultText: string,
  ): void {
    this.presentation?.cancel();
    if (!this.bases.length || !actor.active || actor.isAligningSeat) return;
    const home = { x: actor.x, y: actor.y },
      seated = actor.stateMachine.isSeated;
    const seat = this.currentSeats.find((s) => s.seatId === actor.seatId);
    const exit = seat ? { x: seat.standX, y: seat.standY } : home;
    const stairs = layout.stairs.map(point);
    const route = walkingRoute(exit, stairs[0], this.currentBounds, this.currentObstacles);
    if (!route.length) return;
    const path = [home, exit, ...route, ...stairs.slice(1), judgment];
    const lengths = path.map((p, i) =>
      i ? Math.hypot(p.x - path[i - 1].x, (p.y - path[i - 1].y) / 0.6) : 0,
    );
    const distance = lengths.reduce((a, b) => a + b);
    const facing = new Map([...observers, actor].map((o) => [o, o.direction]));
    const cam = this.scene.cameras.main;
    const zoom = cam.zoom,
      scrollX = cam.scrollX,
      scrollY = cam.scrollY;
    const travel = { distance: 0 };
    let timer: Phaser.Time.TimerEvent | undefined;
    const cancel = () => {
      this.scene.tweens.killTweensOf(travel);
      timer?.remove();
      cam.panEffect.reset();
      cam.zoomEffect.reset();
      cam.setZoom(zoom).setScroll(scrollX, scrollY);
      if (actor.active) {
        actor.setPosition(home.x, home.y).setAlpha(1);
        actor.playDirectAnimation(seated ? 'campfire_sitting' : 'idle');
      }
      for (const [o, dir] of facing)
        if (o.active) {
          o.lookAtPlayer(null);
          o.setDirection(dir);
        }
      this.presentation = undefined;
    };
    this.presentation = { actor, cancel };
    actor.stateMachine.transition('WALK', { animation: 'walking', force: true });
    this.scene.tweens.add({
      targets: travel,
      distance,
      duration: this.reducedMotion ? 1 : Math.max(500, distance * 4.6),
      onUpdate: () => {
        if (!actor.active) return cancel();
        let d = travel.distance;
        for (let i = 1; i < path.length; i++) {
          if (d > lengths[i] || !lengths[i]) {
            d -= lengths[i];
            continue;
          }
          const p = path[i - 1],
            dx = path[i].x - p.x,
            dy = path[i].y - p.y;
          actor.setDirection(vectorToDirection8(dx, dy / 0.6));
          actor.setPosition(p.x + (dx * d) / lengths[i], p.y + (dy * d) / lengths[i]);
          break;
        }
        for (const o of observers)
          if (o !== actor && o.active) {
            o.lookAtPlayer(actor);
            o.setDirection(vectorToDirection8(actor.x - o.x, actor.y - o.y));
          }
      },
      onComplete: () => {
        if (!actor.active) return cancel();
        actor.setPosition(judgment.x, judgment.y);
        actor.stateMachine.transition('IDLE', { force: true });
        actor.setDirection('south');
        if (!this.reducedMotion) {
          const targetZoom = zoom * 1.24;
          // Keep the west edge in frame when focusing the raised stage.
          cam.pan((scrollX + cam.width / 2) / 1.24, scrollY + cam.height / 2, 480, 'Sine.easeInOut');
          cam.zoomTo(targetZoom, 480, 'Sine.easeInOut');
        }
        if (isEliminated) this.playDawnEliminationReveal(actor, resultText);
        else this.announcement(actor, resultText, '#bbf7d0');
        timer = this.scene.time.delayedCall(2950, cancel);
      },
    });
  }

  private announcement(actor: Character, text: string, color: string) {
    const label = this.scene.add
      .text(actor.x, Math.max(30, actor.y - 143), text, {
        fontFamily: 'system-ui, sans-serif',
        fontSize: '14px',
        fontStyle: 'bold',
        color,
        backgroundColor: 'rgba(15,23,42,.9)',
        padding: { x: 12, y: 7 },
        wordWrap: { width: 400 },
        align: 'center',
      })
      .setOrigin(0.5)
      .setDepth(ENV_DEPTH.WORLD_UI + 10);
    label.x = Phaser.Math.Clamp(label.x, label.width / 2 + 10, this.worldWidth - label.width / 2 - 10);
    this.scene.time.delayedCall(2800, () => label.destroy());
  }

  private applyLightingImmediate(): void {
    const st = this.dayNight.update(0);
    this.syncVisualLighting(st);
  }

  private syncVisualLighting(st: ReturnType<DayNightController['update']>): void {
    const ambient = this.lightingEnabled ? Math.min(1, this.dayNight.ambientScale) : 0;
    const night = ambient * st.nightBaseAlpha;
    const dawn = ambient * st.dawnBaseAlpha;
    // Source-over compositing would otherwise leak day into night-to-dawn.
    for (const plates of [this.bases, this.fronts]) {
      plates[1]?.setAlpha(Math.min(1, dawn / Math.max(0.0001, 1 - night)));
      plates[2]?.setAlpha(night);
    }
    this.sun?.setAlpha(this.weather.sunRays && this.lightingEnabled ? st.sunRayAlpha * 0.35 : 0);
    this.judgmentLight?.setAlpha(
      !this.mapStageSuppressed && this.currentMap === 'judgment_plaza' && this.lightingEnabled ? 0.33 : 0
    );

    if (this.bases[0]) {
      const nMix = night;
      const dMix = dawn;
      const r = Math.round(255 * (1 - nMix * 0.39) * (1 + dMix * 0.02));
      const g = Math.round(255 * (1 - nMix * 0.35) * (1 - dMix * 0.05));
      const b = Math.round(255 * (1 - nMix * 0.1) * (1 - dMix * 0.1));
      const propTint = rgbToHex({
        r: Math.min(255, r),
        g: Math.min(255, g),
        b: Math.min(255, b),
      });
      this.propTint = propTint;
      for (const prop of this.tintableProps) {
        if (prop.active) prop.setTint(propTint);
      }
    }

    // 4. Soft practical warm lights (cottage windows, street lantern, tavern sconces)
    for (const l of this.practicalLights) {
      if (!this.lightingEnabled) {
        l.glow.setAlpha(0);
        continue;
      }
      const flicker =
        !this.animationsEnabled || this.reducedMotion
          ? 1
          : 0.92 + Math.sin(this.elapsedSec * 4.5 + l.phase) * 0.08;
      const weight = l.nightOnly ? st.windowGlowAlpha : 1;
      l.glow.setAlpha(l.baseAlpha * weight * flicker);
    }

    // 5. Breathing warm campfire clearing glow
    const fireLit = this.lightingEnabled && this.isLayerVisible('Fire') && this.dayNight.campfireScale > 0;
    if (this.campfireLight) {
      const flicker =
        !this.animationsEnabled || this.reducedMotion ? 0 : Math.sin(this.elapsedSec * 8.2) * 0.025;
      const base = this.currentMap === 'lobby' ? 0.16 : 0.4 * st.campfireGlowAlpha;
      this.campfireLight.setAlpha(fireLit ? Math.max(0, base + flicker) : 0);
    }
    if (this.campfireLightCore) {
      const flicker =
        !this.animationsEnabled || this.reducedMotion ? 0 : Math.cos(this.elapsedSec * 11.4) * 0.025;
      this.campfireLightCore.setAlpha(fireLit ? Math.max(0, 0.34 * st.campfireGlowAlpha + flicker) : 0);
    }

    // 6. Soft drifting clouds, mist, and river shimmer tinted by time of day
    for (const d of this.driftObjects) {
      if (d.kind === 'fog') {
        d.sprite.setAlpha(this.weather.fog && this.animationsEnabled ? st.fogAlpha * 0.85 : 0);
        d.sprite.setTint(st.dawnBaseAlpha > 0.5 ? 0xfde4d0 : 0xc7d2fe);
      } else if (d.kind === 'cloud') {
        d.sprite.setAlpha(
          this.weather.clouds && this.animationsEnabled ? d.baseAlpha * (1 - st.nightBaseAlpha * 0.5) : 0,
        );
        d.sprite.setTint(st.dawnBaseAlpha > 0.5 ? 0xffdfc4 : st.nightBaseAlpha > 0.5 ? 0x64748b : 0xffffff);
      }
    }
  }

  private redrawDebugOverlay(): void {
    if (!this.debugOverlay) return;
    const g = this.debugOverlay;
    g.clear();

    if (this.showDebugCollisions) {
      g.lineStyle(2, 0xef4444, 0.9);
      g.strokeRect(
        this.currentBounds.minX,
        this.currentBounds.minY,
        this.currentBounds.maxX - this.currentBounds.minX,
        this.currentBounds.maxY - this.currentBounds.minY,
      );
      if (this.currentBounds.walkable) g.strokePoints(this.currentBounds.walkable, true);
      g.fillStyle(0xef4444, 0.16);
      for (const obs of this.currentObstacles) {
        g.fillEllipse(obs.cx, obs.cy, obs.rx * 2, obs.ry * 2);
        g.strokeEllipse(obs.cx, obs.cy, obs.rx * 2, obs.ry * 2);
      }
    }

    if (this.showDebugSeats) {
      g.lineStyle(2, 0x22c55e, 0.95);
      g.fillStyle(0x22c55e, 0.24);
      for (const seat of this.currentSeats) {
        g.lineBetween(seat.x, seat.y, seat.standX, seat.standY);
        g.strokeCircle(seat.standX, seat.standY, 4);
        g.fillCircle(seat.x, seat.y - 23, 5);
        g.fillCircle(seat.x, seat.y, 16);
        g.strokeCircle(seat.x, seat.y, 16);
      }
    }
  }

  private animateWater(deltaMs: number, night: number, dawn: number) {
    if (!this.flows.length || !this.isLayerVisible('Water')) return;
    const falls = sized(layout.waterfall);
    for (const [i, flow] of this.flows.entries()) {
      const t = (this.elapsedSec * 2.3 + i * 0.5) % 1;
      flow.setPosition(falls.x - 2 * t, falls.y + 5 * t).setAlpha(0.27 * Math.sin(t * Math.PI));
    }
    this.splashMs += deltaMs;
    if (this.splashMs > (this.quality === 'LOW' ? 390 : 110)) {
      this.splashMs = 0;
      this.particles.spawn({
        texture: 'vfx_dust',
        x: falls.x - 10 + Math.random() * 28,
        y: falls.y - 8,
        vx: Math.random() * 35 - 12,
        vy: -24 - Math.random() * 29,
        gravityY: 175,
        scaleStart: 0.17,
        scaleEnd: 0.05,
        alphaStart: 0.85,
        alphaEnd: 0,
        lifetimeMs: 530,
        depth: ENV_DEPTH.RIVER + 3,
        blendMode: 'add',
      });
    }
    for (const [i, r] of this.ripples.entries()) {
      const start = V2_RIVER_RIPPLE_PATH[i],
        end = V2_RIVER_RIPPLE_PATH[i + 1];
      const t = (this.elapsedSec * (0.41 - i * 0.014) + i * 0.63) % 1;
      const dx = end ? end.x - start.x : -18,
        dy = end ? end.y - start.y : 18;
      r.setPosition(start.x + dx * t, start.y + dy * t)
        .setRotation(-Math.atan2(dx, dy) * 0.33)
        .setTint(night > 0.5 ? 0xbceaff : dawn > 0.5 ? 0xffe2ab : 0xffffff)
        .setAlpha((0.32 + night * 0.23) * Math.sin(t * Math.PI));
    }
  }

  public update(deltaMs: number): void {
    const dt = Math.min(deltaMs, 50) / 1000;
    if (this.animationsEnabled) this.elapsedSec += dt;

    // 1. Update Day/Night smooth crossfade & ambient soundscape
    const lighting = this.dayNight.update(deltaMs);
    this.syncVisualLighting(lighting);
    this.ambientAudio.update(deltaMs);

    if (!this.animationsEnabled) return;

    this.particles.update(deltaMs);
    if (!this.reducedMotion) {
      this.flame?.setFrame(Math.floor(this.elapsedSec * 10) % 8);
      this.animateWater(deltaMs, lighting.nightBaseAlpha, lighting.dawnBaseAlpha);
    }

    // Drift the cloud and fog textures independently of the water.
    const motionMult = this.reducedMotion ? 0.2 : 1;
    for (const d of this.driftObjects) {
      if (!d.sprite.active) continue;
      d.sprite.x += d.vx * dt * motionMult;
      if (d.vx > 0 && d.sprite.x > d.maxX) d.sprite.x = d.minX;
      if (d.vx < 0 && d.sprite.x < d.minX) d.sprite.x = d.maxX;
    }

    // 5. Subtle campfire sparks, rising campfire smoke, and cottage chimney smoke
    this.smokeTimerMs += deltaMs;
    const smokeInterval = this.quality === 'LOW' ? 780 : this.quality === 'MEDIUM' ? 480 : 340;
    if (this.smokeTimerMs >= smokeInterval && !this.reducedMotion) {
      this.smokeTimerMs = 0;
      if (this.campfirePos && this.isLayerVisible('Fire')) {
        this.particles.spawn({
          texture: 'env_effects_fire_spark',
          x: this.campfirePos.x + (Math.random() - 0.5) * 30,
          y: this.campfirePos.y - 22,
          vx: (Math.random() - 0.5) * 14,
          vy: -38 - Math.random() * 24,
          scaleStart: 0.52,
          scaleEnd: 0.1,
          alphaStart: 0.85,
          alphaEnd: 0,
          blendMode: 'add',
          lifetimeMs: 920,
          depth: ENV_DEPTH.WEATHER + 6,
        });
        if (this.currentMap !== 'lobby') {
          this.particles.spawn({
            texture: 'env_effects_smoke_wisp',
            x: this.campfirePos.x + (Math.random() - 0.5) * 16,
            y: this.campfirePos.y - 46,
            vx: 8 + Math.random() * 10,
            vy: -24 - Math.random() * 12,
            scaleStart: 0.42,
            scaleEnd: 0.96,
            alphaStart: 0.22,
            alphaEnd: 0,
            lifetimeMs: 1500,
            depth: ENV_DEPTH.WEATHER + 2,
          });
        }
      }

      if (this.isLayerVisible('Weather'))
        for (const ch of this.chimneyPositions) {
          if (Math.random() < 0.36) {
            this.particles.spawn({
              texture: 'env_effects_smoke_wisp',
              x: ch.x,
              y: ch.y,
              vx: 11,
              vy: -20,
              scaleStart: 0.3,
              scaleEnd: 0.8,
              alphaStart: 0.2,
              alphaEnd: 0,
              lifetimeMs: 1650,
              depth: ENV_DEPTH.WEATHER + 1,
            });
          }
        }
    }

    // 6. Subtle atmospheric fireflies (night), drifting leaves (day/dawn), optional rain
    if (!this.isLayerVisible('Weather')) return;
    this.weatherTimerMs += deltaMs;
    const weatherInterval = this.quality === 'LOW' ? 620 : this.quality === 'MEDIUM' ? 360 : 240;
    if (this.weatherTimerMs >= weatherInterval && !this.reducedMotion) {
      this.weatherTimerMs = 0;
      if (
        this.weather.fireflies &&
        (lighting.fireflyIntensity > 0.15 || this.currentMap === 'spirit_forest')
      ) {
        this.particles.spawn({
          texture: 'env_effects_firefly_orb',
          x: 70 + Math.random() * 1140,
          y: 230 + Math.random() * 440,
          vx: (Math.random() - 0.5) * 16,
          vy: -6 - Math.random() * 12,
          swayAmp: 12,
          swayFreq: 1.4,
          scaleStart: 0.38,
          scaleEnd: 0.14,
          alphaStart: 0.78,
          alphaEnd: 0,
          tint: this.currentMap === 'spirit_forest' ? 0x38bdf8 : 0xfef08a,
          blendMode: 'add',
          lifetimeMs: 2100,
          depth: ENV_DEPTH.WEATHER + 12,
        });
      }

      if (this.weather.windLeaves && Math.random() < 0.45) {
        this.particles.spawn({
          texture: 'env_effects_falling_leaf',
          x: 40 + Math.random() * 1160,
          y: 120 + Math.random() * 110,
          vx: 30 + Math.random() * 20,
          vy: 22 + Math.random() * 16,
          angularVelocity: (Math.random() - 0.5) * 3.5,
          swayAmp: 12,
          swayFreq: 1.6,
          scaleStart: 0.58,
          scaleEnd: 0.44,
          alphaStart: 0.76,
          alphaEnd: 0,
          lifetimeMs: 2600,
          depth: ENV_DEPTH.WEATHER + 14,
        });
      }

      if (this.weather.rain) {
        const drops = this.quality === 'HIGH' ? 4 : 2;
        for (let i = 0; i < drops; i++) {
          this.particles.spawn({
            texture: 'env_effects_rain_streak',
            x: Math.random() * 1340,
            y: 30,
            vx: -68,
            vy: 420,
            scaleStart: 0.72,
            scaleEnd: 0.72,
            alphaStart: 0.42,
            alphaEnd: 0.14,
            lifetimeMs: 1050,
            depth: ENV_DEPTH.WEATHER + 18,
          });
        }
      }
    }
  }
}
