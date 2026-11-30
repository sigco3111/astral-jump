import Phaser from 'phaser';
import { FONT_FAMILY } from '../config';
import { ASTRAL, VIEW_H, VIEW_W, DEPTH } from '../config';
import { hudLayout, type ShiftState } from './layout';
import type { Lang } from '../types';
import { t } from '../content/strings';
import { totalShards } from '../content/chapters';
import { formatTime } from '../core/time';

const CREAM = '#f2e8d5';
const CYAN = '#8fe6ff';
const AMBER = '#f2c46b';
const BAD = '#ff8a8a';

const { hearts: HEARTS, bar: BAR, key: KEY } = hudLayout();
const { x: BAR_X, y: BAR_Y, w: BAR_W, h: BAR_H } = BAR;
const { x: HEART_X, y: HEART_Y } = HEARTS;
const HEART_STEP = 26;

/** The HUD is drawn in the scene (not DOM) so it scales with the canvas. */
export class Hud {
  private readonly lang: Lang;
  private readonly strip: Phaser.GameObjects.Rectangle;
  private readonly chapterText: Phaser.GameObjects.Text;
  private readonly levelText: Phaser.GameObjects.Text;
  private readonly shardText: Phaser.GameObjects.Text;
  private readonly timeText: Phaser.GameObjects.Text;
  private readonly keyCap: Phaser.GameObjects.Graphics;
  private readonly keyText: Phaser.GameObjects.Text;
  private readonly keyNote: Phaser.GameObjects.Text;
  private keyState: ShiftState | null = null;
  private readonly toastText: Phaser.GameObjects.Text;
  private readonly energyBar: Phaser.GameObjects.Graphics;
  private readonly energyLabel: Phaser.GameObjects.Text;
  private hearts: Phaser.GameObjects.Image[] = [];

  /** Length of the bar, 1 being the widest one. */
  private capacity = 1;
  private energyRatio = -1;
  private astral = false;
  private low = false;
  private hp = -1;
  private maxHp = -1;
  private toastTimer = 0;
  private shownSecond = -1;

  constructor(scene: Phaser.Scene, lang: Lang) {
    this.lang = lang;

    this.strip = scene.add
      .rectangle(0, 0, VIEW_W, 116, 0x05040c, 0.5)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(DEPTH.hud - 1);

    this.chapterText = scene.add
      .text(BAR_X, 12, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '15px',
        color: CREAM,
      })
      .setScrollFactor(0)
      .setDepth(DEPTH.hud)
      .setShadow(2, 2, '#000000', 2);

    this.levelText = scene.add
      .text(VIEW_W - BAR_X, 12, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '14px',
        color: AMBER,
      })
      .setOrigin(1, 0)
      .setScrollFactor(0)
      .setDepth(DEPTH.hud)
      .setShadow(2, 2, '#000000', 2);

    this.energyBar = scene.add.graphics().setScrollFactor(0).setDepth(DEPTH.hud);

    this.energyLabel = scene.add
      .text(BAR_X, BAR_Y + BAR_H + 5, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '10px',
        color: CYAN,
      })
      .setScrollFactor(0)
      .setDepth(DEPTH.hud)
      .setAlpha(0.85);

    this.shardText = scene.add
      .text(VIEW_W - BAR_X, 46, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        color: AMBER,
      })
      .setOrigin(1, 0)
      .setScrollFactor(0)
      .setDepth(DEPTH.hud)
      .setShadow(2, 2, '#000000', 2);

    this.timeText = scene.add
      .text(VIEW_W - BAR_X, 66, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        color: CREAM,
      })
      .setOrigin(1, 0)
      .setScrollFactor(0)
      .setDepth(DEPTH.hud)
      .setAlpha(0.85)
      .setShadow(2, 2, '#000000', 2);

    this.keyCap = scene.add.graphics().setScrollFactor(0).setDepth(DEPTH.hud);
    const keyLabel = (x: number, y: number, size: number) =>
      scene.add
        .text(x, y, '', { fontFamily: FONT_FAMILY, fontSize: `${size}px`, color: CREAM })
        .setOrigin(0.5)
        .setScrollFactor(0)
        .setDepth(DEPTH.hud + 1);
    this.keyText = keyLabel(KEY.x + KEY.w / 2, KEY.y + KEY.h / 2, 13).setText(t(lang, 'hud.hint'));
    this.keyNote = keyLabel(KEY.x + KEY.w / 2, KEY.y + KEY.h + 9, 10);
    this.setKey('up');

    this.toastText = scene.add
      .text(VIEW_W / 2, VIEW_H - 96, '', {
        fontFamily: FONT_FAMILY,
        fontSize: '16px',
        color: CREAM,
        align: 'center',
      })
      .setOrigin(0.5, 0.5)
      .setScrollFactor(0)
      .setDepth(DEPTH.hud)
      .setAlpha(0)
      .setShadow(2, 2, '#000000', 3);

    this.drawEnergy();
  }

  setChapter(text: string, level: string): void {
    this.chapterText.setText(text);
    this.levelText.setText(level);
  }

  setShards(count: number): void {
    this.shardText.setText(t(this.lang, 'hud.shards', { n: `${count}/${totalShards()}` }));
  }

  /** Only rewrites the label when the visible second changes. */
  setTime(ms: number): void {
    const second = Math.floor(ms / 1000);
    if (second === this.shownSecond) return;
    this.shownSecond = second;
    this.timeText.setText(t(this.lang, 'hud.time', { time: formatTime(ms) }));
  }

  setHp(hp: number, max: number): void {
    if (hp === this.hp && max === this.maxHp) return;
    this.hp = hp;
    this.maxHp = max;

    if (this.hearts.length !== max) {
      for (const heart of this.hearts) heart.destroy();
      this.hearts = [];
      for (let i = 0; i < max; i += 1) {
        this.hearts.push(
          this.strip.scene.add
            .image(HEART_X + i * HEART_STEP, HEART_Y, 'heart')
            .setOrigin(0, 0)
            .setScale(1.7)
            .setScrollFactor(0)
            .setDepth(DEPTH.hud)
        );
      }
    }
    this.hearts.forEach((heart, index) => {
      const full = index < hp;
      heart.setAlpha(full ? 1 : 0.28);
      heart.setTint(full ? 0xffffff : 0x5a4a5e);
    });
  }

  setEnergy(ratio: number, astral: boolean, locked: boolean): void {
    const clamped = Phaser.Math.Clamp(ratio, 0, 1);
    if (
      Math.abs(clamped - this.energyRatio) < 0.004 &&
      astral === this.astral &&
      locked === this.low
    ) {
      return;
    }
    this.energyRatio = clamped;
    this.astral = astral;
    this.low = locked;
    this.drawEnergy();
  }

  setCapacity(capacity: number): void {
    this.capacity = Math.max(0.2, Math.min(1, capacity));
    this.drawEnergy();
  }

  private drawEnergy(): void {
    const width = Math.round(BAR_W * this.capacity);
    const g = this.energyBar;
    const ratio = Math.max(0, this.energyRatio);
    g.clear();
    g.fillStyle(0x080a16, 0.8);
    g.fillRect(BAR_X - 2, BAR_Y - 2, width + 4, BAR_H + 4);
    g.lineStyle(1, 0x4b5f8a, 0.9);
    g.strokeRect(BAR_X - 2, BAR_Y - 2, width + 4, BAR_H + 4);

    const fill = Math.round((width - 4) * ratio);
    const colour = this.low ? 0x7a4a63 : ratio < 0.25 ? 0xd98a52 : 0x4fd6e6;
    g.fillStyle(colour, this.astral ? 1 : 0.9);
    g.fillRect(BAR_X, BAR_Y, fill, BAR_H);
    if (this.astral) {
      g.fillStyle(0xd8fbff, 0.35);
      g.fillRect(BAR_X, BAR_Y, fill, 3);
    }
    g.lineStyle(1, 0x081020, 0.7);
    for (let i = 1; i < 4; i += 1) {
      g.lineBetween(BAR_X + (width / 4) * i, BAR_Y, BAR_X + (width / 4) * i, BAR_Y + BAR_H);
    }

    // What waiting gives back: everything past this mark has to be found.
    const mark = BAR_X + Math.round((width - 4) * ASTRAL.reserve);
    g.fillStyle(0xf2c46b, 1);
    if (this.capacity === 1) g.fillRect(mark - 1, BAR_Y - 3, 2, BAR_H + 6);

    this.energyLabel
      .setText(
        this.low
          ? `${t(this.lang, 'hud.energy')} · ${t(this.lang, 'hud.locked')}`
          : this.astral
            ? `${t(this.lang, 'hud.energy')} · ${t(this.lang, 'hud.astral')}`
            : `${t(this.lang, 'hud.energy')} ${Math.round(ratio * 100)}%`
      )
      .setColor(this.low ? BAD : this.astral ? CYAN : '#7f93b8');
  }

  /** A key that sinks when pressed: state by shape and word, not only by colour. */
  setKey(state: ShiftState): void {
    if (state === this.keyState) return;
    this.keyState = state;
    const down = state === 'down' ? 3 : 0;
    const look = {
      up: { face: 0x2a2745, edge: 0x6d7fa8, text: CREAM },
      down: { face: 0x8fe6ff, edge: 0xd8fbff, text: '#081020' },
      pending: { face: 0x3a4f6e, edge: 0x8fe6ff, text: CYAN },
      blocked: { face: 0x1a1626, edge: 0x5a3a48, text: '#8a7a88' },
    }[state];
    const g = this.keyCap;
    g.clear();
    g.fillStyle(0x05040c, 0.9);
    g.fillRoundedRect(KEY.x, KEY.y, KEY.w, KEY.h + 3, 5);
    g.fillStyle(look.face, 1);
    g.fillRoundedRect(KEY.x, KEY.y + down, KEY.w, KEY.h, 5);
    g.lineStyle(1.5, look.edge, 1);
    g.strokeRoundedRect(KEY.x, KEY.y + down, KEY.w, KEY.h, 5);
    if (state === 'blocked') g.lineBetween(KEY.x + 6, KEY.y + KEY.h - 4, KEY.x + KEY.w - 6, KEY.y + 4);
    this.keyText.setY(KEY.y + KEY.h / 2 + down).setColor(look.text);
    this.keyNote
      .setText(state === 'up' ? '' : t(this.lang, `hud.key.${state}`))
      .setColor(state === 'blocked' ? BAD : CYAN)
      .setY(KEY.y + KEY.h + 11);
  }

  toast(text: string, tone: 'good' | 'bad' | 'plain' = 'plain'): void {
    this.toastText
      .setText(text)
      .setColor(tone === 'bad' ? BAD : tone === 'good' ? CYAN : CREAM)
      .setAlpha(1);
    this.toastTimer = 2.4;
  }

  update(dt: number): void {
    if (this.toastTimer <= 0) return;
    this.toastTimer -= dt;
    if (this.toastTimer <= 0.6) this.toastText.setAlpha(Math.max(0, this.toastTimer / 0.6));
  }

  destroy(): void {
    this.strip.destroy();
    this.chapterText.destroy();
    this.levelText.destroy();
    this.energyBar.destroy();
    this.energyLabel.destroy();
    this.shardText.destroy();
    this.timeText.destroy();
    this.keyCap.destroy();
    this.keyText.destroy();
    this.keyNote.destroy();
    this.toastText.destroy();
    for (const heart of this.hearts) heart.destroy();
    this.hearts = [];
  }
}
