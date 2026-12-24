#!/bin/sh
# The project's proof tool (the contract is `agents/kitchen/proof-tool.md`): a library draws no screen, so the proof is the
# tests' own summary, written as the reason the proof has no image. Run in a folder holding the base, then the head, with no network.
set -e
out=.brigade-proof
mkdir -p "$out"
if command -v make >/dev/null 2>&1 && summary=$(make -s test 2>&1); then
  reason="a library draws no screen; make test passes: $(printf '%s' "$summary" | grep -c '^ok ' || true) test program(s)"
elif command -v make >/dev/null 2>&1; then
  reason="a library draws no screen; make test fails: $(printf '%s' "$summary" | grep '^FAIL ' | head -1)"
else
  reason="a library draws no screen, and this station has no make to run the tests"
fi
printf '%s\n' "$reason" > "$out/no-display.txt"
