#!/bin/bash
# Makes the app that people download. Needs HEARTH_KEYSTORE and HEARTH_KEYPASS; the key is not in the repository.
# release.sh <number> <name> [what is new]
set -e; cd "$(dirname "$0")"; [ -f "$HEARTH_KEYSTORE" ] || { echo "The key is missing"; exit 1; }
sed -i "s/versionCode = [0-9]*; versionName = \"[^\"]*\"/versionCode = $1; versionName = \"$2\"/" app/build.gradle.kts
gradle --no-daemon -q :app:assembleRelease; mkdir -p ../public/app; cp app/build/outputs/apk/release/app-release.apk ../public/app/hearth.apk
node -e 'const fs=require("fs"),f="../public/app/";fs.writeFileSync(f+"version.json",JSON.stringify({code:+process.argv[1],name:process.argv[2],size:fs.statSync(f+"hearth.apk").size,...(process.argv[3]?{what:process.argv[3]}:{})})+"\n")' "$1" "$2" "$3"; cat ../public/app/version.json
