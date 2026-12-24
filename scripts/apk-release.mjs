// Lets an installed app find and install newer APKs. Used by the Build APK workflow.
//   prepare <channel>            after "cap add android": adds AppUpdates to the project
//   package <apk> <name> <out>   checks the signature and describes the APK in <out>/apk.json
// Run it inside a checkout of the version being built, which can be older than this
// file. CODE is the Android version code and SOURCE the commit of that checkout.
// Channel is also the name of the update tag.
// Keep this file identical in the player and DM apps.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const main = 'android/app/src/main';
const gradle = 'android/app/build.gradle';
const { version } = JSON.parse(readFileSync('package.json'));
const [command, ...args] = process.argv.slice(2);

function replace(file, from, to) {
  const before = readFileSync(file, 'utf8');
  if (before.split(from).length !== 2) throw Error(`Expected one ${from} in ${file}`);
  writeFileSync(file, before.replace(from, () => to));
}

if (command === 'prepare') {
  const [channel] = args;
  if (!/^mage-[a-z-]+-apk$/.test(channel)) throw Error('Unknown channel');
  const { GITHUB_REPOSITORY: repo, SOURCE: source, CODE: code } = process.env;
  if (!repo || !source || !/^\d+$/.test(code)) throw Error('Set GITHUB_REPOSITORY, SOURCE and CODE');
  replace(gradle, 'versionName "1.0"', `versionName "${version}"`);
  replace(gradle, 'versionCode 1\n', `versionCode ${code}\n`);
  replace(`${main}/AndroidManifest.xml`, '</manifest>',
    '    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />\n</manifest>');
  if (existsSync('native-android/RecoveryActivity.java')) replace(`${main}/AndroidManifest.xml`, '</application>',
    '    <activity android:name=".RecoveryActivity" android:exported="false" android:theme="@style/AppTheme.NoActionBar" />\n    </application>');
  if (existsSync('native-android/RecorderService.java')) {
    replace(`${main}/AndroidManifest.xml`, '</application>',
      '    <service android:name=".RecorderService" android:exported="false" android:foregroundServiceType="microphone" />\n    </application>');
    replace(`${main}/AndroidManifest.xml`, '</manifest>',
      ['RECORD_AUDIO', 'FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_MICROPHONE', 'POST_NOTIFICATIONS', 'WAKE_LOCK']
        .map((name) => `    <uses-permission android:name="android.permission.${name}" />\n`).join('') +
      '    <uses-feature android:name="android.hardware.microphone" android:required="false" />\n</manifest>');
  }
  mkdirSync(`${main}/assets`, { recursive: true });
  writeFileSync(`${main}/assets/mage-apk.json`, JSON.stringify({
    channel, source, feed: `https://raw.githubusercontent.com/${repo}/${channel}/`,
  }));
  const java = readdirSync(`${main}/java`, { recursive: true }).find((f) => f.endsWith('MainActivity.java'));
  const folder = join(java, '..');
  const id = folder.replaceAll('/', '.');
  const tests = join('android/app/src/test/java', folder);
  mkdirSync(tests, { recursive: true });
  for (const file of readdirSync('native-android').filter((f) => f.endsWith('.java'))) {
    writeFileSync(join(file.endsWith('Test.java') ? tests : join(`${main}/java`, folder), file),
      readFileSync(`native-android/${file}`, 'utf8').replaceAll('__PACKAGE__', id));
  }
  appendFileSync(gradle, readFileSync('native-android/test.gradle'));
} else if (command === 'package') {
  const [apk, name, out] = args;
  const code = Number(readFileSync(gradle, 'utf8').match(/versionCode (\d+)/)[1]);
  const { channel, source } = JSON.parse(readFileSync(`${main}/assets/mage-apk.json`));
  const signer = execFileSync(join(process.env.BUILD_TOOLS, 'apksigner'), ['verify', '--print-certs', apk], { encoding: 'utf8' });
  const expected = readFileSync(new URL('../native-android/signing-cert.sha256', import.meta.url), 'utf8').trim();
  if (!/^[0-9a-f]{64}$/.test(expected) || !signer.includes(`SHA-256 digest: ${expected}`))
    throw Error('The APK is not signed with the permanent Mage key, so phones would refuse it as an update');
  const file = `${name}-${code}.apk`;
  mkdirSync(out, { recursive: true });
  copyFileSync(apk, join(out, file));
  writeFileSync(join(out, 'apk.json'), JSON.stringify({
    channel, source, code, version, build: Number(process.env.STAMP), file, sha256: createHash('sha256').update(readFileSync(apk)).digest('hex'),
  }) + '\n');
} else throw Error('Use prepare or package');
