import Phaser from 'phaser';
import { koSpeaker } from '../content/ko';
import { FONT_FAMILY } from '../config';
import { ASTRAL, DEPTH, PLAYER, TILE, VIEW_H, VIEW_W } from '../config';
import { lines, t, loc, nextLang, langLabel } from '../content/strings';
import { CHAPTERS, totalShards } from '../content/chapters';
import { decorColumns } from '../content/decor';
import { nextVolume } from '../core/volume';
import { blinkTo, DoubleTap } from '../systems/blink';
import { shiftState } from '../ui/layout';
import { LAB_BAR } from '../lab/bar';
import type { LabHost, ThreadLab } from '../lab/ThreadLab';
import { parseLevel, type ParsedLevel, type TileKind } from '../content/level';
import { Emitter, type Bus, type GameEvents } from '../core/events';
import { Input } from '../core/input';
import { gamepad } from '../core/gamepad';
import { loadSettings, saveSettings, writeSave } from '../core/save';
import { completeLevel } from '../core/progress';
import type { Run } from '../core/run';
import { audio } from '../audio/engine';
import { music } from '../audio/music';
import { Backdrop } from '../core/backdrop';
import { Vitals } from '../systems/vitals';
import { AstralSystem } from '../systems/astral';
import { Player } from '../entities/Player';
import { Walker, Wisp } from '../entities/Enemy';
import { MovingPlatform, Spinner } from '../entities/Platforms';
import { Hud } from '../ui/hud';
import { Dialogue } from '../ui/dialogue';
import type { AllySpec, Lang, LevelObject } from '../types';

interface GameData {
  run: Run;
  /** True when coming back from a death: use the checkpoint, not the spawn. */
  respawn?: boolean;
  /** Development only: start here, with no fade. */
  at?: { x: number; y: number };
  /** Prototype rules; only the lab build passes them. */
  lab?: (host: LabHost) => ThreadLab;
}

interface Pickup {
  image: Phaser.GameObjects.Image;
  kind: 'potion' | 'health' | 'shard';
  id: string;
  baseY: number;
  phase: number;
}

interface AllyRuntime {
  spec: AllySpec;
  image: Phaser.GameObjects.Image;
}

/** How much of a veil shows while it does not block. */
const VEIL_ALPHA = 0.3;

export class GameScene extends Phaser.Scene {
  private run!: Run;
  private lang: Lang = 'es';
  private bus!: Bus;
  private keys!: Input;
  private vitals!: Vitals;
  private astral!: AstralSystem;
  private player!: Player;
  private hud!: Hud;
  private dialogue!: Dialogue;
  private backdrop!: Backdrop;
  private level!: ParsedLevel;

  private worldW = 0;
  private worldH = 0;
  private groundGroup!: Phaser.Physics.Arcade.StaticGroup;
  private wallGroup!: Phaser.Physics.Arcade.StaticGroup;
  private slabGroup!: Phaser.Physics.Arcade.StaticGroup;
  private hazardGroup!: Phaser.Physics.Arcade.StaticGroup;

  private wallTiles: Phaser.GameObjects.Image[] = [];
  private slabTiles: Phaser.GameObjects.Image[] = [];
  private veilTiles: Phaser.GameObjects.Image[] = [];
  private veilGroup!: Phaser.Physics.Arcade.StaticGroup;
  private cells = new Map<string, TileKind>();
  private wallCells = new Set<string>();

  private movers: MovingPlatform[] = [];
  private spinners: Spinner[] = [];
  private walkers: Walker[] = [];
  private wisps: Wisp[] = [];
  private pickups: Pickup[] = [];
  private allies: AllyRuntime[] = [];
  private door!: Phaser.GameObjects.Image;
  private altar: Phaser.GameObjects.Image | null = null;

  private motes!: Phaser.GameObjects.Particles.ParticleEmitter;
  private astralVeil!: Phaser.GameObjects.Rectangle;
  /** The body left behind while projected, and the thread that ties it. */
  private ghost: Phaser.GameObjects.Image | null = null;
  private thread: Phaser.GameObjects.Graphics | null = null;
  private pausePanel: Phaser.GameObjects.Container | null = null;
  private pauseItems: Phaser.GameObjects.Text[] = [];
  private pauseLabels: string[] = [];
  private pauseActions: Array<() => void> = [];
  private pauseIndex = 0;

  private labMaker?: (host: LabHost) => ThreadLab;
  private lab: ThreadLab | null = null;
  private tap = new DoubleTap(0.28);
  private blinkWait = 0;
  private invuln = 0;
  private wasOnGround = true;
  private dead = false;
  private finishing = false;
  private paused = false;
  private altarArmed = true;
  private taughtAstral = false;
  private elapsed = 0;

  constructor() {
    super('game');
  }

  create(data: GameData): void {
    this.run = data.run;
    this.labMaker = data.lab;
    this.lab = null;
    this.lang = loadSettings().language;
    this.dead = false;
    this.finishing = false;
    this.paused = false;
    this.taughtAstral = false;
    this.invuln = 0;
    this.elapsed = 0;
    this.altarArmed = true;
    this.wallTiles = [];
    this.slabTiles = [];
    this.veilTiles = [];
    this.ghost = null;
    this.thread = null;
    this.cells.clear();
    this.wallCells.clear();
    this.movers = [];
    this.spinners = [];
    this.walkers = [];
    this.wisps = [];
    this.pickups = [];
    this.allies = [];
    this.pausePanel = null;
    this.pauseItems = [];
    this.pauseLabels = [];
    this.pauseActions = [];
    this.pauseIndex = 0;

    this.calmWorld();
    this.tap = new DoubleTap(0.28);
    this.blinkWait = 0;
    this.bus = new Emitter<GameEvents>();
    this.vitals = new Vitals(this.run.character.stats, this.run.hp, this.run.energy);
    this.astral = new AstralSystem(this.vitals, this.bus);

    this.level = parseLevel(this.run.level);
    this.worldW = this.level.width * TILE;
    this.worldH = this.level.height * TILE;

    this.cameras.main.setBackgroundColor('#080a1c');
    this.cameras.main.setBounds(0, 0, this.worldW, this.worldH);
    this.physics.world.setBounds(0, 0, this.worldW, this.worldH);

    this.backdrop = new Backdrop(this, this.worldH, this.run.chapterIndex);
    this.buildTiles();
    this.buildDecor();
    this.buildObjects();
    this.buildSpawns(data.respawn === true, data.at);
    this.buildUi();
    this.wireEvents();

    this.keys = new Input(this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.keys.destroy();
      this.calmWorld();
    });

    music.play(this.run.chapter.theme);
    music.setAstral(false);
    music.setVolume(0.9);

    this.lab = this.labMaker?.(this.labHost()) ?? null;
    if (this.lab) {
      // Death keeps what was learnt: the bar travels with the run.
      this.vitals.setCapacity(this.run.labBar ?? LAB_BAR.start);
      this.vitals.energy = this.vitals.maxEnergy;
      this.vitals.reserve = 1;
      this.vitals.pace = LAB_BAR.pace;
    }
    this.hud.setCapacity(this.vitals.maxEnergy / this.run.character.stats.maxEnergy);
    if (!data.at) this.cameras.main.fadeIn(420, 5, 4, 12);
  }

  /** Each voice and each pill lengthens the bar once, deaths included. */
  private growBar(amount: number, id: string): void {
    if (this.run.labGot.has(id)) {
      this.vitals.refillEnergy(this.vitals.maxEnergy);
      return;
    }
    this.run.labGot.add(id);
    this.vitals.grow(amount);
    this.run.labBar = this.vitals.maxEnergy;
    this.hud.setCapacity(this.vitals.maxEnergy / this.run.character.stats.maxEnergy);
  }

  private labHost(): LabHost {
    return {
      scene: this,
      player: this.player,
      sfx: (name) => audio.sfx(name),
      lang: this.lang,
      ghost: () => (this.astral.active && this.ghost ? { x: this.ghost.x, y: this.ghost.y } : null),
      hurt: (x) => this.hurt(x),
      refill: () => this.vitals.refillEnergy(this.vitals.maxEnergy),
      arrived: ({ x, y }) => {
        this.run.checkpoint = { chapterIndex: this.run.chapterIndex, levelIndex: this.run.levelIndex, x, y };
        audio.sfx('save');
      },
      say: (text) => this.hud.toast(text, 'good'),
    };
  }

  /**
   * The scene clock and the music filter outlive the room. Leaving while
   * projected (restart, map, title) must not leave them slowed and muffled.
   */
  private calmWorld(): void {
    this.time.timeScale = 1;
    audio.setAstral(false);
    music.setAstral(false);
  }

  // -------------------------------------------------------------------------
  // Building
  // -------------------------------------------------------------------------

  private buildTiles(): void {
    this.groundGroup = this.physics.add.staticGroup();
    this.wallGroup = this.physics.add.staticGroup();
    this.slabGroup = this.physics.add.staticGroup();
    this.veilGroup = this.physics.add.staticGroup();
    this.hazardGroup = this.physics.add.staticGroup();

    for (const tile of this.level.tiles) {
      const key = `${tile.tx},${tile.ty}`;
      this.cells.set(key, tile.kind);
      if (tile.kind === 'wall') this.wallCells.add(key);
    }

    for (const tile of this.level.tiles) {
      const cx = tile.tx * TILE + TILE / 2;
      switch (tile.kind) {
        case 'ground': {
          const above = this.cells.get(`${tile.tx},${tile.ty - 1}`);
          const capped = above !== 'ground' && above !== 'wall';
          const texture = capped
            ? 'tile-ground-top'
            : tile.tx % 3 === 0
              ? 'tile-ground-1'
              : 'tile-ground-0';
          const image = this.groundGroup.create(cx, tile.ty * TILE + TILE / 2, texture) as
            Phaser.Physics.Arcade.Image;
          image.setDepth(DEPTH.tiles);
          break;
        }
        case 'wall': {
          const image = this.wallGroup.create(
            cx,
            tile.ty * TILE + TILE / 2,
            'tile-wall'
          ) as Phaser.Physics.Arcade.Image;
          image.setDepth(DEPTH.tiles + 1);
          this.wallTiles.push(image);
          break;
        }
        case 'platform': {
          const image = this.groundGroup.create(cx, tile.ty * TILE + 4, 'tile-platform') as
            Phaser.Physics.Arcade.Image;
          image.setDepth(DEPTH.platforms);
          break;
        }
        case 'astral': {
          const image = this.slabGroup.create(cx, tile.ty * TILE + 4, 'tile-astral') as
            Phaser.Physics.Arcade.Image;
          image.setDepth(DEPTH.astralOverlay).setAlpha(0.16);
          this.slabTiles.push(image);
          break;
        }
        case 'veil': {
          const image = this.veilGroup.create(
            cx,
            tile.ty * TILE + TILE / 2,
            'tile-veil'
          ) as Phaser.Physics.Arcade.Image;
          image.setDepth(DEPTH.astralOverlay).setAlpha(VEIL_ALPHA);
          this.veilTiles.push(image);
          break;
        }
        case 'hazard': {
          const image = this.hazardGroup.create(cx, tile.ty * TILE + TILE - 8, 'tile-hazard') as
            Phaser.Physics.Arcade.Image;
          image.setDepth(DEPTH.tiles + 1);
          break;
        }
      }
    }
  }

  /** Columns in front of the actors. Depth only: they collide with nothing. */
  private buildDecor(): void {
    for (const tx of decorColumns(this.level)) {
      const x = tx * TILE + TILE / 2;
      const column = this.add.graphics().setDepth(DEPTH.player + 2);
      column.fillStyle(0x0b0916, 0.9);
      column.fillRect(x - 7, 9 * TILE, 14, 7 * TILE);
      column.fillRect(x - 13, 9 * TILE - 10, 26, 10);
      column.fillRect(x - 11, 16 * TILE - 10, 22, 10);
      column.fillStyle(0x2e2650, 0.9);
      column.fillRect(x - 4, 9 * TILE, 2, 7 * TILE - 10);
    }
  }

  private buildObjects(): void {
    for (const object of this.run.level.objects as LevelObject[]) {
      if (object.type === 'mover') this.movers.push(new MovingPlatform(this, object));
      else if (object.type === 'spinner') this.spinners.push(new Spinner(this, object));
    }
  }

  private buildSpawns(respawn: boolean, at?: { x: number; y: number }): void {
    const checkpoint =
      respawn &&
      this.run.checkpoint &&
      this.run.checkpoint.chapterIndex === this.run.chapterIndex &&
      this.run.checkpoint.levelIndex === this.run.levelIndex
        ? this.run.checkpoint
        : null;

    const spawnX = at ? at.x : checkpoint ? checkpoint.x : this.level.player.tx * TILE + TILE / 2;
    const spawnY = at ? at.y : checkpoint ? checkpoint.y : this.level.player.ty * TILE + TILE;

    for (const spawn of this.level.spawns) {
      const x = spawn.tx * TILE + TILE / 2;
      const y = spawn.ty * TILE + TILE;

      switch (spawn.kind) {
        case 'potion':
        case 'health': {
          const image = this.add
            .image(x, y - 6, spawn.kind === 'potion' ? 'pickup-energy' : 'pickup-health')
            .setOrigin(0.5, 1)
            .setDepth(DEPTH.actors);
          this.tweens.add({
            targets: image,
            y: image.y - 6,
            duration: 1300,
            yoyo: true,
            repeat: -1,
            ease: 'Sine.easeInOut',
          });
          this.pickups.push({
            image,
            kind: spawn.kind,
            id: spawn.id,
            baseY: image.y,
            phase: spawn.tx,
          });
          break;
        }
        case 'shard': {
          if (this.run.shards.has(spawn.id)) break;
          const glow = this.add
            .image(x, y - 20, 'glow')
            .setTint(0xffc46b)
            .setAlpha(0.45)
            .setScale(0.7)
            .setBlendMode(Phaser.BlendModes.ADD)
            .setDepth(DEPTH.astralGlow);
          const image = this.add
            .image(x, y - 20, 'shard')
            .setScale(1.4)
            .setDepth(DEPTH.actors)
            .setData('glow', glow);
          this.tweens.add({
            targets: [image, glow],
            y: { from: y - 24, to: y - 14 },
            duration: 1600,
            yoyo: true,
            repeat: -1,
            ease: 'Sine.easeInOut',
          });
          this.tweens.add({
            targets: glow,
            alpha: { from: 0.25, to: 0.6 },
            duration: 1100,
            yoyo: true,
            repeat: -1,
          });
          this.pickups.push({
            image,
            kind: 'shard',
            id: spawn.id,
            baseY: image.y,
            phase: spawn.tx,
          });
          break;
        }
        case 'walker':
          this.walkers.push(new Walker(this, x, y, spawn.tx % 2 === 0 ? 1 : -1));
          break;
        case 'wisp':
          this.wisps.push(new Wisp(this, x, y - TILE));
          break;
        case 'door':
          break;
        case 'altar': {
          const glow = this.add
            .image(x, y - 34, 'glow')
            .setTint(0xffb44d)
            .setAlpha(0.4)
            .setScale(1.1)
            .setBlendMode(Phaser.BlendModes.ADD)
            .setDepth(DEPTH.astralGlow);
          this.tweens.add({
            targets: glow,
            alpha: { from: 0.25, to: 0.55 },
            duration: 1400,
            yoyo: true,
            repeat: -1,
          });
          this.altar = this.add.image(x, y, 'altar').setOrigin(0.5, 1).setDepth(DEPTH.platforms);
          break;
        }
        case 'ally': {
          const spec = this.run.level.objects.find(
            (object): object is AllySpec =>
              object.type === 'ally' && object.tx === spawn.tx && object.ty === spawn.ty
          );
          if (!spec) break;
          this.add
            .image(x, y - 34, 'glow')
            .setTint(0x8fe6ff)
            .setAlpha(0.32)
            .setScale(1)
            .setBlendMode(Phaser.BlendModes.ADD)
            .setDepth(DEPTH.astralGlow);
          this.allies.push({
            spec,
            image: this.add
              .image(x, y, 'ally')
              .setOrigin(0.5, 1)
              .setScale(1.3)
              .setDepth(DEPTH.actors),
          });
          break;
        }
      }
    }

    this.buildDoor();

    this.player = new Player(this, spawnX, spawnY, this.run.character);    this.player.body.setCollideWorldBounds(false);
    this.player.setProjected(false);

    this.physics.add.collider(this.player, this.groundGroup);
    this.physics.add.collider(this.player, this.wallGroup, undefined, () =>
      this.astral.active ? false : true
    );
    this.physics.add.collider(this.player, this.slabGroup, undefined, () =>
      this.astral.active
    );
    this.physics.add.collider(this.player, this.veilGroup, undefined, () => this.astral.active);
    this.physics.add.overlap(this.player, this.hazardGroup, () => this.hurt(this.player.x));

    for (const walker of this.walkers) {
      this.physics.add.collider(walker.sprite, this.groundGroup);
      this.physics.add.collider(walker.sprite, this.wallGroup);
    }
    for (const mover of this.movers) {
      this.physics.add.collider(this.player, mover.image);
    }
    for (const spinner of this.spinners) {
      for (const pad of spinner.pads) this.physics.add.collider(this.player, pad.image);
    }

    this.cameras.main.startFollow(this.player, true, 0.12, 0.12);
    this.cameras.main.setDeadzone(220, 110);
  }

  private buildDoor(): void {
    const x = this.level.door.tx * TILE + TILE / 2;
    const y = this.level.door.ty * TILE + TILE;
    const glow = this.add
      .image(x, y - 34, 'glow')
      .setTint(0xc9b6ff)
      .setAlpha(0.4)
      .setScale(1.6)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(DEPTH.astralGlow);
    this.tweens.add({
      targets: glow,
      alpha: { from: 0.25, to: 0.6 },
      duration: 1800,
      yoyo: true,
      repeat: -1,
    });
    this.door = this.add
      .image(x, y, 'door')
      .setOrigin(0.5, 1)
      .setScale(1.7)
      .setDepth(DEPTH.platforms);
  }

  private buildUi(): void {
    this.hud = new Hud(this, this.lang);
    this.dialogue = new Dialogue(this, this.lang);

    this.hud.setChapter(
      t(this.lang, 'hud.chapter', {
        n: `${this.run.chapterIndex + 1}`,
        name: loc(this.lang, this.run.chapter.name),
      }),
      `${this.run.level.id} · ${loc(this.lang, this.run.level.name)}`
    );
    this.hud.setShards(this.run.shards.size);
    this.hud.setTime(this.run.timeMs);
    this.hud.setHp(this.vitals.hp, this.vitals.maxHp);
    this.hud.setEnergy(this.vitals.ratio, false, this.astral.locked);

    this.astralVeil = this.add
      .rectangle(0, 0, VIEW_W, VIEW_H, 0x2f5fbf, 0)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(DEPTH.fog - 1)
      .setBlendMode(Phaser.BlendModes.ADD);

    this.motes = this.add.particles(0, 0, 'spark', {
      x: { min: 0, max: VIEW_W },
      y: { min: 0, max: VIEW_H },
      lifespan: 5200,
      speedY: { min: -26, max: -8 },
      speedX: { min: -8, max: 8 },
      scale: { start: 0.5, end: 0 },
      alpha: { start: 0.7, end: 0 },
      quantity: 1,
      frequency: 140,
      blendMode: 'ADD',
    });
    this.motes.setScrollFactor(0).setDepth(DEPTH.fog);
    this.motes.stop();

    this.time.delayedCall(500, () => {
      this.hud.toast(t(this.lang, 'toast.level', { name: loc(this.lang, this.run.level.name) }), 'plain');
    });
  }

  private wireEvents(): void {
    this.bus.on('astral:enter', () => {
      this.onAstral(true);
      if (!this.taughtAstral) {
        this.taughtAstral = true;
        this.hud.toast(t(this.lang, 'toast.astral'), 'good');
      }
    });
    this.bus.on('astral:exit', ({ reason }) => {
      if (this.lab && this.ghost) {
        const { x, y } = this.lab.comeBack({ x: this.ghost.x, y: this.ghost.y }, reason === 'manual');
        this.player.setPosition(x, y);
        this.player.body.reset(x, y);
      }
      this.onAstral(false);
      if (reason === 'empty') {
        this.unstick();
        this.hud.toast(t(this.lang, 'toast.empty'), 'bad');
      }
    });
    this.bus.on('astral:denied', ({ reason }) => {
      audio.sfx('denied');
      if (reason === 'burnout') this.hud.toast(t(this.lang, 'toast.empty'), 'bad');
    });
    this.bus.on('potion:taken', ({ kind }) => {
      this.hud.toast(t(this.lang, kind === 'energy' ? 'toast.energy' : 'toast.health'), 'good');
    });
    this.bus.on('shard:taken', ({ total }) => {
      this.hud.setShards(total);
      this.hud.toast(
        t(this.lang, 'toast.shard', { n: `${total}/${totalShards()}` }),
        'good'
      );
    });
    this.bus.on('checkpoint:saved', () => {
      this.hud.toast(t(this.lang, 'toast.saved'), 'good');
    });
  }

  // -------------------------------------------------------------------------
  // Frame
  // -------------------------------------------------------------------------

  update(_time: number, delta: number): void {
    const dt = Math.min(delta / 1000, 0.05);
    this.elapsed += dt;
    gamepad.update();
    this.keys.poll(gamepad.state);
    this.hud.update(dt);

    if (this.paused) {
      this.updatePause();
      return;
    }

    if (this.dialogue.isOpen) {
      const advance = this.keys.consume('interact') || this.keys.consume('jump');
      this.dialogue.update(dt, advance);
      return;
    }

    if (this.dead || this.finishing) return;

    this.run.timeMs += dt * 1000;
    this.hud.setTime(this.run.timeMs);

    if (this.keys.consume('pause')) {
      this.openPause();
      return;
    }
    if (this.keys.consume('mute')) this.toggleMute();
    // Drain the pause-menu key so it does not fire when the menu opens.
    this.keys.consume('quit');
    if (this.keys.consume('restart')) {
      this.restartLevel(false);
      return;
    }

    if (this.invuln > 0) {
      this.invuln = Math.max(0, this.invuln - dt);
      this.player.setAlpha(this.invuln > 0 && Math.floor(this.invuln * 12) % 2 === 0 ? 0.35 : 1);
    }

    // Leaving the body inside a veil would wedge the astral in it.
    const held = this.keys.astralHeld && (this.astral.active || !this.embeddedIn('veil'));
    if (this.lab && this.keys.consume('interact')) this.lab.light();
    this.astral.update(dt, held, this.canMaterialise());
    this.hud.setEnergy(this.vitals.ratio, this.astral.active, this.astral.locked);
    this.hud.setHp(this.vitals.hp, this.vitals.maxHp);
    this.showKey();

    const jump = this.keys.consume('jump');
    this.blinkWait = Math.max(0, this.blinkWait - dt);
    if (jump && this.astral.active && this.tap.press(this.elapsed)) this.blink();
    const jumped = this.player.move(
      dt,
      this.keys.moveX,
      jump,
      this.keys.jumpHeld,
      this.astral.speedScale,
      this.astral.active
    );
    if (jumped) audio.sfx('jump');
    if (!this.wasOnGround && this.player.onGround) audio.sfx('land');
    this.wasOnGround = this.player.onGround;

    this.updatePlatforms(dt);

    // The world has a ceiling and walls of its own: flight must not leave the map.
    const body = this.player.body;
    if (body.top < 0) {
      body.position.y = 0;
      if (body.velocity.y < 0) this.player.setVelocityY(0);
    }
    if (body.left < 0) body.position.x = 0;
    if (body.right > this.worldW) body.position.x = this.worldW - body.width;

    this.lab?.step(dt);
    if (this.astral.active) this.drawThread();

    for (const walker of this.walkers) {
      walker.update((x, y) => this.solidAt(x, y));
      if (!this.astral.active && this.overlapsWalker(walker)) this.hurt(walker.x);
    }

    for (const wisp of this.wisps) {
      wisp.update(dt, this.astral.active);
      if (this.astral.active && wisp.touches(this.player.x, this.player.y - 22)) {
        this.hurt(wisp.sprite.x);
      }
    }

    this.checkPickups();
    this.checkAltar();
    this.checkDoor();
    this.checkAllies();

    if (this.player.y > this.worldH + 90) this.die();

    // The hour runs across the whole chapter: room 1 starts it, the last room ends it.
    const rooms = this.run.chapter.levels.length;
    const across = Phaser.Math.Clamp(this.player.x / this.worldW, 0, 1);
    this.backdrop.update(this.elapsed * 1000, this.backdrop.astralAmount, (this.run.levelIndex + across) / rooms);
  }

  private updatePlatforms(dt: number): void {
    for (const mover of this.movers) mover.update();
    for (const spinner of this.spinners) spinner.update(dt);

    const carried: Array<{ dx: number; dy: number; supports: boolean }> = [];
    // Arcade already carries a body standing on a platform that moves by
    // velocity, so only the pads we reposition by hand are carried here.
    for (const spinner of this.spinners) {
      for (const pad of spinner.pads) {
        carried.push({ dx: pad.dx, dy: pad.dy, supports: pad.supports(this.player.body) });
      }
    }
    for (const entry of carried) {
      if (entry.supports) this.player.carryBy(entry.dx, entry.dy);
    }
    for (const mover of this.movers) mover.commit();
    for (const spinner of this.spinners) {
      for (const pad of spinner.pads) pad.commit();
    }
  }

  // -------------------------------------------------------------------------
  // World queries
  // -------------------------------------------------------------------------

  private solidAt(x: number, y: number): boolean {
    const kind = this.cells.get(`${Math.floor(x / TILE)},${Math.floor(y / TILE)}`);
    return kind === 'ground' || kind === 'wall' || kind === 'platform';
  }

  /**
   * You can only come back to the body with your feet on something that exists
   * in the material world. Materialising in mid-air, inside a wall or on an
   * astral slab would drop the player into the void, so it waits.
   */
  private canMaterialise(): boolean {
    // With the thread the body never moves with the astral: it can always return.
    if (this.lab) return true;
    if (!this.player.onGround) return false;
    const body = this.player.body;
    const beneath = this.cells.get(
      `${Math.floor(this.player.x / TILE)},${Math.floor((body.bottom + 2) / TILE)}`
    );
    if (beneath !== 'ground' && beneath !== 'platform') return false;

    return !this.embeddedInWall();
  }

  /** Is any part of the body inside a wall cell? */
  private embeddedInWall(): boolean {
    return this.embeddedIn('wall');
  }

  private embeddedIn(kind: TileKind): boolean {
    const body = this.player.body;
    const x0 = Math.floor(body.left / TILE);
    const x1 = Math.floor((body.right - 1) / TILE);
    const y0 = Math.floor(body.top / TILE);
    const y1 = Math.floor((body.bottom - 1) / TILE);
    for (let y = y0; y <= y1; y += 1) {
      for (let x = x0; x <= x1; x += 1) {
        if (this.cells.get(`${x},${y}`) === kind) return true;
      }
    }
    return false;
  }

  /** If the bar ran out inside a wall, find the nearest free tile. */
  private unstick(): void {
    if (this.canMaterialise()) return;
    // Running dry in open air is not a trap: only a body wedged in masonry has
    // to be pulled out, otherwise the rescue would teleport a player who was
    // simply mid-flight when the energy hit zero.
    if (!this.embeddedInWall()) return;
    const body = this.player.body;
    const originX = Math.floor(this.player.x / TILE);
    const originY = Math.floor((body.top + body.height / 2) / TILE);
    for (let step = 1; step <= 6; step += 1) {
      for (const [dx, dy] of [
        [0, -step],
        [step, 0],
        [-step, 0],
        [0, step],
      ]) {
        const tx = originX + dx;
        const ty = originY + dy;
        if (!this.wallCells.has(`${tx},${ty}`) && !this.wallCells.has(`${tx},${ty - 1}`)) {
          const x = tx * TILE + TILE / 2;
          const y = ty * TILE + TILE;
          this.player.body.reset(x, y);
          this.player.setPosition(x, y);
          return;
        }
      }
    }
  }

  private overlapsWalker(walker: Walker): boolean {
    const body = this.player.body;
    const bounds = walker.bounds;
    return (
      body.right > bounds.left + 4 &&
      body.left < bounds.right - 4 &&
      body.bottom > bounds.top + 4 &&
      body.top < bounds.bottom
    );
  }

  // -------------------------------------------------------------------------
  // Interactions
  // -------------------------------------------------------------------------

  private checkPickups(): void {
    const px = this.player.x;
    const py = this.player.y - 22;
    for (const pickup of this.pickups) {
      if (!pickup.image.active) continue;
      if (Phaser.Math.Distance.Between(px, py, pickup.image.x, pickup.image.y - 10) > 34) continue;

      if (pickup.kind === 'shard') {
        this.run.shards.add(pickup.id);
        const settings = loadSettings();
        saveSettings({ ...settings, collectedShards: [...new Set([...(settings.collectedShards ?? []), pickup.id])] });
        this.vitals.refillEnergy(ASTRAL.shardEnergy);
        audio.sfx('shard');
        this.bus.emit('shard:taken', { id: pickup.id, total: this.run.shards.size });
        const glow = pickup.image.getData('glow') as Phaser.GameObjects.Image | undefined;
        glow?.destroy();
      } else if (pickup.kind === 'potion') {
        if (this.lab) this.growBar(LAB_BAR.pill, pickup.id);
        else this.vitals.refillEnergy(ASTRAL.potionEnergy);
        audio.sfx('potion');
        this.bus.emit('potion:taken', { kind: 'energy' });
      } else {
        this.vitals.heal(ASTRAL.potionHealth);
        audio.sfx('potion');
        this.bus.emit('potion:taken', { kind: 'health' });
      }
      pickup.image.destroy();
    }
  }

  private checkAltar(): void {
    if (!this.altar) return;
    const near =
      Phaser.Math.Distance.Between(
        this.player.x,
        this.player.y,
        this.altar.x,
        this.altar.y - 16
      ) < 38;
    if (!near) {
      this.altarArmed = true;
      return;
    }
    if (!this.altarArmed) return;
    this.altarArmed = false;
    this.run.checkpoint = {
      chapterIndex: this.run.chapterIndex,
      levelIndex: this.run.levelIndex,
      x: this.player.x,
      y: this.player.y,
    };
    this.run.hp = this.vitals.hp;
    this.run.energy = this.vitals.energy;
    if (this.run.persists) writeSave(this.run.toSave());
    audio.sfx('save');
    this.bus.emit('checkpoint:saved', { label: this.run.level.id });
    this.cameras.main.flash(180, 255, 200, 120, false);
  }

  private checkDoor(): void {
    if (!this.door || (this.lab && this.astral.active)) return;
    const near =
      Phaser.Math.Distance.Between(this.player.x, this.player.y, this.door.x, this.door.y - 30) <
      64;
    if (near) this.finishLevel();
  }

  private checkAllies(): void {
    // Talking needs both feet on the ground: no conversations while flying.
    if (!this.player.onGround || this.astral.active) return;
    for (const ally of this.allies) {
      const near =
        Phaser.Math.Distance.Between(
          this.player.x,
          this.player.y,
          ally.image.x,
          ally.image.y - 24
        ) < 54;
      if (!near) continue;
      const key = `ally:${this.run.level.id}:${ally.spec.name}`;
      if (this.run.seen.has(key)) continue;
      this.run.seen.add(key);
      if (this.lab) this.growBar(LAB_BAR.voice, key);
      if (ally.spec.gift) {
        this.vitals.refillEnergy(ally.spec.gift);
        audio.sfx('save');
      }
      this.talk(ally.spec);
      return;
    }
  }

  private talk(spec: AllySpec): void {
    this.astral.forceExit('level');
    this.physics.pause();
    this.dialogue.show(this.lang === 'ko' ? koSpeaker(spec.name) : spec.name, lines(this.lang, spec.lines), () => {
      this.physics.resume();
      this.keys.flush();
    });
  }

  // -------------------------------------------------------------------------
  // Astral
  // -------------------------------------------------------------------------

  /** Astral jump: two quick taps of jump, through walls but never a veil. */
  private blink(): void {
    if (this.blinkWait > 0 || this.lab) return;
    const body = this.player.body;
    const dir = this.keys.moveX < 0 ? -1 : this.keys.moveX > 0 ? 1 : this.player.facing;
    const from = this.player.x;
    const x = blinkTo(
      { x: from, top: body.top, bottom: body.bottom },
      dir,
      this.level.width,
      (tx, ty) => this.cells.get(`${tx},${ty}`)
    );
    // Nothing to gain against a veil: do not charge for it.
    if (Math.abs(x - from) < TILE || !this.vitals.spend(ASTRAL.blinkCost)) {
      audio.sfx('denied');
      return;
    }
    this.blinkWait = ASTRAL.blinkWait;
    const y = this.player.y;
    const streak = this.add
      .rectangle((from + x) / 2, y - 28, Math.abs(x - from), 10, 0x8fe6ff, 0.6)
      .setBlendMode(Phaser.BlendModes.SCREEN)
      .setDepth(DEPTH.player - 1);
    this.tweens.add({ targets: streak, alpha: 0, scaleY: 0.1, duration: 120, onComplete: () => streak.destroy() });
    this.player.setPosition(x, y);
    body.reset(x, y);
    audio.sfx('blip');
  }

  private onAstral(active: boolean): void {
    this.physics.world.timeScale = active ? ASTRAL.worldTimeScale : 1;
    this.time.timeScale = active ? ASTRAL.worldTimeScale : 1;
    this.tweens.timeScale = active ? ASTRAL.worldTimeScale : 1;

    this.player.setProjected(active);
    this.backdrop.setAstral(active);
    audio.setAstral(active);
    music.setAstral(active);
    audio.sfx(active ? 'astralIn' : 'astralOut');

    this.tweens.add({
      targets: this.astralVeil,
      alpha: active ? 0.16 : 0,
      duration: 220,
    });

    for (const tile of this.wallTiles) {
      tile.setTint(active ? 0xa8ecff : 0xffffff);
      tile.setAlpha(active ? 0.5 : 1);
    }
    for (const tile of this.slabTiles) {
      tile.setAlpha(active ? 1 : 0.16);
    }
    for (const tile of this.veilTiles) tile.setAlpha(active ? 1 : VEIL_ALPHA);
    for (const walker of this.walkers) walker.setAstral(active);

    if (active) {
      this.motes.start();
      this.leaveBody();
    } else {
      this.motes.stop();
      this.rejoinBody();
    }
  }

  /** The body stays where the projection started, with a thread to the astral. */
  private leaveBody(): void {
    const x = this.player.x;
    const y = this.player.y;
    this.ghost?.destroy();
    this.thread?.destroy();

    this.ghost = this.add
      .image(x, y, this.player.texture.key)
      .setOrigin(0.5, 1)
      .setTint(0x8fe6ff)
      .setAlpha(0.3)
      .setFlipX(this.player.flipX)
      .setDepth(DEPTH.player - 2);
    this.thread = this.add.graphics().setDepth(DEPTH.player - 2);
    this.drawThread();
  }

  private rejoinBody(): void {
    const ghost = this.ghost;
    if (ghost) {
      this.tweens.add({
        targets: ghost,
        alpha: 0,
        duration: 200,
        onComplete: () => ghost.destroy(),
      });
    }
    this.ghost = null;
    this.thread?.destroy();
    this.thread = null;

    // A small arrival: the body lands where the astral stopped.
    const spark = this.add
      .image(this.player.x, this.player.y - 24, 'glow')
      .setBlendMode(Phaser.BlendModes.SCREEN)
      .setTint(0xd9f7ff)
      .setDepth(DEPTH.player + 1)
      .setScale(0.5);
    this.tweens.add({
      targets: spark,
      alpha: { from: 0.75, to: 0 },
      scale: 1.5,
      duration: 280,
      onComplete: () => spark.destroy(),
    });
  }

  private drawThread(): void {
    const ghost = this.ghost;
    const thread = this.thread;
    if (!ghost || !thread) return;
    const ax = ghost.x;
    const ay = ghost.y - 26;
    const bx = this.player.x;
    const by = this.player.y - 24;
    const sag = Math.min(26, 6 + Math.abs(bx - ax) * 0.18);
    const steps = 12;

    thread.clear();
    thread.lineStyle(1.5, 0xf2c46b, 0.85);
    thread.beginPath();
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const x = ax + (bx - ax) * t;
      const y = ay + (by - ay) * t + Math.sin(Math.PI * t) * sag;
      if (i === 0) thread.moveTo(x, y);
      else thread.lineTo(x, y);
    }
    thread.strokePath();
    thread.fillStyle(0xffe9b8, 0.9);
    thread.fillCircle(bx, by, 1.6);
  }

  // -------------------------------------------------------------------------
  // Damage and flow
  // -------------------------------------------------------------------------

  private hurt(fromX: number): void {
    if (this.invuln > 0 || this.dead || this.finishing) return;
    this.invuln = PLAYER.hurtMs / 1000;
    this.astral.forceExit('hurt');
    const died = this.vitals.hurt(1);
    audio.sfx('hurt');
    this.cameras.main.shake(140, 0.008);
    this.player.body.setVelocity(
      this.player.x < fromX ? -PLAYER_KNOCK_X : PLAYER_KNOCK_X,
      -PLAYER_KNOCK_Y
    );
    this.hud.setHp(this.vitals.hp, this.vitals.maxHp);
    if (died) this.die();
  }

  private die(): void {
    if (this.dead) return;
    this.dead = true;
    this.astral.forceExit('level');
    audio.sfx('die');
    this.player.kill();
    this.cameras.main.shake(240, 0.012);
    this.cameras.main.fadeOut(420, 5, 4, 12);
    this.time.delayedCall(600, () => this.restartLevel(true));
  }

  /**
   * The door takes the player in: they walk to it, light widens in the gap and
   * swallows them. The last one of the tower and of the attic takes its time.
   */
  private openDoor(last: boolean, done: () => void): void {
    const { x, y } = this.door;
    const slow = last ? 2.2 : 1;
    const light = this.add
      .rectangle(x, y, 4, last ? 96 : 62, 0xfff0c8, 0.95)
      .setOrigin(0.5, 1)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setScale(0.2, 0)
      .setDepth(DEPTH.player - 1);
    const halo = this.add
      .image(x, y - 34, 'glow')
      .setTint(0xffe2a8)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(0)
      .setDepth(DEPTH.player - 1);
    this.tweens.add({ targets: light, scaleY: 1, duration: 180 * slow, ease: 'Sine.easeOut' });
    this.tweens.add({ targets: light, scaleX: last ? 12 : 8, delay: 180 * slow, duration: 320 * slow, ease: 'Sine.easeInOut' });
    this.tweens.add({ targets: halo, alpha: 0.9, scale: last ? 6 : 2.6, duration: 560 * slow, ease: 'Sine.easeOut' });
    this.player.setFlipX(x < this.player.x);
    this.tweens.add({ targets: this.player, x, y, duration: 260 * slow, ease: 'Sine.easeInOut' });
    this.tweens.add({ targets: this.player, alpha: 0, scaleX: 0.7, scaleY: 0.7, delay: 260 * slow, duration: 300 * slow });
    if (last) {
      for (let ring = 0; ring < 3; ring += 1) {
        const circle = this.add.circle(x, y - 34, 12).setStrokeStyle(2, 0xf2c46b, 0.9).setDepth(DEPTH.fx);
        this.tweens.add({ targets: circle, scale: 14, alpha: 0, delay: 350 + ring * 260, duration: 900, onComplete: () => circle.destroy() });
      }
    }
    audio.sfx('door');
    if (last) audio.sfx('win');
    this.time.delayedCall(260 * slow, () => this.cameras.main.fadeOut(420 * slow, 255, 240, 200));
    this.time.delayedCall(720 * slow, done);
  }

  private restartLevel(fromDeath: boolean): void {
    this.run.hp = this.run.character.stats.maxHp;
    this.run.energy = this.run.character.stats.maxEnergy;
    this.scene.restart({ run: this.run, respawn: fromDeath, lab: this.labMaker });
  }

  private finishLevel(): void {
    if (this.finishing) return;
    this.finishing = true;
    this.astral.forceExit('level');
    this.run.hp = this.vitals.hp;
    this.run.refill();
    if (!this.labMaker) saveSettings(completeLevel(loadSettings(), this.run.chapterIndex, this.run.levelIndex));
    if (this.run.replay && this.run.shards.size >= totalShards()) {
      saveSettings({ ...loadSettings(), bonusUnlocked: true });
    }
    // Freeze the room: nothing may hurt, push or drop the player any more.
    this.physics.pause();
    this.player.body.enable = false;
    const last = this.run.isLastLevelOfChapter && this.run.chapterIndex >= CHAPTERS.findIndex((c) => c.id === 'tower');
    this.openDoor(last, () => {
      if (this.labMaker) {
        this.run.checkpoint = null;
        this.run.timeMs = 0;
        this.run.labBar = undefined;
        this.run.labGot.clear();
        this.run.seen.clear();
        this.scene.restart({ run: this.run, lab: this.labMaker });
        return;
      }
      if (this.run.replay) {
        this.scene.start('world-map', { character: this.run.character.id, selectedId: this.run.level.id });
        return;
      }
      if (!this.run.isLastLevelOfChapter) {
        this.run.levelIndex += 1;
        this.run.checkpoint = null;
        if (this.run.persists) writeSave(this.run.toSave());
        this.scene.restart({ run: this.run });
      } else {
        this.scene.start('story', {
          run: this.run,
          kind: 'outro',
          chapterIndex: this.run.chapterIndex,
        });
      }
    });
  }

  // -------------------------------------------------------------------------
  // Pause and settings
  // -------------------------------------------------------------------------

  private toggleMute(): void {
    const muted = audio.toggleMute();
    saveSettings({ ...loadSettings(), mute: muted });
    if (this.paused) this.renderPause();
  }

  private showKey(): void {
    this.hud.setKey(
      shiftState({
        held: this.keys.astralHeld,
        active: this.astral.active,
        locked: this.astral.locked,
        energy: this.vitals.energy,
      })
    );
  }

  private changeVolume(channel: 'music' | 'sfx'): void {
    const music = channel === 'music' ? nextVolume(audio.musicVolume) : audio.musicVolume;
    const sfx = channel === 'sfx' ? nextVolume(audio.sfxVolume) : audio.sfxVolume;
    audio.setVolumes(music, sfx);
    saveSettings({ ...loadSettings(), musicVolume: music, sfxVolume: sfx });
    if (channel === 'sfx') audio.sfx('shard');
    this.renderPause();
  }

  private toggleLanguage(): void {
    this.lang = nextLang(this.lang);
    saveSettings({ ...loadSettings(), language: this.lang });
    this.rebuildUi();
    if (this.paused) this.renderPause();
  }

  /** Rebuilds the HUD and the dialogue with the current language. */
  private rebuildUi(): void {
    const ratio = this.vitals.ratio;
    this.hud.destroy();
    this.dialogue.destroy();
    this.hud = new Hud(this, this.lang);
    this.dialogue = new Dialogue(this, this.lang);
    this.hud.setChapter(
      t(this.lang, 'hud.chapter', {
        n: `${this.run.chapterIndex + 1}`,
        name: loc(this.lang, this.run.chapter.name),
      }),
      `${this.run.level.id} · ${loc(this.lang, this.run.level.name)}`
    );
    this.hud.setShards(this.run.shards.size);
    this.hud.setTime(this.run.timeMs);
    this.hud.setHp(this.vitals.hp, this.vitals.maxHp);
    this.hud.setEnergy(ratio, this.astral.active, this.astral.locked);
    this.hud.setCapacity(this.vitals.maxEnergy / this.run.character.stats.maxEnergy);
    this.showKey();
  }

  private pauseEntries(): Array<{ label: string; run: () => void }> {
    return [
      { label: t(this.lang, 'pause.resume'), run: () => this.closePause() },
      { label: t(this.lang, 'pause.lang', { lang: langLabel(this.lang) }), run: () => this.toggleLanguage() },
      {
        label: t(this.lang, 'pause.mute', {
          state: audio.isMuted ? t(this.lang, 'pause.on') : t(this.lang, 'pause.off'),
        }),
        run: () => this.toggleMute(),
      },
      {
        label: t(this.lang, 'pause.music', { n: Math.round(audio.musicVolume * 100) }),
        run: () => this.changeVolume('music'),
      },
      {
        label: t(this.lang, 'pause.sfx', { n: Math.round(audio.sfxVolume * 100) }),
        run: () => this.changeVolume('sfx'),
      },
      {
        label: t(this.lang, 'pause.restart'),
        run: () => {
          this.closePause();
          this.restartLevel(false);
        },
      },
      {
        label: t(this.lang, 'pause.map'),
        run: () => {
          this.closePause();
          this.scene.start('world-map', { character: this.run.character.id });
        },
      },
      {
        label: t(this.lang, 'pause.quit'),
        run: () => {
          this.closePause();
          this.scene.start('title', {});
        },
      },
    ];
  }

  private openPause(): void {
    this.paused = true;
    this.physics.pause();
    this.keys.flush();
    this.pauseIndex = 0;
    this.renderPause();
  }

  private renderPause(): void {
    this.pausePanel?.destroy(true);
    this.pauseItems = [];
    this.pauseLabels = [];
    this.pauseActions = [];

    const panel = this.add.graphics();
    panel.fillStyle(0x05040c, 0.88);
    panel.fillRect(0, 0, VIEW_W, VIEW_H);

    const title = this.add
      .text(VIEW_W / 2, 150, t(this.lang, 'pause.title'), {
        fontFamily: FONT_FAMILY,
        fontSize: '38px',
        color: '#f2e8d5',
      })
      .setOrigin(0.5)
      .setLetterSpacing(10);

    const entries = this.pauseEntries();
    const objects: Phaser.GameObjects.GameObject[] = [panel, title];

    entries.forEach((entry, index) => {
      const text = this.add
        .text(VIEW_W / 2, 212 + index * 33, '', {
          fontFamily: FONT_FAMILY,
          fontSize: '20px',
          color: '#d9d2c4',
        })
        .setOrigin(0.5)
        .setInteractive({ useHandCursor: true });
      text.on('pointerover', () => {
        this.pauseIndex = index;
        this.refreshPause();
      });
      text.on('pointerdown', () => {
        this.pauseIndex = index;
        entry.run();
      });
      objects.push(text);
      this.pauseItems.push(text);
      this.pauseLabels.push(entry.label);
      this.pauseActions.push(entry.run);
    });

    const hint = this.add
      .text(VIEW_W / 2, VIEW_H - 60, t(this.lang, 'pause.hint'), {
        fontFamily: FONT_FAMILY,
        fontSize: '13px',
        color: '#7f93b8',
      })
      .setOrigin(0.5);
    objects.push(hint);

    this.pausePanel = this.add
      .container(0, 0, objects)
      .setScrollFactor(0)
      .setDepth(DEPTH.hud + 20);
    this.refreshPause();
  }

  private refreshPause(): void {
    this.pauseItems.forEach((text, index) => {
      const selected = index === this.pauseIndex;
      text
        .setText(`${selected ? '› ' : '  '}${this.pauseLabels[index] ?? ''}`)
        .setColor(selected ? '#8fe6ff' : '#d9d2c4');
    });
  }

  private closePause(): void {
    this.paused = false;
    this.physics.resume();
    this.pausePanel?.destroy(true);
    this.pausePanel = null;
    this.pauseItems = [];
    this.pauseLabels = [];
    this.pauseActions = [];
    this.keys.flush();
  }

  private updatePause(): void {
    if (this.keys.consume('pause') || this.keys.consume('back')) {
      this.closePause();
      return;
    }
    if (this.keys.consume('mute')) this.toggleMute();
    // Up, W, Space and the pad's A all queue `jump` next to a nav edge. The
    // menu acts on the nav edges only; the jump is dropped here so it cannot
    // be read as a second confirm one frame later and toggle the entry twice
    // or jump the cursor to "quit".
    this.keys.consume('jump');
    const up = this.keys.consume('navUp');
    const down = this.keys.consume('navDown');
    if (up || down) {
      const total = this.pauseActions.length;
      this.pauseIndex = (this.pauseIndex + (down ? 1 : -1) + total) % total;
      this.refreshPause();
    }
    if (this.keys.consume('navConfirm')) {
      this.pauseActions[this.pauseIndex]?.();
    }
  }
}

const PLAYER_KNOCK_X = 240;
const PLAYER_KNOCK_Y = 300;
