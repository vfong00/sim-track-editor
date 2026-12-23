/**
 * Everything that solves a stored racing line (`storedOffsets`), and nothing else: an entry point
 * for hashing, not for importing. The line store's version is a hash of this file bundled and
 * tree-shaken (`src/cli/line-code.ts`), so stored lines last until code they depend on changes.
 * A new `storedOffsets` call belongs in a function exported here (tests/line-store.test.ts checks).
 */
export { geometricLine, fastOffsets } from './race/lanes';
export { wetOffsets } from './race/wetline';
