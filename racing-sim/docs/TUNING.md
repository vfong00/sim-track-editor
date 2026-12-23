# Tuning pass after the sprint (opened 2026-12-08)

Everything phases F to K left to tune or rule on, by phase: each phase's watch list and "left open"
(from the commits that ended them: F `ca6b7f5`, F2 `344a3ea`, G `9ef7321`, H `8f6b891`, I `11b7d81`,
J `8511b91`, K `9ac688b`), K's decisions, and the two failing checks. **Every item was re-checked on
today's races (`main` at d688056)**: times and seeds below are today's, and items that later phases
fixed are listed as gone at the end of each phase.

Tuning runs in phase order on the user's rulings: an early change moves everything after it.
Where the user doesn't rule, the recommendation is built and logged here. Each change: `batch`
against `baselines/phase-k/`, fingerprints for viewer-only changes, a watch list, the full suite,
one commit per group. Racecraft rule limits stay the user's call.

Links: `npm run dev` (launch config `racing-sim-dev`), then
`http://localhost:5173/?scenario=<name>&seed=N`. Race clock throughout. Monza long and the
3-lap rule-check races are test fixtures (`tests/fixtures/scenarios/`), not in the viewer's list.

**Status** column: *open* (waiting for a ruling), then *ruled: …*, *tuned (commit)*, or *logged
(no change)*.

## F: real-map tracks

| id | item | today | recommendation | conf. | status |
|---|---|---|---|---|---|
| F-1 | Tight corners ~30% under real speeds (every class) | Unchanged in the dry: Monza best race lap 1:16.4 (real pole ~1:19.3), Yas 1:23.3 (~1:22.6), Silverstone 1:22.5 (~1:25.8). Fast corners and straights make up for the slow ones. | **Leave.** More low-speed grip alone makes F1 laps 3–5% faster than real; it would need a drag/power retune with it, a physics pass of its own. | medium | open |
| F-2 | GT3 preset ~7% slow | Laguna 1:25.8 best race lap (IMSA GTD pole 1:20.9: 6%); Yas (`safety-car-yas`) 1:59.0 against ~1:51–1:53 at the 2024 Gulf 12 Hours (5–7%). | **Retune the GT3 preset** (power and grip) to within ~2% on both. It meets the rule you agreed in F (retune a class only if it's more than 3% off on every track it races). Moves every GT3 race (Laguna, drying, long, safety-car Yas, Hyperway GT3). | medium-high | **Ruled 2026-12-08: yes. Tuned**: grip 1.35 → 1.5, accel 8.5 → 9.5. Pole (qualifying run) Laguna 1:22.1, Yas 1:53.4; best race laps 1:21.8 and 1:53.7 (16 seeds). Against F-3: GT3 Laguna passes 19.8 → 14.4, Hyperway GT3 15.3 → 10.8, the rest level (long, drying, safety-car Yas). Kerb spins (F2-2) not touched: GT3 long still 6.6 spins a race. |
| F-3 | Monza lead ping-pong (F watch 1, H watch 7) | s1 0:33–8:13 nine lead changes and 11:10–12:06 four more; s2 4:29–8:29 eight. Almost all "on the straight", Abreu and Alvarez. | **Leave**: at F you ruled it no different from before. If it looks like ping-pong to you, the fix is the tow (racecraft), so it's yours to rule. | low-medium | **ruled (2026-12-08): a little ping-pong; defend better.** The leader should cover the first move (s1 ~1:33, Abreu's inside move from the tow), so the attacker needs a second move; with the tow the attacker should still usually get by. The new leader should then cover the inside too (~1:50), not only react. Found: the defend window opens only 2.5 s before the apex, after the pass is done mid-straight (Alvarez never decides to defend at 1:33–1:36). **Tried (uncommitted)**: an early cover (`DEFEND_EARLY` 8 s, `DEFEND_TOW`: inside against a car closing in the tow, mirror once a move shows) and a second move only if it gets level before braking (`SECOND_MOVE_MARGIN`). Monza 16 seeds against phase K: lead changes 10.6 → 11.0 (no change), passes +14%, contacts 4.3 → 7.9 (+85%), penalties 2.0 → 3.6. The pass still happens on the straight: the tow is ~20 km/h (362 vs 342 at 1:34), so a covered car is just passed on the other side, and the new side-by-side fights end in squeezes. The user (2026-12-09): make the tow smaller (real Monza slipstream without DRS is ~10–15 km/h). `physics.slipstream` is one drag cut for every class (default 0.25), so each class gets its own tow from it. With the defence changes, 16 seeds: Monza lead changes 11.0 / 6.8 / 3.1 / 2.8 and passes 92 / 63 / 35 / 24 at 0.25 / 0.20 / 0.15 / 0.12, contacts 7.9 / 4.4 / 2.4 / 1.4; Yas passes 34 / 26 / 22 (today 24). Seed 1 at 0.15: three lead changes, one into T10 under braking. **Ruled 2026-12-09: 15%. Tuned (d757335)**: `physics.slipstream` 0.25 → 0.15 plus the earlier defence. 16 seeds against phase K: Monza lead changes 10.6 → 3.1, passes 80 → 35, contacts 4.3 → 2.4; Yas level; wet races +18–34% passes; Yas long rain incidents +40%. Open: rule 2 (1 of 84, Monza s3 2:25 Abreu on Alvarez, T8) and a rear-end (Monza s3 2:45 Eriksen into Fontaine), the user's call; safety-car "pace returns" 3.4% against 3%. |
| F-4 | Laguna's width (12 m) is a guess; ±7 cm line ripple in the tightest corners | Unchanged. | **Log**, no change. | high | open |

Gone since F: Monza s1 Parabolica crash, the MX-5 Corkscrew 12-car pile-up (no MX-5 pile-ups at
seeds 1–4: I's yellows), safety-car Yas T6 pile-ups (now the lap-1 T5 contacts you ruled on in I),
GT3 s1 T2 rolling-start collision. Yas T1 three abreast is now only s2 (J-1).

**F-3 follow-up, the user 2026-12-09: "fix them"** (the two Monza s3 cases). Cause of the T8 squeeze
(2:25, Abreu onto Alvarez): the hold's feed-forward against the sweeping line was dropped whenever
the traffic rules moved the target (here, to make room for Alvarez), so the line carried Abreu
2.6 m onto him. Fix (uncommitted): keep the feed-forward when the target moves away from the car
beside. Racecraft rule checks at 16 seeds, before → after: rule 2 5/324 → 2/360, rear-ends 2 → 0,
corner capacity 6 → 3, three wide 2/2 → 2/5, rule 1 8/479 → 15/440, rule 3 1 → 3, rule 5 0 → 1,
straight braking 44 → 55. At the default 4 seeds the two cases are gone but others fail instead:
Monza s4 2:04, three into the Roggia (Kowalski attacks Dlamini before Dlamini is beside Chen, so
capacity counts two), and rule 5 at Monza s3 2:40.

**Ruled 2026-12-12 (the user):** (1) judge the rule checks at 16 seeds a track: now the default,
count limits scale per 8 races. (2) Monza s4 2:04, three into the Roggia: "one too many, Kowalski should
back out … way smarter to set up for a better exit". Fix: a target that is itself committed to a move on
the car ahead counts that car in the corner (`goingFor`); a car that gave a move up holds back behind
the car (`BACK_OFF` 10 m) instead of riding on beside it.
Rule checks at 16 seeds, phase K → now: rule 3 6 → 2, rule 2 3/530 → 2/311, rule 1 27/771 → 18/409,
capacity 4 → 0, rule 5 1 → 1, straight braking 40 → 57 (limit 64), rear-ends 2 → 1, three wide 5/6 → 1/1.
Phase K itself fails rule 2 (0.4%), rear-ends (0) and three wide (0) at 16 seeds: the user's call.
**Ruled 2026-12-12 (the user, on Monza s13 2:25, Alvarez between Abreu and Bianchi): "at a certain point,
it's just racing … what matters more is that penalties are adjudicated correctly"** (sim drivers go four
wide into Eau Rouge). Pinned at phase K's 16-seed level: rule 2 0.7% (2 of 311 now, both that moment;
the stewards give Alvarez 5 s), rear-ends 2 in 32 races, three wide 85% judged from 5 cases.
**Stewards fix found on the way:** a case in the last 30 s of a race (the decision delay) was never
decided (Monza s2 3:58, Abreu into the leader Alvarez, still "under investigation" at the flag). Open
cases are now decided when the race ends: Abreu 5 s, P2 → P7. The director test's two-case replay
moved again: now MX-5 Laguna s2 (1:16.2 + 1:17.0), and the test searches for one instead of a time.
**End of F: baselines in `baselines/tuning-f/`** (16 seeds, 2f9d72a). Against F-3's batch: contacts down
everywhere (Yas long 1.9 → 0.3, safety-car Yas 3.4 → 1.1, GT3 long 2.5 → 0.9, MX-5 Laguna 6.3 → 4.3),
incidents down most places (Yas long rain 15.8 → 11.8, GT3 drying 15.9 → 12.2); passes level except
Monza 35 → 39, GT3 Hyperway 15 → 19, MX-5 Hyperway 30 → 23, GT3 Laguna 20 → 15 (F-2's grip).

## F2: the Epic Hyperway

| id | item | today | recommendation | conf. | status |
|---|---|---|---|---|---|
| F2-1 | Merged Northern Lights centre cuts its bends ~0.4% | Unchanged. | **Log**, no change. | high | open |
| F2-2 | T2A pile-up where the merged road narrows (`mx5-epic-hyperway` s1 0:35–0:40) and GT3 kerb spins (`gt3-epic-hyperway` s3 9:17 Zhou, 10:07 Xu) | Unchanged since J. GT3 "power down on the kerb" spins are not only the Hyperway: GT3 Laguna s3 5:39 T8A, s4 7:11 T8A, 9:22 T4; 6.5 spins a race in GT3 long. | **Watch T2A** (the narrowing is real). **Tune GT3 kerb traction** with F-2 (the same preset). | medium | open |

## G: pit stops, strategy and tyres

| id | item | today | recommendation | conf. | status |
|---|---|---|---|---|---|
| G-1 | GT3 undercuts never work | GT3 long: 0.69 tries a race, 3% get ahead (Yas long 1.9 tries, 10%). s1 has no undercut at all. | **Make the team's out-lap estimate pay for cold tyres** where the class has no blankets (measured, not guessed). Fewer tries, more that work. | medium-high | **Tuned 2026-12-13** (recommendation, the user: "Yes, G-1"). Measured, the cold-tyre guess was wrong: the GT3 out lap loses 2.0 s to cold tyres against the team's 2.3 s estimate. What was wrong: (1) undercuts into traffic (rejoined 5–7 places down, ~0.5 s a lap stuck): no undercut if the car would rejoin within `STRAT.rejoinGap` 1.5 s behind another car; (2) the gain was planned at push 0 for both cars, but the undercutter nurses its last set (mediums ran 0.4–0.9 s a lap slower than planned in clear air) while the car on old hards pushes: now each car's own push. 16 seeds vs tuning-f: GT3 long tries 1.06 → 0.44, share ahead 3% → 6%; Yas long tries 1.38 → 1.00, share 14% → 11% (n.s.); GT3 long incidents +13%, spins +13% (watch). Suite 373/373. **Left:** a fresh set still isn't much quicker as driven: the plan/driving push mismatch is G-2. |
| G-2 | Short races planned at push +1 | Still: 98–100% of start plans are +1. But drivers drive at −1 for 44–48% of the race (F1), 36–43% (GT3, MX-5), and +2 for 13–38%. The plan and the driving disagree. Includes G's "3-lap races flip push on softs" and H's softs/mediums overheating at Silverstone. | **Find why drivers sit at −1** (probably easing off an overheating soft) and make the plan's push what they can drive. | medium | **Tuned 2026-12-13** (recommendation, the user: "Yes, G-2"). Measured why: planned at +1, softs and mediums overheated (steady temp at +1 ≈ 101.5 °C, over the soft's 95 and medium's 100) and the drivers eased to −1 for ~29% of the race at Yas, ~37% in the MX-5; the hard holds +1 (GT3 long: hot < 3%). Fix: `pushMax(trackTemp)`, the most push each slick holds inside its window, caps the plan (30 °C: soft 0, medium 0, hard +1). Time cooling at −1: Yas 29% → 23%, MX-5 37% → 26% (the rest is after fights and pushing a last set, realistic). 16 seeds vs tuning-f: Monza chaos 0.15 → 0.23, passes 39 → 43; end-of-race slowdown −25–42% (Yas, GT3 Laguna); Yas long contacts 0.3 → 0.9 (lap 1 0 → 0.5: softs now start at 0, watch). Found on the way: replans made in the tyre and pit steps were logged a tick early, so the viewer could show a replan one tick early (view-at at 210 s). Suite 373/373. |
| G-3 | **New, a bug**: safety-car stops | `f1-constructors-silverstone-wet` s2 17:21 safety car, 3 laps left: all 20 stop for softs at 15–34% worn, and 10 of them stop **twice** under the same safety car (17:40–18:02 and again 20:08–20:18, on 4% worn tyres). | **Fix**: one cheap stop per safety car, and only if the tyres gain something. | high | **Tuned 2026-12-12** (recommendation, the user: "start G-3"). Cause: a stop under a long safety car was costed at −8.8 s (Yas: the lane beats the queue), so new softs for 2% worn softs looked 10 s better; Yas long rain s4 had 13 cars stop twice. Fix: one stop per safety car or VSC, its cost never below 0 (the queue closes up), only for ≥ `STRAT.scGain` 3 s. Scan of 48 long and wet races: double stops 13 → 0, stops under a safety car 167 → 123. Batch vs tuning-f: only Silverstone storm and Yas long rain change (both level). Suite 373/373. |
| G-4 | Long races slow to run | Monza long 44.5 s, Yas long 34 s. | **Log** (speed only). | high | open |
| G-5 | **New, the user 2026-12-13**: constructors don't differ in tyre management | Every car's tyres last the same against its own reference lap; only the driver's style (±15% per dial) and reading of the tyres differ. | **A per-car `tyreWear`** (multiplier on the wear, default 1): "just another component of aero". The team plans with it. | — | **Tuned 2026-12-22** (the user's ask). `tyreWear` on a car (0.5–2), in the wear and in the team's plan; a "Tyre wear" row and phrases in the viewer's car stats. My values: Lumen 0.85, Aurora and Kestrel 0.90, Meridian and Ferro 0.95, Corsair 1, Saltire 1.08, Brightwater 1.10, Helix 1.12, Ember 1.15. 16 seeds vs the commit before (H-5): the 8 races without it identical. Monza passes 44.8 → 36.0, chaos 0.24 → 0.16 (watch); Silverstone storm chaos 0.37 → 0.46; Yas long lap-1 contacts 0.5 → 0, stops 0.99 → 1.02 a car. **The effect on results is small**: over 32 seeds of Yas long no team's mean finish moved more than 0.6 places (Aurora 4.3 → 3.7, Lumen 15.2 → 14.7, but Kestrel 5.3 → 5.9; Ember level), within the noise, and nearly everyone still stops once. **Settled 2026-12-22** (the user: "your call"): kept at ±15%, subtle; a wider spread might cost Monza more passes. Widen it if the teams should differ visibly. Suite 377/377. Baselines: `baselines/tuning-g5`. |

G's watch list, re-timed (seed 1):
- Monza long (`tests/fixtures/scenarios/f1-constructors-monza-long.json`): 20:21 Kowalski undercuts
  Nakamura (Nakamura covers 21:43; Kowalski P7, Nakamura P10); 36:22–37:42 Eriksen undercuts Ito
  onto softs, Ito covers; 37:44–39:04 Laurent and Hughes the same; 45:59 Ito and Eriksen's second
  stops, softs for softs (**two-stoppers exist now**: G's "none seen" is gone). Alvarez's slow
  stop is gone at Monza.
- `f1-constructors-yas-long` s1 23:14: Alvarez's slow stop (7.3 s) from P1, finishes P6.
- `gt3-laguna-seca-long` s1 20:34: Chen's slow stop, 19.0 s, from P1 (DNF later). Fontaine DNF too.

## H: rain

| id | item | today | recommendation | conf. | status |
|---|---|---|---|---|---|
| H-1 | Wet races 2–3× slower to run | Yas long rain s1 107.5 s against Yas long 33.9 (3.2×); Silverstone wet 46 s for 14 laps. | **A speed pass** (profile `refreshWet` and the re-plans), checked by fingerprints: no race changes. | medium | open |
| H-2 | Everyone aquaplanes the first time through a puddle | Silverstone wet s1 1:28.8–1:40.2: all 20 at T14, one after another. | **A driver who sees a car ahead aquaplane (within ~3 s) lifts there too.** Your question at H: right? | medium | open |
| H-3 | No inters at Silverstone wet | Still wets straight to softs (s1: gamblers 12:11–12:37, Ito, Hughes, Quinn, Olsen, Murphy, Schmidt; leaders 13:33–13:46). | **Leave**: one stop beats two when the rain stops early; Yas long rain does use inters. | medium | open |
| H-4 | GT3 slick out-laps on a damp track cost 20–30 s | GT3 drying s1 stops 10:36 (Walsh, P15) to 15:14 (Alvarez, Bianchi from P1–P2). | **Recheck after G-1** (the same out-lap cost); no change of its own. | medium | open |
| H-5 | In a crossover, slicks against wets reads as two classes (`CLASS_GAP`), so the slower holds its line and doesn't defend | Code unchanged. | **Fix**: class by the car's class, not its pace. | high | **Tuned 2026-12-13** (recommendation, the user: "Yes, H-5"). `classQuicker` compares only cars of different classes (preset), by their pace as they started (`classLap`), not their pace now; a custom car with no preset falls back to pace. Found on the way: F1 teams at Yas are up to 6.5% apart (Fontaine 87.5 s, Reyes 93.2 s), over `CLASS_GAP` 4%, so pace alone made the field's ends two classes. 16 seeds vs tuning-g: "behind a slower class" 0 in every one-class race (Yas long rain 1224 → 0 car-s); Yas long rain contacts 4.3 → 2.3, swap-backs −29%, passes 73 → 67; Silverstone storm passes 55 → 58; Yas long penalties 0.56 → 0.81 (watch); Hyperway (two classes) unchanged. Suite 373/373. |
| H-6 | MX-5 heavy rain: lots of spins | `mx5-cup-laguna-seca-wet` batch: 7.2 spins, 136 passes, 3.9 hits on stopped cars a race. s1: four green laps, then 9:23 Moreau, 9:26 Xu and Vargas crash at T11, a red flag and the race ends (I-3, I-2). | **Recheck after I-2 and I-6**; then judge whether heavy rain is too slippery for an MX-5. | low-medium | open |

Silverstone wet s1 0:00–7:35 (spray, the drying band) and Yas long rain s1 16:26–18:18 (the split
between inters and wets), 35:20– (back to slicks) still play as at H.

## I: marshalling

| id | item | today | recommendation | conf. | status |
|---|---|---|---|---|---|
| I-1 | **Failing check: three wide, the middle car moves** (passes since F-3, but with 0 three-wide cases in its races: nothing to judge) (`racecraft-rules`, limit 0) | Monza s1 2:55.8 (the check's race, flags off): Bianchi between Alvarez and Abreu. 5 of 6 at 16 seeds. | **Keep the limit and fix the racecraft** (the middle car of three holds its line under braking, rule 8). The limit is yours. | medium | open |
| I-2 | **Failing check: examples-2's wreck hit** (passes since F-3: the race changed; the wreck-hit itself isn't fixed) | `mx5-cup-laguna-seca-wet` s1 9:23–9:27: Moreau crashes at T11, Weber spins beside him and, pulling away at 9:26.5, touches the wreck. | **Fix**: a car recovering from a spin doesn't drive into a stopped car within a few metres (racecraft-side, checked by the existing wreck-avoidance invariant). | medium-high | open |
| I-3 | VSC and safety car seconds apart | Silverstone wet s2 17:19.1 VSC, 17:21.4 safety car ("2 cars out"). MX-5 wet s1 9:24.2 VSC, 9:24.7 safety car, 9:27.2 red flag. | **Race control waits ~5 s after an incident, then calls the highest level it needs**; a later escalation replaces, rather than stacks on, the one before. | medium-high | **Tuned 2026-12-22** (recommendation, the user: "Yes, start those"). `FLAGS.decide` 4 s after the first flag (about 5 s after the incident), then one call, the highest needed by then; the yellows still come out at once. A spin or debris that clears first brings no VSC. Forced pile-ups (12 at Yas, three cars out over 3 s): a safety car then a red flag → only the red. 16 seeds: MX-5 wet VSCs 0.31 → 0.06, hits on stopped cars 2.75 → 2.56. In the forced pile-ups, contacts up to the restart rose 4 → 8 (cars arrive less slowed); not seen in the batch (watch). |
| I-4 | Passes during the red-flag crawl are logged | Silverstone storm s1: red 9:48.4, Kowalski and Garcia pass at 9:54.6. | **No passing in the crawl** (the cars hold station), so nothing to log. | high | **Tuned 2026-12-22** (as I-3). Under the red each car holds station behind the car ahead (`stationSpeed`, `RED.gap` 9 m, braking no harder than the flag slows everyone), only a pass made before the red is logged, and **the restart takes the order when the red came out** (it took the order after the crawl, so those passes counted). Forced reds: passes in the crawl 19 → 3, those 3 on a car in the pile-up. Silverstone storm contacts 2.5 → 3.5 at seeds 1–16 but 2.75 → 2.06 at 17–32, all long after the restart: chance. |
| I-5 | **New, a bug**: laps cut by the red flag are timed | Storm s1: lap 6 55.6 s, lap 7 220 s; the storm batch's fastest lap is 0:24.2. | **Fix**: no lap time for a lap the red flag cut or the restart started; the charts and best laps skip them. | high | **Tuned 2026-12-22** (as I-3). `Race.reds` and `Race.timed`: a lap or sector a red flag was out in has no time (Infinity in `lapTimes`, "–" in the viewer; no best lap, purple or delta from it). The first full lap after the restart keeps its time, as lap 1 does. Storm batch's fastest lap 30.0 → 99.8 s. Suite 399/399; 8 of the 14 batch races identical (those with no such incident). Baselines: `baselines/tuning-i`. |
| I-6 | Hits on stopped or spinning cars in the rain | MX-5 wet 3.9 a race, GT3 drying 2.5 (dry ≤ 0.6). | **Double yellows slow cars from further back on a wet road** (braking at the wet grip). | medium | open |
| I-7 | DNFs up in long and wet races | Yas long 0.19 (J fixed it), Yas long rain 1.31, MX-5 wet 1.0, **GT3 long 0.94**, GT3 drying 0.69, Silverstone wet 0.5. | **Recheck after F-2/F2-2 (GT3 kerb spins) and I-6**, then look at what's left. | medium | open |
| I-8 | Stewards' verdicts | Monza s1 9:44.0 and 11:01.9 Abreu 5 s twice (forcing Alvarez off in the lead fight); MX-5 s1 1:20.5 Ruiz passes Ueda under yellow, gives it back 1:43.1; 1:02.2 Laurent, 1:16.2 Vargas 5 s each. MX-5 s2 is K's watch list 3. | **Leave**; watch. Squeeze or hard racing at Monza is yours. | medium | **ruled (2026-12-08): Monza s1 9:44 is a squeeze** (the penalty is right); leaving the space would have been fair and hard. No change. |
| I-9 | No avoiding-action calls; blue flags | Not built. | **Standalone, after this pass** (blue flags first). | high | open |

Gone since I: straight braking (passes at its 4 seeds since J).

## J: width along the lap

| id | item | today | recommendation | conf. | status |
|---|---|---|---|---|---|
| J-1 | Yas T1–T2 three abreast on the wider T1 | `f1-constructors-yas` s2 0:17.1–0:21.6 (Laurent, Hughes, Kowalski). | **Watch** (no change unless it looks wrong). | medium | open |
| J-2 | Yas pinches (~9 m before T3 and T16) and T12's right edge 3.3 m from the centreline | s1 4:18.7 Reyes and 8:33.4 Nakamura off at T12; Yas long rain s1 4:08.2 Alvarez crashes out at T12, still dry. | **Floor Yas at 12 m** (the FIA minimum; one line in the build): the real road isn't 9 m. | medium | open |
| J-3 | Yas T5 hairpin, 16.5 m, raced the way it looks? | s1 0:32–0:35 Kowalski and Olsen pass Murphy. | **Watch**. | medium | open |
| J-4 | Yas long rain changed most (DNFs 0.75 → 1.31, yellows doubled) | Unchanged. | **Recheck after J-2 and I-6.** | medium | open |
| J-5 | Edges, kerbs, flag strips and water readable at 1x | — | **Watch**. | — | open |

## K: the director and You be the steward (viewer only)

| id | item | built as | recommendation | conf. | status |
|---|---|---|---|---|---|
| K-Q1 | What makes a battle worth a cut | Neighbours within 1.0 s, (closeness + action) × place weight. | **Keep.** Watch Monza s1 `&cam=director` 0:00–3:00 (the lead fight takes most shots; P3–P10 get 8 s now and then). | medium | open |
| K-Q2 | How long to hold a shot | Battle ≥ 8 s; switch before 30 s only for 1.5× the score; incidents cut in at once, held 6 s. | **Keep.** | medium-low | open |
| K-Q3 | Cut before an incident or after | 3 s before, from the logs computed ahead; caption "Watch X and Y". Safety-car Yas s1 0:13–0:23 (Alvarez and Dlamini at 0:17.0). | **Keep.** | medium-high | open |
| K-Q4 | The steward's score | Exact 100; right car 35 off a rung; wrong car 0; NFA against a penalty by its size. | **Keep** until you've played it (MX-5 s2 `&steward=1`: 0:43.3, 0:59.5, 1:59.0, 2:19.0). | low-medium | open |
| K-Q5 | Which cases are in the game | Every case with a driver under investigation, NFA included; within 2 s one replay; racing incidents out. Safety-car Yas s1 0:43.3/0:44.0, Monza s2 0:27.3/0:27.9. | **Keep.** | medium | open |
| K-6 | The timeline's marks and the tower's penalty chips show a track-limits penalty before you've judged it | Not done in K. | **Fix**: hide them until judged while the game is on. Fingerprints (viewer only). | high | open |
| K-7 | GT3 Laguna s1 / Yas s1 `&cam=director`: processional races | Battles 96–97% of the time. | **Watch**. | — | open |

## Tools

| id | item | recommendation | conf. | status |
|---|---|---|---|---|
| T-1 | `scan.ts`'s `clock()` prints `22:60.0` for 22:59.96 (round before splitting) | **Fix** (scripts only). | high | open |

## Order of work, on the go

F-2 (with F2-2's kerbs) → G-3 → G-1 → G-2 → H-5 → G-5 → I-3, I-4, I-5 (done ahead of H-2, which waits for a ruling) → H-2 → I-2 → I-6 → J-2 →
K-6 → H-1 and T-1 (speed and tools, fingerprinted) → rechecks (H-4, H-6, I-7, J-4) → I-1 if you
keep the limit. Each group gets its own batch and commit; new baselines go to `baselines/tuning/`.
