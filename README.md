# Fire & Ice

**[Play it in your browser](https://ryan0nymous.github.io/fire-and-ice/)**

An ice-and-fire block puzzle game: put out every flame using nothing but ice. It has original art,
original levels, a level editor and a built-in solver that can play the shortest solution for you.
Keyboard and gamepad both work, and there is nothing to install.

> An unaffiliated puzzle game inspired by a classic NES puzzler. All trademarks belong to their owners.

![A level in progress](screenshots/level.png)

## How to run it

Play the [live version](https://ryan0nymous.github.io/fire-and-ice/), or download this repo and
open `index.html` in any modern browser. It's plain HTML, CSS and JavaScript with no build step and
no dependencies.

## Controls

| Action          | Keyboard                         | Gamepad            |
|-----------------|----------------------------------|--------------------|
| Walk / turn     | ← → (or A / D)                   | D-pad / left stick |
| Ice magic       | Space (or X, K, ↓)               | A or X             |
| Undo            | Z (or Backspace)                 | B                  |
| Restart         | R (you can undo a restart)       | Back / Select      |
| Next level      | Enter                            | Start              |
| Back to levels  | Esc                              |                    |
| Sound on/off    | M                                |                    |

**Show me** plays the shortest solution, found by the built-in solver.

## The rules

- **Goal:** put out every fire.
- **Magic** hits the tile diagonally in front of and below the wizard.
  - On empty space it makes ice. New ice is **bonded** to whatever the wizard is standing on, and to
    the far side if something solid is there.
  - On ice it destroys that block, and its neighbours lose their bond to it.
- **Bonds hold ice up.** A run of bonded ice falls only when it isn't bonded to a wall (or jar, or
  pipe) and *every* block in it has nothing underneath. Floating ice stays put until something next
  to it or under it changes, because gravity reacts to events.
- **Kicking:** walk into ice to kick it, if the tile beyond is empty or fire. It slides until it hits
  something, drops off ledges, and always comes to rest **unbonded**. If it slides into a fire, the
  fire goes out and anything stacked on that fire drops.
- **Stones** are heavy. A kick moves one tile, but stones keep sliding on ice. They put out fires
  without melting and can be part of a bonded run.
- **Jars:** a fire that falls onto a jar lights it. A **burning jar** melts ice that lands on it,
  can't be put out, and is deadly to stand on.
- **The wizard** climbs one-tile steps, can't jump, and falls when unsupported. Falling ice comes to
  rest on his head, and drops when he walks away. Touching fire, or stepping toward a tile with fire
  under it, is fatal (press Z).

## Making levels

![Level select screen](screenshots/menu.png)

Pick **New level** in the *My Levels* section.

| Key | Tool |
|---|---|
| 1 | Wall |
| 2 | Ice (unbonded) |
| 3 | **Bond**: click the left or right half of an ice block to freeze or unfreeze that side |
| 4 | Fire |
| 5 | Stone |
| 6 | Jar |
| 7 | Burning jar |
| 8 | Wizard (click him again to turn him around) |
| 9 | Erase (or right-click) |

**Check solvable** searches every possibility and reports the shortest solution. **Copy level code**
gives text you can paste into the list in `js/levels.js` to make a level permanent.

Map characters: `#` wall, `.` empty, `I` ice, `[` ice bonded right, `]` ice bonded left, `=` ice
bonded both ways, `S` stone, `J` jar, `B` burning jar, `F` fire, `D`/`d` wizard facing right/left.

### Generating hard puzzles (Node.js)

```
node tools/generate.js 600
```

Builds random rooms for 10 minutes, solves each one, and keeps those with long solutions that need
several different techniques. It then strips every piece the solution doesn't need. The best come
first in `tools/generated.json`.

```
node tools/check-levels.js
```

Confirms every built-in level is still solvable.

## Files

- `js/engine.js`: the game rules and the solver, with no graphics
- `js/levels.js`: the built-in levels
- `js/render.js`: all drawing (themes, ice and bonds, flames, stones, jars, the wizard, particles)
- `js/main.js`: menus, input, game loop and editor
- `js/audio.js`: sound effects generated in code
- `tools/`: puzzle generator, curation and level checks

## Licence

© RJ (ryan0nymous). All rights reserved. The code is shared here to read and play; no licence to
reuse it is granted. All art, levels and sounds are original to this project.
