#!/bin/bash
# Builds and signs the Android app (.aab for Play, .apk for side-loading) and checks both. Uploads nothing.
#   mobile-sky/android/scripts/build-release.sh <output folder>   (after mobile-sky/scripts/build-web.sh)
# Signs with ~/.marathon-sky-app/release/upload.keystore. The password is read from the file beside it into this
# process only: never printed, never copied. Build files go into the output folder and are removed at the end.
set -euo pipefail
set +x
HERE="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:?output folder}"; mkdir -p "$OUT"; OUT="$(cd "$OUT" && pwd)"
REL="$HOME/.marathon-sky-app/release"; KS="$REL/upload.keystore"; ALIAS=marathonsky
[ -f "$KS" ] || { echo "No upload key at $KS. Stop: once Play has seen a key, a new one is refused." >&2; exit 1; }
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export PATH="$JAVA_HOME/bin:$PATH"
BT="$ANDROID_HOME/build-tools/35.0.0"
trap 'rm -rf "$OUT/gradle-cache"' EXIT
cd "$HERE"
sh ./gradlew --no-daemon --max-workers=2 -Dorg.gradle.jvmargs=-Xmx1g --project-cache-dir "$OUT/gradle-cache" bundleRelease assembleRelease
NAME=$(sed -n 's/.*versionName "\(.*\)".*/\1/p' app/build.gradle)
AAB="$OUT/marathon-sky-$NAME.aab"; APK="$OUT/marathon-sky-$NAME.apk"
cp "$HERE/app/build/outputs/bundle/release/app-release.aab" "$AAB"
"$BT/zipalign" -f -p 4 "$HERE/app/build/outputs/apk/release/app-release-unsigned.apk" "$APK"
MC_PW="$(cat "$REL/upload-password.txt")"; export MC_PW
jarsigner -keystore "$KS" -storepass:env MC_PW -sigalg SHA256withRSA -digestalg SHA-256 "$AAB" "$ALIAS" > /dev/null
"$BT/apksigner" sign --ks "$KS" --ks-pass env:MC_PW --ks-key-alias "$ALIAS" "$APK"
unset MC_PW; rm -f "$APK.idsig"
"$BT/aapt2" dump badging "$APK" | grep -E "^package|sdkVersion|targetSdk|uses-permission|application-label:"
"$BT/apksigner" verify --print-certs "$APK" | grep "SHA-256"
keytool -printcert -jarfile "$AAB" | grep -E "Owner|SHA256:"
ls -la "$AAB" "$APK"
