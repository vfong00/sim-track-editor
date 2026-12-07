/** Speed units for display (the viewer's ⚙ menu; the sim itself is in m/s). */
export type SpeedUnit = 'kmh' | 'mph';

let unit: SpeedUnit = 'kmh';

export function setSpeedUnit(u: SpeedUnit): void { unit = u; }
export function speedUnit(): SpeedUnit { return unit; }

/** m/s to the display unit. */
export function toUnit(v: number): number { return unit === 'mph' ? v * 2.2369362920544 : v * 3.6; }
/** Display unit to m/s. */
export function fromUnit(x: number): number { return unit === 'mph' ? x / 2.2369362920544 : x / 3.6; }
export function unitLabel(): string { return unit === 'mph' ? 'mph' : 'km/h'; }
/** A speed in m/s as "123 km/h" or "76 mph". */
export function fmtSpeed(v: number): string { return `${toUnit(v).toFixed(0)} ${unitLabel()}`; }
