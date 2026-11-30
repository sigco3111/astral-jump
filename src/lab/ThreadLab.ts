import Phaser from 'phaser';
import { DEPTH, TILE } from '../config';
import type { Player } from '../entities/Player';
import { cutsThread, Echo, hunt, leash, nearestAnchor, type Point } from '../systems/thread';
import { Run } from '../core/run';
import type { Lang, LevelDef } from '../types';
import { LAB, LAB_LEVEL, LAB_THREAD } from './room';

/** What the prototype needs from the room. */
export interface LabHost {
  scene: Phaser.Scene;
  player: Player;
  sfx: (name: 'blip' | 'denied' | 'shard') => void;
  lang: Lang;
  /** The body left behind, or null while the player is in it. */
  ghost: () => Point | null;
  hurt: (fromX: number) => void;
  refill: () => void;
  arrived: (at: Point) => void;
  say: (text: string) => void;
}

/** Outside every chapter: it neither reads nor writes the player's progress. */
export class LabRun extends Run {
  override get level(): LevelDef {
    return LAB_LEVEL;
  }

  override get persists(): boolean {
    return false;
  }
}

const feet = (tx: number, ty: number): Point => ({ x: tx * TILE + TILE / 2, y: (ty + 1) * TILE });

export class ThreadLab {
  private readonly host: LabHost;
  private readonly anchors: Array<Point & { glow: Phaser.GameObjects.Image }>;
  private readonly gates = new Map<string, Phaser.GameObjects.Rectangle>();
  private readonly plates: Array<{ at: Point; gate: string; view: Phaser.GameObjects.Rectangle }>;
  private readonly cutters: Array<{ view: Phaser.GameObjects.Star; x: number; from: number; to: number; period: number }>;
  private readonly ring: Phaser.GameObjects.Arc;
  private readonly hunters: Array<{ view: Phaser.GameObjects.Image; from: number; to: number; speed: number; asleep: number }>;
  private readonly echo = new Echo(LAB.echo.delay);
  private readonly echoView: Phaser.GameObjects.Image;
  private out = false;
  private reload = 0;
  private readonly told = new Set<number>();
  private clock = 0;

  constructor(host: LabHost) {
    this.host = host;
    const { scene } = host;

    this.anchors = LAB.anchors.map(({ tx, ty }) => {
      const at = feet(tx, ty);
      scene.add.rectangle(at.x, at.y, 4, 34, 0x6b4a2c).setOrigin(0.5, 1).setDepth(DEPTH.platforms);
      scene.add.circle(at.x, at.y - 40, 7, 0xffd88f).setDepth(DEPTH.platforms);
      const glow = scene.add
        .image(at.x, at.y - 40, 'glow')
        .setTint(0xffc46b)
        .setAlpha(0.35)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(DEPTH.astralGlow);
      return { ...at, glow };
    });

    for (const { tx, id } of LAB.gates) {
      const gate = scene.add
        .rectangle(tx * TILE + TILE / 2, 8 * TILE, 18, 16 * TILE, 0x8a5a2c)
        .setStrokeStyle(2, 0xf2c46b)
        .setDepth(DEPTH.tiles + 2);
      scene.physics.add.existing(gate, true);
      scene.physics.add.collider(host.player, gate);
      this.gates.set(id, gate);
    }

    this.plates = LAB.plates.map(({ tx, ty, gate }) => {
      const at = feet(tx, ty);
      const view = scene.add.rectangle(at.x, at.y, 44, 8, 0xf2c46b).setOrigin(0.5, 1).setDepth(DEPTH.platforms);
      return { at, gate, view };
    });

    this.cutters = LAB.cutters.map((cutter) => ({
      view: scene.add
        .star(cutter.tx * TILE + 16, 0, 6, 6, 16, 0xff6a7a)
        .setStrokeStyle(2, 0x3a0d1a)
        .setDepth(DEPTH.actors),
      x: cutter.tx * TILE + 16,
      from: cutter.from * TILE,
      to: cutter.to * TILE,
      period: cutter.period,
    }));

    this.hunters = LAB.hunters.map(({ tx, from, to, speed }) => ({
      view: scene.add
        .image(tx * TILE + 16, 16 * TILE, 'walker')
        .setOrigin(0.5, 1)
        .setScale(1.5)
        .setTint(0xff9a9a)
        .setDepth(DEPTH.actors),
      from: from * TILE + 16,
      to: to * TILE + 16,
      speed,
      asleep: 0,
    }));

    this.echoView = scene.add
      .image(0, 0, host.player.texture.key)
      .setOrigin(0.5, 1)
      .setTintFill(0x8a3a6a)
      .setAlpha(0.75)
      .setDepth(DEPTH.actors)
      .setVisible(false);

    this.ring = scene.add
      .circle(0, 0, LAB_THREAD * TILE)
      .setStrokeStyle(1, 0xf2c46b, 0.35)
      .setDepth(DEPTH.fx)
      .setVisible(false);
  }

  /** The weapon: a burst of light from the body that sends hunters to sleep. */
  light(): void {
    const { player, scene } = this.host;
    if (this.reload > 0 || this.out) {
      this.host.sfx('denied');
      return;
    }
    this.reload = 1.2;
    const reach = 5 * TILE;
    const dir = player.facing;
    const beam = scene.add
      .rectangle(player.x, player.y - 22, reach, 16, 0xffe2a8, 0.8)
      .setOrigin(dir > 0 ? 0 : 1, 0.5)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(DEPTH.fx);
    scene.tweens.add({ targets: beam, alpha: 0, scaleY: 0.1, duration: 260, onComplete: () => beam.destroy() });
    this.host.sfx('blip');
    for (const hunter of this.hunters) {
      const far = (hunter.view.x - player.x) * dir;
      if (far > -10 && far < reach && Math.abs(hunter.view.y - player.y) < 40) {
        hunter.asleep = 4;
        this.host.sfx('shard');
      }
    }
  }

  private stepHunters(dt: number, ghost: Point | null): boolean {
    const target = ghost ?? this.host.player;
    for (const hunter of this.hunters) {
      hunter.asleep = Math.max(0, hunter.asleep - dt);
      hunter.view.setAlpha(hunter.asleep > 0 ? 0.3 : 1);
      if (hunter.asleep > 0) continue;
      // It only moves when the body is left alone.
      if (ghost) hunter.view.x = hunt(hunter.view.x, ghost.x, hunter.speed, dt, hunter.from, hunter.to);
      hunter.view.setFlipX(target.x < hunter.view.x);
      if (Math.abs(hunter.view.x - target.x) < 20 && Math.abs(hunter.view.y - target.y) < 36) {
        this.host.hurt(hunter.view.x);
        return true;
      }
    }
    return false;
  }

  private stepEcho(ghost: Point | null): boolean {
    const { player } = this.host;
    const inside = ghost !== null && ghost.x > LAB.echo.from * TILE && ghost.x < LAB.echo.to * TILE;
    if (!inside) {
      this.echo.clear();
      this.echoView.setVisible(false);
      return false;
    }
    const at = this.echo.push(this.clock, player);
    this.echoView.setVisible(at !== null);
    if (!at) return false;
    this.echoView.setPosition(at.x, at.y).setFlipX(at.x > player.x);
    if (Math.hypot(at.x - player.x, at.y - player.y) > 20) return false;
    this.host.hurt(at.x);
    return true;
  }

  /** Once per frame, after the player has moved. */
  step(dt: number): void {
    this.clock += dt;
    const { player, host } = { player: this.host.player, host: this.host };
    const ghost = host.ghost();
    this.reload = Math.max(0, this.reload - dt);
    this.out = ghost !== null;
    // Touching a lantern with the body fills the bar.
    if (!ghost && player.onGround && nearestAnchor(this.anchors, player, 30)) host.refill();

    for (const cutter of this.cutters) {
      const t = (1 - Math.cos((this.clock / cutter.period) * Math.PI * 2)) / 2;
      cutter.view.setPosition(cutter.x, cutter.from + (cutter.to - cutter.from) * t).setAngle(this.clock * 220);
    }

    for (const plate of this.plates) {
      const body = ghost ?? (player.onGround ? { x: player.x, y: player.y } : null);
      const down = body !== null && Math.abs(body.x - plate.at.x) < 26 && Math.abs(body.y - plate.at.y) < 8;
      plate.view.setScale(1, down ? 0.4 : 1);
      const gate = this.gates.get(plate.gate);
      if (!gate) continue;
      gate.setAlpha(down ? 0.15 : 1);
      (gate.body as Phaser.Physics.Arcade.StaticBody).enable = !down;
    }

    LAB.signs.forEach((sign, index) => {
      if (this.told.has(index) || player.x < sign.tx * TILE) return;
      this.told.add(index);
      host.say(sign[host.lang === 'ko' ? 'en' : host.lang]);
    });

    this.ring.setVisible(ghost !== null);
    for (const anchor of this.anchors) anchor.glow.setScale(1).setAlpha(0.35);
    if (this.stepHunters(dt, ghost) || this.stepEcho(ghost) || !ghost) return;

    this.ring.setPosition(ghost.x, ghost.y - 22);
    const held = leash(ghost, player, LAB_THREAD * TILE);
    if (held.taut) {
      const body = player.body;
      body.position.x += held.x - player.x;
      body.position.y += held.y - player.y;
      player.setPosition(held.x, held.y);
      const out = Math.sign(held.x - ghost.x);
      if (body.velocity.x * out > 0) body.velocity.x = 0;
    }
    this.ring.setStrokeStyle(held.taut ? 2 : 1, 0xf2c46b, held.taut ? 0.9 : 0.35);
    nearestAnchor(this.anchors, player, 44)?.glow.setScale(1.7).setAlpha(0.9);

    const heart = { x: ghost.x, y: ghost.y - 26 };
    const astral = { x: player.x, y: player.y - 24 };
    for (const cutter of this.cutters) {
      if (cutsThread(heart, astral, cutter.view, 14)) {
        host.hurt(cutter.x);
        return;
      }
    }
  }

  /** Where the body ends when the projection does: a lantern, or where it was. */
  comeBack(ghost: Point, willing: boolean): Point {
    const anchor = willing ? nearestAnchor(this.anchors, this.host.player, 44) : null;
    if (!anchor) return ghost;
    this.host.refill();
    this.host.arrived(anchor);
    return anchor;
  }
}
