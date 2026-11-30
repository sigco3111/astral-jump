import Phaser from 'phaser';
import './style.css';
import { PHYSICS, VIEW_H, VIEW_W } from './config';
import { audio } from './audio/engine';
import { loadSettings } from './core/save';
import { BootScene } from './scenes/BootScene';
import { CreditsScene } from './scenes/CreditsScene';
import { GameScene } from './scenes/GameScene';
import { ProfileScene } from './scenes/ProfileScene';
import { StoryScene } from './scenes/StoryScene';
import { TimesScene } from './scenes/TimesScene';
import { TitleScene } from './scenes/TitleScene';
import { WorldMapScene } from './scenes/WorldMapScene';
import { CHAPTERS } from './content/chapters';
import { parseLevel } from './content/level';
import { pillSpots } from './core/devjump';
import { Run } from './core/run';
import { startLab } from './lab/start';
import { wireTouchPad } from './ui/touch';

const saved = loadSettings();
audio.setVolumes(saved.musicVolume ?? 1, saved.sfxVolume ?? 1);

// Phaser draws text to a canvas once, so the bundled Korean font must be ready first.
// Never block the game on it: after 3 s it starts with the fallback font.
const fontReady = Promise.race([
  Promise.all([document.fonts.load("16px Galmuri11", '가나다ABC'), document.fonts.load("600 20px Galmuri11", '가')]),
  new Promise((resolve) => window.setTimeout(resolve, 3000)),
]).catch(() => undefined);
await fontReady;

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: VIEW_W,
  height: VIEW_H,
  pixelArt: true,
  roundPixels: true,
  backgroundColor: '#080a1c',
  // The player-name field is a real <input>, so the browser keyboard (and the
  // phone keyboard) does the typing instead of the game listening for keys.
  dom: { createContainer: true },
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  physics: {
    default: 'arcade',
    arcade: {
      gravity: { x: 0, y: PHYSICS.gravity },
      debug: false,
    },
  },
  scene: [BootScene, ProfileScene, TitleScene, StoryScene, GameScene, CreditsScene, WorldMapScene, TimesScene],
});

// Browsers only allow audio after a gesture, so the first one anywhere starts it.
const unlock = () => {
  audio.start();
  audio.applyMute(loadSettings().mute);
  window.removeEventListener('pointerdown', unlock);
  window.removeEventListener('keydown', unlock);
};
window.addEventListener('pointerdown', unlock);
window.addEventListener('keydown', unlock);

document.documentElement.lang = saved.language;
const TOUCH_KO: Record<string, string> = { left: '왼쪽', right: '오른쪽', jump: '점프', astral: '유체' };
if (saved.language === 'ko') {
  document.title = 'Astral Jump — 유체 이탈 플랫포머';
  document.querySelectorAll<HTMLButtonElement>('button[data-touch]').forEach((b) => {
    const k = b.dataset.touch ?? '';
    if (TOUCH_KO[k]) b.setAttribute('aria-label', TOUCH_KO[k]);
    if (k === 'jump' || k === 'astral') b.textContent = TOUCH_KO[k];
  });
}
const pad = document.getElementById('touch');
if (pad) {
  wireTouchPad(pad);
  if (window.matchMedia('(pointer: coarse)').matches) pad.hidden = false;
  window.addEventListener(
    'touchstart',
    () => {
      pad.hidden = false;
    },
    { once: true, passive: true }
  );
}

// The thread prototype: `npm run lab`, or ?lab in development. The game build
// drops this whole block.
if (import.meta.env.MODE === 'lab' || (import.meta.env.DEV && window.location.search.includes('lab'))) {
  const wait = window.setInterval(() => {
    const [scene] = game.scene.getScenes(true);
    if (!scene || scene.scene.key === 'boot') return;
    window.clearInterval(wait);
    startLab(game);
  }, 16);
}

// Dev hook: a browser session (or a Playwright run) can read the live scene
// without guessing from pixels. Stripped from the production bundle.
if (import.meta.env.DEV) {
  (window as unknown as { __game: Phaser.Game }).__game = game;
  (window as unknown as { __audio: typeof audio }).__audio = audio;

  // Straight into any room, or onto any of its pills: __jump('2-4'), __jump('2-4', 1).
  // Also from the address bar: ?room=2-4&pill=1. No menus, no cards, no fades.
  const jump = (id: string, pill?: number, body = 'iris'): boolean => {
    const chapterIndex = CHAPTERS.findIndex((chapter) => chapter.levels.some((level) => level.id === id));
    if (chapterIndex < 0) return false;
    const run = new Run(body);
    run.replay = true;
    run.chapterIndex = chapterIndex;
    run.levelIndex = CHAPTERS[chapterIndex].levels.findIndex((level) => level.id === id);
    const at = pill === undefined ? undefined : pillSpots(parseLevel(run.level))[pill];
    for (const scene of game.scene.getScenes(true)) game.scene.stop(scene.scene.key);
    game.scene.start('game', { run, at: at ?? undefined });
    return true;
  };
  (window as unknown as { __jump: typeof jump }).__jump = jump;
  const query = new URLSearchParams(window.location.search);
  const room = query.get('room');
  if (room) {
    const wait = window.setInterval(() => {
      const [scene] = game.scene.getScenes(true);
      if (!scene || scene.scene.key === 'boot') return;
      window.clearInterval(wait);
      jump(room, query.has('pill') ? Number(query.get('pill')) : undefined);
    }, 16);
  }
}
