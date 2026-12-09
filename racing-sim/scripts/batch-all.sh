#!/usr/bin/env bash
# Batch every example scenario at once, one process each, each on its share of the cores (worker
# threads). Before the speed pass (2026-11-29) a batch of five took ~30 min one after another and
# 8.5 min side by side on a 6-core Mac.
#   scripts/batch-all.sh [runs] [baseline-dir] [out-dir] [save-dir]
# With a baseline dir (e.g. baselines/phase-d): the scenarios it has baselines for, each compared
# against its own. Without: the five the phases measure. Runs a bundle of the CLI built at the
# start, with copies of scenarios/ and baselines/, so editing them or the code while it runs
# doesn't change the result.
set -e
cd "$(dirname "$0")/.."
RUNS=${1:-16}; BASE=${2:-}; OUT=${3:-$(mktemp -d)}; SAVE=${4:-}
mkdir -p "$OUT"
[ -n "$SAVE" ] && mkdir -p "$SAVE" && SAVE=$(cd "$SAVE" && pwd)
SNAP=$(mktemp -d)
cp -R scenarios baselines "$SNAP"/
npx esbuild src/cli/sim.ts --bundle --platform=node --format=esm --log-level=warning --outfile="$SNAP/sim.mjs"
if [ -n "$BASE" ]; then LIST=$(cd "$BASE" && ls *.json | sed 's/\.json$//')
else LIST="f1-constructors-monza f1-constructors-yas gt3-laguna-seca mx5-cup-laguna-seca safety-car-yas"; fi
# Each batch spreads its seeds over worker threads: the cores shared between the batches.
# RACING_SIM_JOBS caps the cores used: past it, batches wait their turn.
COUNT=$(echo $LIST | wc -w); CORES=${RACING_SIM_JOBS:-$(nproc)}; JOBS=$(( CORES / COUNT )); [ "$JOBS" -lt 1 ] && JOBS=1
RUNNING=0
for name in $LIST; do
  if [ "$RUNNING" -ge "$CORES" ]; then wait -n; RUNNING=$((RUNNING - 1)); fi
  RUNNING=$((RUNNING + 1))
  (cd "$SNAP" && node sim.mjs batch "scenarios/$name.json" --runs "$RUNS" --jobs "$JOBS" ${BASE:+--baseline "$BASE/$name.json"} ${SAVE:+--save-to "$SAVE/$name.json"} > "$OUT/$name.txt" 2>&1) &
done
wait
rm -rf "$SNAP"
for f in "$OUT"/*.txt; do echo "== $(basename "$f" .txt)"; sed -n '/Per race/p;/Against/,$p' "$f"; done
echo "(full output in $OUT)"
