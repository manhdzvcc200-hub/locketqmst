#!/usr/bin/env bash
set -euo pipefail
project_directory="$(cd "$(dirname "$0")" && pwd)"
output_directory="${1:-$project_directory/dist}"
mkdir -p "$output_directory"
output_directory="$(cd "$output_directory" && pwd)"
build_directory="$project_directory/build/DerivedData"
package_directory="$project_directory/build/package"
xcodebuild -project "$project_directory/LocketQMST.xcodeproj" -scheme LocketQMST \
  -configuration Release -sdk iphoneos -destination 'generic/platform=iOS' \
  -derivedDataPath "$build_directory" CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO \
  CODE_SIGN_IDENTITY='' build
app_directory="$build_directory/Build/Products/Release-iphoneos/LocketQMST.app"
test -f "$app_directory/LocketQMST"
mkdir -p "$package_directory/Payload"
# ditto updates the generated app while removing a stale staging copy only within this build directory.
if [ -d "$package_directory/Payload/LocketQMST.app" ]; then
  /bin/rm -rf "$package_directory/Payload/LocketQMST.app"
fi
/usr/bin/ditto "$app_directory" "$package_directory/Payload/LocketQMST.app"
ipa_path="$output_directory/LocketQMST-2.3.1-unsigned.ipa"
/usr/bin/ditto -c -k --keepParent "$package_directory/Payload" "$ipa_path"
unzip -t "$ipa_path"
python3 - "$ipa_path" <<'PY'
import json, plistlib, sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as archive:
    info = plistlib.loads(archive.read('Payload/LocketQMST.app/Info.plist'))
    assert info['CFBundleIdentifier'] == 'app.locketqmst.mobile'
    assert info['CFBundleShortVersionString'] == '2.3.1'
    assert info['CFBundleVersion'] == '6'
    assert not any(path.endswith(('.html','.js')) for path in archive.namelist())
    captions = json.loads(archive.read('Payload/LocketQMST.app/captions.json'))
    frames = json.loads(archive.read('Payload/LocketQMST.app/frames.json'))
    assert len({row['id'] for row in captions}) == 401 and sum(row['basic'] for row in captions) == 128
    assert sorted(len(row['windows']) for row in frames if row['windows']) == [2, 3, 4, 5, 6]
    assert sum(not row['windows'] for row in frames) == 3
    assert archive.getinfo('Payload/LocketQMST.app/LocketQMST').file_size > 0
print('Unsigned IPA verified for re-signing with KSign.')
PY

(cd "$output_directory" && shasum -a 256 "$(basename "$ipa_path")" > "$(basename "$ipa_path").sha256")
if [[ "${GITHUB_ACTIONS:-}" == true ]]; then
    bash "$project_directory/check-simulator.sh" "$output_directory" "$build_directory"
fi
