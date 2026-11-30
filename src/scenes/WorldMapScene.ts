import Phaser from 'phaser';
import { FONT_FAMILY } from '../config';
import { CHAPTERS } from '../content/chapters';
import { parseLevel } from '../content/level';
import { thumbnail } from '../content/thumbnail';
import { CHARACTERS } from '../content/characters';
import { VIEW_H, VIEW_W } from '../config';
import { gamepad } from '../core/gamepad';
import { mapProgress, missingShards } from '../core/progress';
import { Run } from '../core/run';
import { loadSave, loadSettings } from '../core/save';
import { t, loc } from '../content/strings';
import type { CharacterId, Lang, LevelDef } from '../types';

const THUMB_W = 122;
const THUMB_H = 48;
/** Sky and ground of each chapter, then what stands out in the room. */
const SKIES = [0x6a3f6e, 0x1d3532, 0x4a5a9a, 0x24405a];
const COLOURS: Record<string, number> = {
  ground: 0x15102a,
  wall: 0x3d3363,
  platform: 0x8a76c0,
  astral: 0x6fd8ff,
  veil: 0xf2c46b,
  hazard: 0xd85a6a,
  shard: 0xffd88f,
  ally: 0x8fe6ff,
  door: 0xfff0c8,
};

interface MapData { character?: CharacterId; selectedId?: string }

/** One world, grouped into chapters; replays leave the active save untouched. */
export class WorldMapScene extends Phaser.Scene {
  private character: CharacterId = 'iris';
  private lang: Lang = 'es';
  private selected = 0;
  private entries: Array<{ chapter: number; level: number; id: string; x: number; y: number }> = [];
  private nodes: Phaser.GameObjects.Text[] = [];
  private frames: Phaser.GameObjects.Graphics[] = [];
  private label!: Phaser.GameObjects.Text;
  private unlocked = new Set<string>();
  private completed = new Set<string>();
  private leaving = false;
  private collected: string[] = [];
  private selectedId?: string;

  constructor() { super('world-map'); }

  init(data: MapData = {}): void {
    this.character = data.character ?? 'iris';
    this.lang = loadSettings().language;
    this.selected = 0;
    this.selectedId = data.selectedId;
    this.entries = [];
    this.nodes = [];
    this.frames = [];
    this.leaving = false;
    this.collected = [...(loadSettings().collectedShards ?? []), ...(loadSave()?.shards ?? [])];
    const progress = mapProgress(loadSettings(), loadSave());
    this.unlocked = progress.unlocked;
    this.completed = progress.completed;
  }

  create(): void {
    this.add.image(-240, 0, 'bg-sky').setOrigin(0, 0);
    this.add.rectangle(0, 0, VIEW_W, VIEW_H, 0x05040c, 0.75).setOrigin(0);
    const text = (x: number, y: number, value: string, size: string, color: string) =>
      this.add.text(x, y, value, { fontFamily: FONT_FAMILY, fontSize: size, color });
    text(48, 35, t(this.lang, 'map.world'), '24px', '#f2e8d5');
    text(48, 75, t(this.lang, 'map.pick'), '14px', '#98a6c4');
    CHAPTERS.forEach((chapter, ci) => {
      const y = 122 + ci * 82;
      const visible = !chapter.bonus || this.unlocked.has(chapter.levels[0].id);
      const name = visible ? loc(this.lang, chapter.name) : '???';
      text(48, y, `${chapter.bonus ? '★' : ci + 1} · ${name}`, '16px', '#f2c46b');
      chapter.levels.forEach((level, li) => {
        const x = 380 + li * 138;
        const index = this.entries.length;
        this.entries.push({ chapter: ci, level: li, id: level.id, x, y });
        this.drawThumb(level, ci, x, y - 14);
        const frame = this.add.graphics();
        this.frames.push(frame);
        const node = text(x + 4, y + THUMB_H - 13, '', '13px', '#8fe6ff');
        const zone = this.add
          .zone(x, y - 14, THUMB_W, THUMB_H + 20)
          .setOrigin(0)
          .setInteractive({ useHandCursor: true });
        zone.on('pointerover', () => { this.selected = index; this.refresh(); });
        zone.on('pointerdown', () => { this.selected = index; this.play(); });
        this.nodes.push(node);
      });
    });
    this.label = text(48, 450, '', '17px', '#f2e8d5');
    text(48, 500, t(this.lang, 'map.help'), '13px', '#98a6c4');
    text(VIEW_W - 48, 500, t(this.lang, 'map.back'), '15px', '#8fe6ff')
      .setOrigin(1, 0)
      .setInteractive({ useHandCursor: true })
      .on('pointerdown', () => this.back());
    const selectedIndex = this.entries.findIndex((entry) => entry.id === this.selectedId);
    if (selectedIndex >= 0) this.selected = selectedIndex;
    const kb = this.input.keyboard;
    kb?.on('keydown-LEFT', () => this.step(-1));
    kb?.on('keydown-RIGHT', () => this.step(1));
    kb?.on('keydown-UP', () => this.step(-1));
    kb?.on('keydown-DOWN', () => this.step(1));
    kb?.on('keydown-ENTER', () => this.play());
    kb?.on('keydown-SPACE', () => this.play());
    kb?.on('keydown-ESC', () => this.back());
    this.refresh();
  }

  private refresh(): void {
    this.entries.forEach((entry, index) => {
      const unlocked = this.unlocked.has(entry.id);
      this.nodes[index].setText(unlocked ? `${entry.id}${this.completed.has(entry.id) ? ' ✓' : ''}${missingShards(CHAPTERS[entry.chapter].levels[entry.level], this.collected) > 0 ? ' ◆' : ''}` : entry.id)
        .setColor(unlocked ? (index === this.selected ? '#ffffff' : '#f2e8d5') : '#7f8798');
      this.drawFrame(index, unlocked);
    });
    const entry = this.entries[this.selected];
    const level = CHAPTERS[entry.chapter].levels[entry.level];
    this.label.setText(this.unlocked.has(entry.id)
      ? `${entry.id} · ${loc(this.lang, level.name)}${this.shardNote(level)}`
      : t(this.lang, 'map.locked'));
  }

  private drawThumb(level: LevelDef, chapter: number, x: number, y: number): void {
    const g = this.add.graphics();
    g.fillStyle(SKIES[chapter] ?? SKIES[0], 1);
    g.fillRect(x, y, THUMB_W, THUMB_H);
    for (const cell of thumbnail(parseLevel(level), THUMB_W, THUMB_H)) {
      g.fillStyle(COLOURS[cell.kind] ?? 0xffffff, 1);
      // What matters is drawn bigger than its tile, or it would be a speck.
      const big = cell.kind === 'door' || cell.kind === 'shard' || cell.kind === 'ally';
      if (big) g.fillRect(cell.x + x - 1, cell.y + y - 2, 4, cell.kind === 'door' ? 6 : 4);
      else g.fillRect(cell.x + x, cell.y + y, Math.ceil(cell.w), Math.ceil(cell.h));
    }
  }

  private drawFrame(index: number, unlocked: boolean): void {
    const { x } = this.entries[index];
    const y = this.entries[index].y - 14;
    const g = this.frames[index];
    g.clear();
    if (!unlocked) {
      g.fillStyle(0x05040c, 0.86);
      g.fillRect(x, y, THUMB_W, THUMB_H);
      const cx = x + THUMB_W / 2;
      const cy = y + THUMB_H / 2 + 5;
      g.lineStyle(3, 0x98a6c4, 1);
      g.beginPath();
      g.arc(cx, cy - 8, 7, Math.PI, 0);
      g.strokePath();
      g.fillStyle(0x98a6c4, 1);
      g.fillRoundedRect(cx - 11, cy - 8, 22, 17, 3);
      g.fillStyle(0x05040c, 1);
      g.fillCircle(cx, cy - 1, 2.5);
      g.fillRect(cx - 1, cy - 1, 2, 6);
    }
    g.lineStyle(2, index === this.selected ? 0x8fe6ff : 0x3a3358, 1);
    g.strokeRect(x - 1, y - 1, THUMB_W + 2, THUMB_H + 2);
  }

  private shardNote(level: LevelDef): string {
    const missing = missingShards(level, this.collected);
    return missing > 0 ? ` · ${t(this.lang, 'map.shards', { n: missing })}` : '';
  }

  private step(delta: number): void {
    this.selected = Phaser.Math.Wrap(this.selected + delta, 0, this.entries.length);
    this.refresh();
  }

  private play(): void {
    const entry = this.entries[this.selected];
    if (this.leaving || !this.unlocked.has(entry.id)) return;
    this.leaving = true;
    const run = new Run(this.character);
    run.replay = true;
    run.chapterIndex = entry.chapter;
    run.levelIndex = entry.level;
    const old = loadSave();
    run.shards = new Set([...(loadSettings().collectedShards ?? []), ...(old?.shards ?? [])]);
    if (run.isBonus) run.startBonus();
    this.scene.start('game', { run });
  }

  private back(): void {
    if (this.leaving) return;
    this.leaving = true;
    this.scene.start('title', { selected: CHARACTERS.findIndex((c) => c.id === this.character), focus: 'map' });
  }

  update(): void {
    gamepad.update();
    const p = gamepad.pressed;
    if (p.back) this.back();
    else if (p.jump) this.play();
    else if (p.left || p.up) this.step(-1);
    else if (p.right || p.down) this.step(1);
  }
}
