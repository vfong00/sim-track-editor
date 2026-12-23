import { CarModel, type CarSpec, type PhysicsParams } from '../physics/model';
import { fastLine } from '../track/fastline';
import { storedOffsets } from '../track/linecache';
import type { Track } from '../track/track';
import { geometricLine, LINE_BRAKE_USE, lineBounds, lineShape, surfaceFor } from './lanes';
import { LEVELS, referenceSurface, ROAD, roadKinds, WET_GRIP } from './weather';

/** The offsets of a class's fast line at line level `lv` (phase H), on a uniform wet reference road, so they can be stored. */
export function wetOffsets(track: Track, spec: CarSpec, physics: PhysicsParams, lv: number): Float64Array {
  const f = LEVELS.family[lv], h = LEVELS.ref[lv];
  const model = new CarModel(spec, { gripLevel: physics.gripLevel, drag: physics.drag });
  const inputs = [lineShape(spec), physics.gripLevel, physics.drag, h, f, ROAD, WET_GRIP[f]];
  return storedOffsets('wet', track, inputs, () => {
    // Worked out here, not passed in: the store's version covers only code reached from here.
    const base = surfaceFor(track), kinds = roadKinds(track, base, geometricLine(track));
    return fastLine(track, lineBounds(track), { model, brakeUse: LINE_BRAKE_USE, surface: referenceSurface(base, kinds, h, f) }).d;
  });
}
