#!/usr/bin/env bash
# Сборка APK: статический экспорт Next.js → Capacitor sync → Gradle assembleDebug → public/dostavello.apk
# Требуются: JDK 17+, Android SDK (ANDROID_HOME), Node 20+.
set -euo pipefail
cd "$(dirname "$0")/.."

export JAVA_HOME="${JAVA_HOME:-/tmp/tc/jdk21}"
export ANDROID_HOME="${ANDROID_HOME:-/tmp/tc/sdk}"
export PATH="$JAVA_HOME/bin:$PATH"

echo "→ статическая сборка web-части"
rm -rf out
NEXT_EXPORT=1 npx next build
rm -f out/*.apk

[ -d android ] || npx cap add android
npx cap sync android
echo "sdk.dir=$ANDROID_HOME" > android/local.properties

echo "→ Gradle assembleDebug"
(cd android && ./gradlew --no-daemon assembleDebug)

mkdir -p public
cp android/app/build/outputs/apk/debug/app-debug.apk public/dostavello.apk
ls -lh public/dostavello.apk
