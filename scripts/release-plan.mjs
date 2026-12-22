// Decides what an APK release builds, and which older version it can go back to.
//   plan                       prints the plan and writes it to GITHUB_OUTPUT
//   combine <dir> <out>        joins the built APKs into the files for the update branch
//   pair <out>                 waits until the other app is ready for the same rollback
// apk.json    the live release; `recovery` is the version before it, rebuilt with
//             the next version code; phones below `minimum` must update
// releases.json   past versions and their commits, newest first
// Keep this file identical in the player and DM apps.
import { execFileSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const HISTORY = 20;

// `web` is the newest interface update, which can be newer than the live APK.
export function plan({ sha, version, code, run, live, history = [], web, rollback, recover }) {
  let current = live && { version: live.version, source: live.source };
  if (current && web && web.build > (live.build || 0)) current = { version: web.version, source: web.source };
  const known = current ? [current, ...history.filter((r) => r.version !== current.version)] : history;
  const find = (wanted) => {
    const found = known.find((r) => r.version === wanted);
    if (!found) throw Error(`Version ${wanted} is not a past release. Choose from: ${known.map((r) => r.version).join(', ') || 'none yet'}`);
    return found;
  };
  const past = live ? Math.max(live.code, live.recovery?.code || 0) : 0;
  if (code <= past) throw Error('A release was just published. Try again in a few minutes.');
  if (rollback) {
    const target = find(rollback);
    return { build: [{ variant: 'release', ...target, code, stamp: run }], check: current.source, minimum: code,
      releases: known.slice(0, HISTORY), rollback };
  }
  const older = recover === 'none' ? null : recover ? find(recover)
    : known.find((r) => r.source !== sha) || null;
  const build = [{ variant: 'release', version, source: sha, code, stamp: run }];
  // The interface update from this same commit has its own, slightly higher run
  // number. The recovery build is stamped above it, so it is not offered there.
  if (older) build.push({ variant: 'recovery', ...older, code: code + 1, stamp: run + 1e6 });
  return { build, check: sha, minimum: live?.minimum || 0, rollback: '',
    releases: [{ version, source: sha }, ...known.filter((r) => r.version !== version)].slice(0, HISTORY) };
}

export function combine({ release, recovery, minimum, releases }) {
  const apk = { ...release };
  if (minimum) apk.minimum = minimum;
  if (recovery) apk.recovery = { code: recovery.code, version: recovery.version, file: recovery.file, sha256: recovery.sha256 };
  return { apk, releases };
}

// The other app counts as ready once its rollback to the same version is waiting
// or already live. Codes are minutes, so an abandoned rollback stops counting.
export function partnerReady({ version, now, next, live }) {
  return [next, live].some((r) => r?.version === version && r.minimum === r.code && now - r.code < 120);
}

const PLAYER = 'self-attempt-maging-app', DM = 'mage-app-dm-backend';
export const partners = (channel) => (channel === 'mage-dm-staging-apk'
  ? [{ repo: PLAYER, channel: 'mage-player-staging-apk' }, { repo: PLAYER, channel: 'mage-player-public-apk', optional: true }]
  : [{ repo: DM, channel: 'mage-dm-staging-apk' }]);

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const attempt = (fn) => { try { return fn(); } catch { return null; } };
const onBranch = (branch, file) => attempt(() => JSON.parse(git('show', `refs/remotes/origin/${branch}:${file}`)));
const minutes = () => Math.floor(Date.now() / 60000);

function newestWeb(branch, live) {
  if (!branch || !live) return null;
  const { GITHUB_SHA: sha } = process.env;
  const commits = attempt(() => git('log', '-10', '--format=%H', `refs/remotes/origin/${branch}`))?.split('\n') || [];
  for (const commit of commits) {
    const { source, version: build } = JSON.parse(git('show', `${commit}:latest.json`));
    if (source === sha) continue; // This release's own interface update.
    if (attempt(() => git('merge-base', '--is-ancestor', live.source, source)) === null) return null;
    return { source, build, version: JSON.parse(git('show', `${source}:package.json`)).version };
  }
  return null;
}

async function remote(repo, branch, file) {
  const { GITHUB_REPOSITORY_OWNER: owner, GH_TOKEN: token } = process.env;
  const reply = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${file}?ref=${branch}`, {
    headers: { accept: 'application/vnd.github.raw+json', authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000),
  });
  if (reply.status === 404) return null;
  if (!reply.ok) throw Error(`GitHub answered ${reply.status}`);
  return reply.json();
}

async function main([command, ...args]) {
  const { CHANNEL: channel, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary } = process.env;
  if (command === 'plan') {
    const live = onBranch(channel, 'apk.json');
    const marker = process.env.MARKER ? readFileSync(process.env.MARKER, 'utf8') : '';
    const result = plan({
      sha: process.env.GITHUB_SHA, version: JSON.parse(readFileSync('package.json')).version, code: minutes(),
      run: Number(process.env.GITHUB_RUN_ID), live, history: onBranch(channel, 'releases.json') || [],
      web: newestWeb(process.env.WEB, live), rollback: process.env.ROLLBACK?.trim(),
      recover: marker.match(/^recovery (\S+)$/m)?.[1],
    });
    console.log(JSON.stringify(result, null, 2));
    if (output) appendFileSync(output, `plan=${JSON.stringify(result)}\n`);
    if (summary) appendFileSync(summary, `Building ${result.build.map((b) => `${b.version} (${b.variant})`).join(' and ')}.\n\nVersions you can roll back to: ${result.releases.map((r) => r.version).join(', ')}\n`);
  } else if (command === 'combine') {
    const [dir, out] = args;
    const { minimum, releases } = JSON.parse(process.env.PLAN);
    const read = (variant) => existsSync(join(dir, variant)) ? JSON.parse(readFileSync(join(dir, variant, 'apk.json'))) : null;
    const release = read('release'), recovery = read('recovery');
    mkdirSync(out, { recursive: true });
    copyFileSync(join(dir, 'release', release.file), join(out, release.file));
    if (recovery) copyFileSync(join(dir, 'recovery', recovery.file), join(out, recovery.file));
    // A link that never changes, for a phone whose app cannot open at all.
    const spare = recovery ? ['recovery', recovery] : ['release', release];
    copyFileSync(join(dir, spare[0], spare[1].file), join(out, 'Mage-Recovery.apk'));
    const files = combine({ release, recovery, minimum, releases });
    writeFileSync(join(out, 'apk.json'), JSON.stringify(files.apk) + '\n');
    writeFileSync(join(out, 'releases.json'), JSON.stringify(files.releases) + '\n');
  } else if (command === 'pair') {
    const mine = JSON.parse(readFileSync(join(args[0], 'apk.json')));
    const others = [];
    for (const p of partners(channel)) {
      const past = p.optional && await remote(p.repo, p.channel, 'releases.json');
      if (!p.optional || past?.some((r) => r.version === mine.version)) others.push(p);
    }
    for (const until = Date.now() + 45 * 60000; ;) {
      const waiting = [];
      for (const p of others) {
        try {
          const [next, live] = await Promise.all([remote(p.repo, p.channel + '-next', 'apk.json'), remote(p.repo, p.channel, 'apk.json')]);
          if (!partnerReady({ version: mine.version, now: minutes(), next, live })) waiting.push(p.channel);
        } catch (error) { waiting.push(`${p.channel} (${error.message})`); }
      }
      if (!waiting.length) return console.log('Both apps are ready.');
      if (Date.now() > until) throw Error(`Nothing was changed. The same rollback did not become ready in: ${waiting.join(', ')}. Run it in both repositories.`);
      console.log(`Waiting for ${waiting.join(', ')}`);
      await new Promise((r) => setTimeout(r, 20000));
    }
  } else throw Error('Use plan, combine or pair');
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await main(process.argv.slice(2));
