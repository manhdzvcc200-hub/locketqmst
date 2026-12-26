#!/usr/bin/env bash
# Local-only test data. No device account or publishing credentials are needed.
set -euo pipefail
project_directory="$(cd "$(dirname "$0")" && pwd)"
output="$1"
build_directory="$2"
xcodebuild -project "$project_directory/LocketQMST.xcodeproj" -scheme LocketQMST \
    -configuration Debug -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
    -derivedDataPath "$build_directory" CODE_SIGNING_ALLOWED=NO build > "$build_directory/simulator.log" 2>&1 || { tail -120 "$build_directory/simulator.log"; exit 1; }
app="$build_directory/Build/Products/Debug-iphonesimulator/LocketQMST.app"
sim="$(xcrun simctl list devices available --json | python3 -c 'import json,sys; d=json.load(sys.stdin); print(next(v["udid"] for group in d["devices"].values() for v in group if v["isAvailable"] and "iPhone" in v["name"]))')"
xcrun simctl boot "$sim" || true
trap 'xcrun simctl shutdown "$sim" || true' EXIT
xcrun simctl bootstatus "$sim" -b
xcrun simctl install "$sim" "$app"
for view in welcome 0 1 2 3 4 login; do
    SIMCTL_CHILD_QMST_SCREEN="$view" xcrun simctl launch --terminate-running-process "$sim" app.locketqmst.mobile
    sleep 3
    xcrun simctl spawn "$sim" launchctl list | grep 'app.locketqmst.mobile'
    xcrun simctl io "$sim" screenshot "$output/iOS-$view.png"
done
xcrun simctl ui "$sim" content_size accessibility-extra-extra-extra-large
SIMCTL_CHILD_QMST_SCREEN=welcome xcrun simctl launch --terminate-running-process "$sim" app.locketqmst.mobile
sleep 3
xcrun simctl io "$sim" screenshot "$output/iOS-DynamicType.png"
