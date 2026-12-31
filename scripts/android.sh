#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
root="$PWD"
sdk="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
tools="$sdk/build-tools/${BUILD_TOOLS:-35.0.0}"
platform="$sdk/platforms/android-36/android.jar"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/ember-apk.XXXXXX")"
trap 'rm -rf "$scratch"' EXIT
mkdir -p "$scratch"/{classes,dex,assets,res/drawable-nodpi} dist
cp -R client shared "$scratch/assets/"
cp -R android/res/* "$scratch/res/"
sips -z 192 192 client/icon.png --out "$scratch/res/drawable-nodpi/keeper.png" >/dev/null
"$tools/aapt2" compile --dir "$scratch/res" -o "$scratch/res.zip"
"$tools/aapt2" link -I "$platform" --manifest android/AndroidManifest.xml -A "$scratch/assets" -o "$scratch/base.apk" "$scratch/res.zip"
javac -source 8 -target 8 -bootclasspath "$platform" -d "$scratch/classes" android/Keeper.java
"$tools/d8" --min-api 26 --lib "$platform" --output "$scratch/dex" "$scratch/classes/kr/ember/tide/"*.class
(cd "$scratch/dex" && /usr/bin/zip -q "$scratch/base.apk" classes.dex)
"$tools/zipalign" -f 4 "$scratch/base.apk" "$scratch/ready.apk"
key="${EMBER_DEBUG_KEY:-$HOME/.android/debug.keystore}"
if [ ! -f "$key" ]; then
    key="$scratch/temp.keystore"
    keytool -genkeypair -keystore "$key" -storepass android -keypass android -alias androiddebugkey -dname "CN=Android Debug" -keyalg RSA -keysize 2048 -validity 3650
fi
"$tools/apksigner" sign --ks "$key" --ks-key-alias androiddebugkey --ks-pass pass:android --key-pass pass:android --out "$scratch/game.apk" "$scratch/ready.apk"
"$tools/apksigner" verify --verbose "$scratch/game.apk"
"$tools/aapt2" dump badging "$scratch/game.apk" | head -n 5
unzip -Z1 "$scratch/game.apk" | grep -E 'classes.dex|client/index.html|client/game.mjs|shared/engine.mjs'
cp "$scratch/game.apk" "$root/dist/EmberTide-debug.apk"
