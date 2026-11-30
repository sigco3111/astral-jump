import Phaser from 'phaser';
import { FONT_FAMILY } from '../config';
import { CHARACTERS } from '../content/characters';
import { totalShards } from '../content/chapters';
import { t } from '../content/strings';
import { activeProfile, leaderboard, loadSettings } from '../core/save';
import { gamepad } from '../core/gamepad';
import { formatTime } from '../core/time';
import { VIEW_H, VIEW_W } from '../config';

const ROWS = 10;
const COLUMNS = [150, 200, 420, 520, 660, 810] as const;

/** The board of times: every player of this browser, fastest first. */
export class TimesScene extends Phaser.Scene {
  private leaving = false;
  private selected?: number;

  constructor() {
    super('times');
  }

  init(data: { selected?: number } = {}): void {
    this.leaving = false;
    this.selected = data.selected;
  }

  create(): void {
    const lang = loadSettings().language;
    const rows = leaderboard();
    const active = activeProfile()?.id;

    this.add.image(-240, 0, 'bg-sky').setOrigin(0, 0);
    this.add.rectangle(0, 0, VIEW_W, VIEW_H, 0x05040c, 0.75).setOrigin(0);
    const text = (x: number, y: number, value: string, size: number, color: string) =>
      this.add.text(x, y, value, { fontFamily: FONT_FAMILY, fontSize: `${size}px`, color });

    text(VIEW_W / 2, 52, t(lang, 'times.title'), 30, '#f2e8d5').setOrigin(0.5).setLetterSpacing(6);
    text(VIEW_W / 2, 88, t(lang, 'times.scope'), 12, '#98a6c4').setOrigin(0.5);

    if (rows.length === 0) {
      text(VIEW_W / 2, 260, t(lang, 'times.empty'), 16, '#98a6c4').setOrigin(0.5);
    } else {
      const align = (column: number) => (column === COLUMNS.length - 1 ? 1 : 0);
      const heads = [
        '#',
        t(lang, 'times.player'),
        t(lang, 'times.body'),
        t(lang, 'times.rooms'),
        t(lang, 'times.shards'),
        t(lang, 'times.time'),
      ];
      heads.forEach((head, i) => text(COLUMNS[i], 122, head, 12, '#8fe6ff').setOrigin(align(i), 0));
      rows.slice(0, ROWS).forEach((row, index) => {
        const y = 150 + index * 31;
        const mine = row.playerId === active;
        if (mine) this.add.rectangle(130, y - 5, 700, 28, 0x354363, 0.55).setOrigin(0);
        const body = CHARACTERS.find((character) => character.id === row.character)?.name ?? '-';
        const shards = row.shards === null ? '-' : `${row.shards}/${totalShards()}`;
        const cells = [`${index + 1}`, row.name, body, `${row.rooms}`, shards, formatTime(row.timeMs)];
        cells.forEach((cell, i) =>
          text(COLUMNS[i], y, cell, 15, mine ? '#ffffff' : '#c9d2e4').setOrigin(align(i), 0)
        );
      });
    }

    text(VIEW_W / 2, VIEW_H - 36, t(lang, 'times.back'), 14, '#8fe6ff')
      .setOrigin(0.5)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => this.back());
    for (const key of ['ESC', 'ENTER', 'SPACE', 'B']) {
      this.input.keyboard?.on(`keydown-${key}`, (event: KeyboardEvent) => {
        if (!event.repeat) this.back();
      });
    }
  }

  private back(): void {
    if (this.leaving) return;
    this.leaving = true;
    this.scene.start('title', { selected: this.selected, focus: 'times' });
  }

  update(): void {
    gamepad.update();
    if (gamepad.pressed.back || gamepad.pressed.jump) this.back();
  }
}
