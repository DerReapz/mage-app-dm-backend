// Lets an installed app find and install newer APKs. Used by the Build APK workflow.
//   prepare <channel>            after "cap add android": adds AppUpdates to the project
//   package <apk> <name> <out>   writes the files that belong on the update branch
// Channel is also the name of the update branch.
// Keep this file identical in the player and DM apps.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { appendFileSync, copyFileSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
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
  const { GITHUB_REPOSITORY: repo, GITHUB_SHA: source } = process.env;
  if (!repo || !source) throw Error('Set GITHUB_REPOSITORY and GITHUB_SHA');
  replace(gradle, 'versionName "1.0"', `versionName "${version}"`);
  // Android only installs a higher code over the current app. Minutes since 1970
  // always rise, whichever workflow or branch builds the app.
  replace(gradle, 'versionCode 1\n', `versionCode ${Math.floor(Date.now() / 60000)}\n`);
  replace(`${main}/AndroidManifest.xml`, '</manifest>',
    '    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />\n</manifest>');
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
  const expected = readFileSync('native-android/signing-cert.sha256', 'utf8').trim();
  if (!/^[0-9a-f]{64}$/.test(expected) || !signer.includes(`SHA-256 digest: ${expected}`))
    throw Error('The APK is not signed with the permanent Mage key, so phones would refuse it as an update');
  const file = `${name}-${code}.apk`;
  mkdirSync(out, { recursive: true });
  copyFileSync(apk, join(out, file));
  writeFileSync(join(out, 'apk.json'), JSON.stringify({
    channel, source, code, version, file, sha256: createHash('sha256').update(readFileSync(apk)).digest('hex'),
  }) + '\n');
} else throw Error('Use prepare or package');
