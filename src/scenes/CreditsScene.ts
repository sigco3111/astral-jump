import Phaser from 'phaser';
import { FONT_FAMILY } from '../config';
import { totalShards } from '../content/chapters';
import { t } from '../content/strings';
import { music } from '../audio/music';
import { FIRST_ROOMS } from '../core/leaderboard';
import { activeProfile, leaderboard, loadSettings, recordRun, saveSettings } from '../core/save';
import { gamepad } from '../core/gamepad';
import { formatTime } from '../core/time';
import { VIEW_H, VIEW_W } from '../config';
import type { Run } from '../core/run';
import type { Lang } from '../types';

interface CreditsData {
  run?: Run;
  /** True the first time the run finishes with all nine shards. */
  unlocked?: boolean;
}

/**
 * The card after the ending. It owns nothing but the roll of names and the
 * run the player finished with; the story card hands over and goes away.
 */
export class CreditsScene extends Phaser.Scene {
  private run?: Run;
  private lang: Lang = 'es';
  private ready = false;
  private bestMs = 0;
  private newRecord = false;
  private unlockedNow = false;

  constructor() {
    super('credits');
  }

  init(data: CreditsData = {}): void {
    this.run = data.run;
    this.unlockedNow = data.unlocked === true;
    const settings = loadSettings();
    this.lang = settings.language;
    this.bestMs = settings.bestTimeMs ?? 0;
    this.newRecord = false;

    const time = Math.round(this.run?.timeMs ?? 0);
    if (this.run && !this.run.isBonus && !this.run.replay) {
      recordRun(this.run.character.id, time, this.run.shards.size, this.run.rooms);
    }
    const bestRooms = settings.bestRooms ?? FIRST_ROOMS;
    const rooms = this.run?.rooms ?? bestRooms;
    const longer = rooms > bestRooms;
    const faster = rooms === bestRooms && time < this.bestMs;
    // The attic is a victory lap: it never competes for the main record.
    if (!this.run?.isBonus && !this.run?.replay && time > 0 && (this.bestMs === 0 || longer || faster)) {
      const old = this.bestMs;
      // The record of the shorter tower moves to the board instead of being lost.
      const logged = leaderboard().some(
        (row) => row.playerId === activeProfile()?.id && row.character !== null && row.rooms === bestRooms && row.timeMs <= old
      );
      if (longer && old > 0 && !logged) recordRun('', old, 0, bestRooms);
      this.newRecord = old > 0 && !longer;
      this.bestMs = time;
      saveSettings({ ...settings, bestTimeMs: time, bestRooms: rooms });
    }
  }

  create(): void {
    this.ready = false;

    this.add.image(-240, 0, 'bg-sky').setOrigin(0, 0).setAlpha(0.55);
    const veil = this.add.graphics();
    veil.fillStyle(0x05040c, 0.82);
    veil.fillRect(0, 0, VIEW_W, VIEW_H);

    this.add
      .text(VIEW_W / 2, 92, t(this.lang, 'credits.title'), {
        fontFamily: FONT_FAMILY,
        fontSize: '40px',
        color: '#f2e8d5',
      })
      .setOrigin(0.5)
      .setLetterSpacing(6)
      .setShadow(4, 4, '#0a0812', 6);

    this.add
      .text(VIEW_W / 2, 136, t(this.lang, 'credits.by'), {
        fontFamily: FONT_FAMILY,
        fontSize: '15px',
        color: '#98a6c4',
      })
      .setOrigin(0.5);

    const rows: Array<[string, string]> = [
      [t(this.lang, 'credits.role.design'), 'David7ce'],
      [t(this.lang, 'credits.role.music'), 'David7ce'],
      [t(this.lang, 'credits.role.engine'), 'Phaser 3 (MIT)'],
      [t(this.lang, 'credits.role.tools'), 'TypeScript · Vite'],
      [t(this.lang, 'credits.role.jam'), 'Game Off 2026 · SHIFT'],
    ];

    const top = 160;
    const step = 34;
    rows.forEach(([role, value], index) => {
      const y = top + index * step;
      this.add
        .text(VIEW_W / 2 - 14, y, role.toUpperCase(), {
          fontFamily: FONT_FAMILY,
          fontSize: '12px',
          color: '#7f8798',
        })
        .setOrigin(1, 0.5)
        .setLetterSpacing(2);
      this.add
        .text(VIEW_W / 2 + 14, y, value, {
          fontFamily: FONT_FAMILY,
          fontSize: '16px',
          color: '#e8e2d6',
        })
        .setOrigin(0, 0.5);
    });

    const rowsEnd = top + rows.length * step;

    this.add
      .text(VIEW_W / 2, rowsEnd + 8, t(this.lang, 'credits.ai'), {
        fontFamily: FONT_FAMILY,
        fontSize: '11px',
        color: '#7f8798',
      })
      .setOrigin(0.5)
      .setAlpha(0.9);

    if (this.run) {
      const runY = rowsEnd + 32;
      this.add
        .text(
          VIEW_W / 2,
          runY,
          t(this.lang, 'credits.run', {
            body: this.run.character.name,
            shards: this.run.shards.size,
            total: totalShards(),
            time: formatTime(this.run.timeMs),
          }),
          {
            fontFamily: FONT_FAMILY,
            fontSize: '14px',
            color: '#8fe6ff',
          }
        )
        .setOrigin(0.5);

      if (this.bestMs > 0) {
        this.add
          .text(
            VIEW_W / 2,
            runY + 24,
            t(this.lang, this.newRecord ? 'credits.record.new' : 'credits.record', {
              time: formatTime(this.bestMs),
            }),
            {
              fontFamily: FONT_FAMILY,
              fontSize: '13px',
              color: '#f2c46b',
            }
          )
          .setOrigin(0.5)
          .setLetterSpacing(1);
      }
    }

    this.add
      .text(VIEW_W / 2, 430, t(this.lang, 'credits.thanks'), {
        fontFamily: FONT_FAMILY,
        fontSize: '21px',
        color: '#f2c46b',
      })
      .setOrigin(0.5)
      .setLetterSpacing(3);

    if (this.unlockedNow) {
      this.add
        .text(VIEW_W / 2, 464, t(this.lang, 'credits.attic'), {
          fontFamily: FONT_FAMILY,
          fontSize: '13px',
          color: '#8fe6ff',
        })
        .setOrigin(0.5)
        .setAlpha(0.95);
    }

    const prompt = this.add
      .text(VIEW_W / 2, VIEW_H - 42, t(this.lang, 'credits.back'), {
        fontFamily: FONT_FAMILY,
        fontSize: '15px',
        color: '#8fe6ff',
      })
      .setOrigin(0.5)
      .setAlpha(0);
    this.tweens.add({ targets: prompt, alpha: 1, duration: 420, delay: 900 });

    music.play('finale');
    music.setAstral(false);
    music.setVolume(0.8);

    this.input.on('pointerdown', () => this.back());
    const kb = this.input.keyboard;
    kb?.on('keydown-SPACE', () => this.back());
    kb?.on('keydown-ENTER', () => this.back());
    kb?.on('keydown-ESC', () => this.back());

    this.time.delayedCall(400, () => {
      this.ready = true;
    });
  }

  private back(): void {
    if (!this.ready) return;
    this.ready = false;
    this.scene.start('title', {});
  }

  update(): void {
    gamepad.update();
    const pressed = gamepad.pressed;
    if (pressed.jump || pressed.astral || pressed.back) this.back();
  }
}
