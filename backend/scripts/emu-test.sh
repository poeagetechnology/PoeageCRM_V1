#!/usr/bin/env bash
# Runs integration tests inside the emulators and prints only test results.
# The full log is kept so the emulator is never cut off by a closed pipe.
cd "$(dirname "$0")/.." || exit 1
LOG="${TEST_LOG:-emulator-tests.log}"
npx firebase --config ../firebase.emulators.json --project demo-poeagecrm \
  emulators:exec --only auth,firestore "node scripts/run-tests.js integration $1" > "$LOG" 2>&1
status=$?
grep -v "@firebase/firestore" "$LOG" | sed -n '/Running script/,/Script exited/p'
exit $status
