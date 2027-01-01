# Dust Range

A CS2-flavoured, single-player 5v5 bomb-defusal game that runs entirely in the
browser. It is a self-contained insert for the Ichinose Miku site, mounted at
#/range and linked from the Games page.

## Play

Open **Games / Dust Range** (or go directly to #/range), then press
**DEPLOY** and choose a side, or pick **SPECTATOR** to watch:

- **COUNTER-TERRORISTS** — you join four CT robots at CT spawn. Hold A and B,
  rotate on the plant and defuse the C4.
- **TERRORISTS** — you join four T robots at T spawn and carry the C4. Hold
  **E** on a bombsite to plant; your robot squad covers the site.
- **SPECTATOR** — five CT robots against five T robots, with no player body.
  Fly a free camera through Dust 2, enter any robot's first-person view, and
  keep moving after one side is wiped.

**PRACTICE RANGE** still opens the free target range directly. Every normal match is
the full Dust 2 lineup of five against five; the player fills one slot on the
chosen side. A spectator match is five robots against five robots.

| Input | Action |
| --- | --- |
| W A S D | Move |
| Mouse | Aim |
| Left mouse | Fire |
| Right mouse | Scope (AWP / SSG 08 / SCAR-20 / G3SG1 / SG 553 / AUG / FAMAS) |
| Left mouse (dead) | Switch to the next living robot (first-person spectate) |
| W A S D / Space / Ctrl | Spectator: free-fly forward-left-back-right / rise / descend |
| Shift | Spectator: boost the free-fly camera (walk in a match) |
| E (spectator) | Enter the robot under the crosshair, or leave its view |
| Left mouse (spectator) | Select a robot; while watching one, cycle to the next |
| F (spectator) | Leave a robot's view for the free camera |
| R | Reload |
| 1 2 3 | Pistol / primary / knife |
| 4 | Cycle grenades (HE / flash / smoke / incendiary / decoy) |
| 5 | Zeus x27 (single-use) |
| G | Quick-throw the selected grenade |
| Shift | Walk (steadier aim, quieter) |
| Ctrl | Crouch |
| Space | Jump |
| B | Buy menu during buy time (free in Practice Range) |
| E | Pick up a dropped weapon; as CT hold to defuse; as T hold on a site to plant |
| Tab (hold) | Scoreboard |
| M | Mute |
| H | Controls / operator manual |
| Esc | Pause and release the mouse |

## Match rules

- **5 v 5, bomb defusal.** The player joins one side with four robot
  teammates; the other side fields five robots. First to **13 rounds** wins
  (MR12-length match).
- **Spectator mode.** Choosing Spectator starts a full five-CT-versus-five-T
  match with no player slot. The camera starts as a free-fly observer, **E** or
  a click enters the aimed robot's first-person view (the robot model is hidden
  while you watch), **LMB** cycles living robots, **F** returns to free flight,
  and **WASD / Space / Ctrl** fly. The observer keeps free movement throughout
  the round, including after one side is eliminated and during the round
  banner; the next round starts automatically.
- **Round win conditions** follow CS2. The CTs win by eliminating every
  terrorist before the bomb is planted, by defusing the C4, or by running the
  clock out without a plant. The Ts win by eliminating every CT, or by letting
  the C4 detonate (40 s fuse).
- **C4 objective.** When you pick T, the C4 is assigned randomly each round
  to you or one of the four T robots (one carrier per round). Hold **E** on a
  site for 3.2 s to plant; moving or releasing E cancels the attempt and the
  progress drains. A dropped C4 can be recovered by any surviving T. As CT the
  player can hold **E** at a planted C4 for 10 s, or 5 s with a defuse kit.
  Robot terrorists plant when they reach a site with the bomb; CT robots
  rotate, cover the defuser and race the fuse.
- **Economy.** Start with $800. Kill rewards now follow the weapon used
  ($300 for rifles, $600 for SMGs, $900 for shotguns, $100 for the AWP, $1,500
  for the knife), plus $100 for a headshot. A round win pays $3,250, a defuse
  win $3,500, and losses pay the CS loss bonus ($1,400 + $500 per consecutive
  loss, capped at $3,400). Survive and you keep your gun, armour and defuse
  kit; die and the loadout is gone. The armory is side-specific and now covers
  the full CS2 catalogue: ten pistols, seven SMGs, seven rifles, four snipers,
  four shotguns, two machine guns, the Zeus x27, five grenades, armour and the
  CT defuse kit. Dropped weapons can always be picked up, and robots use the
  same swap rules.
- **Buy clock.** Opening the armory no longer freezes the clock. Buy time keeps
  draining while the menu is open and the armory closes itself when the round
  goes live (or when the player closes it).
- **Death and spectating.** Dying does not end the round while a teammate is
  still alive. After the brief death view the camera goes **first-person**
  inside a living teammate's head; the robot model is hidden and the HUD shows
  that robot's live HP and current magazine. **Left mouse** cycles through the
  surviving robots. There is no defeat page and no round-result modal: the next
  round starts automatically after a short banner.
- **Round banner.** A round ends with a wide banner showing the winning side,
  the reason, the updated score and the player's reward. It clears itself and
  the next round begins after roughly three seconds (Space advances early in a
  normal match; Enter advances in spectator mode, where Space flies up).

## The CS2 Dust 2 map (`map-dust2.js`)

The Dust 2 layout lives in its own dedicated module (`views/cs-range/map-dust2.js`,
exposing `window.CSRangeMapDust2`) and faithfully reconstructs CS2's **de_dust2**
as an **88 × 88 m** multi-level arena with real vertical elevation, sloped ramps,
stairs, jumpable ledges, wallbangable doors and a complete 3D navigation + tactical
metadata graph:

- **Real multi-level elevation (`getFloorY(x, z, currentY)`)**:
  - **Pit** sinks to `-1.0 m` with a sloped ramp and head-glitch sidewalk (`+1.6 m`).
  - **CT Spawn / CT Mid / Mid Doors** sit at `0.0 m`, with **CT Spawn** passing
    directly under the **Short Overpass** (`+3.0 m`, `2.65 m` headroom,
    disambiguated by `getFloorY(x, z, refY)` and `getSurfacesAt(x, z)`).
  - **Lower Tunnels** (`+0.2 m`) and **Mid / Xbox base** (`+0.4 m`) climb
    toward **Upper Tunnels** (`+1.2 m`) and **Top Mid** (`+1.6 m`).
  - **B Site** (`+1.0 m`) features raised **B Plat / Back Plat** (`+1.9 m`),
    arched **B Window** with a jump-box, and wallbangable **B Doors**.
  - **Catwalk** (`+2.0 m`) is directly reachable via CS2 self-boostable **Xbox**
    (`+0.4 m → +1.55 m → +2.0 m`) and ascends **Short Stairs** to **A Site**.
  - **A Site & Goose** sit at `+3.0 m`, accessed via **A Ramp**
    (`+2.0 m → +3.0 m`) from **A Cross / A Car** (`+2.0 m`), **Short**, or
    **Elevator** boost from CT Spawn.
  - **T Spawn** sits on the elevated southern terrace (`+3.4 m`) with the iconic
    CS2 Mid-blocking wall, drop ledge into **Suicide** (`+1.6 m`), west path to
    **Outside Tunnels**, and east path to **Outside Long**.
- **Authentic CS2 areas & 41 canonical callouts**: T Spawn, T Ramp, Suicide,
  Outside Long, Long Doors, Blue, Long Corner, Pit, Long A, A Car, A Cross,
  A Ramp, A Site, Goose, Barrels, Ninja, Elevator, CT Spawn, CT Mid, Top Mid,
  Palm, Mid, Xbox, Mid Doors (wallbangable double wooden doors with the classic
  mid crack), Catwalk, Short, Short Stairs, Outside Tunnels, Upper Tunnels,
  Tunnel Stairs, Lower Tunnels, B Tunnels, B Site, B Plat, Back Plat, B Car,
  B Closet, B Fence, B Doors, B Window and B Default.
- **Tactical map intelligence**: `map-dust2.js` exports connected 3D nav nodes and
  edges (`walk`, `ramp`, `stair`, `jump`, `drop`, `door`), head-height pre-aim
  threat angles per junction, CT anchor/off-angle/crossfire holds, T post-plant
  spots, CT retake staging points, CS2 Dust 2 utility lineup targets (Xbox smoke,
  CT cross smoke, Long corner flash, B tunnel smoke/molotov, retake flashes), and
  2D radar floor/elevation metadata so the minimap matches the 3D geometry 1:1.

Perimeter walls carry pilasters, Moroccan sandstone trim courses, shuttered wall
niches, arches and wooden double doors, surrounded by a North African skyline of
low-rise buildings, domes and rooftop units. Static geometry is merged per
material at load time to keep draw calls low.

## Teams and AI

- **Your side.** The player joins CT or T with four robot teammates. The
  HUD, radar colours, scoreboard, buy menu, contact alerts and round banner
  all follow the chosen side.
- **Terrorists** get a per-round plan: one site and a main/flank route split
  (long + short for A; tunnels + lower mid for B). Each bot has a role —
  carrier, entry, support or lurk — and carries a team-appropriate loadout.
  The carrier advances, plants, and becomes a post-plant guard; the rest cover
  the plant and hold the retake angles. A dropped C4 is recovered by the
  nearest survivors. When the player is on T, the C4 is randomly given to the
  player or one of the four robots each round; everyone else takes an
  entry/support/lurk role.
- **Counter-terrorists** are split between A and B. They walk to real anchor
  spots, hold the entrances, fight with cover, rotate on a plant, and one bot
  takes the defuse while the others cover it. A defuser will stick the defuse
  once the fuse is low even under fire.
- **No friendly fire.** Player bullets stop on a teammate with a blue impact
  spark and never damage them; bot-vs-bot damage is also team-checked. HE
  blasts and fire pools only damage the opposing side.
- **Robot economy.** Every robot owns a wallet and a saved loadout. Round
  wins/losses and kills pay into that wallet; robots buy rifles, SMGs,
  shotguns, armour, grenades and the occasional AWP before walking out of
  spawn. A robot that survives keeps its gun and armour; a robot that dies
  loses the loadout and the wallet survives. Robots consume magazines, reload
  from a real reserve, switch to a loaded secondary or knife when dry, and
  walk to dropped weapons, swap them in and use them.
- **Idle relocation.** A bot holding an angle that has not seen an enemy for
  roughly 8-14 seconds leaves the spot, drifts between nearby holds or random
  nearby positions, then settles again. The cycle repeats until contact.
- **Contact warnings and support.** Any player or robot that spots an enemy
  raises a team alert with a callout (A Site, Mid, Long, B Tunnels...). The
  player's team gets the CONTACT panel and a callout; one or two allies break
  off to support the contact, then return to their anchor. The minimap never
  shows enemy positions, spotted or otherwise.
- All bots use A* navigation, line-of-sight checks, reaction times, strafing,
  range-aware weapon selection and cover during reloads. Bot kill feed and a
  five-vs-five scoreboard are live; bots drop their weapons when killed.
- **Rounded collision and corner sliding.** The player and every robot use a
  circular body against the box colliders, so a body cannot wedge on a right
  angle the way a square AABB does. Route and hold points are snapped to the
  nearest free spot at round start, and a blocked robot tries a short
  tangential slide and skips an unreachable waypoint instead of pushing into
  the wall.
- **Overhead health bars.** In a normal match only the player's own side gets
  bars, in blue; enemy HP and names are never drawn. In spectator mode both
  squads get bars (CT blue, T red) so the observer can read both sides; the
  followed robot's HP also appears in the spectator card.
- **Shared-kill prompt.** When an enemy is brought down by two or more distinct
  attackers (the player and/or robots), a SHARED KILL card appears under the
  radar at top-left, showing every attacker, the final killer first, the
  weapon/headshot and the attacker count. Names use the request's team colours:
  friendly sides are blue and enemy sides are red. The normal kill feed in the
  top-right uses the same colours; headshot and weapon tags keep their gold
  accents.
- **C4 recovery.** When a C4 carrier dies, the two or three closest
  terrorists converge on the dropped bomb; one picks it up, the rest regroup
  on the nearest site and cover the plant. The new carrier takes a direct
  route to that site.
- **Advantage hunt.** When the team has a clear numerical advantage (two or more
  extra allies alive, or at most two enemies left), and an enemy has been seen or
  called out, robots push the last known contact until the enemy squad is
  eliminated. They do not abandon an active plant, a defuse, or an in-progress
  C4 recovery.
- **Defuse kit.** A new $400 CT buy item halves the player's defuse time. CT
  robots mostly take the ten-second defuse; if a robot bought a kit it gets the
  five-second defuse, so the player still usually wins the race to the bomb.
- **Early-death revenge.** A robot cut down in the opening seconds of a round
  records the killer's last position and site. In the next round it may take
  that run back, but only once its own side has a real numerical advantage
  (two extra allies alive, or at most two enemies left). Revenge never
  abandons a plant, a defuse or C4 recovery, and it is suppressed when team
  fear is very high.

## Human-like 6-tier Bot AI (`bot-ai.js`)

The bot AI is implemented as a dedicated modular brain (`views/cs-range/bot-ai.js`,
exposing `window.CSRangeBotAI`) built around fair CS2 gunplay physics — bots use
the **exact same weapon damage, recoil, movement inaccuracy, smoke occlusion and
directional flash blindness** as the human player, with zero aimbot snapping or
damage hacks. Higher tiers win through human CS2 skill.

- **Independent 6-tier rank selectors.** The setup panel lets you choose **ALLY
  ROBOT SKILL** and **ENEMY ROBOT SKILL** independently across six CS2 ranks
  (stored in localStorage, with automatic migration from legacy Recruit–Ace keys):

| Tier | Rank | Human-like behaviour profile |
| --- | --- | --- |
| I | **Silver** | Slow reactions (~480–650 ms), low crosshair placement, shoots while moving, uncompensated sprays, minimal utility/economy sense. |
| II | **Gold Nova** | Basic angle holding, occasional short bursts and crouching, simple buys, reacts to obvious footsteps and throws basic flashes/HE. |
| III | **Master Guardian** *(default)* | Head-level pre-aim on main lanes, intermittent counter-strafing, standard Dust 2 defaults, sensible rifle+armour+utility buys and trade attempts. |
| IV | **Legendary Eagle** | Disciplined counter-strafing before firing, consistent head-height crosshair placement, jiggle/shoulder peeks for info, purposeful smokes/flashes/mollies, shift-walk flanks and eco discipline. |
| V | **Global Elite** | Crisp human reactions (~175–230 ms), tight angle clearing ("slicing the pie"), strong recoil compensation, anti-flash turning, fast crossfires and fake-defuse mind games. |
| VI | **Pro** | Realistic top-human reactions (~135–180 ms), surgical head-height pre-aim, near-perfect counter-strafing and peek timing, AWP quick-peek discipline, full Dust 2 stratbook, synchronized pop-flashes/smokes, instant refragging, trigger discipline and 1vX clutch IQ. |

- **Human perception & audio.** Bots perceive enemies through a foveal/peripheral
  FOV cone with log-normal human reaction jitter and surprise penalties when caught
  off-angle. Smokes block bot vision; flashbangs apply directional blindness so
  high-tier bots that turn away from an incoming flash minimize blind time. Bots
  hear footsteps, shots, reloads, scope clicks, grenade bounces and plant/defuse
  beeps, sharing callouts with realistic tier-scaled comms latency.
- **Human movement & gunplay.** Bots actively pre-aim head height along Dust 2's
  threat vectors while moving, decelerate (counter-strafe) before accurate rifle
  shots, jiggle-peek or wide-swing by range, shift-walk while lurking or clutching,
  and compensate recoil over bursts and sprays according to their skill tier.
- **IGL stratbook, team economy & utility.** Each round an in-game leader chooses
  authentic Dust 2 T strats (`DEFAULT MID`, `A LONG EXEC`, `A SPLIT`, `B SPLIT`,
  `FAST B RUSH`, `FAKE A -> B`) or CT setups (`2-1-2 STANDARD`, `3A LONG CONTROL`,
  `MID AGGRO`, `B HEAVY`), coordinates team `PISTOL` / `ECO` / `HALF BUY` /
  `FORCE BUY` / `FULL BUY` decisions and freeze-time weapon drops, throws 16
  map-defined utility lineups (Xbox smoke, CT cross smoke, Long pop-flash, B
  tunnel smoke/molotov, post-plant molly, retake flash), and executes
  coordinated trade-fragging, post-plant crossfires, multi-man retakes and
  fake-defuse/stick-defuse decisions.
- **Live HUD & spectator telemetry.** The HUD shows your current Dust 2 callout
  under the radar (`data-csr-callout`). In Spectator Mode and dead-teammate
  first-person spectating, the overlay displays the followed bot's rank tier
  badge, tactical role (Entry, AWPer, Lurker, Anchor, Support, Carrier, IGL),
  active team strat, real-time human-like action (e.g. counter-strafing, slicing
  an angle, throwing smoke, fake defusing), utility inventory and economy; the
  scoreboard also displays rank badges, roles and money.

## Weapon feel and feedback

- **Human-like shooting.** Robot aim is no longer a perfect turret. Every new
  target starts a skill-scaled reaction delay (roughly 80–800 ms, longer for
  distant, moving or partially hidden targets), followed by a flick that can
  overshoot by 1.8–7° and settle back. Aim then carries a low-frequency sway
  (about 0.35–1.4°, growing while aiming and under pressure) so the reticle
  drifts instead of locking. The first rounds of a burst are the most honest;
  sustained spray drifts unless spray control is high.
- **Fire modes with inertia.** Robots choose between single taps, short bursts
  and sprays by range, weapon, target speed and panic, and keep that mode for
  roughly a second instead of changing every frame. A long spray is forcibly
  reset after 6–16 rounds; each burst ends with an observation pause, and a
  kill is followed by a 180–380 ms confirmation beat before snapping to the
  next target. Low health or high team fear shortens reaction, widens aim and
  pushes robots toward sprays.
- **Reload discipline.** Each robot has a genome reload threshold and a real
  reserve. When the magazine falls below the threshold and no target is
  visible, it moves toward cover and reloads before the dry click. In a fight
  it can also take a probabilistic tactical reload at range, and when both
  magazine and reserve are empty it switches to a loaded secondary or the
  knife — and goes looking for a dropped gun — instead of standing still.
- **Behavior genome.** Each robot receives a genome (burst length, burst pause,
  aggression, spray control, reload threshold, cover weight, peek rhythm,
  reaction delay). The team genome is kept in local AI memory and lightly tuned
  after each round based on the result, so firing rhythm and aggression adapt
  over a match without a neural network.
- **Sniper scope cycle.** Firing a scoped sniper immediately drops the scope for
  the bolt/rechamber interval, then automatically scopes back in. If the shot
  empties the magazine, the scope stays down through the reload and reopens as
  soon as the new magazine is seated. Manually spamming the scope during the
  bolt cycle is blocked.
- **Reload animation.** The view-model dips and rolls further during a reload,
  the magazine visibly drops out, and a physical magazine prop is thrown
  forward from the camera. It falls to the ground, bounces, and disappears
  after a few seconds.
- **Thrown utility.** Five CS2 grenades can be bought, carried (four slots,
  flashbang capped at two) and thrown with **4** to cycle and LMB / **G** to
  throw. HE deals distance-falloff blast damage; a flashbang creates a real
  white screen blind for up to **3 s** when the explosion is in view (robots
  lose sight for the same **3 s**); smoke lasts 18 s, is dense/opaque, and
  blocks robot line of sight (not just the player's view); incendiary/molotov
  leaves a seven-second fire pool that ticks damage and is extinguished by
  smoke; decoys rattle off fake shots before a small pop. Projectiles bounce
  off walls, fuse on a timer, and molotovs break on impact. Robots also buy
  and throw HE/flashbangs when they lose sight of an enemy behind cover.
- **Minimap.** Only teammates and the C4 objective are drawn on the radar.
  Enemies are never shown, even if a teammate has spotted them.

## What else is in the range

- The full 34-firearm CS2 catalogue plus the Zeus x27 and a knife: ten
  pistols, seven SMGs, seven rifles, four sniper rifles, four shotguns and two
  machine guns, each with its own recoil, spread, magazine, reserve, reload,
  armour penetration, kill reward and audio. Scoped weapons cover AWP, SSG 08,
  SCAR-20, G3SG1, SG 553, AUG and FAMAS; each shotgun fires eight pellets.
- **Rebuilt weapon models.** The first-person armoury was replaced with a
  procedural gun foundry: layered receivers, rails with teeth, iron sights,
  trigger guards, charging handles, ejection ports, curved magazines, scope
  rings/turrets/lenses, heat shields, bipods, stock combs, shell carriers and
  gloved support hands. Robot-held guns now follow the weapon category the
  robot actually bought (pistol, SMG, rifle, sniper, shotgun or MG), and the
  buy menu is grouped into RIFLES / SNIPERS / SMGS / SHOTGUNS / MACHINE GUNS /
  PISTOLS / UTILITY / EQUIPMENT sections.
- Hitscan weapons whose rays leave the exact crosshair centre, not the gun
  muzzle; first-person tracers, muzzle flashes, shell casings, bullet decals and
  sparks are visual only. Shots go where the crosshair points.
- Weapon pickup swaps: if you already have a gun in that slot, the new drop is equipped and the old gun is thrown onto the floor as a real pickup with its current magazine and reserve ammo, not deleted. Picking up the same weapon merges its ammo instead.
- **One-wall penetration.** The game measures the solid distance along each
  hit ray from the map colliders; walls up to **0.5 m** thick pass, but only
  **one layer**. The first wall cuts damage to **68%** and the tracer continues;
  a second wall, crate or container always stops the round. This removes the
  old spawn-to-spawn wallbang lane through stacked thin geometry.
- Headshot feedback: gold crosshair hitmarker, a skull/HEADSHOT banner with the
  damage multiplier or kill bonus, a gold screen flash and a heavier headshot
  impact tone.
- A third-person death camera followed by first-person teammate spectating
  with **LMB cycling**; the killer's name, weapon and headshot callout are in
  the kill feed. Round results are shown as a banner, not a page.
- **Spectator mode** with a free-fly camera (WASD, Space/Ctrl, Shift boost),
  E/click robot views, LMB cycling, a gold radar ring for the followed robot,
  and uninterrupted free movement after a side wipe and through the round
  banner.
- A practical round economy, a grouped side-specific buy menu with the full
  arsenal, five grenades, the CT defuse kit and the Zeus x27 (the practice
  armory unlocks everything), a large 252 px radar with teammate and C4
  markers in normal play (never enemy positions; spectator mode shows both
  squads), a team-coloured kill feed, shared-kill assists, scoreboard, freeze
  time and a first-to-thirteen match.
- Wandering chickens with physical footprints and bullet hitboxes that never
  affect the round result.
- Practice Range: no robots, twelve target boards across A site, infinite
  reserve, a free armory and score/hits/accuracy/target readouts.
- Five game locales: English, Simplified Chinese, Traditional Chinese, Japanese
  and Korean. Weapon names, bot names and the DUST RANGE wordmark stay in
  English.
- Procedural textures, models and Web Audio synthesis — no external asset
  requests and no CDN dependency.

## Files

| File | Purpose |
| --- | --- |
| index.html | The route partial (menu with 6-tier rank selectors, HUD with live callout, spectator telemetry cards, scoreboard, overlays, touch controls). |
| game.css | All game styling, scoped under `.csr` (including 6-tier rank colors/badges, spectator telemetry HUD, radar callout bar and Games-page card skin). |
| bootstrap.js | Tiny lazy loader loaded by the root page. Fetches the heavy assets only when `#/range` opens. |
| map-dust2.js | Dedicated CS2 `de_dust2` module (`window.CSRangeMapDust2`): multi-level 3D geometry, `getFloorY` ramps/stairs/underpass, wallbangable doors/crates, 41 canonical callouts, 3D nav graph, tactical metadata (pre-aim angles, holds, crossfires, utility lineups) and 2D radar layout. |
| content.js | Full CS2 weapon & utility catalogue, bot catalogue, procedural textures, procedural gun foundry, robot models with category-specific guns, grenade & C4 models, Practice Range assets and Web Audio synthesiser; delegates Dust 2 world creation to `CSRangeMapDust2`. |
| i18n.js | Five-locale (`en`, `zh-CN`, `zh-TW`, `ja`, `ko`) translation dictionaries and helper covering all 41 Dust 2 callouts, 6 AI skill tiers, roles, strats and spectator telemetry. |
| bot-ai.js | Dedicated 6-tier human-like CS2 Bot AI (`window.CSRangeBotAI`): Silver→Pro skill profiles, human perception/reaction/anti-flash, counter-strafing, head-height pre-aim & recoil control, IGL Dust 2 stratbook, team economy, utility lineups, trade-fragging, retakes, fake-defusing and live spectator telemetry. |
| game.js | Match state machine, multi-level player & bot physics, fair weapon gunplay & recoil/spread, audio event bus, free-fly/FP spectator camera, thrown-utility simulation, C4/defuse logic, grouped buy menu, HUD, 2D radar and Three.js render loop. |
| vendor/three.min.js | Vendored Three.js r158 (MIT, license header preserved). |

The loader order is `three.min.js` → `map-dust2.js` → `content.js` → `i18n.js` → `bot-ai.js` → `game.js`; the route is
registered in `scripts/router.js` and the entry card in `views/games.html`.

## Notes

- Rendering falls back to a free-look mode if the browser refuses pointer lock
  (headless browsers and some embedded views do); real desktop browsers use
  pointer lock normally.
- Touch devices get an on-screen stick, look-drag, fire, reload, jump, crouch,
  scope, use/defuse and armory controls. In spectator mode the stick and look
  drag fly the camera, the use button toggles a robot view, and the fire button
  selects/cycles robots (up/down flight stays keyboard-only).
- Browser shortcuts are intercepted while #/range is mounted: Ctrl/Cmd+S,
  Ctrl/Cmd+F/P/D/A/R and the common F-key/Alt-Arrow combos no longer open
  save/find/print/bookmark/reload dialogs. Gameplay keys still pass through, so
  holding Ctrl to crouch and pressing S still crouch-walks backward. Ctrl+W and
  other window-level browser shortcuts cannot be reliably blocked by a page.
- The in-game language selector writes through window.i18n, so it also updates
  the rest of the site and persists the choice via the site's localStorage key.
  Missing game keys fall back to English rather than showing a blank label.
- The default quality is Balanced; Low disables shadows, High raises the shadow
  map and device pixel ratio. The menu still exposes both robot-skill
  selectors, sensitivity and volume.
- The two robot-skill selectors change reaction timing, crosshair placement,
  counter-strafing, recoil control, utility usage, audio deduction and team
  tactics independently for your side and the enemy side across six human-like
  CS2 tiers (**Silver** through **Pro**). Legacy Recruit–Ace localStorage keys
  automatically migrate to the new tiers.
- Everything is generated in the browser. Three.js is the only third-party
  dependency; its MIT license is retained in the vendored file.
