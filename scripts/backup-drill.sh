# Builds drill/backup.apk, whose server is a stand-in on this computer instead of
# Supabase. See .github/workflows/backup-drill.yml.
set -euo pipefail
export GITHUB_REPOSITORY=${GITHUB_REPOSITORY:-DerReapz/mage-app-dm-backend} SOURCE=drill
export VITE_SUPABASE_URL=http://localhost:54399 VITE_SUPABASE_ANON_KEY=sb_publishable_drill
node -e "const f='capacitor.config.json',fs=require('fs'),c=JSON.parse(fs.readFileSync(f));c.appId='com.magesheet.drill';fs.writeFileSync(f,JSON.stringify(c))"
npm run build
npm run cap:add:android
CODE=100 node scripts/apk-release.mjs prepare mage-dm-staging-apk
# Only in this generated project: a server without encryption.
sed -i 's/<application/<application android:usesCleartextTraffic="true"/' android/app/src/main/AndroidManifest.xml
chmod +x android/gradlew
mkdir -p drill
(cd android && ./gradlew -q assembleDebug --no-daemon)
cp android/app/build/outputs/apk/debug/app-debug.apk drill/backup.apk
