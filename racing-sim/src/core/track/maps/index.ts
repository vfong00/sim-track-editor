/**
 * Real-map tracks (phase F; Verona's streets in F2): circuits built from OpenStreetMap ways by `scripts/osm-track.ts`.
 * Each file holds the loop as x, y metre pairs (1 m apart, east = x, north = y, starting at the
 * start line, in the race direction), the pit lane in the same frame, the width and named
 * corners. Data © OpenStreetMap contributors (ODbL): show `attribution` wherever a map is drawn.
 */
import laguna from './laguna.json';
import monza from './monza.json';
import silverstone from './silverstone.json';
import verona from './verona.json';
import veronaStrict from './verona-strict.json';
import yas from './yas.json';

/** A real turn on a map track. */
export interface TurnName { turn: string; name?: string; at: number }

export interface MapData {
  name: string;
  title: string;
  /** Content hash of the rest of the file, for cache keys (rule 5). */
  hash: string;
  attribution: string;
  width: number;
  /** x0, y0, x1, y1, … in metres. */
  points: number[];
  /** Phase J: left and right half-widths per point, interleaved (l0, r0, l1, r1, …), where the map has width data. */
  edges?: number[];
  /** The pit lane (empty: none, as on the Epic Hyperway at its road limits). */
  pit: { points: number[] };
  /** Corner names: metres from the start line to the apex. */
  /** The real turns: number ("T3"), name if it has one, metres from the start line to the apex. */
  corners: TurnName[];
}

export const TRACK_MAPS: Record<string, MapData> = { monza, yas, laguna, silverstone, verona, 'verona-strict': veronaStrict };
export const MAP_NAMES = Object.keys(TRACK_MAPS);
