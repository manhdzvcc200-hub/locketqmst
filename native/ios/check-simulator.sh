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
xcrun simctl ui "$sim" appearance dark
xcrun simctl ui "$sim" content_size large
for view in verify welcome 0 gallery search 1 2 3 4 5 login ptb ptb-preview ptb-result frames captions editor recipients chat viewer streak rollcall activity profile mine story recap visits pinned byday profile-tools notice notice-sheet banner; do
    SIMCTL_CHILD_QMST_SCREEN="$view" xcrun simctl launch --terminate-running-process "$sim" app.locketqmst.mobile
    if [[ "$view" == verify ]]; then
        container="$(xcrun simctl get_app_container "$sim" app.locketqmst.mobile data)"
        for n in {1..70}; do
            if [[ -s "$container/tmp/qmst-results.txt" ]]; then break; fi
            sleep 1
        done
    else
        sleep 3
    fi
    xcrun simctl spawn "$sim" launchctl list | grep 'app.locketqmst.mobile'
    if [[ "$view" == verify ]]; then
        test -s "$container/tmp/qmst-results.txt"
        cp "$container/tmp/qmst-results.txt" "$output/iOS-checks.txt"
    else
        xcrun simctl io "$sim" screenshot "$output/iOS-$view.png"
    fi
done
# The banner screen is still open. Changing the OS setting must repaint it in place.
xcrun simctl ui "$sim" appearance light
sleep 2
xcrun simctl io "$sim" screenshot "$output/iOS-Light-banner.png"
for view in welcome 0 search 1 2 3 4 5 login ptb ptb-preview ptb-result frames captions editor recipients chat viewer story notice notice-sheet; do
    SIMCTL_CHILD_QMST_SCREEN="$view" xcrun simctl launch --terminate-running-process "$sim" app.locketqmst.mobile
    sleep 3
    xcrun simctl spawn "$sim" launchctl list | grep 'app.locketqmst.mobile'
    xcrun simctl io "$sim" screenshot "$output/iOS-Light-$view.png"
done
# A launch argument overrides defaults only for that process. No settings are persisted.
SIMCTL_CHILD_QMST_SCREEN=welcome xcrun simctl launch --terminate-running-process "$sim" app.locketqmst.mobile -qmst.appearance dark
sleep 3
xcrun simctl io "$sim" screenshot "$output/iOS-Manual-dark.png"
xcrun simctl ui "$sim" appearance dark
SIMCTL_CHILD_QMST_SCREEN=welcome xcrun simctl launch --terminate-running-process "$sim" app.locketqmst.mobile -qmst.appearance light
sleep 3
xcrun simctl io "$sim" screenshot "$output/iOS-Manual-light.png"
xcrun simctl ui "$sim" content_size accessibility-extra-extra-extra-large
for view in welcome 0 search 2 4 5 login notice-sheet banner; do
    SIMCTL_CHILD_QMST_SCREEN="$view" xcrun simctl launch --terminate-running-process "$sim" app.locketqmst.mobile
    sleep 3
    xcrun simctl io "$sim" screenshot "$output/iOS-DynamicType-$view.png"
done
