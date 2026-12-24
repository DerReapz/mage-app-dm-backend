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
# Maven Central refuses GitHub's shared addresses at busy times (429 Too Many
# Requests), so this test app takes the same libraries from Google's copy of it.
cat > android/libraries.gradle <<'GRADLE'
def copy = { it.all { if (it instanceof MavenArtifactRepository && it.url.host == 'repo.maven.apache.org') it.url = 'https://maven-central.storage-download.googleapis.com/maven2/' } }
allprojects { project -> copy(project.buildscript.repositories); copy(project.repositories) }
GRADLE
(cd android && ./gradlew -q assembleDebug --no-daemon --init-script libraries.gradle)
cp android/app/build/outputs/apk/debug/app-debug.apk drill/backup.apk
