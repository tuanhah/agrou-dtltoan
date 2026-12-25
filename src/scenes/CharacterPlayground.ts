import Phaser from 'phaser';
import { Character } from '@/characters/Character';
import { CharacterController, ObstacleEllipse, RoomBounds } from '@/characters/CharacterController';
import { CharacterFactory } from '@/characters/CharacterFactory';
import {
  ACTIVE_CHARACTER_IDS,
  DEFAULT_SPRITE_PAIR_ONLY_MODE,
  getCharacterDefinition,
  resolveActiveCharacterId,
} from '@/characters/CharacterRegistry';
import { VFXQuality } from '@/effects/ParticleManager';
import { JudgmentSceneController } from '@/effects/JudgmentSceneController';
import { PointSelectionSource, PointTargetOverlay } from '@/effects/PointTargetOverlay';
import { VFXManager, VFXType } from '@/effects/VFXManager';
import {
  AbilityOutcome,
  AbilityStageName,
  ROLE_ABILITY_CATALOG,
  RoleAbilityId,
  RoleAnimationEvent,
  canClientViewAnimationEvent,
} from '@/werewolf/RoleAbilitySync';
import { AmbienceLightingMode, RoleAbilityVFXEngine } from '@/werewolf/RoleAbilityVFXEngine';
import { RoleSkillEffectsEngine } from '@/werewolf/RoleSkillEffectsEngine';
import { VotingWorldOverlay } from '@/werewolf/VotingWorldOverlay';
import { mapAbilityIdToSkillEffectId } from '@/werewolf/RoleEffectsManifest';
import { WORLD_MAP_DESCRIPTORS, WorldMapId } from '@/world/EnvironmentLayers';
import {
  V2_TAVERN_CENTER,
  V2_VILLAGE_CENTER,
  V2_WORLD_HEIGHT,
  V2_WORLD_WIDTH,
} from '@/world/VillageV2Layout';
import { WorldEnvironmentManager } from '@/world/WorldEnvironmentManager';
import { SeatGhostLayer, SeatGhostSource } from '@/world/SeatGhostLayer';
import { IS_TOUCH } from '@/ui/touchScreen';
import { textScale } from '@/ui/PlayerPrefs';
import { InteractionFeedback, InteractionManager } from '@/interactions/InteractionManager';
import { SeatDefinition, SeatManager } from '@/interactions/SeatManager';
import { SocialInteractionManager } from '@/interactions/SocialInteractionManager';
import { EmoteDispatcher } from '@/characters/EmoteDispatcher';
import { IS_DEV_BUILD, exposeForDev } from '@/dev/devMode';
import { BroadcastChannelNetworkAdapter, LocalLoopbackNetworkAdapter } from '@/multiplayer/NetworkAdapter';
import { RoomNetwork } from '@/online/RoomNetwork';
import {
  AnimationName,
  CharacterId,
  EmoteName,
  PlayerStateSnapshot,
  appearanceIdToCharacterId,
  characterIdToAppearanceId,
} from '@/multiplayer/PlayerState';
import { WerewolfAnimationDirector, WerewolfAnimationPhase } from '@/interactions/WerewolfAnimationDirector';
import { resolveCollision, vectorToDirection8 } from '@/characters/MovementMath';

/** Bench of each room slot: spread around the fire first, then the gaps. */
const LOBBY_SEAT_ORDER = [6, 8, 9, 11, 0, 2, 3, 5, 7, 10, 1, 4];

interface SimulatedBotAgent {
  character: Character;
  controller: CharacterController;
  aiTimerMs: number;
  targetX: number;
  targetY: number;
  mode: 'wander' | 'idle' | 'seek_seat' | 'seated';
  targetSeatId: string | null;
  running: boolean;
}

export interface PlaygroundTelemetry {
  fps: number;
  characterId: CharacterId;
  characterName: string;
  signatureEmoteLabel: string;
  emoteCooldownMs: number;
  vfxQuality: VFXQuality;
  state: string;
  animation: AnimationName;
  direction: string;
  x: number;
  y: number;
  isSitting: boolean;
  seatId: string | null;
  isSpeaking: boolean;
  stressTestActive: boolean;
  simulatedCount: number;
  activeParticles: number;
  poolSize: number;
  playerSnapshot: PlayerStateSnapshot;
}

const BOT_EMOTES: EmoteName[] = [
  'waving',
  'happy',
  'laughing',
  'dancing',
  'clapping',
  'celebrating',
  'thinking',
  'angry',
  'crying',
  'shocked',
  'sleeping',
];

const BOT_CHAT_LINES = [
  'My turn!',
  'Nice roll! 🎲',
  'Wait, who played that?',
  'GG everyone!',
  'Hmm... tough move',
  'Let’s gooo!',
];

export class CharacterPlayground extends Phaser.Scene {
  // Shared world coordinates for rendering and position snapshots.
  public readonly worldWidth = V2_WORLD_WIDTH;
  public readonly worldHeight = V2_WORLD_HEIGHT;
  private obstacles:ObstacleEllipse[]=[];
  private classicSeats:readonly SeatDefinition[]=[];
  public roomBounds: RoomBounds = {
    minX: 78,
    maxX: 1202,
    minY: 288,
    maxY: 678,
  };

  public readonly tableCx = 638;
  public readonly tableCy = 484;
  public readonly tableObstacle: ObstacleEllipse = {
    cx: 638,
    cy: 484,
    rx: 102,
    ry: 50,
  };

  public player!: Character;
  public playerController!: CharacterController;
  public seatManager!: SeatManager;
  public interactionManager!: InteractionManager;
  public socialManager!: SocialInteractionManager;
  public vfx!: VFXManager;
  public pointTarget!: PointTargetOverlay;
  public judgmentScene!: JudgmentSceneController;
  public roleVfx!: RoleAbilityVFXEngine;
  public roleSkillVfx!: RoleSkillEffectsEngine;
  public votingWorld!: VotingWorldOverlay;
  public worldEnv!: WorldEnvironmentManager;
  public network!: LocalLoopbackNetworkAdapter;
  public seatGhost!: SeatGhostLayer;
  /** Set by the chat HUD, which must follow connection and motion changes. */
  public chatVoice: { setConnected: (c: boolean) => void; setReducedMotion: (e: boolean) => void } | null = null;

  private classicRoomObjs: Phaser.GameObjects.GameObject[] = [];
  private activeWorldMap: WorldMapId = 'village_day';

  private seatVisuals = new Map<string, { cushion: Phaser.GameObjects.Ellipse; badge: Phaser.GameObjects.Text }>();
  private bots: SimulatedBotAgent[] = [];
  public remotePlayers = new Map<string, Character>();
  private publicChiefId: string | null = null;
  private comparisonActors: Character[] = [];
  private seatedPreviewActors: Character[] = [];
  private v3PreviewTargetDummy: Character | null = null;
  private v3ParityPartner: Character | null = null;
  private mpRoomId = 'playground_room';
  private mpRoomFromUrl = false;
  private charExplicitFromUrl = false;
  public werewolfDirector: WerewolfAnimationDirector | null = null;
  private campfireActors: Character[] = [];
  private campfireEnvironment?: Phaser.GameObjects.Graphics;
  private tableGraphic?: Phaser.GameObjects.Graphics;
  private stressTestActive = false;
  private telemetryCallback?: (t: PlaygroundTelemetry) => void;
  private uiRefreshTimer = 0;

  constructor() {
    super({ key: 'CharacterPlayground' });
  }

  public create(): void {
    this.cameras.main.setBackgroundColor('#1b130e');

    // 1. Setup managers (use BroadcastChannel sync when ?mpRoom=<room> is provided for live multi-tab multiplayer)
    // Overrides from the address are for tests on a development build only
    const urlParams = new URLSearchParams(IS_DEV_BUILD ? window.location.search : '');
    const mpRoomParam = urlParams.get('mpRoom')?.trim() || '';
    this.mpRoomFromUrl = Boolean(mpRoomParam);
    this.mpRoomId = mpRoomParam || 'playground_room';
    this.network = this.mpRoomFromUrl
      ? new BroadcastChannelNetworkAdapter()
      : new RoomNetwork();
    this.seatManager = new SeatManager(this.tableCx, this.tableCy, 258, 166, 12);
    this.interactionManager = new InteractionManager(this.seatManager, this.network, 92);
    this.vfx = new VFXManager(this);
    this.pointTarget = new PointTargetOverlay(this, this.vfx.sfx.roleEffectsAudio);
    this.judgmentScene = new JudgmentSceneController(this, this.vfx.sfx.roleEffectsAudio);
    this.roleVfx = new RoleAbilityVFXEngine(this, this.vfx.particles, this.vfx.sfx);
    this.roleSkillVfx = new RoleSkillEffectsEngine(this, this.vfx.sfx.roleEffectsAudio);
    this.votingWorld = new VotingWorldOverlay(this);
    this.worldEnv = new WorldEnvironmentManager(this);
    this.socialManager = new SocialInteractionManager(this.vfx);
    this.seatGhost = new SeatGhostLayer({
      scene: this,
      worldEnv: this.worldEnv,
      getActor: (id) => this.findMatchActorById(id),
      isJudgmentActive: () => this.judgmentScene.isStageCutawayActive(),
      isMuted: () => this.vfx.sfx.isMuted(),
    });

    // 2. Build legacy classic room (hidden by default; kept for Original vs Upgraded comparison)
    this.buildCozyRoom();
    this.buildBoardGameTable();
    this.buildTwelveSeats();
    this.classicSeats=this.seatManager.getSeats();

    // 3. Resolve initial player identity & appearance (URL param -> saved localStorage -> default male)
    const requestedPlayerId = urlParams.get('playerId')?.trim() || 'player_001';
    const requestedName = urlParams.get('name')?.trim() || 'You';
    const urlCharRaw = urlParams.get('char')?.trim() || urlParams.get('appearance')?.trim() || '';
    this.charExplicitFromUrl = Boolean(urlCharRaw);
    let savedCharRaw = '';
    try {
      savedCharRaw = window.localStorage.getItem('agrou_selected_character') ?? '';
    } catch {
      savedCharRaw = '';
    }
    const rawChar = urlCharRaw || savedCharRaw || 'male';
    const initialCharId = resolveActiveCharacterId(
      rawChar === 'female' || rawChar === 'default-female' ? 'female' : 'male'
    );
    const spawnX = Number(urlParams.get('x')) || (requestedPlayerId === 'player_002' ? 404 : 309);
    const spawnY = Number(urlParams.get('y')) || 468;

    // Spawn local player on the open west dirt clearing path (clear of all 12 benches!)
    this.player = CharacterFactory.createPlayer(
      this,
      initialCharId,
      spawnX,
      spawnY,
      requestedPlayerId,
      requestedName
    );
    this.player.setDirection('east');
    this.wireCharacterVFX(this.player);
    this.vfx.playCharacterSpawn(this.player);

    this.bindMultiplayerListeners();
    this.network.connect(this.mpRoomId, this.player.toPlayerStateSnapshot());

    this.playerController = new CharacterController(
      this.player,
      this.roomBounds,
      [this.tableObstacle],
      {
        onInteractPressed: () => this.togglePlayerSit(),
        onStandUpNeeded: () => this.togglePlayerSit(),
        onEmoteWheelPressed: () => window.dispatchEvent(new CustomEvent('toggle-emote-wheel')),
        onCancelEmotePressed: () => this.vfx.clearCharacterEffects(this.player),
        onFootstepDust: (_x, _y, isRunning) => {
          this.vfx.playCharacterFootstep(this.player, isRunning);
          this.vfx.sfx.playFootstep(isRunning);
        },
      }
    );
    this.playerController.bindKeyboard(this);

    // 3b. Load upgraded Medieval Forest Daytime Village (Map 02) as the default world
    this.setWorldMap('village_day', true);

    // 4. Full-screen responsive camera fit & centering (no dead black void on wide/high-res displays)
    this.updateCameraViewport();

    // 5. Handle responsive resize gracefully
    this.scale.on('resize', this.handleResize, this);

    // 6. Click/tap any other visible character on the map to turn and point locally (playground/multiplayer)
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      const domTarget = pointer.event?.target as HTMLElement | null;
      if (domTarget && domTarget !== this.game.canvas) return;
      // An eliminated viewer's spirit flies to the clicked point (Hunter's final-shot targeting wins).
      if (
        !this.judgmentScene.isActive() &&
        !this.roleSkillVfx.hasActiveTargetHighlights() &&
        this.seatGhost.handlePointer(pointer.worldX, pointer.worldY)
      ) {
        return;
      }
      // Yield direct click targeting when Voting HUD V2, Role Skill targeting, or Judgment Scene is active
      if (
        this.judgmentScene.isActive() ||
        this.votingWorld.isActive() ||
        this.roleSkillVfx.hasActiveTargetHighlights()
      ) {
        return;
      }
      if (this.player.getV3Body().isPreviewOverrideActive()) return;

      const picked = this.pickCharacterAtWorldPoint(pointer.worldX, pointer.worldY, this.player.playerId);
      if (picked) {
        if (this.pointTarget.getSelectedTargetId() === picked.playerId) {
          this.pointTarget.clear('playground');
        } else {
          this.selectLocalPointTarget(picked.playerId, {
            actorId: this.player.playerId,
            source: 'playground',
            playSound: true,
            viewerId: this.player.playerId,
          });
        }
        const { clientX, clientY } = this.pointerPagePosition(pointer);
        window.dispatchEvent(new CustomEvent('dtl-player-pick', { detail: { id: picked.playerId, x: clientX, y: clientY } }));
      } else if (this.pointTarget.getActiveSource() === 'playground') {
        this.pointTarget.clear('playground');
      }
      if (!picked && pointer.wasTouch) this.handleGroundTap(pointer.worldX, pointer.worldY);
    });

    // Notify host UI that scene is ready & expose handle for review/testing
    exposeForDev('__PLAYGROUND_SCENE__', this);
    window.dispatchEvent(new CustomEvent('playground-ready', { detail: { scene: this } }));
  }

  public setWerewolfPreviewPhase(phase: WerewolfAnimationPhase | 'off'): void {
    this.vfx.setVFXEnabled(false);
    if (phase === 'off') {
      this.werewolfDirector?.dispose();
      this.werewolfDirector = null;
      for (const actor of this.campfireActors) {
        this.seatManager.releasePlayerSeat(actor.playerId);
        actor.destroy();
      }
      this.campfireActors = [];
      this.campfireEnvironment?.destroy();
      this.campfireEnvironment = undefined;
      this.tableGraphic?.setVisible(this.activeWorldMap === 'classic');
      this.resetPlayer();
      return;
    }

    // Sync V2 village time-of-day cleanly when previewing Night / Dawn / Discussion / Vote
    if (this.activeWorldMap !== 'classic' && this.activeWorldMap !== 'lobby') {
      if (phase === 'night' || phase === 'werewolf') {
        this.setWorldMap('village_night');
      } else if(phase==='vote') {
        this.setWorldMap('judgment_plaza');
      } else if (phase === 'dawn') {
        this.setWorldMap('village_dawn');
      } else {
        this.setWorldMap('village_day');
      }
    }

    if (!this.werewolfDirector) {
      this.setStressTestMode(false);
      this.clearSideBySideComparison();
      this.populateTwelveSeatedPreview(false);
      this.tableGraphic?.setVisible(false);

      // Only draw legacy fallback campfire if explicitly viewing the original classic room
      if (this.activeWorldMap === 'classic') {
        const g = this.add.graphics().setDepth(200);
        this.campfireEnvironment = g;
        g.fillStyle(0x28352b); g.fillEllipse(this.tableCx, this.tableCy, 600, 390);
        g.fillStyle(0x574735); g.fillEllipse(this.tableCx, this.tableCy, 134, 76);
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2;
          g.fillStyle(i % 2 ? 0x7d8079 : 0x999b90);
          g.fillEllipse(this.tableCx + Math.cos(a) * 60, this.tableCy + Math.sin(a) * 28, 24, 16);
        }
        g.lineStyle(12, 0x714329); g.lineBetween(610, 433, 670, 460); g.lineBetween(610, 460, 669, 433);
        g.fillStyle(0xd68e39); g.fillTriangle(620, 451, 638, 408, 654, 451);
        g.fillStyle(0xe0b65d); g.fillTriangle(640, 451, 655, 424, 666, 451);
      }

      // Seat the 6 Werewolf preview characters squarely ON 6 evenly spaced wooden benches!
      const seats = this.seatManager.getSeats();
      const seatIndices = [6, 8, 10, 0, 2, 4]; // 6, 8, 10, 12, 2, 4 o'clock exact benches
      const ids: CharacterId[] = ['male', 'female', 'male', 'female', 'male', 'female'];
      const actors: Character[] = [];

      seatIndices.forEach((seatIdx, i) => {
        const seat = seats[seatIdx];
        const x = seat ? seat.x : this.tableCx;
        const y = seat ? seat.y : this.tableCy;
        const facing = seat ? seat.facing : vectorToDirection8(this.tableCx - x, this.tableCy - y);
        const actor =
          i === 0
            ? this.player
            : CharacterFactory.createPlayer(this, ids[i], x, y, `campfire_${i}`, `Villager ${i + 1}`);
        actor.stateMachine.reset();
        actor.seatId = seat?.seatId ?? null;
        if (seat) this.seatManager.claimSeat(seat.seatId, actor.playerId);
        actor.setPosition(x, y);
        actor.setDirection(facing);
        actor.playDirectAnimation('campfire_sitting');
        if (i > 0) this.campfireActors.push(actor);
        actors.push(actor);
      });

      this.werewolfDirector = new WerewolfAnimationDirector(actors);
    }

    this.werewolfDirector.setPhase(phase);
    if (phase === 'vote') {
      this.werewolfDirector.vote(this.player.playerId);
      this.werewolfDirector.vote('campfire_2');
      this.werewolfDirector.pointAt('campfire_3', 'campfire_2');
    }
  }

  /** Where on the page a pointer is, for menus opened beside a character. */
  private pointerPagePosition(pointer: Phaser.Input.Pointer): { clientX: number; clientY: number } {
    const box = this.game.canvas.getBoundingClientRect();
    return {
      clientX: box.left + (pointer.x / this.scale.width) * box.width,
      clientY: box.top + (pointer.y / this.scale.height) * box.height,
    };
  }

  public updateCameraViewport(): void {
    if (!this.cameras || !this.cameras.main) return;
    const cam = this.cameras.main;
    // The page gives the canvas a 16:9 slot (MapPan.ts places it behind the panels), so the whole map always fits it
    const zoom = Math.min(this.scale.width / this.worldWidth, this.scale.height / this.worldHeight);
    cam.setZoom(Math.max(0.1, zoom));
    cam.centerOn(this.worldWidth / 2, this.worldHeight / 2);
    // On a phone the whole village is some 450px wide: names grow against the zoom to stay readable; on a laptop a little
    const pageZoom = zoom * this.scale.zoom;
    Character.labelScale = textScale() * (pageZoom < 0.42 ? Math.min(2.3, 0.62 / pageZoom) : Math.max(1, Math.min(1.3, 1.08 / pageZoom)));
  }

  public setTelemetryListener(cb: (t: PlaygroundTelemetry) => void): void {
    this.telemetryCallback = cb;
  }

  public selectCharacter(characterId: CharacterId): void {
    const resolved = resolveActiveCharacterId(characterId);
    this.vfx.clearCharacterEffects(this.player);
    this.player.setCharacter(resolved);
    this.vfx.playCharacterSpawn(this.player);

    // Sync appearance choice across multiplayer & persist for reconnect recovery
    const appearanceId = this.player.getAppearanceId() ?? characterIdToAppearanceId(resolved);
    this.network.sendAppearance(this.player.playerId, resolved, appearanceId);
    if (!this.charExplicitFromUrl) {
      try {
        window.localStorage.setItem('agrou_selected_character', resolved);
      } catch {
        // Ignore storage errors in restricted environments
      }
    }
    window.dispatchEvent(
      new CustomEvent('player-character-changed', {
        detail: { characterId: resolved, appearanceId },
      })
    );
  }

  public async reconnectMultiplayer(): Promise<void> {
    this.pointTarget.clear();
    this.judgmentScene.cancel();
    this.chatVoice?.setConnected(false);
    this.network.disconnect();
    for (const remote of this.remotePlayers.values()) {
      this.seatManager.releasePlayerSeat(remote.playerId);
      this.vfx.clearCharacterEffects(remote);
      remote.destroy();
    }
    this.remotePlayers.clear();
    await this.network.connect(this.mpRoomId, this.player.toPlayerStateSnapshot());
    // Rehydrate graves/spirits from the next snapshot without replaying old transitions.
    this.seatGhost.resync();
    this.chatVoice?.setConnected(true);
  }

  private bindMultiplayerListeners(): void {
    const isRemoteId = (playerId: string): boolean =>
      playerId !== this.player.playerId &&
      !playerId.startsWith('sim_') &&
      !this.bots.some((b) => b.character.playerId === playerId);

    const resolveTargetPosForSnapshot = (snap: PlayerStateSnapshot): { x: number; y: number } | null => {
      if (!snap.targetPlayerId) return null;
      if (snap.targetPlayerId === this.player.playerId) {
        return { x: this.player.x, y: this.player.y };
      }
      const otherRemote = this.remotePlayers.get(snap.targetPlayerId);
      return otherRemote && otherRemote.active ? { x: otherRemote.x, y: otherRemote.y } : null;
    };

    /** A bench someone else sits on is taken here too. */
    const holdSeat = (snap: PlayerStateSnapshot): void => {
      const held = this.seatManager.getSeatOfPlayer(snap.playerId)?.seatId ?? null;
      const wanted = snap.isSitting ? snap.seatId : null;
      if (held === wanted) return;
      if (held) this.seatManager.releasePlayerSeat(snap.playerId);
      if (wanted) this.seatManager.claimSeat(wanted, snap.playerId);
    };

    this.network.onPlayerJoin((snap) => {
      if (!isRemoteId(snap.playerId)) return;
      let remote = this.remotePlayers.get(snap.playerId);
      if (!remote || !remote.active) {
        const charId = resolveActiveCharacterId(
          snap.appearanceId ? appearanceIdToCharacterId(snap.appearanceId) : snap.characterId
        );
        remote = CharacterFactory.createPlayer(
          this,
          charId,
          snap.x,
          snap.y,
          snap.playerId,
          snap.displayName ?? snap.playerId
        );
        remote.setSelectionVisible(false);
        this.wireCharacterVFX(remote);
        this.remotePlayers.set(snap.playerId, remote);
      }
      remote.applyRemoteSnapshot(snap, Date.now(), resolveTargetPosForSnapshot(snap));
      holdSeat(snap);
    });

    this.network.onStateUpdate((snap) => {
      if (!isRemoteId(snap.playerId)) return;
      let remote = this.remotePlayers.get(snap.playerId);
      if (!remote || !remote.active) {
        const charId = resolveActiveCharacterId(
          snap.appearanceId ? appearanceIdToCharacterId(snap.appearanceId) : snap.characterId
        );
        remote = CharacterFactory.createPlayer(
          this,
          charId,
          snap.x,
          snap.y,
          snap.playerId,
          snap.displayName ?? snap.playerId
        );
        remote.setSelectionVisible(false);
        this.wireCharacterVFX(remote);
        this.remotePlayers.set(snap.playerId, remote);
      }
      remote.applyRemoteSnapshot(snap, Date.now(), resolveTargetPosForSnapshot(snap));
      holdSeat(snap);
    });

    this.network.onPlayerLeave((playerId) => {
      if (this.pointTarget.getSelectedTargetId() === playerId) {
        this.pointTarget.clear();
      }
      const remote = this.remotePlayers.get(playerId);
      if (!remote) return;
      this.seatManager.releasePlayerSeat(playerId);
      this.vfx.clearCharacterEffects(remote);
      remote.destroy();
      this.remotePlayers.delete(playerId);
    });

    this.network.onPublicJudgment((ev) => {
      // Skip synchronous local loopback echo if this client is already playing the exact same event
      if (this.judgmentScene.getTelemetry().eventId === ev.eventId) return;
      this.judgmentScene.handleServerEvent(ev, {
        viewerId: this.player.playerId,
      });
    });
  }

  public previewCharacterSignatureEmote(characterId: CharacterId): void {
    const resolved = resolveActiveCharacterId(characterId);
    if (this.player.characterId !== resolved) {
      this.vfx.clearCharacterEffects(this.player);
      this.player.setCharacter(resolved);
    } else {
      this.vfx.clearCharacterEffects(this.player);
    }
    this.player.triggerSignatureEmote(true);
  }

  public triggerPlayerSignatureEmote(): boolean {
    return this.player.triggerSignatureEmote(false);
  }

  public setVFXQuality(quality: VFXQuality): void {
    this.vfx.setQuality(quality);
    this.roleVfx.setQuality(quality);
    this.roleSkillVfx.setQuality(quality);
    this.worldEnv.setQuality(quality);
  }

  public getCurrentWorldMap(): WorldMapId {
    return this.activeWorldMap;
  }

  public resetWorldCamera(): void {
    this.updateCameraViewport();
  }

  public setWorldMap(mapId: WorldMapId, immediate = false): void {
    const shared = WORLD_MAP_DESCRIPTORS[this.activeWorldMap].usesSharedVillageLayout &&
      WORLD_MAP_DESCRIPTORS[mapId].usesSharedVillageLayout && this.obstacles.length>0;
    this.activeWorldMap = mapId;
    const isClassic = mapId === 'classic';

    for (const obj of this.classicRoomObjs) {
      if ('setVisible' in obj && typeof (obj as Phaser.GameObjects.Graphics).setVisible === 'function') {
        (obj as Phaser.GameObjects.Graphics).setVisible(isClassic);
      }
    }

    const layout = this.worldEnv.loadMap(mapId, immediate);
    // Never interrupt movement, seat alignment or player attention on a lighting change.
    if(shared) return;
    this.roomBounds=layout.roomBounds;
    this.obstacles=layout.obstacles;
    this.seatManager.setCustomSeats(isClassic ? this.classicSeats : layout.seatPositions);
    this.interactionManager.setCenterFocus(
      isClassic
        ? { x: this.tableCx, y: this.tableCy }
        : mapId === 'lobby'
          ? V2_TAVERN_CENTER
          : V2_VILLAGE_CENTER
    );
    this.playerController.setNavigationConstraints(this.roomBounds,this.obstacles);
    for(const bot of this.bots) bot.controller.setNavigationConstraints(this.roomBounds,this.obstacles);
    for(const actor of [this.player,...this.bots.map(b=>b.character),...this.seatedPreviewActors,...this.campfireActors]) {
      const seat=this.seatManager.getSeatOfPlayer(actor.playerId);
      if(actor.isAligningSeat) actor.cancelSeatAlignment();
      if(seat) {
        actor.setPosition(seat.x,seat.y);
        actor.setDirection(seat.facing);
        if(!actor.stateMachine.isSeated) actor.playDirectAnimation('campfire_sitting');
      } else {
        const p=resolveCollision(actor.x,actor.y,this.roomBounds,this.obstacles,actor.collisionRadius);
        actor.setPosition(p.x,p.y);
      }
    }
  }

  /** Fill all seats for inspection while preserving the local skin. */
  public populateTwelveSeatedPreview(enabled: boolean): void {
    for (const actor of this.seatedPreviewActors) {
      this.seatManager.releasePlayerSeat(actor.playerId);
      this.vfx.clearCharacterEffects(actor);
      actor.destroy();
    }
    this.seatedPreviewActors = [];

    if (!enabled) {
      this.seatManager.releasePlayerSeat(this.player.playerId);
      this.player.setVisible(true);
      this.resetPlayer();
      return;
    }

    if(this.werewolfDirector) this.setWerewolfPreviewPhase('off');
    this.setStressTestMode(false);
    this.clearSideBySideComparison();
    this.seatManager.clearAll();
    this.player.cancelSeatAlignment();

    const seats = this.seatManager.getSeats();
    const ids = [...ACTIVE_CHARACTER_IDS];
    const local=ids.indexOf(this.player.characterId);
    if (ids.length > 6 && local >= 0) [ids[6],ids[local]]=[ids[local],ids[6]];

    seats.forEach((seat, idx) => {
      const charId =
        idx === 6
          ? resolveActiveCharacterId(this.player.characterId)
          : resolveActiveCharacterId(ids[idx % ids.length]);
      const def = getCharacterDefinition(charId);
      if (idx === 6) {
        // Seat 07 (6 o'clock front-center) hosts the local player cleanly
        this.player.setVisible(true);
        this.player.setCharacter(charId);
        this.player.stateMachine.reset();
        this.player.seatId = seat.seatId;
        this.seatManager.claimSeat(seat.seatId, this.player.playerId);
        this.player.setPosition(seat.x, seat.y);
        this.player.setDirection(seat.facing);
        this.player.playDirectAnimation('campfire_sitting');
        return;
      }

      const actor = CharacterFactory.createPlayer(
        this,
        charId,
        seat.x,
        seat.y,
        `seated_preview_${idx + 1}`,
        DEFAULT_SPRITE_PAIR_ONLY_MODE
          ? `Người chơi ${idx + 1} (${charId === 'female' ? 'Nữ' : 'Nam'})`
          : def.displayName
      );
      actor.setSelectionVisible(false);
      actor.seatId = seat.seatId;
      this.seatManager.claimSeat(seat.seatId, actor.playerId);
      actor.setDirection(seat.facing);
      actor.playDirectAnimation('campfire_sitting');
      this.seatedPreviewActors.push(actor);
    });
  }


  public setAmbienceLighting(mode: AmbienceLightingMode): void {
    this.roleVfx.setAmbience(mode);
  }

  public setReducedMotion(enabled: boolean): void {
    this.pointTarget.setReducedMotion(enabled);
    this.judgmentScene.setReducedMotion(enabled);
    this.roleVfx.setReducedMotion(enabled);
    this.roleSkillVfx.setReducedMotion(enabled);
    this.votingWorld.setReducedMotion(enabled);
    this.worldEnv.setReducedMotion(enabled);
    this.seatGhost.setReducedMotion(enabled);
    this.chatVoice?.setReducedMotion(enabled);
  }

  public getAllSelectableActors(): Character[] {
    const seen = new Set<string>();
    const list: Character[] = [];
    const push = (ch: Character | null | undefined) => {
      if (!ch || !ch.active || !ch.visible || seen.has(ch.playerId)) return;
      seen.add(ch.playerId);
      list.push(ch);
    };
    push(this.player);
    for (const r of this.remotePlayers.values()) push(r);
    for (const c of this.campfireActors) push(c);
    for (const s of this.seatedPreviewActors) push(s);
    for (const b of this.bots) push(b.character);
    for (const cmp of this.comparisonActors) push(cmp);
    push(this.v3PreviewTargetDummy);
    push(this.v3ParityPartner);
    return list;
  }

  public findActorById(playerId: string): Character | null {
    return this.getAllSelectableActors().find((a) => a.playerId === playerId) ?? null;
  }

  public pickCharacterAtWorldPoint(
    worldX: number,
    worldY: number,
    excludeActorId?: string
  ): Character | null {
    const candidates = this.getAllSelectableActors()
      .filter((a) => a.playerId !== excludeActorId)
      .sort((a, b) => b.y - a.y);
    const onBody = (p: Character) => Math.abs(worldX - p.x) <= 42 && worldY >= p.y - 108 && worldY <= p.y + 18;
    // The name first: it may hang in front of a neighbour
    return candidates.find((p) => p.nameplateHitZone.getBounds().contains(worldX, worldY)) ?? candidates.find(onBody) ?? null;
  }

  /**
   * Purely local directional target pointing for the authenticated local viewer.
   * Never mutates replicated player facing, animation state, or network snapshots.
   */
  public selectLocalPointTarget(
    targetPlayerId: string | null,
    options?: {
      actorId?: string;
      source?: PointSelectionSource;
      playSound?: boolean;
      viewerId?: string;
      allowSelf?: boolean;
    }
  ): void {
    if (!targetPlayerId) {
      this.pointTarget.clear(options?.source);
      return;
    }
    const actor = options?.actorId ? this.findActorById(options.actorId) : this.player;
    const target = this.findActorById(targetPlayerId);
    if (!actor || !target || (actor === target && !options?.allowSelf)) {
      this.pointTarget.clear(options?.source);
      return;
    }
    this.pointTarget.setTarget(actor, target, options);
  }

  public clearLocalPointTarget(onlySource?: PointSelectionSource): void {
    this.pointTarget.clear(onlySource);
  }

  public getRolePreviewActors(): Character[] {
    if (this.campfireActors.length > 0) {
      return [this.player, ...this.campfireActors];
    }
    if(this.seatedPreviewActors.length) return [this.player,...this.seatedPreviewActors];
    if (this.bots.length > 0) {
      return [this.player, ...this.bots.slice(0, 5).map((b) => b.character)];
    }
    return [this.player];
  }

  /**
   * Ensures a complete 1:1 visual campfire cast exists matching live Werewolf match participants,
   * preserving the local player's chosen appearance (Default Male V3 / Default Female V1)
   * and seating both Male & Female characters on real campfire stools.
   */
  public syncWerewolfMatchStage(
    participants: Array<{
      playerId: string;
      displayName: string;
      isAlive: boolean;
      characterId?: CharacterId;
      /** Server-owned seat; eliminated players keep it (it becomes their memorial). */
      seatId?: string | null;
    }>,
    ambience: 'day' | 'night' | 'dawn'
  ): Character[] {
    const targetMap =
      ambience === 'night'
        ? 'village_night'
        : ambience === 'dawn'
          ? 'village_dawn'
          : 'village_day';
    if (this.activeWorldMap !== targetMap) {
      this.setWorldMap(targetMap);
    }
    this.roleVfx.setAmbience(ambience === 'night' ? 'night' : 'day');

    const neededOtherIds = participants
      .filter((p) => p.playerId !== this.player.playerId)
      .map((p) => p.playerId);
    const currentOtherIds = this.campfireActors.map((a) => a.playerId);
    const sameCast =
      neededOtherIds.length === currentOtherIds.length &&
      neededOtherIds.every((id, idx) => currentOtherIds[idx] === id);

    if (!sameCast) {
      if (this.werewolfDirector) {
        this.werewolfDirector.dispose();
        this.werewolfDirector = null;
      }
      this.setStressTestMode(false);
      this.clearSideBySideComparison();
      this.populateTwelveSeatedPreview(false);
      for (const actor of this.campfireActors) {
        this.seatManager.releasePlayerSeat(actor.playerId);
        actor.destroy();
      }
      this.campfireActors = [];
      this.seatManager.clearAll();
      this.player.cancelSeatAlignment();

      const seats = this.seatManager.getSeats();
      const seatOrder = [6, 8, 9, 11, 0, 2, 3, 5, 7, 10, 1, 4];
      const skins: CharacterId[] = ['male', 'female', 'male', 'female', 'male', 'female', 'male', 'female', 'male', 'female', 'male', 'female'];

      participants.forEach((p, idx) => {
        const seat =
          (p.seatId ? this.seatManager.getSeat(p.seatId) : undefined) ??
          seats[seatOrder[idx % seatOrder.length]] ??
          seats[idx % seats.length];
        const x = seat ? seat.x : this.tableCx;
        const y = seat ? seat.y : this.tableCy;
        const facing = seat ? seat.facing : vectorToDirection8(this.tableCx - x, this.tableCy - y);

        if (p.playerId === this.player.playerId) {
          this.player.setDisplayName(p.displayName);
          this.player.stateMachine.reset();
          this.player.seatId = seat?.seatId ?? null;
          if (seat) this.seatManager.claimSeat(seat.seatId, this.player.playerId);
          this.player.setPosition(x, y);
          this.player.setDirection(facing);
          this.player.playDirectAnimation('campfire_sitting');
          // Eliminated players are handled by the Seat & Ghost layer (memorial + spirit), not dimmed.
          this.player.setEffectVisualAlpha(1);
          return;
        }

        const skin = p.characterId ?? skins[idx % skins.length];
        const actor = CharacterFactory.createPlayer(this, skin, x, y, p.playerId, p.displayName);
        this.wireCharacterVFX(actor);
        actor.setBadge(this.lookupRoomMemberBadge(p.playerId));
        actor.setSelectionVisible(false);
        actor.stateMachine.reset();
        actor.seatId = seat?.seatId ?? null;
        if (seat) this.seatManager.claimSeat(seat.seatId, actor.playerId);
        actor.setDirection(facing);
        actor.playDirectAnimation('campfire_sitting');
        actor.setEffectVisualAlpha(1);
        this.campfireActors.push(actor);
      });
    } else {
      // Sync display names cleanly without moving characters (memorials own eliminated visuals)
      for (const p of participants) {
        const ch =
          p.playerId === this.player.playerId
            ? this.player
            : this.campfireActors.find((a) => a.playerId === p.playerId);
        if (ch && ch.active) {
          ch.setDisplayName(p.displayName);
          if (ch !== this.player) {
            ch.setBadge(this.lookupRoomMemberBadge(p.playerId));
          }
          ch.setEffectVisualAlpha(1);
        }
      }
    }

    return [this.player, ...this.campfireActors];
  }

  private lookupRoomMemberBadge(playerId: string): string | null {
    const net = this.network as { room?: { members?: Array<{ id: string; badge?: string | null }> } | null };
    return net?.room?.members?.find((m) => m.id === playerId)?.badge ?? null;
  }

  /** Syncs equipped cosmetic badges from live room snapshots onto overhead nameplates. */
  public syncRoomBadges(members: Array<{ id: string; badge?: string | null }>): void {
    const byId = new Map<string, string | null>(members.map((m) => [m.id, m.badge ?? null]));
    if (byId.has(this.player.playerId)) {
      this.player.setBadge(byId.get(this.player.playerId) ?? null);
    }
    for (const actor of this.campfireActors) {
      if (actor.active && byId.has(actor.playerId)) {
        actor.setBadge(byId.get(actor.playerId) ?? null);
      }
    }
    for (const [id, remote] of this.remotePlayers.entries()) {
      if (remote.active && byId.has(id)) {
        remote.setBadge(byId.get(id) ?? null);
      }
    }
  }

  /** Sits a player who just came in on their own bench, unless somebody is there. */
  public sitAtLobbySlot(slot: number): void {
    const seats = this.seatManager.getSeats();
    const seat = seats[LOBBY_SEAT_ORDER[slot % LOBBY_SEAT_ORDER.length]];
    if (!seat || this.seatManager.isSeatOccupied(seat.seatId)) return;
    this.player.setPosition(seat.standX, seat.standY);
    this.togglePlayerSit();
  }

  /** The match is over: remove its cast and give the local player back to the lobby. */
  public clearMatchStage(): void {
    this.werewolfDirector?.dispose();
    this.werewolfDirector = null;
    for (const actor of this.campfireActors) {
      this.seatManager.releasePlayerSeat(actor.playerId);
      actor.destroy();
    }
    this.campfireActors = [];
    this.seatManager.clearAll();
    this.votingWorld.clear();
    this.roleSkillVfx.clearAll();
    this.setPublicChief(null);
    this.roleVfx.setAmbience('day');
    this.setWorldMap('village_day');
    this.player.setEffectVisualAlpha(1);
    this.resetPlayer();
  }

  /** Another player's emote, shown on their character in the match. */
  public playRemoteEmote(playerId: string, emote: EmoteName): void {
    const actor = this.findMatchActorById(playerId);
    if (actor && actor !== this.player) EmoteDispatcher.dispatchEmote(actor, emote, { ignoreCooldown: true });
  }

  /**
   * Binds the per-viewer Seat & Ghost projection of the running match (null when no match).
   * While bound to an active round, living players are locked to their server-assigned seats.
   */
  public bindSeatGhostSource(source: SeatGhostSource | null): void {
    this.seatGhost.bindSource(source);
  }

  /** True while an active round locks every living player to their seat. */
  public isSeatLocked(): boolean {
    return this.seatGhost.isRoundActive();
  }

  /** Match cast lookup that ignores visibility (eliminated avatars are hidden, not destroyed). */
  public findMatchActorById(playerId: string): Character | null {
    if (this.player.playerId === playerId) return this.player;
    return this.campfireActors.find((a) => a.playerId === playerId && a.active) ?? null;
  }

  public ensureRolePreviewStage(ambience: AmbienceLightingMode): Character[] {
    if (this.campfireActors.length === 0) {
      this.setWerewolfPreviewPhase(ambience === 'night' ? 'night' : 'discussion');
    }
    this.roleVfx.setAmbience(ambience);
    return this.getRolePreviewActors();
  }

  public triggerRoleAbilityEvent(
    event: RoleAnimationEvent,
    onStageChange?: (stage: AbilityStageName, ev: RoleAnimationEvent) => void,
    viewerId?: string
  ): void {
    const actors = this.getRolePreviewActors();
    const actor = actors.find((a) => a.playerId === event.actorId) ?? this.player;
    const targets = event.targetIds
      .map((id) => actors.find((a) => a.playerId === id))
      .filter((c): c is Character => Boolean(c));
    const effectiveViewer = viewerId ?? this.player.playerId;
    if (!canClientViewAnimationEvent(effectiveViewer, event)) {
      return;
    }
    const v1SkillId = event.skillEffectId ?? mapAbilityIdToSkillEffectId(event.abilityId);

    if (v1SkillId) {
      const played = this.roleSkillVfx.playFromAuthorizedEvent(event, effectiveViewer, actor, targets);
      if (played && onStageChange) {
        onStageChange('character_action', event);
      }
      return;
    }

    this.vfx.setVFXEnabled(true);
    this.roleVfx.playRoleAbility(event, actor, targets, onStageChange);
  }

  public previewRoleAbility(
    abilityId: RoleAbilityId,
    targetIds: string[],
    outcome: AbilityOutcome,
    ambience: AmbienceLightingMode,
    onStageChange?: (stage: AbilityStageName, ev: RoleAnimationEvent) => void
  ): RoleAnimationEvent {
    const actors = this.ensureRolePreviewStage(ambience);
    const meta = ROLE_ABILITY_CATALOG[abilityId];
    const resolvedTargets =
      targetIds.length > 0
        ? targetIds
        : actors.slice(1, 1 + Math.max(1, meta.requiresTargetCount)).map((a) => a.playerId);

    const ev: RoleAnimationEvent = {
      eventId: `dev_preview_${Date.now()}`,
      sequenceNo: Date.now(),
      roleId: meta.roleId,
      abilityId,
      actorId: this.player.playerId,
      targetIds: resolvedTargets,
      outcome,
      visibility: meta.defaultVisibility,
      authorizedViewerIds: meta.defaultVisibility === 'public' ? 'ALL' : [this.player.playerId],
      voteWeight: abilityId === 'chief_vote' ? 2 : 1,
      issuedAtMs: Date.now(),
      ttlMs: 12_000,
    };
    this.triggerRoleAbilityEvent(ev, onStageChange);
    return ev;
  }

  public toggleCosmeticSound(): boolean {
    const muted = this.vfx.sfx.toggleMuted();
    this.worldEnv.ambientAudio.setMuted(muted);
    return muted;
  }

  public playCharacterSound(characterId: CharacterId): void {
    this.vfx.sfx.playSignatureSound(characterId);
  }

  public previewCharacterSpawn(characterId: CharacterId): void {
    if (this.player.characterId !== characterId) {
      this.vfx.clearCharacterEffects(this.player);
      this.player.setCharacter(characterId);
    }
    this.vfx.playCharacterSpawn(this.player);
  }

  public previewCharacterMovementTrail(characterId: CharacterId): void {
    if (this.player.characterId !== characterId) {
      this.vfx.clearCharacterEffects(this.player);
      this.player.setCharacter(characterId);
    }
    for (let i = 0; i < 4; i++) {
      this.time.delayedCall(i * 110, () => {
        if (this.player.active) this.vfx.playCharacterFootstep(this.player, true);
      });
    }
  }

  /**
   * Spawns 2-4 characters side-by-side in front of the table and triggers their
   * signature animations & VFX simultaneously for direct visual comparison.
   */
  public runSideBySideComparison(ids: CharacterId[]): void {
    this.clearSideBySideComparison();
    const spacing = 195;
    const startX = this.tableCx - ((ids.length - 1) * spacing) / 2;
    const y = 695;

    ids.forEach((id, idx) => {
      const def = getCharacterDefinition(id);
      const actor = CharacterFactory.createPlayer(
        this,
        id,
        startX + idx * spacing,
        y,
        `cmp_${id}`,
        def.displayName
      );
      actor.setSelectionVisible(false);
      this.wireCharacterVFX(actor);
      this.comparisonActors.push(actor);
      actor.triggerSignatureEmote(true);
    });
  }

  public clearSideBySideComparison(): void {
    for (const actor of this.comparisonActors) {
      this.vfx.clearCharacterEffects(actor);
      actor.destroy();
    }
    this.comparisonActors = [];
  }

  public triggerPlayerAnimation(anim: AnimationName): void {
    this.player.playDirectAnimation(anim);
  }

  public cancelPlayerEmote(): void {
    this.player.cancelEmote();
    this.vfx.clearCharacterEffects(this.player);
  }

  public triggerPlayerSocialInteraction(anim: AnimationName): void {
    const candidates = [
      ...this.bots.map((b) => b.character),
      ...this.comparisonActors,
    ];
    this.socialManager.requestSocialInteraction(this.player, anim, candidates);
  }

  public triggerPlayerVFX(vfxType: VFXType): void {
    this.vfx.triggerByName(vfxType, this.player);
  }

  // --- Touch: the stick, taps on the map and the buttons beside them ---

  public setTouchStick(stick: { x: number; y: number; run: boolean } | null): void {
    this.playerController.setStick(stick);
  }

  public touchJump(): void {
    if (!this.isSeatLocked()) this.player.startJump();
  }

  /** Same as the E key: the bench beside the character, or the ground. */
  public touchSit(): void {
    if (this.isSeatLocked()) return;
    this.playerController.cancelWalk();
    this.togglePlayerSit();
  }

  /** An eliminated player's own character is gone from the bench. */
  public isPlayerGhost(): boolean {
    return !this.player.visible;
  }

  /** Middle of the player's own character in page pixels. */
  public playerPagePosition(): { x: number; y: number } {
    const box = this.game.canvas.getBoundingClientRect();
    const view = this.cameras.main.worldView;
    return {
      x: box.left + ((this.player.x - view.x) / view.width) * box.width,
      y: box.top + ((this.player.y - 45 - view.y) / view.height) * box.height,
    };
  }

  /** Own character: emotes. Empty bench: go and sit. Grass: go there. */
  private handleGroundTap(x: number, y: number): void {
    // On a phone the village is small: never ask for less than a fingertip
    const finger = 22 / (this.cameras.main.zoom * this.scale.zoom);
    if (Math.abs(x - this.player.x) <= Math.max(42, finger * 0.8) && y >= this.player.y - 112 && y <= this.player.y + 18) {
      window.dispatchEvent(new CustomEvent('dtl-self-tap'));
      return;
    }
    if (this.isSeatLocked()) return;
    const reach = Math.max(46, finger);
    const seat = this.seatManager
      .getSeats()
      .filter((s) => !s.occupiedBy)
      .map((s) => ({ s, d: Math.hypot(s.x - x, s.y - 14 - y) }))
      .filter((c) => c.d <= reach)
      .sort((a, b) => a.d - b.d)[0]?.s;
    if (!seat) {
      this.vfx.playWalkingDust(x, y);
      this.playerController.walkTo({ x, y });
      return;
    }
    this.vfx.playWalkingDust(seat.x, seat.y);
    this.playerController.walkTo({ x: seat.standX, y: seat.standY }, () => {
      if (this.isSeatLocked() || Math.hypot(seat.x - this.player.x, seat.y - this.player.y) > 110) return;
      this.applySeatFeedback(this.interactionManager.trySitInSpecificSeat(this.player, seat.seatId));
    });
  }

  public togglePlayerSit(): void {
    // Seats are server-assigned for the whole round: no standing up or seat swapping.
    if (this.isSeatLocked()) return;
    this.applySeatFeedback(this.interactionManager.tryToggleSit(this.player));
  }

  private applySeatFeedback(res: InteractionFeedback): void {
    if (res.type === 'sit' && res.seat) {
      this.vfx.playWalkingDust(res.seat.x, res.seat.y);
      this.vfx.sfx.playSit();
    } else if (res.type === 'sit_floor') {
      this.network.sendFloorSit(this.player.playerId, true);
      this.vfx.playWalkingDust(this.player.x, this.player.y);
      this.vfx.sfx.playSit();
    } else if (res.type === 'stand' && res.seat) {
      this.vfx.playWalkingDust(res.seat.standX, res.seat.standY);
      this.vfx.sfx.playStand();
    } else if (res.type === 'stand') {
      this.network.sendFloorSit(this.player.playerId, false);
      this.vfx.playWalkingDust(this.player.x, this.player.y);
      this.vfx.sfx.playStand();
    }
    this.refreshSeatVisuals();
  }

  /**
   * Spawns or removes a nearby target character (opposite gender from local player)
   * on the chosen side for testing target-facing `heart` and `point` actions in the dev preview panel.
   */
  public setV3PreviewTargetDummy(side: 'east' | 'west' | null): void {
    if (this.v3PreviewTargetDummy) {
      this.v3PreviewTargetDummy.destroy();
      this.v3PreviewTargetDummy = null;
    }
    this.player.lookAtPlayer(null);
    if (!side) return;

    // Ensure open clearing space so target dummy never clips the firewood shed on the far left
    if (side === 'west' && this.player.x < 350) {
      this.player.setPosition(356, 482);
    }
    const offsetX = side === 'east' ? 140 : -118;
    const tx = Phaser.Math.Clamp(this.player.x + offsetX, 224, this.worldWidth - 120);
    const ty = this.player.y;
    const dummyCharId: CharacterId = this.player.characterId === 'male' ? 'female' : 'male';
    const dummyLabel = dummyCharId === 'female' ? 'Người chơi 2 (Nữ)' : 'Người chơi 2 (Nam)';
    const dummy = CharacterFactory.createPlayer(this, dummyCharId, tx, ty, 'v3_target_dummy', dummyLabel);
    dummy.setSelectionVisible(true);
    dummy.setDirection(side === 'east' ? 'west' : 'east');
    this.wireCharacterVFX(dummy);
    this.v3PreviewTargetDummy = dummy;
    this.player.lookAtPlayer(dummy);
  }

  /**
   * Spawns or removes a sibling opposite-gender parity partner beside the local player
   * so developers can visually compare Default Male V3 & Default Female V1 side-by-side.
   */
  public setV3ParityPartner(enabled: boolean, stackVertically = false): Character | null {
    if (this.v3ParityPartner) {
      this.vfx.clearCharacterEffects(this.v3ParityPartner);
      this.v3ParityPartner.destroy();
      this.v3ParityPartner = null;
    }
    if (!enabled) return null;

    const partnerCharId: CharacterId = this.player.characterId === 'male' ? 'female' : 'male';
    const partnerLabel = partnerCharId === 'female' ? 'Female V1' : 'Male V3';
    const px = stackVertically
      ? this.player.x
      : Phaser.Math.Clamp(this.player.x + 96, 160, this.worldWidth - 140);
    const py = stackVertically
      ? Phaser.Math.Clamp(this.player.y + 58, 300, this.worldHeight - 70)
      : this.player.y;
    const partner = CharacterFactory.createPlayer(
      this,
      partnerCharId,
      px,
      py,
      'v3_parity_partner',
      partnerLabel
    );
    partner.setSelectionVisible(false);
    partner.setDirection(this.player.direction);
    this.wireCharacterVFX(partner);
    this.v3ParityPartner = partner;
    return partner;
  }

  public getV3ParityPartner(): Character | null {
    return this.v3ParityPartner;
  }

  private resolveNearestOtherPlayerActor(actor: Character): Character | null {
    if (actor === this.player) {
      const selectedId = this.pointTarget.getSelectedTargetId();
      if (selectedId) {
        const selectedActor = this.findActorById(selectedId);
        if (selectedActor && selectedActor !== actor) return selectedActor;
      }
    }
    if (this.v3PreviewTargetDummy && this.v3PreviewTargetDummy.active && (actor === this.player || actor === this.v3ParityPartner)) {
      return this.v3PreviewTargetDummy;
    }
    const candidates: Character[] = [
      this.player,
      ...this.remotePlayers.values(),
      ...this.bots.map((b) => b.character),
      ...this.seatedPreviewActors,
      ...this.campfireActors,
      ...this.comparisonActors,
      ...(this.v3ParityPartner ? [this.v3ParityPartner] : []),
    ];
    let best: Character | null = null;
    let bestDist = 420;
    for (const c of candidates) {
      if (!c || !c.active || c === actor) continue;
      const d = Math.hypot(c.x - actor.x, c.y - actor.y);
      if (d < bestDist) {
        bestDist = d;
        best = c;
      }
    }
    return best;
  }

  private resolveNearestOtherPlayer(actor: Character): { x: number; y: number } | null {
    const best = this.resolveNearestOtherPlayerActor(actor);
    return best ? { x: best.x, y: best.y } : null;
  }

  /**
   * Renders the V3 one-shot arched heart projectile particles from hand/mouth toward
   * the resolved target (separate visual particles, zero gameplay/collision side effects).
   */
  private spawnV3HeartProjectile(
    originX: number,
    originY: number,
    dir: 'north' | 'south' | 'east' | 'west',
    targetPos: { x: number; y: number } | null
  ): void {
    const sign = dir === 'west' ? -1 : 1;
    const endX = targetPos ? targetPos.x : originX + sign * 145;
    const endY = targetPos ? targetPos.y - 54 : originY - 12;

    for (let i = 0; i < 3; i++) {
      const delay = i * 165;
      this.time.delayedCall(delay, () => {
        if (!this.scene.isActive()) return;
        const heartTex = this.textures.exists('vfx_heart') ? 'vfx_heart' : 'vfx_dust';
        const heart = this.add
          .image(originX, originY, heartTex)
          .setTint(0xe94f78)
          .setScale((0.76 - i * 0.11))
          .setAlpha(0)
          .setDepth(1600);

        const proxy = { u: 0 };
        this.tweens.add({
          targets: proxy,
          u: 1,
          duration: 1050,
          ease: 'Sine.easeInOut',
          onUpdate: () => {
            const u = proxy.u;
            const px = originX + (endX - originX) * u;
            const py = originY + (endY - originY) * u - Math.sin(Math.PI * u) * 26 - i * 6;
            heart.setPosition(px, py);
            heart.setAlpha(Math.min(1, Math.sin(Math.PI * u) * 1.65));
          },
          onComplete: () => heart.destroy(),
        });
      });
    }
  }

  public togglePlayerSpeaking(): void {
    const next = !this.player.stateMachine.isSpeaking;
    this.player.setSpeaking(next);
    this.network.sendSpeakingStatus(this.player.playerId, next);
    if (next) {
      this.vfx.playSpeakingWave(this.player.x, this.player.y);
      this.vfx.showChatBubble(this.player, 'Testing voice & talk animation!');
    }
  }

  public resetPlayer(): void {
    this.pointTarget.clear();
    this.judgmentScene.cancel();
    this.seatManager.releasePlayerSeat(this.player.playerId);
    this.player.cancelSeatAlignment();
    this.player.seatId = null;
    this.player.stateMachine.reset();
    this.player.previewLocomotion = false;
    this.player.animator.resetPose();
    this.player.setSpeaking(false);
    const spawn=resolveCollision(309,468,this.roomBounds,this.obstacles,20);
    this.player.setPosition(spawn.x,spawn.y);
    this.player.setDirection('east');
    if(this.player.isUsingSpriteV3()) this.player.getV3Body().reset('east');
    else this.player.getRenderedBody().reset('east');
    this.playerController.vx = 0;
    this.playerController.vy = 0;
    this.vfx.playSpawnParticles(this.player.x, this.player.y);
    this.refreshSeatVisuals();
  }

  public setStressTestMode(enabled: boolean): void {
    if (this.stressTestActive === enabled) return;
    this.stressTestActive = enabled;

    if (enabled) {
      this.spawnTwelveSimulatedPlayers();
    } else {
      this.clearSimulatedPlayers();
    }
    this.refreshSeatVisuals();
  }

  private spawnTwelveSimulatedPlayers(): void {
    this.clearSimulatedPlayers();
    const count = 12;

    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2;
      const sx = Math.max(
        this.roomBounds.minX + 40,
        Math.min(this.roomBounds.maxX - 40, this.tableCx + Math.cos(angle) * 380)
      );
      const sy = Math.max(
        this.roomBounds.minY + 40,
        Math.min(this.roomBounds.maxY - 40, this.tableCy + Math.sin(angle) * 255)
      );

      const start = resolveCollision(sx,sy,this.roomBounds,this.obstacles,20);
      const botChar = CharacterFactory.createSimulatedPlayer(this, i, start.x, start.y);
      this.wireCharacterVFX(botChar);
      this.vfx.playCharacterSpawn(botChar);

      const botCtrl = new CharacterController(botChar, this.roomBounds, this.obstacles, {
        onFootstepDust: (_x, _y, isRunning) => {
          this.vfx.playCharacterFootstep(botChar, isRunning);
        },
      });

      this.network.registerPlayer(botChar.toPlayerStateSnapshot());

      const agent: SimulatedBotAgent = {
        character: botChar,
        controller: botCtrl,
        aiTimerMs: 600 + i * 240,
        targetX: sx,
        targetY: sy,
        mode: 'idle',
        targetSeatId: null,
        running: false,
      };
      this.bots.push(agent);

      // Immediately seat half the simulated players around the table so the room looks lively
      if (i < 6) {
        const available = this.seatManager.getAvailableSeats();
        if (available.length > 0) {
          const seat = available[0];
          botChar.setPosition(seat.standX,seat.standY);
          this.interactionManager.trySitInSpecificSeat(botChar, seat.seatId);
          agent.mode = 'seated';
          agent.aiTimerMs = 2800 + Math.random() * 3500;
        }
      }
    }
  }

  private clearSimulatedPlayers(): void {
    for (const bot of this.bots) {
      this.vfx.clearCharacterEffects(bot.character);
      this.seatManager.releasePlayerSeat(bot.character.playerId);
      this.network.unregisterPlayer(bot.character.playerId);
      bot.character.destroy();
    }
    this.bots = [];
  }

  private wireCharacterVFX(char: Character): void {
    char.onJumpTakeoffCallback = (x, y) => {
      this.vfx.playJumpTakeoff(x, y);
      if (char === this.player) this.vfx.sfx.playJump();
    };
    char.onLandCallback = () => {
      this.vfx.playCharacterLanding(char);
      if (char === this.player) this.vfx.sfx.playLand();
    };
    char.onEmoteTriggeredCallback = (emote) => {
      if (!char.isSimulated) {
        this.vfx.sfx.playEmoteSound(emote);
      }
      // Avoid duplicate floating hearts on full-body sprite packs (uses arched target-seeking heartProjectile instead)
      if (!(char.isUsingSpriteV3() && emote === 'hand_heart')) {
        this.vfx.playVFXForEmote(emote, char);
      }
      let targetActor: Character | null = null;
      if (emote === 'pointing' || emote === 'hand_heart') {
        targetActor = this.resolveNearestOtherPlayerActor(char);
        if (targetActor) {
          this.showTargetFocusRing(targetActor.x, targetActor.y);
        }
      }
      char.targetPlayerId = targetActor?.playerId ?? null;
      this.network.sendEmote(char.playerId, emote, char.emoteStartTimestamp, char.targetPlayerId);
    };
    char.resolveInteractionTargetCallback = (actor) => this.resolveNearestOtherPlayer(actor);
    char.resolveSeatSpecCallback = (seatId) => this.worldEnv.getBenchSpec(seatId) ?? null;
    char.onSpriteEventCallback = (eventName, ox, oy, dir, targetPos) => {
      if (eventName === 'heartProjectile') {
        this.spawnV3HeartProjectile(ox, oy, dir, targetPos);
      }
    };
  }

  private showTargetFocusRing(tx: number, ty: number): void {
    const ring = this.add.ellipse(tx, ty + 2, 68, 22, 0x559487, 0.14).setDepth(355);
    ring.setStrokeStyle(2.2, 0x559487, 0.9);
    this.tweens.add({
      targets: ring,
      scaleX: 1.12,
      scaleY: 1.12,
      alpha: 0,
      duration: 1650,
      ease: 'Sine.easeOut',
      onComplete: () => ring.destroy(),
    });
  }

  /** The publicly announced Village Chief (null: nobody holds the title). Dead or absent players show no crown. */
  public setPublicChief(playerId: string | null): void {
    this.publicChiefId = playerId;
    this.syncMayorCrown();
  }

  public getPublicChief(): string | null {
    return this.publicChiefId;
  }

  /**
   * Synchronizes the head-attached 8-direction golden crown strictly for the single living,
   * visible, server-announced public Village Chief across all rendered actors.
   */
  private syncMayorCrown(): void {
    const actors = [
      this.player,
      ...this.campfireActors,
      ...this.seatedPreviewActors,
      ...this.remotePlayers.values(),
      ...this.bots.map((b) => b.character),
    ];
    for (const actor of actors) {
      if (!actor.active) continue;
      const isMayor = Boolean(
        this.publicChiefId && actor.playerId === this.publicChiefId && actor.visible
      );
      actor.setMayorCrown(isMayor);
    }
  }

  /**
   * DTL Seating V3 atomic single-branch synchronization:
   * - Keeps every idle seated character facing the campfire center.
   * - Updates composite seat state & depth atomically after pointing & ghost visibility.
   * - Hides the separate wooden stool ONLY for seats currently rendered by an alive V3 composite
   *   sprite so empty seats show stool.png, alive seated idle show composite V3, emotes/pointing
   *   show stool + action pose, and dead seats show only the memorial grave.
   */
  private syncSeatedPoses(): void {
    const compositeSeats = new Set<string>();
    const actors = [
      this.player,
      ...this.campfireActors,
      ...this.seatedPreviewActors,
      ...this.remotePlayers.values(),
      ...this.bots.map((b) => b.character),
    ];
    for (const actor of actors) {
      if (!actor.active) continue;
      if (!actor.resolveSeatSpecCallback) {
        actor.resolveSeatSpecCallback = (seatId) => this.worldEnv.getBenchSpec(seatId) ?? null;
      }
      if (!actor.seatId) continue;
      const seat = this.seatManager.getSeat(actor.seatId);
      const still =
        (actor.stateMachine.state === 'SITTING' || actor.stateMachine.state === 'SIT_CHAIR') &&
        !actor.getLocalPointPose() &&
        actor.stateMachine.animation !== 'pointing';
      if (seat && still && actor.direction !== seat.facing) {
        actor.setDirection(seat.facing);
      }
      const seatSpec = this.worldEnv.getBenchSpec(actor.seatId) ?? null;
      actor.syncSeatComposite(seatSpec);
      if (actor.isUsingCompositeSeat()) {
        compositeSeats.add(actor.seatId);
      }
    }
    this.worldEnv.setCompositeSeatedIds(compositeSeats);
  }

  public update(_time: number, delta: number): void {
    // 1. Update local player movement, ambient VFX & animation
    // During a round every living player stays on the server-assigned seat (seated emotes only).
    const seatLocked = this.isSeatLocked();
    this.playerController.setLocomotionLocked(seatLocked);
    if(this.worldEnv.isPresenting(this.player)) this.player.updateCharacter(delta,0.6);
    else this.playerController.updateFromKeyboard(delta);
    this.vfx.updateCharacterAmbient(this.player, delta);

    // Sync local player snapshot to network adapter (replicates state + action start time, never raw frames)
    this.network.sendPosition(this.player.playerId, this.player.x, this.player.y, this.player.direction);
    this.network.sendAnimation(
      this.player.playerId,
      this.player.stateMachine.animation,
      this.player.actionStartTimestamp
    );

    // 2. Update interaction highlight for nearest seat or seated floor posture
    const nearestSeat = this.interactionManager.getNearestInteractableSeat(this.player);
    if (seatLocked || (IS_TOUCH && (this.player.stateMachine.isSeated || this.player.stateMachine.isOnFloor))) {
      this.vfx.setInteractionHighlight(false);
    } else if (this.player.stateMachine.isOnFloor) {
      this.vfx.setInteractionHighlight(true, this.player.x, this.player.y, 'Nhấn E để đứng dậy');
    } else if (nearestSeat) {
      const label = this.player.stateMachine.isSeated ? 'Nhấn E để đứng dậy' : IS_TOUCH ? 'Chạm ghế để ngồi' : 'Nhấn E để ngồi';
      this.vfx.setInteractionHighlight(true, nearestSeat.x, nearestSeat.y, label);
    } else {
      this.vfx.setInteractionHighlight(false);
    }

    // 3. Update simulated 12-player stress-test bots & side-by-side comparison actors
    if (this.bots.length > 0) {
      this.updateSimulatedBots(delta);
    }
    for (const actor of this.comparisonActors) {
      if (actor.active) {
        actor.updateCharacter(delta, 0);
        this.vfx.updateCharacterAmbient(actor, delta);
      }
    }
    for (const actor of this.campfireActors) actor.updateCharacter(delta, 0);
    for (const actor of this.seatedPreviewActors) {
      if (actor.active) actor.updateCharacter(delta, 0);
    }
    for (const remote of this.remotePlayers.values()) {
      if (remote.active) {
        const rAnim = remote.stateMachine.animation;
        const rSpeed = rAnim === 'running' ? 1 : rAnim === 'walking' ? 0.55 : 0;
        remote.updateCharacter(delta, rSpeed);
        this.vfx.updateCharacterAmbient(remote, delta);
      }
    }
    if (this.v3PreviewTargetDummy && this.v3PreviewTargetDummy.active) {
      this.v3PreviewTargetDummy.updateCharacter(delta, 0);
    }
    if (this.v3ParityPartner && this.v3ParityPartner.active) {
      this.v3ParityPartner.updateCharacter(delta, 0);
    }

    // Advance gameplay effects and map lighting.
    this.pointTarget.update(delta);
    this.judgmentScene.update(delta);
    this.vfx.update(delta);
    this.roleVfx.update(delta);
    this.roleSkillVfx.update(delta);
    this.votingWorld.update(delta);
    this.worldEnv.update(delta);
    this.seatGhost.update(delta);
    this.syncMayorCrown();
    this.syncSeatedPoses();
    this.worldEnv.lightCharacter(this.player);
    for(const bot of this.bots) this.worldEnv.lightCharacter(bot.character);
    for (const remote of this.remotePlayers.values()) {
      if (remote.active) this.worldEnv.lightCharacter(remote);
    }
    for(const actors of [this.campfireActors,this.seatedPreviewActors,this.comparisonActors])
      for(const actor of actors) this.worldEnv.lightCharacter(actor);
    if (this.v3PreviewTargetDummy && this.v3PreviewTargetDummy.active) {
      this.worldEnv.lightCharacter(this.v3PreviewTargetDummy);
    }
    if (this.v3ParityPartner && this.v3ParityPartner.active) {
      this.worldEnv.lightCharacter(this.v3ParityPartner);
    }

    // 5. Push throttled telemetry to HUD (12 Hz)
    this.uiRefreshTimer += delta;
    if (this.uiRefreshTimer >= 85 && this.telemetryCallback) {
      this.uiRefreshTimer = 0;
      const def = getCharacterDefinition(this.player.characterId);
      this.telemetryCallback({
        fps: Math.round(this.game.loop.actualFps),
        characterId: this.player.characterId,
        characterName: def.displayName,
        signatureEmoteLabel: def.signatureEmoteLabel,
        emoteCooldownMs: this.player.getEmoteCooldownRemainingMs(),
        vfxQuality: this.vfx.getQuality(),
        state: this.player.getState(),
        animation: this.player.stateMachine.animation,
        direction: this.player.direction,
        x: Math.round(this.player.x),
        y: Math.round(this.player.y),
        isSitting: this.player.stateMachine.isSeated,
        seatId: this.player.seatId,
        isSpeaking: this.player.stateMachine.isSpeaking,
        stressTestActive: this.stressTestActive,
        simulatedCount: this.bots.length,
        activeParticles: this.vfx.particles.getActiveCount(),
        poolSize: this.vfx.particles.getPoolSize(),
        playerSnapshot: this.player.toPlayerStateSnapshot(),
      });
    }
  }

  private updateSimulatedBots(deltaMs: number): void {
    let seatsChanged = false;

    for (const bot of this.bots) {
      if(this.worldEnv.isPresenting(bot.character)){bot.character.updateCharacter(deltaMs,.6);continue;}
      bot.aiTimerMs -= deltaMs;
      this.vfx.updateCharacterAmbient(bot.character, deltaMs);

      if (bot.mode === 'seated') {
        bot.controller.stepMovement(deltaMs, 0, 0, false);
        if (bot.aiTimerMs <= 0) {
          const roll = Math.random();
          if (roll < 0.32) {
            // Stand up and roam
            this.interactionManager.tryToggleSit(bot.character);
            seatsChanged = true;
            bot.mode = 'wander';
            this.pickRandomWaypoint(bot);
            bot.aiTimerMs = 2400 + Math.random() * 2500;
          } else if (roll < 0.65) {
            // Play cards or emote while seated
            bot.character.triggerInteraction('playing_cards');
            bot.aiTimerMs = 2400 + Math.random() * 2200;
          } else {
            // Speak & chat bubble while seated
            bot.character.setSpeaking(true);
            this.vfx.showChatBubble(
              bot.character,
              BOT_CHAT_LINES[Math.floor(Math.random() * BOT_CHAT_LINES.length)],
              2200
            );
            this.time.delayedCall(1800, () => {
              if (bot.character.active) bot.character.setSpeaking(false);
            });
            bot.aiTimerMs = 2600 + Math.random() * 2600;
          }
        }
        continue;
      }

      if (bot.mode === 'seek_seat' && bot.targetSeatId) {
        const seat = this.seatManager.getSeat(bot.targetSeatId);
        if (!seat || seat.occupiedBy !== null || bot.aiTimerMs<=0) {
          bot.mode = 'wander';
          bot.targetSeatId = null;
          this.pickRandomWaypoint(bot);
        } else {
          const dx = seat.standX - bot.character.x;
          const dy = seat.standY - bot.character.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 28) {
            const res = this.interactionManager.trySitInSpecificSeat(bot.character, seat.seatId);
            seatsChanged = true;
            bot.mode = res.type === 'sit' ? 'seated' : 'idle';
            bot.targetSeatId = null;
            bot.aiTimerMs = 3000 + Math.random() * 3500;
            bot.controller.stepMovement(deltaMs, 0, 0, false);
          } else {
            bot.controller.stepMovement(deltaMs, dx, dy, false);
          }
        }
        continue;
      }

      if (bot.mode === 'wander') {
        const dx = bot.targetX - bot.character.x;
        const dy = bot.targetY - bot.character.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 24 || bot.aiTimerMs <= 0) {
          bot.mode = 'idle';
          bot.aiTimerMs = 1200 + Math.random() * 2200;
          bot.controller.stepMovement(deltaMs, 0, 0, false);
        } else {
          bot.controller.stepMovement(deltaMs, dx, dy, bot.running);
        }
        continue;
      }

      // Idle mode: pick next action
      bot.controller.stepMovement(deltaMs, 0, 0, false);
      if (bot.aiTimerMs <= 0) {
        const roll = Math.random();
        if (roll < 0.42) {
          bot.mode = 'wander';
          bot.running = Math.random() < 0.35;
          this.pickRandomWaypoint(bot);
          bot.aiTimerMs = 2600 + Math.random() * 2400;
        } else if (roll < 0.68) {
          const free = this.seatManager.getAvailableSeats();
          if (free.length > 0) {
            const chosen = free[Math.floor(Math.random() * free.length)];
            bot.mode = 'seek_seat';
            bot.targetSeatId = chosen.seatId;
            bot.aiTimerMs = 6000;
          } else {
            bot.aiTimerMs = 1400;
          }
        } else if (roll < 0.88) {
          // 50% chance to showcase the bot's unique signature emote!
          if (Math.random() < 0.5) {
            bot.character.triggerSignatureEmote(true);
            bot.aiTimerMs = 3200 + Math.random() * 1800;
          } else {
            const emote = BOT_EMOTES[Math.floor(Math.random() * BOT_EMOTES.length)];
            bot.character.triggerEmote(emote, undefined, true);
            bot.aiTimerMs = 2200 + Math.random() * 1800;
          }
        } else {
          bot.character.startJump();
          bot.aiTimerMs = 1500 + Math.random() * 1400;
        }
      }
    }

    if (seatsChanged) {
      this.refreshSeatVisuals();
    }
  }

  private pickRandomWaypoint(bot: SimulatedBotAgent): void {
    const angle = Math.random() * Math.PI * 2;
    const rx = 310 + Math.random() * 165;
    const ry = 205 + Math.random() * 90;
    bot.targetX = Math.max(
      this.roomBounds.minX + 36,
      Math.min(this.roomBounds.maxX - 36, this.tableCx + Math.cos(angle) * rx)
    );
    bot.targetY = Math.max(
      this.roomBounds.minY + 36,
      Math.min(this.roomBounds.maxY - 36, this.tableCy + Math.sin(angle) * ry)
    );
  }

  private buildCozyRoom(): void {
    const g = this.add.graphics();
    g.setDepth(0);
    this.classicRoomObjs.push(g);

    // Extended warm dark-walnut ambient surround so ultrawide monitors never show harsh black bars
    g.fillStyle(0x1b130e, 1);
    g.fillRect(-1200, -800, this.worldWidth + 2400, this.worldHeight + 1600);

    // Subtle timber outer frame around the room
    g.fillStyle(0x281c14, 1);
    g.fillRoundedRect(38, 28, 1204, 766, 16);
    g.lineStyle(3, 0x3f2b1d, 0.9);
    g.strokeRoundedRect(38, 28, 1204, 766, 16);

    // Top cozy wood-paneled wall (upper plaster + lower wainscoting)
    g.fillStyle(0x5b412e, 1);
    g.fillRect(72, 42, 1136, 96);
    g.fillStyle(0x473122, 1);
    g.fillRect(72, 88, 1136, 50);
    g.fillStyle(0x362418, 1);
    g.fillRect(72, 124, 1136, 14); // Baseboard
    g.fillStyle(0x6e4f38, 1);
    g.fillRect(72, 85, 1136, 4); // Chair rail molding

    // Wainscoting vertical grooves
    g.lineStyle(1.5, 0x2e1e14, 0.75);
    for (let x = 104; x < 1200; x += 48) {
      g.lineBetween(x, 89, x, 124);
    }

    // Left cozy night window with moonlight & stars
    g.fillStyle(0x16243d, 1);
    g.fillRoundedRect(130, 50, 96, 62, 6);
    g.fillStyle(0xfef3c7, 0.85);
    g.fillCircle(152, 66, 6); // Moon
    g.fillStyle(0xe0f2fe, 0.9);
    g.fillCircle(186, 62, 1.5);
    g.fillCircle(206, 72, 1.5);
    g.fillCircle(172, 80, 1.2);
    g.fillCircle(198, 92, 1.3);
    g.lineStyle(4, 0x3b2618, 1);
    g.strokeRoundedRect(130, 50, 96, 62, 6);
    g.lineStyle(2.5, 0x3b2618, 1);
    g.lineBetween(178, 50, 178, 112);
    g.lineBetween(130, 81, 226, 81);
    // Soft blue moonlight spill on floor
    g.fillStyle(0x93c5fd, 0.06);
    g.fillTriangle(130, 138, 226, 138, 265, 240);
    g.fillTriangle(130, 138, 100, 240, 265, 240);

    // Center framed board-game tapestry / wall art
    g.fillStyle(0x2e1d13, 1);
    g.fillRoundedRect(584, 50, 112, 60, 5);
    g.fillStyle(0x7c2d12, 1);
    g.fillRect(592, 56, 96, 48);
    g.lineStyle(2, 0xfbbf24, 0.75);
    g.strokeRect(596, 60, 88, 40);
    g.fillStyle(0xfef3c7, 0.85);
    g.fillCircle(640, 80, 12);
    g.fillStyle(0xb45309, 1);
    g.fillCircle(640, 80, 7);

    // Right wooden bookshelf with colorful board-game boxes
    g.fillStyle(0x3b2517, 1);
    g.fillRoundedRect(1038, 48, 116, 76, 4);
    g.fillStyle(0x26170e, 1);
    g.fillRect(1044, 54, 104, 28);
    g.fillRect(1044, 88, 104, 30);
    const boxColors = [0xdc2626, 0x2563eb, 0x059669, 0xd97706, 0x7c3aed, 0x0891b2];
    for (let i = 0; i < 6; i++) {
      g.fillStyle(boxColors[i], 0.9);
      g.fillRect(1048 + i * 16, 60 + (i % 2) * 4, 12, 22 - (i % 2) * 4);
      g.fillStyle(boxColors[(i + 3) % 6], 0.9);
      g.fillRect(1048 + i * 16, 94 + ((i + 1) % 2) * 3, 13, 24 - ((i + 1) % 2) * 3);
    }

    // Warm wooden plank floor with staggered joints
    g.fillStyle(0x916744, 1);
    g.fillRect(72, 138, 1136, 622);

    const plankPalette = [0x8b6240, 0x976d49, 0x845b3a, 0x9c724d];
    let rowIdx = 0;
    for (let y = 138; y < 760; y += 34) {
      const h = Math.min(34, 760 - y);
      g.fillStyle(plankPalette[rowIdx % plankPalette.length], 0.85);
      g.fillRect(72, y, 1136, h);
      g.lineStyle(1, 0x5c3d24, 0.38);
      g.lineBetween(72, y, 1208, y);

      // Staggered vertical plank seams
      const offset = (rowIdx % 3) * 58;
      for (let x = 130 + offset; x < 1190; x += 175) {
        g.lineBetween(x, y, x, y + h);
      }
      rowIdx++;
    }

    // Subtle warm central overhead lamp glow on floor
    g.fillStyle(0xfef3c7, 0.08);
    g.fillEllipse(this.tableCx, this.tableCy, 880, 560);
    g.fillStyle(0xfde68a, 0.06);
    g.fillEllipse(this.tableCx, this.tableCy, 660, 420);

    // Side & bottom walls with trim
    g.fillStyle(0x3a2619, 1);
    g.fillRect(48, 42, 24, 722);
    g.fillRect(1208, 42, 24, 722);
    g.fillRect(48, 760, 1184, 24);
    g.lineStyle(3, 0x24170f, 1);
    g.strokeRect(72, 42, 1136, 718);

    // Warm glowing wall sconces (left-center & right-center)
    for (const sx of [380, 900]) {
      g.fillStyle(0xfbbf24, 0.14);
      g.fillCircle(sx, 82, 68);
      g.fillStyle(0xfde68a, 0.22);
      g.fillCircle(sx, 82, 34);
      g.fillStyle(0xfef3c7, 0.95);
      g.fillCircle(sx, 80, 9);
      g.fillStyle(0x291c12, 1);
      g.fillRoundedRect(sx - 6, 88, 12, 11, 2);
    }

    // Cozy ornate braided oval carpet rug beneath the board-game table
    g.fillStyle(0x1f140e, 0.25);
    g.fillEllipse(this.tableCx, this.tableCy + 8, 694, 464);
    g.fillStyle(0x7c2d12, 0.94);
    g.fillEllipse(this.tableCx, this.tableCy, 684, 456);
    g.lineStyle(5, 0xd97706, 0.65);
    g.strokeEllipse(this.tableCx, this.tableCy, 656, 430);
    g.lineStyle(2, 0xfef3c7, 0.35);
    g.strokeEllipse(this.tableCx, this.tableCy, 630, 408);
    g.fillStyle(0x9a3412, 0.5);
    g.fillEllipse(this.tableCx, this.tableCy, 590, 380);

    // Corner decorative potted plants with warmer shading
    const corners = [
      { x: 112, y: 162 },
      { x: 1168, y: 162 },
      { x: 112, y: 724 },
      { x: 1168, y: 724 },
    ];
    for (const c of corners) {
      g.fillStyle(0x1f1611, 0.35);
      g.fillEllipse(c.x, c.y + 10, 44, 18);
      g.fillStyle(0xa14d2c, 1);
      g.fillCircle(c.x, c.y, 16);
      g.lineStyle(2, 0x5c2814, 1);
      g.strokeCircle(c.x, c.y, 16);
      g.fillStyle(0x22543d, 1);
      g.fillCircle(c.x - 9, c.y - 10, 12);
      g.fillCircle(c.x + 9, c.y - 9, 11);
      g.fillCircle(c.x, c.y - 17, 12);
      g.fillStyle(0x34d399, 0.35);
      g.fillCircle(c.x - 3, c.y - 18, 5);
      g.fillCircle(c.x + 6, c.y - 11, 4);
    }
  }

  private buildBoardGameTable(): void {
    const g = this.add.graphics();
    this.tableGraphic = g;
    this.classicRoomObjs.push(g);
    g.setDepth(this.tableCy);

    const cx = this.tableCx;
    const cy = this.tableCy;

    // Soft multi-layer ground shadow under table
    g.fillStyle(0x18100c, 0.38);
    g.fillEllipse(cx, cy + 24, 434, 248);
    g.fillStyle(0x18100c, 0.25);
    g.fillEllipse(cx, cy + 18, 422, 240);

    // Table apron / pedestal rim
    g.fillStyle(0x3b2214, 1);
    g.fillEllipse(cx, cy + 12, 416, 236);

    // Polished mahogany tabletop rim with inner bevel
    g.fillStyle(0x6e3f24, 1);
    g.fillEllipse(cx, cy, 414, 234);
    g.lineStyle(3, 0x3b2214, 1);
    g.strokeEllipse(cx, cy, 414, 234);
    g.lineStyle(1.5, 0xa1623d, 0.6);
    g.strokeEllipse(cx, cy - 1, 404, 224);

    // Emerald green board-game felt playing surface
    g.fillStyle(0x1b5e3f, 1);
    g.fillEllipse(cx, cy - 2, 368, 196);
    g.fillStyle(0x23734e, 0.55);
    g.fillEllipse(cx, cy - 4, 310, 160);
    g.lineStyle(2, 0xeab308, 0.6);
    g.strokeEllipse(cx, cy - 2, 356, 184);

    // Center board-game map
    g.fillStyle(0x143d2a, 0.45);
    g.fillRoundedRect(cx - 72, cy - 38, 148, 82, 9);
    g.fillStyle(0xf7ead0, 0.96);
    g.fillRoundedRect(cx - 74, cy - 42, 148, 82, 8);
    g.lineStyle(2, 0x78350f, 0.85);
    g.strokeRoundedRect(cx - 74, cy - 42, 148, 82, 8);

    // Board path tiles
    const tileColors = [0xf59e0b, 0xef4444, 0x3b82f6, 0x10b981];
    for (let i = 0; i < 8; i++) {
      g.fillStyle(tileColors[i % tileColors.length], 0.85);
      g.fillRoundedRect(cx - 60 + i * 15, cy - 29, 12, 12, 2);
      g.fillRoundedRect(cx - 60 + i * 15, cy + 13, 12, 12, 2);
    }

    // Center tabletop warm lantern glow
    g.fillStyle(0xfef3c7, 0.25);
    g.fillCircle(cx, cy - 1, 24);
    g.fillStyle(0xfbbf24, 0.9);
    g.fillCircle(cx, cy - 1, 7);
    g.fillStyle(0xffffff, 0.9);
    g.fillCircle(cx, cy - 2, 3);

    // Small card deck & fanned cards
    g.fillStyle(0x1e3a8a, 1);
    g.fillRoundedRect(cx - 118, cy - 15, 24, 32, 4);
    g.lineStyle(1.5, 0xfef3c7, 0.9);
    g.strokeRoundedRect(cx - 118, cy - 15, 24, 32, 4);

    g.fillStyle(0xb91c1c, 1);
    g.fillRoundedRect(cx - 108, cy - 11, 22, 30, 4);
    g.strokeRoundedRect(cx - 108, cy - 11, 22, 30, 4);

    // Pair of dice
    g.fillStyle(0xffffff, 1);
    g.fillRoundedRect(cx + 96, cy - 12, 15, 15, 3);
    g.fillRoundedRect(cx + 114, cy + 2, 15, 15, 3);
    g.fillStyle(0x1e293b, 1);
    g.fillCircle(cx + 103.5, cy - 4.5, 2);
    g.fillCircle(cx + 118, cy + 6, 1.6);
    g.fillCircle(cx + 125, cy + 13, 1.6);
  }

  private buildTwelveSeats(): void {
    const seats = this.seatManager.getSeats();
    for (const seat of seats) {
      const chair = this.add.container(seat.x + Math.cos((seat.index / 12)*Math.PI*2-Math.PI/2)*14, seat.y - 19);
      chair.setDepth(seat.y - 12);
      this.classicRoomObjs.push(chair);

      // Outward angle for cozy wooden backrest
      const outAngle = Math.atan2(seat.y - this.tableCy, seat.x - this.tableCx);
      const backX = Math.cos(outAngle) * 14;
      const backY = Math.sin(outAngle) * 9;

      const shadow = this.add.ellipse(0, 21, 50, 22, 0x18100c, 0.42);
      const backrest = this.add
        .ellipse(backX, backY - 3, 26, 14, 0x4a2916, 1)
        .setStrokeStyle(2, 0x26140a, 1);
      const frame = this.add.ellipse(0, 2, 44, 26, 0x63371e, 1).setStrokeStyle(2, 0x2b180d, 1);
      const cushion = this.add.ellipse(0, 0, 36, 19, 0xb45309, 1).setStrokeStyle(1.5, 0xfef3c7, 0.45);
      const badge = this.add
        .text(0, 0, `${seat.index + 1}`, {
          fontFamily: 'Inter, system-ui, sans-serif',
          fontSize: '10px',
          fontStyle: 'bold',
          color: '#fef3c7',
        })
        .setOrigin(0.5);

      const base=this.add.rectangle(0,12,36,16,0x593016).setStrokeStyle(2,0x2b180d);
      chair.add([shadow, base, backrest, frame, cushion, badge]);
      this.seatVisuals.set(seat.seatId, { cushion, badge });
    }
  }

  private refreshSeatVisuals(): void {
    const seats: readonly SeatDefinition[] = this.seatManager.getSeats();
    for (const seat of seats) {
      const vis = this.seatVisuals.get(seat.seatId);
      if (!vis) continue;
      if (seat.occupiedBy) {
        vis.cushion.setFillStyle(0x15803d, 1);
      } else {
        vis.cushion.setFillStyle(0xb45309, 1);
      }
    }
  }

  private handleResize(): void {
    this.updateCameraViewport();
  }
}
