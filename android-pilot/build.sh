#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${ANDROID_HOME:?Set ANDROID_HOME to Android SDK with platform 35 and build-tools 35.0.0}"
SDK="$ANDROID_HOME/platforms/android-35/android.jar"
BT="$ANDROID_HOME/build-tools/35.0.0"
: "${PILOT_KEYSTORE:?Set PILOT_KEYSTORE to a private debug keystore outside this repository}"
: "${PILOT_STOREPASS:?Set PILOT_STOREPASS}"
output="${1:-../VINK_Track_Android_Pilot.apk}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
VITE_ANDROID_PILOT=true npx vite build --outDir "$work/web" --emptyOutDir
"$BT/aapt2" compile --dir android-pilot/res -o "$work/res.zip"
"$BT/aapt2" link -I "$SDK" --manifest android-pilot/AndroidManifest.xml --min-sdk-version 23 --target-sdk-version 35 --version-code 23 --version-name 0.2.3 -o "$work/base.apk" "$work/res.zip"
mkdir "$work/classes" "$work/dex" "$work/pack"
if command -v javac >/dev/null; then
  javac -encoding UTF-8 -source 8 -target 8 -classpath "$SDK" -d "$work/classes" android-pilot/src/com/vinkgroup/track/pilot/MainActivity.java
elif [ -n "${ECJ_JAR:-}" ]; then
  java -jar "$ECJ_JAR" -encoding UTF-8 -source 8 -target 8 -bootclasspath "$SDK" -classpath "$SDK" -d "$work/classes" android-pilot/src/com/vinkgroup/track/pilot/MainActivity.java
else
  echo "Install JDK javac or provide ECJ_JAR" >&2; exit 1
fi
python3 - "$work/classes.jar" "$work/classes" <<'PY2'
import zipfile,sys,pathlib
base,root=sys.argv[1],pathlib.Path(sys.argv[2])
with zipfile.ZipFile(base,'w',compression=zipfile.ZIP_DEFLATED) as z:
 for p in root.rglob('*.class'): z.write(p,p.relative_to(root).as_posix())
PY2
"$BT/d8" --lib "$SDK" --min-api 23 --output "$work/dex" "$work/classes.jar"
mkdir -p "$work/pack/assets/public"
cp -R "$work/web/." "$work/pack/assets/public/"
cp "$work/dex/classes.dex" "$work/pack/"
python3 - "$work/base.apk" "$work/pack" <<'PY2'
import zipfile,sys,pathlib
base,root=sys.argv[1],pathlib.Path(sys.argv[2])
with zipfile.ZipFile(base,'a',compression=zipfile.ZIP_DEFLATED) as z:
 for p in root.rglob('*'):
  if p.is_file(): z.write(p,p.relative_to(root).as_posix())
PY2
"$BT/zipalign" -p -f 4 "$work/base.apk" "$work/aligned.apk"
"$BT/apksigner" sign --ks "$PILOT_KEYSTORE" --ks-pass env:PILOT_STOREPASS --key-pass env:PILOT_STOREPASS --ks-key-alias androiddebugkey --out "$output" "$work/aligned.apk"
"$BT/apksigner" verify --verbose --print-certs "$output"
"$BT/aapt2" dump badging "$output" | sed -n '1,12p'
