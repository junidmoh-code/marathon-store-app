#!/bin/bash
# build.sh <source checkout> <out dir> : the QA build (fake database) of that checkout, made with the kit beside this file
[ $# -eq 2 ] && [ -d "$1" ] || { echo "usage: build.sh <source checkout> <out dir>" >&2; exit 2; }
mkdir -p "$2"; S="$(cd "$1" && pwd)"; O="$(cd "$2" && pwd)"
[ -e "$O/package.json" ] || [ -e "$O/.git" ] && { echo "the out dir is a source checkout: choose an empty folder" >&2; exit 2; }
K="$(cd "$(dirname "$0")/../../.." && pwd)"; cd "$K" && QA_SRC="$S" QA_OUT="$O" QA_MIN=1 npx vite build --config scripts/diag/signal-studio/vite.config.mjs
