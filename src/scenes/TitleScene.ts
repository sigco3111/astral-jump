import Phaser from 'phaser';
import { FONT_FAMILY } from '../config';
import { CHARACTERS } from '../content/characters';
import { t, loc, nextLang } from '../content/strings';
import { audio } from '../audio/engine';
import { music } from '../audio/music';
import { characterKey } from '../core/art';
import { loadSave, loadSettings, saveSettings, activeProfile, hasProfile } from '../core/save';
import { formatTime } from '../core/time';
import { Run } from '../core/run';
import { totalShards } from '../content/chapters';
import { helpFor, nextItem, titleMenu, type MenuId, type MenuItem } from '../core/menu';
import { gamepad } from '../core/gamepad';
import { VIEW_H, VIEW_W } from '../config';
import type { CharacterDef, Lang } from '../types';
import type { SaveData } from '../types';

interface TitleData {
  selected?: number;
  focus?: MenuId;
}

const CARD_W = 182;
const CARD_H = 236;
const CARD_Y = 330;
const CARD_STEP = CARD_W + 12;
const CARDS_X = 644;
const MENU_X = 48;
const MENU_Y = 196;
const MENU_STEP = 36;

export class TitleScene extends Phaser.Scene {
  private lang: Lang = 'es';
  private selected = 0;
  private cards: Phaser.GameObjects.Container[] = [];
  private save: SaveData | null = null;
  private bestMs = 0;
  private bonus = false;
  private starting = false;
  private menu: MenuItem[] = [];
  private menuIndex = 0;
  private rows: Phaser.GameObjects.Text[] = [];
  private hint!: Phaser.GameObjects.Text;
  /** New game was pressed once over a saved run. */
  private armed = false;
  private shards = 0;
  private muted = false;

  constructor() {
    super('title');
  }

  init(data: TitleData): void {
    const settings = loadSettings();
    this.lang = settings.language;
    this.selected = Math.min(data.selected ?? 0, CHARACTERS.length - 1);
    this.save = loadSave();
    this.bestMs = settings.bestTimeMs ?? 0;
    this.bonus = settings.bonusUnlocked === true;
    this.cards = [];
    this.starting = false;
    this.menu = titleMenu({ hasSave: this.save !== null, attic: this.bonus });
    this.menuIndex = Math.max(0, this.menu.findIndex((item) => item.id === data.focus));
    this.rows = [];
    this.armed = false;
    this.muted = settings.mute;
    this.shards = new Set([...(settings.collectedShards ?? []), ...(this.save?.shards ?? [])]).size;
  }

  create(): void {
    if (!hasProfile()) {
      this.scene.start('players');
      return;
    }
    audio.start();
    audio.applyMute(loadSettings().mute);
    music.play('menu');
    music.setAstral(false);
    music.setVolume(0.9);

    this.add.image(-240, 0, 'bg-sky').setOrigin(0, 0);
    this.add.image(-240, 0, 'bg-far').setOrigin(0, 0).setAlpha(0.8);
    this.add.image(-240, 0, 'bg-near').setOrigin(0, 0).setAlpha(0.6);

    const veil = this.add.graphics();
    veil.fillStyle(0x05040c, 0.38);
    veil.fillRect(0, 0, VIEW_W, VIEW_H);

    this.add
      .text(VIEW_W / 2, 76, 'ASTRAL JUMP', {
        fontFamily: FONT_FAMILY,
        fontSize: '54px',
        color: '#f2e8d5',
      })
      .setOrigin(0.5)
      .setLetterSpacing(10)
      .setShadow(4, 4, '#0a0812', 6);

    this.add
      .text(VIEW_W / 2, 120, t(this.lang, 'title.tagline'), {
        fontFamily: FONT_FAMILY,
        fontSize: '14px',
        color: '#b9c4d8',
      })
      .setOrigin(0.5);

    this.add
      .text(CARDS_X, 176, t(this.lang, 'title.choose'), {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: '#7f93b8',
      })
      .setOrigin(0.5)
      .setLetterSpacing(4);

    CHARACTERS.forEach((character, index) => this.buildCard(character, index));

    this.menu.forEach((_, index) => {
      const row = this.add
        .text(MENU_X, MENU_Y + index * MENU_STEP, '', {
          fontFamily: FONT_FAMILY,
          fontSize: '17px',
          fixedWidth: 270,
          padding: { x: 12, y: 5 },
        })
        .setInteractive({ useHandCursor: true });
      row.on('pointerover', () => this.focusItem(index));
      row.on('pointerdown', () => {
        this.focusItem(index);
        this.activate();
      });
      this.rows.push(row);
    });

    this.hint = this.add
      .text(24, VIEW_H - 16, '', { fontFamily: FONT_FAMILY, fontSize: '12px', color: '#98a6c4' })
      .setOrigin(0, 1);

    this.add
      .text(VIEW_W - 24, 40, t(this.lang, 'title.jam'), {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: '#6f7f9e',
      })
      .setOrigin(1, 0);

    // Unofficial translation notice, with the link to the official game (author's request).
    this.add
      .text(VIEW_W - 24, VIEW_H - 30, 'Unofficial translation, based on 0.6.4', {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: '#98a6c4',
      })
      .setOrigin(1, 1);
    this.add
      .text(VIEW_W - 24, VIEW_H - 14, 'Official game: https://david7ce.itch.io/astral-jump', {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: '#8fe6ff',
      })
      .setOrigin(1, 1)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => window.open('https://david7ce.itch.io/astral-jump', '_blank', 'noopener'));

    if (this.bestMs > 0) {
      this.add
        .text(VIEW_W - 24, 58, t(this.lang, 'title.best', { time: formatTime(this.bestMs) }), {
          fontFamily: FONT_FAMILY,
          fontSize: '12px',
          color: '#f2c46b',
        })
        .setOrigin(1, 0);
    }

    const player = activeProfile();
    this.add
      .text(24, 20, t(this.lang, 'title.player', { name: player?.name ?? '' }), {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: '#f2c46b',
      })
      .setOrigin(0, 0)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => this.openPlayers());

    if (this.save) {
      const chapter = this.save.chapterIndex + 1;
      this.add
        .text(
          24,
          38,
          t(this.lang, 'title.saved', {
            chapter: `${chapter}`,
            name: CHARACTERS.find((c) => c.id === this.save?.character)?.name ?? '',
          }),
          {
            fontFamily: FONT_FAMILY,
            fontSize: '12px',
            color: '#8fe6ff',
          }
        )
        .setOrigin(0, 0);
    }

    this.refresh();

    this.refreshMenu();

    const kb = this.input.keyboard;
    for (const key of ['LEFT', 'A']) kb?.on(`keydown-${key}`, () => this.step(-1));
    for (const key of ['RIGHT', 'D']) kb?.on(`keydown-${key}`, () => this.step(1));
    for (const key of ['UP', 'W']) kb?.on(`keydown-${key}`, () => this.moveMenu(-1));
    for (const key of ['DOWN', 'S']) kb?.on(`keydown-${key}`, () => this.moveMenu(1));
    for (const key of ['ENTER', 'SPACE']) {
      // A held key must not answer the "start over?" question by itself.
      kb?.on(`keydown-${key}`, (event: KeyboardEvent) => {
        if (!event.repeat) this.activate();
      });
    }
    kb?.on('keydown-C', () => {
      if (this.save) this.begin(true);
    });
    kb?.on('keydown-L', () => this.toggleLang());
    kb?.on('keydown-M', () => this.toggleMute());
    kb?.on('keydown-T', () => this.beginBonus());
    kb?.on('keydown-V', () => this.openMap());
    kb?.on('keydown-B', () => this.openTimes());
    kb?.on('keydown-P', () => this.openPlayers());
  }

  private moveMenu(delta: number): void {
    this.focusItem(nextItem(this.menuIndex, delta, this.menu.length));
  }

  private focusItem(index: number): void {
    if (index !== this.menuIndex) this.armed = false;
    this.menuIndex = index;
    this.refreshMenu();
  }

  private label(id: MenuId): string {
    switch (id) {
      case 'continue':
        return t(this.lang, 'title.continue');
      case 'new':
        return t(this.lang, this.armed ? 'title.newConfirm' : 'title.new');
      case 'map':
        return t(this.lang, 'title.map');
      case 'times':
        return t(this.lang, 'title.times');
      case 'attic':
        return this.bonus
          ? t(this.lang, 'title.atticItem')
          : t(this.lang, 'title.atticLocked', { n: this.shards, total: totalShards() });
      case 'players':
        return t(this.lang, 'title.players');
      case 'lang':
        return t(this.lang, 'title.langItem');
      case 'sound':
        return t(this.lang, 'title.sound', {
          state: t(this.lang, this.muted ? 'pause.off' : 'pause.on'),
        });
    }
  }

  private refreshMenu(): void {
    this.rows.forEach((row, index) => {
      const item = this.menu[index];
      const focused = index === this.menuIndex;
      row
        .setText(`${focused ? '>' : ' '} ${this.label(item.id)}`)
        .setColor(!item.enabled ? '#7f8798' : focused ? '#ffffff' : '#f2c46b')
        .setBackgroundColor(focused ? '#354363' : '#151029');
    });
    this.refreshHint();
  }

  private refreshHint(): void {
    const item = this.menu[this.menuIndex];
    const touch = window.matchMedia('(pointer: coarse)').matches;
    const help = this.armed
      ? t(this.lang, 'title.newHint')
      : item.id === 'attic' && !item.enabled
        ? t(this.lang, 'title.atticHint', { total: totalShards() })
        : t(this.lang, helpFor({ pad: gamepad.connected, touch }));
    if (this.hint.text !== help) this.hint.setText(help);
  }

  private activate(): void {
    const item = this.menu[this.menuIndex];
    if (!item.enabled) return;
    switch (item.id) {
      case 'continue':
        return this.begin(true);
      case 'new':
        if (this.save && !this.armed) {
          this.armed = true;
          return this.refreshMenu();
        }
        return this.begin(false);
      case 'map':
        return this.openMap();
      case 'times':
        return this.openTimes();
      case 'attic':
        return this.beginBonus();
      case 'players':
        return this.openPlayers();
      case 'lang':
        return this.toggleLang();
      case 'sound':
        return this.toggleMute();
    }
  }

  private openTimes(): void {
    if (this.starting) return;
    this.starting = true;
    this.scene.start('times', { selected: this.selected });
  }

  private buildCard(character: CharacterDef, index: number): void {
    const total = CHARACTERS.length;
    const x = CARDS_X + (index - (total - 1) / 2) * CARD_STEP;

    const panel = this.add.graphics();
    const portrait = this.add
      .image(0, -100, characterKey(character.id, 'idle'))
      .setScale(1.55)
      .setOrigin(0.5, 0);
    const name = this.add
      .text(0, 6, character.name.toUpperCase(), {
        fontFamily: FONT_FAMILY,
        fontSize: '17px',
        color: '#f2e8d5',
      })
      .setOrigin(0.5);
    const role = this.add
      .text(0, 26, loc(this.lang, character.title), {
        fontFamily: FONT_FAMILY,
        fontSize: '12px',
        color: '#8fe6ff',
      })
      .setOrigin(0.5);
    const blurb = this.add
      .text(0, 44, loc(this.lang, character.blurb), {
        fontFamily: FONT_FAMILY,
        fontSize: '11px',
        color: '#9aa8c6',
        align: 'center',
        wordWrap: { width: CARD_W - 24 },
        lineSpacing: 3,
      })
      .setOrigin(0.5, 0);

    const container = this.add.container(x, CARD_Y, [panel, portrait, name, role, blurb]);
    container.setSize(CARD_W, CARD_H);
    // Phaser normalises the pointer by the display origin (half the container
    // size) before testing the shape, so the rectangle is given from the
    // container's top-left corner, not from its centre.
    container.setInteractive(
      new Phaser.Geom.Rectangle(0, 6, CARD_W, CARD_H),
      Phaser.Geom.Rectangle.Contains
    );
    container.on('pointerdown', () => {
      this.selected = index;
      this.refresh();
    });
    this.cards.push(container);
  }

  private step(direction: number): void {
    this.selected = Phaser.Math.Wrap(this.selected + direction, 0, CHARACTERS.length);
    this.refresh();
  }

  private refresh(): void {
    this.cards.forEach((card, index) => {
      const panel = card.list[0] as Phaser.GameObjects.Graphics;
      const selected = index === this.selected;
      panel.clear();
      panel.fillStyle(selected ? 0x1b1636 : 0x0d0b1a, selected ? 0.92 : 0.72);
      panel.fillRect(-CARD_W / 2, -CARD_H / 2 + 6, CARD_W, CARD_H);
      panel.lineStyle(2, selected ? 0x8fe6ff : 0x3a3358, selected ? 1 : 0.8);
      panel.strokeRect(-CARD_W / 2, -CARD_H / 2 + 6, CARD_W, CARD_H);
      if (selected) {
        panel.lineStyle(1, 0xf2c46b, 0.5);
        panel.strokeRect(-CARD_W / 2 + 5, -CARD_H / 2 + 11, CARD_W - 10, CARD_H - 10);
      }
      // No scaling here: nearest-neighbour text loses whole rows of pixels.
      card.setAlpha(selected ? 1 : 0.8);
    });
  }

  private begin(continueSave: boolean): void {
    if (this.starting) return;
    this.starting = true;
    audio.start();
    if (continueSave && this.save) {
      const run = new Run(this.save.character, this.save);
      this.scene.start('game', { run, respawn: true });
      return;
    }
    const character = CHARACTERS[this.selected];
    const run = new Run(character.id);
    this.scene.start('story', { run, kind: 'story', chapterIndex: 0 });
  }

  private beginBonus(): void {
    if (!this.bonus || this.starting) return;
    this.starting = true;
    audio.start();
    const run = new Run(CHARACTERS[this.selected].id);
    run.startBonus();
    this.scene.start('story', { run, kind: 'story', chapterIndex: run.chapterIndex });
  }

  private openMap(): void {
    if (this.starting) return;
    this.starting = true;
    this.scene.start('world-map', { character: CHARACTERS[this.selected].id });
  }

  private openPlayers(): void {
    if (this.starting) return;
    this.starting = true;
    this.scene.start('players');
  }

  private toggleLang(): void {
    this.lang = nextLang(this.lang);
    saveSettings({ ...loadSettings(), language: this.lang });
    this.scene.restart({ selected: this.selected, focus: this.menu[this.menuIndex].id });
  }

  private toggleMute(): void {
    const muted = audio.toggleMute();
    saveSettings({ ...loadSettings(), mute: muted });
    this.muted = muted;
    this.refreshMenu();
  }

  update(): void {
    gamepad.update();
    const pressed = gamepad.pressed;
    if (pressed.left) this.step(-1);
    if (pressed.right) this.step(1);
    if (pressed.pause) { this.openMap(); return; }
    if (pressed.up) this.moveMenu(-1);
    if (pressed.down) this.moveMenu(1);
    if (pressed.jump) this.activate();
    else this.refreshHint();
  }
}
