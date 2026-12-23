#!/bin/bash
# build.sh <source checkout> <out dir> : the QA build (fake database) of that checkout, made with the kit beside this file
K="$(cd "$(dirname "$0")/../../.." && pwd)"; cd "$K" && QA_SRC="$1" QA_OUT="$2" QA_MIN=1 npx vite build --config scripts/diag/signal-studio/vite.config.mjs
