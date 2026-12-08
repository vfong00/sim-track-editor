# Racing Sim — Plan

> A 2D racing simulator that runs races on any track you can draw or generate, with drivers of
> different skill, watchable live like a broadcast and scriptable like a FIFA "custom match."
> Successor to `track_monster.py` (the Colab notebook, removed from the repo 2026-11-29; it is in
> git history), rebuilt from scratch.

## Vision

- **Any track:** generate a random layout, draw one by clicking, or import a PNG.
- **Real racing on it:** cars of different specs, drivers of different skill, and overtakes,
  trains, mistakes and incidents that come out of simple rules rather than scripted events.
- **Watch it live:** real-time 2D view with a timing tower, camera follow, playback speed
  controls, and an event feed ("P3 Ortiz passes Lee into T1").
- **Dream up scenarios:** "10 equal cars, one rookie with a rocket car, rain from lap 5,
  reverse grid." A scenario is a file you can edit, share and rerun with the same seed.
- **Ask "what if" at scale:** run the same scenario 1,000 times headless and get result
  distributions (win %, average overtakes, how processional a layout is).

**Not goals:** real-world accuracy (no F1-specific aerodynamics, power or tire models), 3D or
elevation, multiplayer, or game physics engines. Plausible and fun beats faithful.

## Design rules (lessons from reviewing the notebook)

1. **One physics model.** The planner and the integrator must use the same limits. (The old bug:
   braking planned with drag, simulated without it, so the car braked ~26% too late.)
2. **Closed tracks are closed.** Periodic splines, evenly resampled, no seam.
3. **Deterministic:** same scenario and seed give the same race. All randomness goes through one
   seeded random number generator per race.
4. **The sim never knows about rendering.** The core produces a state log, and viewers read it.
   Headless runs and live view share the same code.
5. **Every cache key covers every input** (track, cars, drivers, physics, seed, code version).
6. **Behavior from rules, not special cases.** Trains, slipstream battles and defending should
   emerge from the lane, gap and grip rules.
7. **Self-testable.** Every phase ends with automated checks an agent can run, not "looks right."
8. **Run the dev server while working; stop it when idle.** Start `npm run dev` (Vite, localhost;
   launch config `racing-sim-dev`) when the work needs the viewer, so progress can be tracked
   visually, and stop it when the work is idle or done rather than leaving it running. Each
   phase must add something visible to the page (track, car, field, event feed). Verify it in
   the browser (screenshot and console check) before calling the phase done.

## Architecture

```
racing-sim/
  src/
    core/        # pure, deterministic, no DOM: math, track, car, driver, race loop
      track/     #   generation, spline, resample, curvature, width, (s,d) frame
      physics/   #   point mass + friction circle, speed-profile solver
      agents/    #   driver controller, overtaking, collisions
      race/      #   race loop, timing, events, state log
      scenario/  #   schema, validation, loading
    view/        # HTML canvas renderer, camera, HUD, timing tower, event feed
    editor/      # track drawing and scenario editing UI
    cli/         # headless runner: run N races, write summary JSON
  tests/
  scenarios/     # example scenario JSON files
```

- **Stack:** TypeScript, Vite, HTML Canvas 2D, and Vitest for tests. The core runs in the browser
  and in Node, so one codebase covers both the live view and batch runs.
- **Coordinates:** each car's position is `(s, d)` (distance along the centerline, sideways
  offset within the track width), converted to `(x, y)` only for drawing.
- **Fixed timestep:** the sim ticks at a fixed `dt` (e.g. 1/60 s). The viewer interpolates between
  ticks and can run at 0.25x–16x or skip ahead.

## Scenario format (draft)

```json
{
  "name": "Rookie with a rocket",
  "seed": 42,
  "track": { "type": "generated", "seed": 7, "width": 14, "complexity": 0.6 },
  "race":  { "laps": 20, "start": "grid", "gridOrder": "reverse-rating" },
  "physics": { "slipstream": 0.08, "dirtyAir": 0.2 },
  "cars": [
    { "id": "rocket", "topSpeed": 95, "accel": 14, "grip": 1.15, "brake": 1.1 },
    { "id": "standard", "topSpeed": 85, "accel": 11, "grip": 1.0, "brake": 1.0 }
  ],
  "drivers": [
    { "name": "Ortiz", "car": "rocket", "pace": 0.94, "consistency": 0.7,
      "aggression": 0.8, "racecraft": 0.4, "bravery": 0.9 },
    { "name": "Lee", "car": "standard", "pace": 0.99, "consistency": 0.95,
      "aggression": 0.5, "racecraft": 0.9, "bravery": 0.5 }
  ],
  "events": [ { "lap": 5, "type": "grip", "value": 0.8, "note": "rain" } ]
}
```

Track `type` can also be `"drawn"` (a list of points) or `"png"` (an image plus a known length for
scale).

## Phases

Phases 0–7 (skeleton, tracks, one car, a field, racing, incidents, scenarios, batch runs) are
done. Their plans and what landed, and the detail of everything marked done below, are in git
history: the docs as they stood at the end of phase E are at c0417b2
(`git show c0417b2:racing-sim/docs/PLAN.md`, and the same for `HANDOFF.md`). Work since then is on the feature
map below, and the current work is the racing sprint. Each phase still ends with checks an
agent can run and something visible in the viewer (design rules 7 and 8).

### Nice to haves (pick and choose)
- Observable tuning: a panel to adjust a driver or car (ratings, grip, power, brakes) and see what
  changes (lap time, speed trace, braking points, where it gains or loses on another car).
- Tyres as management rather than strategy: wear and temperature that cost grip, so pushing hard
  (or sliding, or following in dirty air) has a cost later in the stint. Pit stops not a focus.
  (Built as phase E.)
- Weather: grip changes over the race (drying line, rain from lap N), building on scenario events. (Rain is
  phase G.)
- Dropped from the earlier "FIFA layer": rating cards, generated rosters, seasons and standings,
  broadcast replays and commentary.

## Open questions (answered)

- Car art: still rectangles; open. (Since done: shapes by class and liveries, see Watching.)
- Track width: one per track, or (phase J) a half-width each side per point where a map has the data (Yas, the Epic Hyperway).
- Player input: not now. Pure simming first; team radio and a campaign belong with a later
  "playability" revamp.
- Where it runs: local only. Sharing is not a goal (the share link can go).

## Feature map (after the racing line, presets and roster work)

Size: S = an hour or two, M = a session, L = a phase of its own.

**Done since Phase 6** (viewer, the minimum-curvature line, car presets, the roster, real tracks,
passing, qualifying, race pace, the batch baseline and more): see git history (c0417b2).

**Next: the racing sprint (agreed 2026-11-24)**

These phases build on each other: each one changes what the next one tunes against, so they
run in order. Everything else on this map is standalone and waits for after the sprint. The
racecraft rules the phases are checked against are under "Racecraft rules" in the handoff.

- **A. Land the racecraft fixes, and kerbs.** S–M. **Done 2026-11-24.**
- **B. Racecraft decisions.** M. **Done 2026-11-26.**
- **C. Starts and lap 1.** M. **Done 2026-11-26.**
- **D. Driving styles and corner lines.** L. **Done 2026-11-27.**
- **E. Tyres and fuel.** M–L. **Done 2026-11-28.** What landed is in the handoff → "Phase E: what
  landed"; left open: the MX-5 queue pile-up behind a spun car, tracks that are harder on tyres
  than others (Later).
- A–D: scope, outcome and what landed are in git history (c0417b2: this section and the
  handoff's "Phase A–D: what landed").
- **Reordered 2026-11-29 (the user's call).** Pit stops wait for the real-map remap: a pit lane
  drawn by hand on a traced track would be guesswork. Tyre management waits for pit stops: the
  team's view of the tyres (lap times, the field's state) only exists with a pit wall, and a
  driver-only version would have to be unpicked then. Rain waits for pit stops, since it needs
  them to change tyres. The old F (pit stops) became G with tyre management in it.
- **E2. A grab bag of fixes after E (the user's name for it).** S–M. **Done 2026-11-29.** What landed is in the
  handoff → "Phase E2".
  - Punctures: a chance on each trip off the road, and from deep wear (none below 90% worn,
    rising steeply to 100%, more when the tyre is hot). On the last lap the driver limps on to
    the flag; a lap earlier only if they think they can still beat someone to it; earlier still
    they retire (until G's pit lane gives them a limp back to the box). A punctured car that
    endangers others is a penalty (I), not modelled yet.
  - A retiring car drives off the road into the run-off and stops there, so it needs no flag.
    Only a car stopped on the road (a crash, a spin it can't rejoin from) is a hazard. Marshals
    clear a car in the run-off sooner (20 s) than one on the road (40 s).
  - The result panel's Charts tab: lap times, gap to the leader, position.
  - Long one-set races to see them in: `tests/fixtures/scenarios/f1-constructors-monza-long.json` (40 laps; out of the examples list since F2).
  - Worn tyres alone never retire a car. Drivers going all out late in a race, by their grip
    left and their risk-taking, is tyre management: G (the user, 2026-11-29).
- **F. Real-map tracks.** M–L ("Real-map tracks" below, pulled into the sprint): the watch
  tracks (Monza, Yas, Laguna) from OpenStreetMap geometry, with their pit lanes where mapped,
  so G gets a real lane. **Done 2026-11-30**, with Silverstone (the user's call); what landed is in
  the handoff → "Phase F". Left open: tight corners ~30% under real speeds on every class (not
  the width), the GT3 preset ~7% slow, width that varies along the lap (now phase J).
- **F2. A street track: the Epic Hyperway.** M. **Done 2026-11-30**, in its own branch beside G;
  what landed is in the handoff → "Phase F2". Verona, Wisconsin's Hubble Road, Milky Way, Epic
  Lane and Northern Lights Road from OpenStreetMap, routed node to node; two maps (the race
  version, Northern Lights merged, with an invented pit lane; the road limits, 3.6 m, hotlap
  only). The examples list cleaned up (the user's picks).
- **G. Pit stops, strategy and tyre management.** L. **Done 2026-12-06.** What landed is in its
  commit's handoff (9ef7321). Left open: two lap-1 racecraft checks failing with mixed cold compounds
  (fixed in H), GT3 undercuts that never work, short races nearly always planned at push +1.
  The user's rulings on the opening (2026-12-06): strategy shows in every long scenario, and short
  races still have it as push, save and lift; drivers stay out of the puncture zone unless the
  risk is worth it (a lap or two to go); fighting depends on the tyre budget, not only laps left
  and position; a punctured car pits for new tyres instead of retiring.
  - A pit lane (path, speed limit, boxes) from F's geometry, and stops for tyres. No refuelling:
    the user ruled no races over an hour, so no fuel stops (phase E, in its commit's handoff).
  - Strategy: compounds (one tyre that lasts an hour gives no reason to stop), stint length,
    undercut and overcut. Fuel and wear effects tuned per class with the compounds (E's numbers
    are fine for now: the user, 2026-11-29). A first design sketch and its open questions
    (blankets, stop times, unsafe release, the safety car's cheap stop) were put to the user on
    2026-11-29 and deferred with the phase.
  - Tyre management, the user's split: about 60% the driver (feels the tyres running hot or
    worn and drives to it), about 20% the team (compares lap times and tyre state across the
    field), and about 20% either way (overtaking and aggression: the engineer says the tyres are
    good or bad, the driver budgets grip and risk). The user's rulings on the driver's part
    (2026-11-29): no fixed cost per lap; a driver who must make a set last nurses it to arrive
    very worn at the flag, one with grip to spare pushes above race pace (and risks more); in a
    fight, a mix of fighting and saving, more likely to fight later and for a higher place;
    less consistent drivers misjudge it more. Roster styles stand as they are.
- **H. Rain.** M–L. **Done 2026-12-06.** What landed is in the handoff → "Phase H". The user's
  rulings on the opening (2026-12-06): heavy rain soaks the track in about 5 minutes; once it
  stops a line dries in 10–15 minutes of racing (about 8 F1 laps) and off the line stays damp
  longer; teams stop about a lap after the real crossover on average, risk-takers gamble early and
  an early gamble can pay off; heavy rain at the start (0.7 or more) means a rolling start behind
  the safety car for 2 laps, otherwise a standing start; following within a second in heavy rain
  costs about 0.5 s a lap and doubles mistakes; rain is capped at "heavy, still raceable" until
  I's red flags. Also fixed (the user's call): G's lap-1 racecraft checks, as a racecraft fix (a
  car carried across the road by a sweeping line now holds its place beside a car alongside).
  Left open: the runs are 2–3× slower in the wet; no rain-only line solved per corner (the wet
  lines are the fast line on a wet surface); see the handoff's watch list.
  - Not a flat slowdown. Uniform lower grip barely moves the best line. Rain lines come from
    grip that varies across the road: the rubbered racing line, paint and kerbs get slippery,
    so drivers go off line; standing water in places; a dry line that forms on the racing
    line as it dries. Exits are traction limited, so lines go more V shaped (brake straight,
    turn, get the car straight early).
  - Reuses A's surface grip layer, plus wet, intermediate and slick tyres (E) and the stop to
    change them (G). Spray makes following harder.
- **I. Marshalling.** M–L. **Done 2026-12-07.** What landed is in the handoff → "Phase I"; left
  open: two racecraft checks at 4 seeds (the user's call), DNFs up in long and wet races, hits on
  stopped cars in the rain, blue flags (first after the sprint). The user's rulings on the
  opening (2026-12-07): flags on by default (`race.flags: 'off'` replays H); a red flag restarts
  standing from the grid slots in the order at the red (rolling behind the safety car when wet), the
  stopped time isn't simulated; a barrier crash parked in the run-off is a single yellow only (VSC for
  a car at the road edge or debris on the line); track limits: a place gained off the road and not
  given back within a lap is 5 s, deliberate running wide three warnings then 5 s; a red flag lifts
  H's rain cap (rain to 1.0, red when the line's water passes what wets clear for a lap); blue flags
  not in I's core (end of I if time allows, else first after the sprint); penalties 5 s and 10 s at
  the flag, plus drive-throughs for the worst and a black flag for a driver who piles up too many.
  Moments: safety-car Yas s4 0:45 T5 (Kowalski into Hughes, three cars spinning on the road): double
  yellow, then the VSC, Kowalski 10 s. Safety-car Yas s3 3:09.6 T6 (Hughes spins, Quinn 0.2 s and
  Jovanovic 1.2 s later hit him): no penalty, Jovanovic had barely anywhere to go, so a double
  yellow binds a driver only about 2 s after it goes out.
  - Flags, VSC, safety car and red flag, penalties judged from the blame already recorded,
    avoiding action and track limits, the stewards' room. Also E's MX-5 T3 queue pile-up: cars
    arriving at a stopped car need a yellow flag to slow them. Today there are no yellows at
    all: crashed cars stay where they stop until marshals clear them (40 s), and only scenarios
    with `safetyCar: "auto"` react to a stopped car.
  - Debris (the user's idea): contacts and crashes leave debris on the road, which can cause
    punctures (E2's) until marshals clear it, under a yellow.
- **J. Width that varies along the lap.** M–L. **Done 2026-12-07.** What landed is in the handoff →
  "Phase J"; left open: Yas's outline pinches (~9 m before T3 and T16) unconfirmed, Yas rain races
  changed most. The user's calls on the opening (2026-12-07): one Overpass query for a Silverstone
  outline (none exists: it stays 15 m); Yas keeps the OSM centreline with a half-width each side
  (the outline's spikes into run-off filtered, its pinches kept and put on the watch list); the
  road-limits Hyperway takes each carriageway's own width; the two racecraft checks stay failing
  and are still the user's call. The user asked whether there is run-off data (not yet: run-off is
  10 m everywhere; standalone, after the sprint).
  - A width (or a half-width each side) per point instead of one per track (the user, 2026-11-30:
    don't waste the data F and F2 collected), read everywhere the width is: the racing-line
    bounds, lanes, off-track, corner room, marshals, the pit merge, the viewer. Data: Yas's
    `area:highway` outline, the Epic Hyperway's lanes. Tracks without data race exactly as before
    (fingerprint check).
- **K. Auto-director and a first playable mode.** M. **Done 2026-12-08**, the sprint's last. What
  landed is in the handoff → "Phase K". Viewer only (the races are phase J's, bit for bit). The
  user went without answering the opening (2026-12-08): the choices made are logged as K-Q1 to
  K-Q5 in the handoff → "Phase K: decisions to adjudicate", to rule on after the sprint. Left
  open: examples-2's wreck hit (a racecraft item, found once its red-flag check was fixed); racing
  incidents aren't in the steward game.
  - The director camera follows battles and cuts to incidents.
  - "You be the steward": the director takes you to each incident, you make the call, and it
    shows how close you were to the auto-marshal's decision.

**Tuning pass, first after the sprint** (the user, 2026-12-08): everything F to K left to tune or
rule on (watch lists, "left open", K's decisions), collected in `docs/TUNING.md` and tuned in phase
order. The handoff's kickoff prompt has the brief.

**After the sprint (standalone)**: real-map tracks beyond the watch tracks, corner names with them, scenery and
track looks, phone layout, other playability.

**Race starts: still open** M
- Built in phase C: lights out, reaction time and launch, jump starts logged, and a rolling start
  (`race.start: 'rolling'`). The plan as written is in git history (c0417b2).
- Not built from that plan: the rolling start's formation lap behind the safety car (today the
  field starts 150 m back at speed and the formation lap isn't driven), a start speed per class
  (slower classes start behind, as at the Nordschleife), and a jumped rolling start (passing
  before the line) handled like a jump start.
- Standing restarts after a safety car (optional, F1 style): the field lines up on the grid in
  race order and does lights out again, instead of today's rolling restart.
  (Today, since phase D: single file after a standing start, double file after a rolling one.)
- Scenario: `race.start` takes `'standing'` (the default; `'grid'` stays as its old name) or
  `'rolling'`; the examples pick what fits (F1 and spec F1 standing, the multiclass and
  Nordschleife races rolling, the safety-car race either).
- Measure with `batch`: lap-1 contacts, DNFs and lap-1 position changes for the same scenario
  standing vs rolling (a rolling start should be calmer and shuffle the order less), and how
  much the reaction and launch spread moves the order before T1.

**Real-map tracks** M (phase F built Monza, Yas, Laguna and Silverstone; the Nordschleife and a
Verona loop are left)
- Build tracks from OpenStreetMap geometry instead of traced images: road ways converted to
  metres and fed in as a drawn track (true length and corner radii, no tracing blur). OSM maps
  most circuits as `highway=raceway`.
- A loop of real roads in Verona: the user names the roads (or corner intersections) in order,
  plus which Verona and the road width (real, about 7–10 m, or race-track width). Querying OSM
  sends that area and those names to its public service, so do it only with that input.
- Remap the traced tracks the same way: the PNG traces soften or tighten corners and needed
  hand-tuned smoothing. Yas: the "kink" at the top is not a tracing artefact. The source image
  draws the chicane before the long back straight as a hard Z step about a road width deep,
  so the trace has two tight bends (12 and 17 m radius, 60 and 81 km/h in F1), the slowest
  point of the lap. Smoothing 14 only gets them to 31 and 36 m and softens everything else.
  Tried a second map (a venue map with grandstands, the line extracted by colour): worse. Its
  chicane is one sharp corner (39 km/h in F1) and its hairpin a narrow loop that more
  smoothing pinches (29 km/h at smoothing 20); F1 laps 1:35 (smoothing 6) to 1:25 (20) vs
  1:25.5 now. Kept the current image; OSM geometry is the real fix. Silverstone: Brooklands and Luffield
  ~75 km/h in F1 vs ~110 real. Laguna Seca (from a 300 px silhouette): the Corkscrew is too
  gentle. Nordschleife (800 px for 20.8 km): laps 5–10% quick, no GP section (the 24h layout
  needs it), no elevation. Monza (added 2026-11-23, a 600 px outline upscaled 2×, smoothing 3:
  4 and up flattens Ascari, 2 adds false corners): F1 1:16.4 at the limit vs ~1:19 real. Ascari
  is right (~205/255/210 km/h); the Rettifilo (64 vs ~80), Roggia (111 vs ~140) and Lesmo 2
  (140 vs ~175) are tight. Curva Grande counts as two corners, so the sim's numbers run one
  ahead of the real ones from the Roggia on.

**Overtaking bugs (from watching F1 at Yas over 30 laps, 2026-11-23)** S–M each
Some of this can wait for driving styles. Some of it is logic we can fix now.
- **Late lunges are rare, and the brave ones are capped.** The good version, at the T9 hairpin (the sim's
  T7) in F1 Yas, seed 1, 30 laps: Kowalski for P11 at 5:29.6, and Dlamini for P3 at 13:51.1 (the
  dramatic one). It happens about six times in that race. (An outside pass there turns up early
  in the same race too.) The defender sits a little off the inside and
  squeezes. The attacker takes the inside anyway, locks up a little and trail-brakes past. We
  want more of these. (More attempts round the outside here would be realistic too: see three
  lines per corner.) Why they're rare, from the code:
  - Bravery is a small knob. A committed attacker within 12 m brakes up to `0.04 · bravery`
    later (`brave` in `racecraft.ts`): 2% for an average driver, 4% at most. Bravery is also
    set to the same value as aggression (`risk`). So "bravery" can't make a lunge on its own,
    and styles alone won't fix that.
  - Moves are only started with more than 60 m to the corner (`toCorner > 60`), and pull out
    at `DIVE_GAP` (12 m) once braking is `PULL_LEAD` s away. Nobody starts a lunge from 15–25 m
    back once the braking zone has begun.
  - `feasibleDelta` with `COMMIT_SLACK` (0.985) stops a committed attacker taking a lane it
    can't make within 1.5% of its speed. A hairpin's inside line is much slower than that, so
    the dive has to start before the braking. A real lunge arrives too fast and accepts it.
  - A defence sits 1 m from the inside edge (`lim - 1`). `room()` needs `SIDE_GAP` (2.6 m), so
    a defended inside closes the dive. Passes like these only work because the dive started
    before the defender got across.
  - A lock-up is only a random mistake, rolled at `(1 − consistency) · (0.004 + 4 · excess)`
    per second. Braking too late doesn't lock the wheels directly. It only slides a little,
    because bravery keeps the car near the limit.
  - Fix now: a "lunge" for a committed attacker in the braking zone. It starts from up to ~25 m
    back when the inside is open. Allow a looser slack scaled by bravery (and by what's at stake:
    a faster car, laps left). Lock-up odds rise with how far over the braking limit the car is,
    so a lunge can lock up, run wide or make it. Widen bravery's range once it's separate from
    aggression (driving styles). Measure with `batch`: passes, lock-ups, lap-1 contacts and DNFs
    on F1 Yas and GT3 Laguna.
  - From watching: inside and outside moves at the hairpin should be about equally likely (the
    outside needs the three lines per corner). Lock-ups from braking too late are needed either
    way, and go with driving styles. Today a lunge costs nothing if it doesn't come off. Tyre
    management or brake temperatures (Later) should make it rarer, since a lock-up or a hot
    brake would then cost something for the rest of the stint.
- **Side by side out of a corner, nobody owns their lane.** Fixed 2026-11-23: the gap rule no
  longer mistakes a car alongside for one ahead, and the room rule into a corner; exit room
  became rule 6 in phase B. The diagnosis and numbers are in git history (c0417b2, "Overtaking
  bugs"). Its follow-ups, not checked against what B–E built: keep an attack alive through a
  linked sequence of corners (a chicane) while the two are alongside; log a "forced to lift"
  squeeze for blame as well as an off; on F1 Yas, count side-by-side exits at the T7 chicane
  that end in a lift with no contact.

**Driving styles, corner lines and lap 1 (its own session)** L
- Replace the risk and racecraft ratings with styles that bring several behaviours together:
  smooth vs aggressive at the wheel (trail-braking and oversteer moments vs tidy lines),
  divebomber vs defender, fair vs dirty in wheel-to-wheel. Today "risk" sets attacking and
  late braking together, and "racecraft" (defending) is just the mean of speed and
  consistency.
- Mistake mix to revisit with it: per 12-car, 10-lap race (standard car) there are ~24 logged
  slides (over the limit and caught), ~4 run-wides, ~1 lock-up and ~1.5 spins, half of them
  after contact. Lock-ups are rarer than run-wides, which feels backwards.
- Built in phases C and D (three lines per corner, lap-1 logic, car size per preset; D's style
  dials): the plan as written is in git history (c0417b2).

**Marshalling, flags and penalties** M
- Done: marshals clear a car out of the race 40 s after it stops. Still to do: sooner off the
  road than on it, and flags while they work.
- Local yellow flags at an incident: no passing and a little slower through that stretch,
  double yellow for a car on the road. Blue flags: a lapped car lets the leaders by.
- Escalation: yellow → virtual safety car (a speed limit, no queue) → safety car → red flag
  (stop, restart from the grid order).
- Penalties, in the same session (flags without stewards feel half done, and some spins are
  egregious). Blame is already assigned (contact, the squeeze rule), so stewards have something
  to judge. Offences: causing a collision, squeezing a car off the road, track limits (time
  gained off the road), an unsafe rejoin, later ignoring blue flags. Penalties: 5 s or 10 s added
  at the finish first (a drive-through needs a pit lane). M
- Stewards' room in the result panel: each incident with who was blamed and the penalty; click
  one to jump the replay to 5 s before it, following the blamed car. S–M
- Look at the late-dive spin first (Known soft spots in the handoff): a 6%-faster car spinning
  after contact instead of passing is a racecraft bug, not something to penalise.

**Long races (shelved: 60 min covers most uses)** M
- Today the viewer and `Race.run` stop at 3600 s (`MAX_RACE_TIME` in `view/main.ts`), and the
  schema allows 200 laps (~6 h at Silverstone). Nothing is saved to disk: the state log lives
  in memory and a replay re-runs the seed.
- Memory is the limit, not CPU (the sim runs ~200–400× real time, so 24 h of a 20-car field
  is ~4–8 min of compute). Each tick stores a frame, the order and race-craft modes: ~800 B at
  60 Hz for 20 cars, ~170 MB per race hour, ~4 GB for 24 h.
- 1. Compact, decimated log: physics still steps every tick (so the race, its events and
  incidents are unchanged), but poses are recorded at 10 Hz in packed chunks (s as float32,
  offset and yaw as int16, speed and status as small ints): ~6–15 MB per hour. The viewer
  already interpolates; along-track coordinates follow the curve. Keep every tick while any
  car is spinning, off or in contact, so incidents don't look choppy.
- 2. Compute in a Web Worker: the viewer gets 6 ms a frame to compute ahead, so a 24 h race
  would take a long time to scrub to the end.
- 3. Only if 1 isn't enough: keep an hour's window and re-simulate from checkpoints. Needs a
  serialisable race state (the RNGs keep their state in closures today).
- Also: lift the 3600 s caps and the 200-lap schema limit. Long races mean little without pit
  stops, fuel, tyres and driver swaps (below).

**Later (a "racing revamp" with playability)**
- Weather that builds, pit stops, team radio, picking your driver (tyres: phase E).
- Setting up a pass over two corners (phase E, the user's point about Laguna: it has passing
  corners if you set up for them). Attacks are decided per corner; a driver giving up a little
  in one corner to get a run into the next isn't modelled, so twisty tracks pass less than they
  should with the best drivers.
- Tyres per corner (the user, 2026-11-29): a temperature per tyre, and graining (a cold or
  sliding tyre tears its surface and loses grip for a while, then cleans up).
- Width that varies along the lap (phase F: real roads do, but OSM has an outline only for Yas,
  where it wouldn't speed up the slow corners; the sim has one width per track).
- Tracks that are harder on tyres than others (phase E calibrates heat and wear per class and
  track, so every track uses a set in an hour at the reference pace).
- Vehicle dynamics (from phase D, the user's point: the car decides the style). The car is a
  point with a grip limit, so it has no weight transfer, yaw or rotation. That's why V and U
  drivers find the same fastest line (worked out per style, the lines differed by under 10 cm):
  in a real car the V line comes from rotating the car on the brakes and driving out straight.
  With yaw and load transfer: weight distribution, suspension and alignment as car settings,
  lift-off oversteer (a lift mid-corner rotates the car, a V driver's tool and a spin risk),
  and lines that really differ by style. Phase D's stand-in is one figure per car (`trail`,
  how much braking or drive the tyres give while cornering).

**Watching**
- Done: sector times, throttle and brake on the speed trace, car art (shape by class, liveries,
  race numbers), effects (brake lights, smoke, sparks, skid marks) and the drift angle (details in
  git history, c0417b2).
- Track scenery and looks (after car art; display only, nothing in the race reads it). M
  - Settings per track: an optional `look` on the scenario's track (a theme plus overrides),
    defaulting by track (the generated ones pick from the seed). Themes:
    - desert: sand run-off instead of grass, pale tarmac, heat haze far off, palms;
    - city / street: concrete walls instead of run-off, kerbs flush, buildings and grandstands
      along the outside, painted road markings;
    - forest: dark grass and trees right up to the barrier (the Nordschleife), shade on the road;
    - classic circuit: grass, gravel traps at the outside of fast corners, grandstands at the
      big braking zones.
  - Kerb colours by theme or by circuit (red and white, blue and white, green and white, yellow
    and black), and sausage kerbs at chicanes. The kerb mask (`kerbsFor`) already says where.
  - Run-off drawn by type: grass, gravel (where the physics' run-off is), tarmac with painted
    stripes, and the barrier as tyre wall, armco or concrete.
  - Pit lane, garages and the start-finish gantry (with the lights-out sequence, under Race
    starts), drawn even before there are pit stops.
  - Time of day and weather: dusk and night with headlights and floodlights (Yas), and rain
    shown when the scenario's grip drops (spray behind the cars, a darker, shinier road, the
    dry line appearing as it dries).
  - Scenery from the image or OSM where it exists (real-map tracks): grandstands and buildings
    where they really are. Until then, placed by rules (grandstands at the start and at the
    slowest corners, trees elsewhere) and seeded, so a track always looks the same.
  - Cost: draw static scenery once to an offscreen layer per zoom band, so it stays well under
    a millisecond a frame at 20 cars.
- Run-off from data (the user's question, phase J): barriers and gravel or grass from OSM where
  mapped, and Yas's paved run-off where its outline opens out, instead of 10 m everywhere. M
- Auto-director camera: follow the closest live battle (cars within ~1 s for a while), cut to
  an incident as it happens and back. A camera mode next to Follow. M. **Done in phase K.**
- Corner names: an optional `corners` list on the track (name, metres along), shown on the map
  and used in event text ("contact at Copse") and the stewards' room. S. Do it with the
  real-map remap: corner positions move then, and only a few names matter per track. Real
  sector lines (instead of thirds) follow from the names.
- Phone and tablet layout. M
- Lap and gap charts: not needed; the timing tower covers it.

**Dropped**: sharing and hosting, rating cards, seasons, broadcast replays, commentary.
