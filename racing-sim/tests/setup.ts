// Solved racing lines are shared between test files through the line store (src/cli/line-store.ts):
// each file used to solve the same tracks' lines again. Its version is a hash of src/core, so a
// code change never reads a line the old code solved.
import { installLineStore } from '../src/cli/line-store';

installLineStore(import.meta.url, '../src/core');
