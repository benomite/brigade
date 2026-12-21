#!/bin/sh
# Runs a program with a screen (#6100): a virtual display (`xvfb-run`, when the station has it) and software GL on Linux; as it is on a Mac, whose session draws.
# It runs inside the proof's enclosure, so the display gives the program a screen and no way out. Nothing here names an engine.
if [ "$(uname)" != Darwin ] && command -v xvfb-run >/dev/null 2>&1; then
  export LIBGL_ALWAYS_SOFTWARE=1
  exec xvfb-run -a -s "-screen 0 1280x720x24 -nolisten tcp" "$@"
fi
exec "$@"
