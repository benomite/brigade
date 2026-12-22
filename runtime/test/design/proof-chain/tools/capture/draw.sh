#!/bin/sh
# The sample project's proof tool, `capture`: draws the app with a real browser (draw.mjs).
exec node "$(dirname "$0")/draw.mjs" "$@"
