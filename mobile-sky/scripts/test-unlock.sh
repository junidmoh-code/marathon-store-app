#!/bin/bash
# Tests the rules of the Face ID / fingerprint lock, both phones, with the same cases (tests/unlock-cases.txt). No phone needed.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"; T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home}"
xcrun swiftc -o "$T/rules" "$HERE/ios/MarathonSky/UnlockRules.swift" "$HERE/tests/main.swift"
"$T/rules" "$HERE/tests/unlock-cases.txt"
"$JAVA_HOME/bin/javac" -d "$T" "$HERE/android/app/src/main/java/com/marathonclub/sky/UnlockRules.java" "$HERE/tests/UnlockCases.java"
"$JAVA_HOME/bin/java" -cp "$T" com.marathonclub.sky.UnlockCases "$HERE/tests/unlock-cases.txt"
