#!/bin/bash
set -eu
cd "$(dirname "$0")/.."
scratch="$(mktemp -d "${TMPDIR:-/tmp}/ember-ios.XXXXXX")"
trap 'rm -rf "$scratch"' EXIT
mkdir -p dist
for sdk in iphonesimulator iphoneos; do
  if [ "$sdk" = iphonesimulator ]; then
    triple="$(uname -m)-apple-ios15.0-simulator"
    name=Simulator
  else
    triple="arm64-apple-ios15.0"
    name=Unsigned
  fi
  out="$scratch/$name/EmberTide.app"
  mkdir -p "$out"
  cp -R client shared "$out/"
  cp ios/Info.plist "$out/"
  /usr/libexec/PlistBuddy -c "Add :CFBundleSupportedPlatforms array" -c "Add :CFBundleSupportedPlatforms:0 string $([ "$name" = Simulator ] && echo iPhoneSimulator || echo iPhoneOS)" "$out/Info.plist"
  for scale in 2 3; do
    sips -Z "$((60*scale))" client/icon.png --out "$out/Keeper60@${scale}x.png" >/dev/null
  done
  xcrun --sdk "$sdk" swiftc -parse-as-library -swift-version 5 -target "$triple" -O -module-cache-path "$scratch/cache" -sdk "$(xcrun --sdk "$sdk" --show-sdk-path)" ios/Keeper.swift -o "$out/EmberTide"
  if [ "$name" = Simulator ]; then
    codesign --sign - --force --timestamp=none "$out"
    codesign -v "$out"
  elif codesign -d "$out/EmberTide" 2>/dev/null; then
    codesign --remove-signature "$out/EmberTide"
  fi
  file "$out/EmberTide"
  plutil -lint "$out/Info.plist"
  test -s "$out/client/index.html"
  test -s "$out/shared/engine.mjs"
  mkdir -p "dist/$name"
  ditto "$out" "dist/$name/EmberTide.app"
done
