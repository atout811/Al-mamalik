#!/bin/sh
# Usage: sh run.sh <cfg> [module]   (module: MC by default, BattleBrain for the Brain*.cfg files; runs from specs/tla)
J="$HOME/tools/tla/jdk-17.0.21.1+2-jre/bin/java"
T="$HOME/tools/tla/tla2tools.jar"
"$J" -XX:+UseParallelGC -cp "$T" tlc2.TLC -workers auto -deadlock -config "$1" -metadir "${TMPDIR:-/tmp}/tlc-$$" "${2:-MC}"
