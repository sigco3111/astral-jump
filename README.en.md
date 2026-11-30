# Astral Jump

A pixel-art platformer about **astral projection**, made for
[Game Off 2026](https://itch.io/jam/game-off-2026) (theme **SHIFT**).

You are an oneironaut climbing a tower that stopped at midnight. Your body cannot
cross its walls; your astral self can. Hold **Shift** to leave the body: the world
slows to a crawl, the walls stop being walls, and a bar pays for every second.

[Download the latest build](https://github.com/David7ce/astral-jump/releases/latest).

## Play

- `←` `→` or `A` `D` — walk · `Space`, `↑` or `W` — jump (hold for height, tap for a short hop)
- `Shift` — astral projection, **held** while you want it; in the astral, **hold jump to fly, tap it twice for an astral jump**
- Scroll through each room to its door: every room, passage included, ends at a door.
- `Esc` — pause and settings (language, mute, restart, title) · `R` — restart the room · `M` — mute
- Title menu: `↑` `↓` choose, `←` `→` body, `Enter` activate. Shortcuts: `C` continue, `L` language (the game opens in English), `V` world map, `B` times, `T` the attic once unlocked, `P` players
- **Players.** The first time you open the game it asks for a name; that name keeps
  its own run, its own record and its own attic in this browser. `P` on the title
  switches player or adds another one, without touching the others.
- The world map groups rooms by chapter. Select an unlocked room with arrows and
  Enter, a controller, or a click. Completing a room unlocks the next one.
  Map replays return to the map and do not overwrite the active saved run.
- **Gamepad**: left stick or D-pad to move, A/✕ jump, B/○ or a trigger to project, Start to pause; the same buttons move through the menus.
- On a phone the on-screen pad appears: left, right, jump, astral.

## The two worlds

| | Material | Astral |
| --- | --- | --- |
| Ground, ledges (`#`, `=`) | solid | solid |
| Walls (`W`) | solid | **pass through** |
| Astral slabs (`~`) | you see a faint outline | solid, walk on them, drawn over the body |
| Veils (`V`) | **walk through** | solid, floor to ceiling |
| Spikes (`^`) | hurt | hurt |
| Shades (`e`) | hurt on touch | float past them, harmless |
| Wisps (`w`) | harmless | **hurt on touch** |
| Movement | walk and jump | **fly**: hold jump to rise, soft gravity when you let go |
| Time | normal | ×2.5 slower, the avatar keeps 1.2× speed |

There are three hearts, for everyone. The astral bar drains while projected (16/s,
characters vary, about seven seconds with Iris) and waiting gives back only a quarter of it (3.5/s for Iris, after a two-second delay); every room starts with a full bar. Empty it and projection locks for
a moment. Potions refill it; health potions restore a heart; shards are memory
fragments that also give a little energy.

You cannot come back to the body inside a wall, in mid-air, or standing on an
astral slab: the projection holds until your feet are on something that exists in
both worlds. If the bar runs out while you are somewhere impossible, the game
nudges you to the nearest free tile.

## Chapters

1. **El umbral** — the wall, the first astral slab, and the broken gallery: walls in a row, a slab bridge and a ledge over spikes. *(1-1–1-4)*
2. **Las ruedas** — spinning wheels, shades, and the corridor of hours: a mover and a wheel over pits, then a slab under a wisp. *(2-1–2-4)*
3. **La torre astral** — vertical climbs, wisps, the allies who kept a lamp on,
   and the final passage: a wall to the sky, a stair over spikes, Lumen's
   farewell and the astral door. *(3-1–3-4)*
4. **El ático** *(hidden)* — opens from the title after a run ends with all nine
   shards: one room, two voices, and what the tower kept upstairs. *(4-1)*

Each chapter opens with a story card and closes with one; the flow between levels
is continuous (you walk through the door). Altars are save points: they write the
run to `localStorage`, and that is where you come back after dying.

Players are local: a name, a save, a record and an attic, one set per player, all
in the browser. There is no account and no server, so the itch build and the
single-file build behave exactly the same. The first launch after this existed
recovers the old single save as the first player (named `Jugador 1`; `F2` on the
player card renames it).

The title also has a local board of times: the best run of each player with each
body, in this browser. Attic runs and map replays never enter it.

Every run is on a clock. The HUD counts the time you actually play (the pause menu
does not), the credits compare it with your best, and the title keeps the record.

Finish a run with **all nine shards** and the title opens **El ático** (*the attic*):
a hidden fourth chapter with one room, two new voices and the part of the story the
tower kept upstairs. It is not part of the main run and never competes for the record.

Three bodies, one story: **Iris** (balanced), **Nao** (fast and light, the bar
drains faster) and **Vero** (slow and sturdy, cheaper projection). All of them have
three hearts; their stats are multipliers in
[`src/content/characters.ts`](src/content/characters.ts).

## Run it

```sh
npm ci
npm run dev      # http://localhost:5173
npm test         # level shape, allies, shard count
npm run build    # tsc --noEmit && vite build -> dist/
npm run zip      # astral-jump-<version>.zip, index.html at the root, for itch.io
npm run single   # astral-jump-<version>.html: the whole game in one file
npm run release  # both, plus the checks (relative paths, forward-slash zip entries)
```

In development, `?room=2-4&pill=1` (or `__jump('2-4', 1)` in the console) starts straight
in a room, on one of its pills. It is stripped from the published build.

`npm run lab` builds the thread prototype, one room on its own, as
`astral-jump-lab-thread.html`. The game build does not contain it.

## Structure

```
src/
  config.ts              tuning in one place (physics, astral, player)
  types.ts               the data model: chapters, levels, characters, save
  content/
    chapters.ts          the game as data: 3 chapters, 9 ASCII levels, allies, story
    level.ts             ASCII parser + which tiles are solid in each world
    characters.ts        the three bodies (palette + stat multipliers)
    strings.ts           every UI string, ES and EN, side by side
  core/
    art.ts               every visible pixel, generated at boot
    backdrop.ts          parallax sky and the astral sky that fades in
    events.ts            typed emitter: systems talk without knowing each other
    gamepad.ts           one poller for every pad, edges included
    input.ts             keyboard + pad + gamepad, edges vs held
    profiles.ts          local players: the book of names and which one is active
    save.ts              save and settings, keyed by the active player
    run.ts               progress: chapter, level, shards, checkpoint, clock
    time.ts              m:ss formatting for the HUD, the credits and the title
  systems/
    vitals.ts            hp + astral energy, no Phaser
    astral.ts            the projection state machine and its budget
  entities/
    Player.ts            movement, coyote time, jump buffer, poses
    Enemy.ts             Walker (patrols) and Wisp (astral-only threat)
    Platforms.ts         moving platforms and spinner wheels, with carry
  audio/
    engine.ts            Web Audio graph: compressor, generated reverb, SFX
    music.ts             a 16th-note sequencer, one theme per chapter
  scenes/
    BootScene.ts         builds the textures and opens the right first card
    ProfileScene.ts      "who plays?": a card per player; create, rename or delete
    TitleScene.ts        character select, language, continue
    StoryScene.ts        chapter cards and the ending
    CreditsScene.ts      the roll of names, the run summary and the record
    GameScene.ts         the level: tiles, spawns, HUD, astral, doors
  ui/
    hud.ts               chapter, level, energy, life, shards, clock, toasts
    dialogue.ts          typewriter box used by the allies
    touch.ts             DOM pad -> the same input as the keyboard
tests/
  levels.test.ts         guards the maps and the chapter shape
  time.test.ts           guards the clock format and the saved time
```

## Extending it

- **A chapter**: add an object to `CHAPTERS` in `src/content/chapters.ts` with
  `story`, `outro`, `theme` and `levels`. Nothing in the scenes changes; the
  story card, save point and music follow.
- **A level**: one more entry with an ASCII `map` and `objects`. Tiles are
  documented at the top of the file; `npm test` checks the spawn and the door
  have floor under them, and that every ally marked `n` has an ally object.
- **A tile or a pickup**: add the character to the parser in `level.ts`, draw it
  in `art.ts` (or reuse one), and handle it in `buildSpawns`.
- **A mechanic**: listen to the bus in `GameScene.wireEvents` and put the state
  machine in `src/systems/`. The astral bar is the reference: `Vitals` holds the
  numbers, `AstralSystem` the rules, the scene only reacts.
- **A character**: one entry in `characters.ts`; the sprite, the card and the
  stats all come from it.
- **A music theme**: one entry in `THEMES` in `music.ts` (bpm, four chords, a bell
  line).

## Audio

No files: the music is a step sequencer over chord progressions (pads, bass,
arpeggio, bell, brush) — one theme for the menu and a different one for each
chapter — and every sound is an oscillator or a noise buffer. A generated plate
reverb and a low-pass filter sit on the music bus; the filter closes while
projected, so the shift is audible. Browsers demand a gesture, so nothing plays
until the first click or key. `M` mutes, and the pause menu toggles it.

## Assets and licences

There is nothing to license: no images, fonts or audio files. Phaser is MIT. The
margin comments in `src/core/art.ts` are the art direction; the palettes are the
style guide. Code, procedural art and synthesised audio were built with OpenCode
and Claude Code, using DeepSeek V4.1 Flash 1017, gpt-6-luna, claude-sonnet-5.5 and
claude-opus-5.5.

## Status

Playable prototype, end to end: title → character → twelve rooms → three story
cards → ending → credits. The mechanics were checked in a browser (movement, jump,
flight, wall phasing, the bar burning out, death and respawn, shards, the mover
carry, the wheels, dialogue, doors, pause and settings, the clock and the record,
the ending, the unlock and the attic chapter) and the maps were redesigned for
this pass — **the level difficulty is the owner's to playtest**, not something the
code can prove. What comes next: tune the rooms with real runs, more enemy types,
and a proper sound pass by ear.
