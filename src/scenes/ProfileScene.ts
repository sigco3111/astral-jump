import Phaser from 'phaser';
import { FONT_FAMILY } from '../config';
import { audio } from '../audio/engine';
import { music } from '../audio/music';
import { totalShards } from '../content/chapters';
import { t, type StringKey } from '../content/strings';
import { characterKey } from '../core/art';
import { gamepad } from '../core/gamepad';
import { firstVisible, listKey, towerRooms } from '../core/players';
import { NAME_MAX, normaliseName } from '../core/profiles';
import {
  createProfile,
  activeProfile,
  deleteProfile,
  hasProfile,
  loadSettings,
  profileSummary,
  profiles,
  renameProfile,
  selectProfile,
} from '../core/save';
import { formatTime } from '../core/time';
import { VIEW_H, VIEW_W } from '../config';
import type { Profile } from '../core/profiles';
import type { CharacterId, Lang } from '../types';

const CARD_W = 206;
const CARD_H = 232;
const CARD_Y = 244;
const CARD_STEP = CARD_W + 14;
const VISIBLE = 4;

/** Browsing the cards, or typing a name for a new or an existing player. */
type Mode = 'list' | 'new' | 'rename';

/**
 * The card that opens the game: who is playing. Each name is a local profile
 * with its own run, record and attic; picking one makes the rest of the game
 * read that player's keys. No account, no server. The name field only exists
 * on screen while a name is being written.
 */
export class ProfileScene extends Phaser.Scene {
  private lang: Lang = 'es';
  private list: Profile[] = [];
  /** Position in the list; `list.length` is the "new player" card. */
  private index = 0;
  private mode: Mode = 'list';
  private confirmId: string | null = null;
  private leaving = false;
  private cards: Phaser.GameObjects.GameObject[] = [];
  private bar: Phaser.GameObjects.Text[] = [];
  private input_!: HTMLInputElement;
  private field!: Phaser.GameObjects.DOMElement;
  private hint!: Phaser.GameObjects.Text;
  private onKey = (event: KeyboardEvent) => this.handleKey(event);

  constructor() {
    super('players');
  }

  init(): void {
    this.lang = loadSettings().language;
    this.list = profiles();
    const current = activeProfile();
    this.index = Math.max(0, this.list.findIndex((profile) => profile.id === current?.id));
    this.mode = 'list';
    this.confirmId = null;
    this.leaving = false;
    this.cards = [];
    this.bar = [];
  }

  create(): void {
    music.play('menu');
    music.setAstral(false);
    music.setVolume(0.9);
    audio.applyMute(loadSettings().mute);

    this.add.image(-240, 0, 'bg-sky').setOrigin(0, 0);
    this.add.image(-240, 0, 'bg-far').setOrigin(0, 0).setAlpha(0.7);
    this.add.image(-240, 0, 'bg-near').setOrigin(0, 0).setAlpha(0.5);
    this.add.rectangle(0, 0, VIEW_W, VIEW_H, 0x05040c, 0.52).setOrigin(0);

    this.text(VIEW_W / 2, 56, t(this.lang, 'players.who'), 32, '#8fe6ff')
      .setLetterSpacing(6)
      .setShadow(3, 3, '#0a0812', 5);
    this.text(VIEW_W / 2, 94, t(this.lang, 'players.subtitle'), 13, '#b9c4d8');
    this.hint = this.text(VIEW_W / 2, 508, '', 12, '#98a6c4');

    this.buildField();
    this.setMode(this.list.length === 0 ? 'new' : 'list');

    window.addEventListener('keydown', this.onKey);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      window.removeEventListener('keydown', this.onKey);
      this.input_.blur();
    });
  }

  private text(x: number, y: number, value: string, size: number, color: string): Phaser.GameObjects.Text {
    return this.add
      .text(x, y, value, { fontFamily: FONT_FAMILY, fontSize: `${size}px`, color })
      .setOrigin(0.5);
  }

  private buildField(): void {
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'name-input';
    input.maxLength = NAME_MAX;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.placeholder = t(this.lang, 'players.placeholder');
    input.setAttribute('aria-label', t(this.lang, 'players.name'));
    input.addEventListener('keydown', (event) => {
      // Enter and Escape belong to the field: the window must not see them.
      if (event.key === 'Enter') {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) this.submit();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        this.cancel();
      }
    });
    this.input_ = input;
    this.field = this.add.dom(VIEW_W / 2, 412, input);
  }

  private setMode(mode: Mode): void {
    this.mode = mode;
    this.confirmId = null;
    const writing = mode !== 'list';
    this.field.setVisible(writing);
    this.input_.value = mode === 'rename' ? this.list[this.index]?.name ?? '' : '';
    if (mode === 'new') this.index = this.list.length;
    this.refresh();
    if (writing) {
      // Phaser measures the element before the browser has laid the field out,
      // so its origin would sit a few pixels off: measure again in place.
      this.time.delayedCall(0, () => this.field.updateSize());
      // Phaser only un-hides the element on the next render, and a hidden
      // element refuses the focus, so the first letters would be lost.
      this.input_.style.display = 'block';
      this.input_.focus();
      this.input_.select();
    } else {
      this.input_.blur();
    }
  }

  /** Leaves the name field, or the panel when there is no field to leave. */
  private cancel(): void {
    if (this.mode === 'list' || this.list.length === 0) {
      this.back();
      return;
    }
    if (this.mode === 'new') {
      const active = this.list.findIndex((profile) => profile.id === activeProfile()?.id);
      this.index = Math.max(0, active);
    }
    this.setMode('list');
  }

  private refresh(): void {
    this.cards.forEach((card) => card.destroy());
    this.cards = [];
    const count = this.list.length + 1;
    const shown = Math.min(count, VISIBLE);
    const first = firstVisible(this.index, count, VISIBLE);
    for (let slot = 0; slot < shown; slot += 1) {
      const x = VIEW_W / 2 + (slot - (shown - 1) / 2) * CARD_STEP;
      this.buildCard(first + slot, x);
    }
    if (first > 0) this.arrow(20, '<', -1);
    if (first + shown < count) this.arrow(VIEW_W - 20, '>', 1);
    this.refreshBar();
    this.say();
  }

  private arrow(x: number, label: string, delta: number): void {
    const arrow = this.text(x, CARD_Y, label, 24, '#8fe6ff').setInteractive({ useHandCursor: true });
    arrow.on('pointerdown', () => this.step(delta));
    this.cards.push(arrow);
  }

  private buildCard(index: number, x: number): void {
    const profile = this.list[index];
    const selected = index === this.index;
    const left = x - CARD_W / 2;
    const top = CARD_Y - CARD_H / 2;

    const panel = this.add.graphics();
    panel.fillStyle(selected ? 0x1b1636 : 0x0d0b1a, selected ? 0.95 : 0.72);
    panel.fillRect(left, top, CARD_W, CARD_H);
    panel.lineStyle(2, selected ? 0x8fe6ff : 0x3a3358, 1);
    panel.strokeRect(left, top, CARD_W, CARD_H);
    this.cards.push(panel);

    const put = (y: number, value: string, size: number, color: string) => {
      const text = this.text(x, top + y, value, size, color);
      this.cards.push(text);
      return text;
    };

    if (!profile) {
      put(88, '+', 48, selected ? '#ffffff' : '#7f93b8');
      put(146, t(this.lang, 'players.name'), 14, selected ? '#ffffff' : '#b9c4d8');
    } else {
      const summary = profileSummary(profile.id);
      const body = (summary.character ?? 'iris') as CharacterId;
      // Nobody has played yet: the silhouette says "a body to choose".
      const portrait = this.add.image(x, top + 14, characterKey(body, 'idle')).setOrigin(0.5, 0).setScale(1.5);
      if (!summary.character) portrait.setTintFill(0x3a3358);
      this.cards.push(portrait);

      put(112, profile.name, 17, selected ? '#ffffff' : '#f2e8d5');
      if (this.confirmId === profile.id) {
        put(160, t(this.lang, 'players.confirm'), 13, '#f2a0a0').setAlign('center');
      } else {
        put(
          136,
          summary.hasSave
            ? t(this.lang, 'players.chapter', { n: summary.chapter })
            : t(this.lang, 'players.noRun'),
          12,
          '#8fe6ff'
        );
        put(
          158,
          summary.bestMs > 0
            ? t(this.lang, 'players.record', { time: formatTime(summary.bestMs) })
            : t(this.lang, 'players.noRecord'),
          12,
          '#f2c46b'
        );
        put(
          180,
          t(this.lang, 'players.progress', {
            rooms: summary.rooms,
            totalRooms: towerRooms().length,
            shards: summary.shards,
            total: totalShards(),
          }),
          11,
          '#b9c4d8'
        );
        const width = CARD_W - 40;
        const bar = this.add.graphics();
        bar.fillStyle(0x3a3358, 1);
        bar.fillRect(left + 20, top + 196, width, 4);
        bar.fillStyle(0x8fe6ff, 1);
        bar.fillRect(left + 20, top + 196, (width * summary.rooms) / towerRooms().length, 4);
        this.cards.push(bar);
        if (summary.attic) put(215, `★ ${t(this.lang, 'players.attic')}`, 11, '#f2c46b');
      }
    }

    const zone = this.add.zone(x, CARD_Y, CARD_W, CARD_H).setInteractive({ useHandCursor: true });
    zone.on('pointerdown', () => this.pickCard(index));
    this.cards.push(zone);
  }

  /** One click selects, a second one on the same card enters. */
  private pickCard(index: number): void {
    if (this.leaving) return;
    if (index === this.list.length) {
      this.setMode('new');
      return;
    }
    const again = this.mode === 'list' && index === this.index && this.confirmId === null;
    this.index = index;
    if (again) this.playSelected();
    else this.setMode('list');
  }

  private refreshBar(): void {
    this.bar.forEach((button) => button.destroy());
    this.bar = [];
    const add = (x: number, y: number, key: StringKey, size: number, color: string, action: () => void) => {
      const button = this.add
        .text(x, y, t(this.lang, key), {
          fontFamily: FONT_FAMILY,
          fontSize: `${size}px`,
          color,
          backgroundColor: '#151029',
          padding: { x: 16, y: 8 },
        })
        .setOrigin(0.5)
        .setInteractive({ useHandCursor: true });
      button.on('pointerover', () => button.setColor('#ffffff'));
      button.on('pointerout', () => button.setColor(color));
      button.on('pointerdown', action);
      this.bar.push(button);
    };

    if (this.mode !== 'list') {
      add(VIEW_W / 2, 462, this.mode === 'rename' ? 'players.saveName' : 'players.create', 18, '#f2c46b', () => this.submit());
      return;
    }
    if (this.list[this.index]) {
      add(VIEW_W / 2, 406, 'players.play', 20, '#f2c46b', () => this.playSelected());
      add(VIEW_W / 2 - 130, 456, 'players.rename', 13, '#8fe6ff', () => this.startRename());
      add(VIEW_W / 2 + 130, 456, 'players.delete', 13, '#e0a0a0', () => this.askDelete());
    } else {
      add(VIEW_W / 2, 406, 'players.name', 20, '#f2c46b', () => this.setMode('new'));
    }
  }

  private say(message?: string): void {
    const help: Record<Mode, StringKey> = {
      list: 'players.help',
      new: 'players.hint',
      rename: 'players.renameHint',
    };
    this.hint.setText(message ?? t(this.lang, help[this.mode])).setColor(message ? '#f2c46b' : '#98a6c4');
  }

  private step(delta: number): void {
    if (this.mode !== 'list') return;
    this.confirmId = null;
    this.index = Phaser.Math.Wrap(this.index + delta, 0, this.list.length + 1);
    this.refresh();
  }

  private submit(): void {
    if (this.leaving) return;
    const name = normaliseName(this.input_.value);
    if (!name) {
      this.say(t(this.lang, 'players.needName'));
      this.input_.focus();
      return;
    }
    if (this.mode === 'rename') {
      const profile = this.list[this.index];
      if (profile) renameProfile(profile.id, name);
      this.list = profiles();
      this.setMode('list');
      return;
    }
    const same = this.list.find(
      (profile) => profile.name.toLocaleLowerCase() === name.toLocaleLowerCase()
    );
    const profile = same ?? createProfile(name);
    if (profile) this.play(profile);
  }

  private play(profile: Profile): void {
    if (this.leaving) return;
    this.leaving = true;
    selectProfile(profile.id);
    audio.start();
    this.scene.start('title', {});
  }

  private playSelected(): void {
    const profile = this.list[this.index];
    if (profile) this.play(profile);
    else this.setMode('new');
  }

  private startRename(): void {
    if (this.list[this.index]) this.setMode('rename');
  }

  private askDelete(): void {
    const profile = this.list[this.index];
    if (!profile || this.leaving) return;
    if (this.confirmId !== profile.id) {
      this.confirmId = profile.id;
      this.refresh();
      return;
    }
    deleteProfile(profile.id);
    this.list = profiles();
    this.index = Math.max(0, Math.min(this.index, this.list.length - 1));
    this.setMode(this.list.length === 0 ? 'new' : 'list');
  }

  private back(): void {
    if (this.leaving || !hasProfile()) return;
    this.leaving = true;
    this.scene.start('title', {});
  }

  private handleKey(event: KeyboardEvent): void {
    if (this.leaving || event.target === this.input_) return;
    const action = listKey(event);
    if (!action) return;
    event.preventDefault();
    if (this.mode !== 'list') {
      // The field lost the focus to a click: only these two still make sense.
      if (action === 'back') this.cancel();
      else if (action === 'play') this.submit();
      return;
    }
    switch (action) {
      case 'prev':
        return this.step(-1);
      case 'next':
        return this.step(1);
      case 'play':
        return this.playSelected();
      case 'back':
        // With a delete pending, Escape answers "no" instead of leaving.
        return this.confirmId ? this.setMode('list') : this.back();
      case 'rename':
        return this.startRename();
      case 'delete':
        return this.askDelete();
      case 'new':
        return this.setMode('new');
    }
  }

  update(): void {
    gamepad.update();
    const pressed = gamepad.pressed;
    if (pressed.left || pressed.up) this.step(-1);
    else if (pressed.right || pressed.down) this.step(1);
    // B is both "astral" and "back" on a pad: here it only goes back.
    if (pressed.back) this.cancel();
    else if (pressed.jump && this.mode === 'list') this.playSelected();
  }
}
