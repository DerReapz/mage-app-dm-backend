// Runs on the emulator started by .github/workflows/backup-drill.yml. A server on
// this computer stands in for Supabase and holds a chronicle with 60 MB of maps.
// Proves that BACKUP saves all of it, byte by byte, and never reports a file as
// saved that is incomplete because the phone ran out of space.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { strFromU8, unzipSync } from 'fflate';
const { _android } = createRequire(import.meta.url)('playwright-core');

const pkg = 'com.magesheet.drill', port = 54399, MB = 1e6;
const adb = (...args) => execFileSync('adb', args, { maxBuffer: 1e9, timeout: 120000 });
const shell = (command) => adb('shell', command).toString().trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (name) => writeFileSync(`drill/${name}.png`, adb('exec-out', 'screencap -p'));
const began = Date.now();
const done = (text) => console.log(`${((Date.now() - began) / 1000).toFixed(0).padStart(4)} s  ${text}`);
async function until(what, test, seconds = 180) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(300)) { const found = await test(); if (found) return found; }
  throw Error(`Timed out: ${what}`);
}

// ── The server ────────────────────────────────────────────────────────────
const dm = { id: randomUUID(), aud: 'authenticated', role: 'authenticated', email: 'dm@example.com', user_metadata: {}, app_metadata: {} };
const chronicle = randomUUID(), map = randomUUID(), transcript = randomUUID(), pictures = new Map();
const rows = (count, make) => Array.from({ length: count }, (_, i) => ({ id: randomUUID(), session_id: chronicle, created_at: new Date(Date.UTC(2026, 0, 1, 20, 0, i)).toISOString(), ...make(i) }));
const picture = (i) => {
  const path = `/storage/v1/object/public/battlemaps/${chronicle}/library/${i}.png`;
  pictures.set(path);
  return `http://localhost:${port}${path}`;
};
const battlemap_library = rows(12, (i) => ({ name: i < 2 ? 'Tavern' : `Карта ${i}`, url: picture(i) }));
// Noise, because a detailed map cannot be compressed either.
const draw = (size) => { for (const path of pictures.keys()) pictures.set(path, randomBytes(size)); };
draw(5 * MB);
const tables = {
  game_sessions: rows(1, () => ({ id: chronicle, dm_id: dm.id, name: 'Zoë’s Reverie', invite_code: 'DRILL1', deletion_locked: false })),
  story_pages: rows(20, (i) => ({ title: `Night ${i + 1}`, position: i, content: `Rain fell on the chantry. Тихо 🌙 ${i} `.repeat(200), deleted_at: null })),
  transcripts: rows(1, () => ({ id: transcript, title: '', status: 'ended', started_at: '2026-01-01T20:00:00Z', ended_at: '2026-01-01T23:00:00Z', problem: null })),
  transcript_lines: rows(2500, (i) => ({ transcript_id: transcript, speaker: dm.id, name: 'Dee', at: new Date(Date.UTC(2026, 0, 1, 20, 0, i * 4)).toISOString(), text: `Line ${i}`, edited: false })),
  battlemaps: rows(1, () => ({ id: map, name: 'Battlemap', background_url: battlemap_library[0].url, background_locked: false })),
  battlemap_strokes: rows(2500, (i) => ({ battlemap_id: map, color: '#c8a84b', thickness: 4, points: Array.from({ length: 30 }, (_, n) => [i / 2500, n / 30]) })),
  battlemap_library,
};
createServer((request, response) => {
  const { pathname, searchParams } = new URL(request.url, 'http://localhost');
  const send = (body, type = 'application/json') => response.writeHead(200, {
    'content-type': type, 'access-control-allow-origin': '*', 'access-control-allow-methods': '*',
    'access-control-allow-headers': request.headers['access-control-request-headers'] || '*',
  }).end(body);
  if (request.method === 'OPTIONS') return send('');
  if (pictures.has(pathname)) return send(pictures.get(pathname), 'image/png');
  if (pathname === '/auth/v1/user') return send(JSON.stringify(dm));
  // Like Supabase: at most 1,000 rows at a time, in the order of their IDs.
  const found = (tables[pathname.slice('/rest/v1/'.length)] || []).filter((row) => [...searchParams].every(([column, test]) => {
    const [, how, value] = /^(eq|gt)\.(.*)$/.exec(test) || [];
    return !how || (how === 'gt' ? row[column] > value : String(row[column]) === value);
  }));
  return send(JSON.stringify(found.sort((a, b) => (a.id < b.id ? -1 : 1)).slice(0, 1000)));
}).listen(port);

// ── The phone ─────────────────────────────────────────────────────────────
let page;
const button = (name) => page.getByRole('button', { name, exact: true });
// Taps BACKUP, goes back from whatever opens for sharing and returns what the app says.
async function backup(name, meanwhile = () => {}) {
  const message = page.getByText(/^(Saved to Documents: |Backup shared|The backup was not saved)/);
  await message.waitFor({ state: 'hidden' });
  await button('BACKUP').click();
  await button('SAVING…').waitFor();
  let shared = false;
  const said = await until('the backup', async () => {
    await meanwhile();
    // The share menu, or the app for ZIP files if the phone has only one.
    const [, front = pkg] = /topResumedActivity=ActivityRecord\{\S+ u0 ([\w.]+)\//.exec(shell('dumpsys activity activities')) || [];
    if (front !== pkg) {
      await sleep(1500);
      if (!shared) shot(name);
      shared = true;
      shell('input keyevent KEYCODE_BACK');
      await sleep(1000);
    }
    return (await message.count()) && message.innerText();
  });
  shot(`${name}-after`);
  return { said, shared };
}
const inDocuments = () => shell('ls /sdcard/Documents');
const cached = () => Number(shell(`run-as ${pkg} sh -c 'cat cache/exports/*/*.zip 2>/dev/null | wc -c'`));
// The file that the app reports as saved. It has to be the one for the share menu.
function saved(said) {
  assert.match(said, /^Saved to Documents: Zoë’s Reverie - Backup \d{4}-\d\d-\d\d \d{4}\.zip$/);
  const file = said.slice('Saved to Documents: '.length);
  assert.equal(inDocuments(), file);
  const kept = adb('exec-out', `cat '/sdcard/Documents/${file}'`), shared = adb('exec-out', `run-as ${pkg} sh -c 'cat cache/exports/*/*.zip'`);
  assert.ok(kept.equals(shared), 'the file in Documents is the one for the share menu');
  return kept;
}
function clear() {
  shell('rm -f /sdcard/Documents/*.zip');
  shell(`run-as ${pkg} rm -rf cache/exports`);
}
const space = () => shell('df -k /data').split('\n').at(-1).split(/\s+/).slice(1, 4).map((kb) => kb * 1024);
// Leaves this much room for apps.
function leave(bytes) {
  shell('rm -f /data/local/tmp/full');
  const [, , free] = space();
  if (bytes < free) shell(`fallocate -l ${Math.round(free - bytes)} /data/local/tmp/full`);
}
const byId = (list) => [...list].sort((a, b) => (a.id < b.id ? -1 : 1));

mkdirSync('drill', { recursive: true });
try {
  adb('logcat', '-c');
  adb('install', '-r', 'drill/backup.apk');
  adb('reverse', `tcp:${port}`, `tcp:${port}`);
  shell(`am start -n ${pkg}/.MainActivity`);
  const [device] = await _android.devices();
  page = await (await device.webView({ pkg })).page();
  page.setDefaultTimeout(60000);
  await page.evaluate((session) => localStorage.setItem('sb-localhost-auth-token', session), JSON.stringify({
    access_token: 'drill.drill.drill', refresh_token: 'drill', token_type: 'bearer', expires_in: 360000, expires_at: Math.floor(Date.now() / 1000) + 360000, user: dm,
  }));
  await page.reload();
  await button('BACKUP').waitFor();
  done('The chronicle is on the screen.');

  const first = await backup('1-enough-space'), kept = saved(first.said);
  assert.ok(first.shared, 'the file is offered for sharing');
  writeFileSync('drill/backup.zip', kept);
  execFileSync('unzip', ['-tq', 'drill/backup.zip']);
  const files = unzipSync(kept), data = JSON.parse(strFromU8(files['backup.json']));
  assert.deepEqual(data.missing_pictures, []);
  assert.equal(data.battlemap_library.length, 12);
  for (const { url, picture: path } of data.battlemap_library) assert.ok(pictures.get(new URL(url).pathname).equals(files[path]), `${path} is identical`);
  assert.deepEqual(data.chapters, tables.story_pages);
  assert.deepEqual(byId(data.transcripts[0].lines), byId(tables.transcript_lines));
  assert.deepEqual(byId(data.battlemaps[0].strokes), byId(tables.battlemap_strokes));
  done(`All ${(kept.length / MB).toFixed(1)} MB arrive, and everything in it is identical: ${Object.keys(files).join(', ')}`);

  // Android would clear the cache by itself when space is low. Here that happens on purpose, at the end.
  shell('settings put global sys_storage_threshold_max_bytes 0');
  // Android keeps a reserve from apps. It writes to Documents itself, and may use the reserve there.
  const [size, used, free] = space(), reserve = size - used - free;
  clear();
  leave(90 * MB);
  saved((await backup('2-almost-full')).said);
  done(`With 90 MB left, a second copy still fits, because Android has a reserve of ${(reserve / MB).toFixed(0)} MB.`);

  // So only a backup that is larger than the reserve is cut short.
  clear();
  draw(5 * MB + Math.ceil(reserve / pictures.size));
  leave(90 * MB + reserve);
  const once = await backup('3-space-for-one-copy');
  // Android only tells that nothing was chosen if the share menu was there.
  assert.match(once.said, /^(Backup shared|The backup was not saved\. Try again and choose where to keep it\.)$/);
  assert.ok(once.shared, 'the file is offered for sharing');
  assert.equal(inDocuments(), '');
  done(`With space for one copy of ${(cached() / MB).toFixed(0)} MB only, it can be shared, and Documents keeps no half file.`);

  leave(30 * MB);
  const before = cached();
  const never = await backup('4-no-space');
  assert.deepEqual(never, { said: 'The backup was not saved. Is there enough space on this phone?', shared: false });
  assert.equal(inDocuments(), '');
  assert.equal(cached(), before, 'the phone gets its space back');
  done('Without enough space, the app says so and leaves nothing behind.');

  leave(Infinity);
  clear();
  draw(5 * MB);
  let cleared = false;
  const lost = await backup('5-cache-cleared', () => {
    if (cleared || cached() < 5 * MB) return;
    shell(`run-as ${pkg} sh -c 'rm cache/exports/*/*.zip'`);
    cleared = true;
  });
  assert.ok(cleared, 'the cache was cleared halfway');
  assert.deepEqual(lost, { said: 'The backup was not saved. Is there enough space on this phone?', shared: false });
  assert.equal(inDocuments(), '');
  done('If Android clears the cache halfway, the rest is not reported as saved.');

  assert.doesNotMatch(adb('logcat', '-d', '-b', 'crash').toString(), new RegExp(pkg), 'no crashes');
  assert.doesNotMatch(adb('logcat', '-d').toString(), new RegExp(`ANR in ${pkg}`));
  console.log('PASSED');
} catch (error) {
  console.error(error);
  try { shot('failed'); console.error(shell('df -k /data'), shell('ls -l /sdcard/Documents')); } catch { /* nothing to show */ }
  process.exitCode = 1;
}
writeFileSync('drill/logcat.txt', adb('logcat', '-d'));
process.exit();
