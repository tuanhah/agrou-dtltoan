import { dtlAudio } from '@/audio/DtlAudioEngine';
import { exposeForDev } from '@/dev/devMode';
import Phaser from 'phaser';
import type { DtlRoomSummary, DtlUserProfile } from './auth/dtlAuthClient';
import { CharacterPlayground } from './scenes/CharacterPlayground';
import { PreloadScene } from './scenes/PreloadScene';
import { mountDtlTitleScreen } from './ui/DtlTitleScreen';
import { mountFullscreen } from './ui/Fullscreen';
import { buildGameShell } from './ui/GameShell';
import { TEXT_SIZE_EVENT, applyPlayerPrefs } from './ui/PlayerPrefs';
import { PlaygroundUIController, mountPlaygroundUI } from './ui/PlaygroundUI';
import { setRoomConfig } from './werewolf/RoomConfig';
import './ui/wide-screen.css';
// Last, so that it wins over the desktop rules
import './ui/mobile.css';

const appEl = document.getElementById('app')!;
const canvasHost = document.getElementById('game-container')!;
const gameShell = buildGameShell(appEl, canvasHost);
const rotateOverlayEl = document.getElementById('dtl-rotate-overlay');
const rotateLockBtn = document.getElementById('dtl-rotate-lock-btn') as HTMLButtonElement | null;
const rotateHintEl = document.getElementById('dtl-rotate-hint');

let phaserGame: Phaser.Game | null = null;
let activeScene: CharacterPlayground | null = null;
let playgroundUI: PlaygroundUIController | null = null;
let uiMounted = false;
let pendingUser: DtlUserProfile | null = null;
let pendingRoom: DtlRoomSummary | null = null;
let inActiveGame = false;
let isMobilePortraitBlocked = false;
let wantsBots = false;
let currentSettings = { sound: !dtlAudio.isMuted(), reducedMotion: false };

dtlAudio.init();
// Names on the map are drawn once: their font has to be there before the game starts
void document.fonts?.load('800 16px "DTL UI"', 'Aạ');
exposeForDev('__DTL_AUDIO__', dtlAudio);

const portraitMediaQuery =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(
        '(orientation: portrait) and (max-width: 767px), (orientation: portrait) and (max-width: 900px) and (pointer: coarse)'
      )
    : null;

function syncMobilePortraitLock(): void {
  const blocked = Boolean(portraitMediaQuery?.matches);
  isMobilePortraitBlocked = blocked;
  document.documentElement.classList.toggle('dtl-portrait-blocked', blocked);
  if (rotateOverlayEl) {
    rotateOverlayEl.setAttribute('aria-hidden', blocked ? 'false' : 'true');
  }
  if (activeScene?.input?.keyboard) {
    const dialogOpen = Boolean(document.querySelector('dialog[open]'));
    activeScene.input.keyboard.enabled = inActiveGame && !blocked && !dialogOpen;
  }
  if (!blocked && rotateHintEl) {
    rotateHintEl.textContent = '';
  }
}

if (portraitMediaQuery) {
  syncMobilePortraitLock();
  if (typeof portraitMediaQuery.addEventListener === 'function') {
    portraitMediaQuery.addEventListener('change', syncMobilePortraitLock);
  } else {
    portraitMediaQuery.addListener(syncMobilePortraitLock);
  }
  window.addEventListener('resize', syncMobilePortraitLock);
  window.addEventListener('orientationchange', syncMobilePortraitLock);
}

rotateLockBtn?.addEventListener('click', async () => {
  try {
    if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
      await document.documentElement.requestFullscreen();
    }
  } catch {
    // Fullscreen optional on iOS Safari
  }
  try {
    const orientationApi = screen.orientation as ScreenOrientation & {
      lock?: (orientation: 'landscape') => Promise<void>;
    };
    if (orientationApi && typeof orientationApi.lock === 'function') {
      await orientationApi.lock('landscape');
      syncMobilePortraitLock();
      return;
    }
  } catch {
    // Browser requires manual device rotation (e.g. iOS Safari or locked auto-rotate)
  }
  if (rotateHintEl) {
    rotateHintEl.textContent =
      'Trình duyệt yêu cầu xoay thiết bị thủ công. Hãy tắt khóa xoay dọc và xoay ngang điện thoại.';
  }
});

function applySettingsToScene(scene: CharacterPlayground): void {
  dtlAudio.setMuted(!currentSettings.sound);
  scene.vfx.sfx.setMuted(!currentSettings.sound);
  scene.worldEnv.ambientAudio.setMuted(!currentSettings.sound);
  scene.setReducedMotion(currentSettings.reducedMotion);
  document.documentElement.classList.toggle('dtl-reduced-motion', currentSettings.reducedMotion);
}

function applyUserToScene(scene: CharacterPlayground, user: DtlUserProfile): void {
  scene.player.setDisplayName(user.displayName);
  scene.player.setBadge(user.equip?.badge ?? null);
  const desiredChar = user.character ?? user.avatar;
  if (scene.player.characterId !== desiredChar) {
    scene.selectCharacter(desiredChar);
  }
  applySettingsToScene(scene);
  if (scene.input.keyboard) {
    scene.input.keyboard.enabled = inActiveGame && !isMobilePortraitBlocked;
  }
}

/** Phones draw the small map at twice its size on the page, or it looks blurred. */
const canvasDensity =
  window.matchMedia('(hover: none) and (pointer: coarse)').matches && Math.min(screen.width, screen.height) <= 560
    ? Math.min(2, Math.max(1, window.devicePixelRatio || 1))
    : 1;

function bootGameIfNeeded(): void {
  if (phaserGame) return;

  const config: Phaser.Types.Core.GameConfig = {
    type: Phaser.WEBGL,
    parent: 'game-container',
    backgroundColor: '#1a1410',
    scale: {
      mode: canvasDensity > 1 ? Phaser.Scale.NONE : Phaser.Scale.RESIZE,
      zoom: 1 / canvasDensity,
      autoCenter: canvasDensity > 1 ? Phaser.Scale.NO_CENTER : Phaser.Scale.CENTER_BOTH,
      width: canvasHost.clientWidth * canvasDensity,
      height: canvasHost.clientHeight * canvasDensity,
    },
    render: {
      antialias: true,
      pixelArt: false,
      roundPixels: false,
    },
    scene: [PreloadScene, CharacterPlayground],
  };

  phaserGame = new Phaser.Game(config);
  exposeForDev('__CHARACTER_GAME__', phaserGame);
  // The map slot changes with the window and with the HUD around it
  const fit = () => {
    if (!canvasHost.clientWidth || !phaserGame?.isBooted) return;
    if (canvasDensity > 1) phaserGame.scale.resize(canvasHost.clientWidth * canvasDensity, canvasHost.clientHeight * canvasDensity);
    else if (phaserGame.scale.getParentBounds()) phaserGame.scale.refresh();
  };
  phaserGame.events.once(Phaser.Core.Events.READY, fit);
  new ResizeObserver(fit).observe(canvasHost);
}

/** The handbook's last page: the practice setup, once the game stands. */
function openWantedBots(): void {
  if (!wantsBots || !playgroundUI) return;
  wantsBots = false;
  playgroundUI.openBotSetup();
}

window.addEventListener(TEXT_SIZE_EVENT, () => activeScene?.updateCameraViewport());
applyPlayerPrefs();

/** Out of the village: nothing of it moves, listens or sounds any more. */
function leaveVillage(): void {
  inActiveGame = false;
  playgroundUI?.onLeaveMatch();
  if (activeScene) {
    activeScene.worldEnv.ambientAudio.setPaused(true);
    if (activeScene.input.keyboard) activeScene.input.keyboard.enabled = false;
  }
  phaserGame?.loop.sleep();
  appEl.classList.add('hidden');
}

const titleController = mountDtlTitleScreen({
  onEnterGame: (user, room) => {
    setRoomConfig(room);
    pendingUser = user;
    pendingRoom = room ?? null;
    inActiveGame = true;
    appEl.classList.remove('hidden');
    bootGameIfNeeded();
    phaserGame?.loop.wake();
    if (activeScene) {
      activeScene.worldEnv.ambientAudio.setPaused(false);
      applyUserToScene(activeScene, user);
      playgroundUI?.enterRoom(pendingRoom);
      openWantedBots();
    }
  },
  onPlayWithBots: () => {
    wantsBots = true;
    titleController.enterGame();
  },
  onReturnToLobby: (user) => {
    pendingUser = user;
    leaveVillage();
  },
  onUserUpdated: (user) => {
    pendingUser = user;
    if (activeScene) {
      applyUserToScene(activeScene, user);
    }
  },
  onLoggedOut: () => {
    pendingUser = null;
    leaveVillage();
  },
  onSettingsChanged: (settings) => {
    currentSettings = { ...settings };
    dtlAudio.setMuted(!currentSettings.sound);
    document.documentElement.classList.toggle('dtl-reduced-motion', currentSettings.reducedMotion);
    if (activeScene) {
      applySettingsToScene(activeScene);
    }
  },
});

mountFullscreen((text) => titleController.toast(text));

window.addEventListener('playground-ready', (ev) => {
  const detail = (ev as CustomEvent<{ scene: CharacterPlayground }>).detail;
  const uiRoot = document.getElementById('ui-overlay');
  if (!uiRoot || !detail?.scene) return;

  activeScene = detail.scene;
  if (!uiMounted) {
    uiMounted = true;
    playgroundUI = mountPlaygroundUI(uiRoot, gameShell, activeScene, {
      getUser: () => titleController.getUser() ?? pendingUser,
      onUserUpdated: (user) => {
        pendingUser = user;
        titleController.syncExternalUserUpdate(user);
      },
      onOpenSettings: () => titleController.openSettings(),
      onLeave: () => titleController.requestReturnToLobby(),
      onOpenProfile: () => titleController.openProfile(),
      notify: (text) => titleController.toast(text),
      onRoomChanged: (room) => titleController.syncRoom(room),
      onRoomClosed: (reason) => titleController.closeRoom(reason),
      social: titleController.social,
    });
  }

  if (pendingUser) {
    applyUserToScene(activeScene, pendingUser);
    playgroundUI?.enterRoom(pendingRoom);
    openWantedBots();
  } else if (activeScene.input.keyboard) {
    activeScene.input.keyboard.enabled = false;
  }
});
