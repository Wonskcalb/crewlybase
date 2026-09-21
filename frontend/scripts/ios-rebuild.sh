#!/bin/sh
# `cap sync` only updates ios/App/App/public — the already-installed
# simulator app has its own compiled copy baked in at Xcode build time.
# This does a real rebuild + fresh install so testing actually reflects
# the current code, not a stale binary.
set -e
cd "$(dirname "$0")/.."

DEVICE_ID="${1:-$(xcrun simctl list devices | grep Booted | head -1 | grep -oE '[0-9A-F-]{36}')}"
if [ -z "$DEVICE_ID" ]; then
  echo "No booted simulator and none passed as \$1." >&2
  exit 1
fi

npm run build:mobile:local
npx cap sync ios

cd ios/App
xcodebuild -project App.xcodeproj -scheme App -configuration Debug \
  -destination "platform=iOS Simulator,id=$DEVICE_ID" -derivedDataPath build

xcrun simctl uninstall "$DEVICE_ID" fr.famelart.crewlybase || true
xcrun simctl install "$DEVICE_ID" build/Build/Products/Debug-iphonesimulator/App.app
xcrun simctl launch "$DEVICE_ID" fr.famelart.crewlybase
