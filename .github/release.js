// Which devices a release is for, and how its files get to GitHub. Used by workflows/release.yml.
// The first two places of the version are the same everywhere, the third one belongs to the device: a tag builds the devices whose
// version in the files is the tag. The numbers are never used twice, so the next fix takes the highest number of all devices + 1.
//   node .github/release.js plan      checks the versions, tells the workflow what to build
//   node .github/release.js bump      test run: made-up next versions, one for the computers and one for the TV
//   node .github/release.js publish   out/ holds what was built
// Only a pushed tag publishes. Everything else is a test run and ends in two drafts nobody else sees.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'out'), REPO = process.env.GITHUB_REPOSITORY || '';
const LIVE = process.env.GITHUB_EVENT_NAME === 'push' && /^refs\/tags\/v/.test(process.env.GITHUB_REF || '');
const APPINFO = path.join(ROOT, 'tv/app/appinfo.json'), UTIL = path.join(ROOT, 'tv/app/js/util.js'), DESK = path.join(ROOT, 'desktop/package.json');
const read = (f) => fs.readFileSync(f, 'utf8'), version = (f) => JSON.parse(read(f)).version;
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1 << 26 }).trim();
const fail = (text) => { throw new Error(text); };
const base = (v) => v.split('.').slice(0, 2).join('.');
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };

// tag: 26.5.1, found: { tv, desktop, ios: [...] }, latest: the newest release there is
function parts(tag, found, latest) {
  if (!/^\d+\.\d+\.\d+$/.test(tag)) fail(`Tag v${tag}: has to look like v26.5.1`);
  for (const v of [found.tv, found.desktop, ...found.ios]) if (base(v) !== base(tag)) fail(`Tag v${tag}: a device is on ${v}, the first two places have to be the same everywhere`);
  const res = { tv: found.tv === tag, desktop: found.desktop === tag };
  if (!res.tv && !res.desktop) fail(`Tag v${tag}: neither the TV (${found.tv}) nor the computers (${found.desktop}) have this version`);
  if (tag.endsWith('.0') && !(res.tv && res.desktop)) fail(`Tag v${tag}: a new issue is for all devices`);
  if (latest && !newer(tag, latest)) fail(`Tag v${tag}: not newer than v${latest}`);
  return res;
}
const versions = () => ({ tv: version(APPINFO), desktop: version(DESK), ios: [...new Set([...read(path.join(ROOT, 'ios/Tonalo.xcodeproj/project.pbxproj')).matchAll(/MARKETING_VERSION = "?([\d.]+)/g)].map((m) => m[1]))] });
const latestTag = () => JSON.parse(gh('api', `repos/${REPO}/releases/latest`)).tag_name;

function plan() {
  let res = { tv: true, desktop: true };
  if (LIVE) {
    const tag = process.env.GITHUB_REF_NAME.slice(1), all = gh('api', '--paginate', `repos/${REPO}/releases`, '-q', '.[]|select(.draft|not)|.tag_name').split('\n');
    // This very release may be there already: the workflow was started again
    res = parts(tag, versions(), all.filter((t) => /^v\d+\.\d+\.\d+$/.test(t) && t !== 'v' + tag).map((t) => t.slice(1)).reduce((a, b) => (newer(a, b) ? a : b)));
  }
  console.log(LIVE ? 'Release' : 'Test run', res);
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `tv=${res.tv}\ndesktop=${res.desktop}\n`);
}

function bump() {
  if (LIVE) fail('bump is for test runs only');
  const now = version(DESK), tv = version(APPINFO), [a, b, c] = (newer(tv, now) ? tv : now).split('.').map(Number);
  const set = (f, from, to) => { const text = read(f); if (!text.includes(from)) fail(`${f}: ${from} not found`); fs.writeFileSync(f, text.replace(from, to)); };
  set(DESK, `"version": "${now}"`, `"version": "${a}.${b}.${c + 1}"`);
  set(APPINFO, `"version": "${tv}"`, `"version": "${a}.${b}.${c + 2}"`);
  set(UTIL, `APP_VERSION = '${tv}'`, `APP_VERSION = '${a}.${b}.${c + 2}'`);
}

const assets = (tag) => JSON.parse(gh('release', 'view', tag, '-R', REPO, '--json', 'assets')).assets;
const isIpk = (a) => /^tonalo_.*_all\.ipk$/.test(a.name);
function verify(tag, files) {
  const there = assets(tag);
  for (const f of files) {
    const a = there.find((x) => x.name === path.basename(f));
    if (!a || a.digest !== 'sha256:' + sha(f)) fail(`${tag}: ${path.basename(f)} did not arrive intact`);
  }
  return there;
}

// In a test run it only asks GitHub whether the push would go through
function homebrew(tag) {
  const dir = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP, 'hbrepo-')), git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'inherit' });
  for (const f of fs.readdirSync(OUT)) if (f === 'apps.json' || f.endsWith('.manifest.json')) fs.copyFileSync(path.join(OUT, f), path.join(dir, f));
  git('init', '-q', '-b', 'repo');
  git('add', '.');
  git('-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com', 'commit', '-q', '-m', `Homebrew Channel: ${tag}`);
  // The token comes from the environment through gh, so it is never part of a command or an error message
  git('-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential', 'push', '-q', '-f', ...(LIVE ? [] : ['--dry-run']), `https://github.com/${REPO}.git`, 'repo');
}

// latest: the release people download from. It always holds the current files of the TV, Windows and Mac
async function publish(tag, part, latest) {
  const v = tag.slice(1), files = [];
  if (part.tv) {
    files.push(`tonalo_${v}_all.ipk`);
    const m = JSON.parse(read(path.join(OUT, fs.readdirSync(OUT).find((f) => f.endsWith('.manifest.json')))));
    if (m.version !== v || !m.ipkUrl.endsWith(`/${tag}/${files[0]}`) || m.ipkHash.sha256 !== sha(path.join(OUT, files[0]))) fail('The Homebrew manifest does not belong to the .ipk');
  }
  if (part.desktop) {
    files.push(`Tonalo-Setup-${v}.exe`, 'latest.yml', `Tonalo-${v}-mac-arm64.dmg`, `Tonalo-${v}-mac-x64.dmg`);
    const yml = read(path.join(OUT, 'latest.yml')), sum = crypto.createHash('sha512').update(fs.readFileSync(path.join(OUT, files.find((f) => f.endsWith('.exe'))))).digest('base64');
    if (!yml.includes(`version: ${v}\n`) || !yml.includes(`Tonalo-Setup-${v}.exe`) || !yml.includes(sum)) fail('latest.yml does not belong to the installer');
  }
  // Only the computers: the TV app comes along as it is
  if (!part.tv) {
    const old = assets(latest).filter(isIpk), dir = path.join(OUT, 'kept');
    if (old.length !== 1) fail(`${latest}: expected one .ipk, found ${old.length}`);
    gh('release', 'download', latest, '-R', REPO, '-p', old[0].name, '-D', dir, '--clobber');
    if ('sha256:' + sha(path.join(dir, old[0].name)) !== old[0].digest) fail('The .ipk did not arrive intact');
    files.push('kept/' + old[0].name);
  }
  const full = files.map((f) => path.join(OUT, f)), swap = !part.desktop;
  for (const f of full) if (!fs.existsSync(f)) fail(`${f} is missing`);

  let there = null;
  try { there = JSON.parse(execFileSync('gh', ['release', 'view', tag, '-R', REPO, '--json', 'isDraft'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })); } catch (e) { /* not there yet */ }
  if (there && there.isDraft) gh('release', 'delete', tag, '-R', REPO, '--yes');
  if (!there || there.isDraft) {
    // Nobody sees it before all files are there
    gh('release', 'create', tag, ...full, '-R', REPO, '--draft', ...(LIVE
      ? ['--verify-tag', '--generate-notes', '--title', tag]
      : ['--target', process.env.GITHUB_SHA, '--title', `Test ${tag}`, '--notes', 'Test run, will be deleted.']));
  }
  verify(tag, full);
  // A release with the TV app alone must not be the newest one: the Mac app would look for its update there and find none
  if (LIVE) {
    gh('release', 'edit', tag, '-R', REPO, '--draft=false', '--latest=' + !swap);
    if (latestTag() !== (swap ? latest : tag)) fail(`The newest release is now ${latestTag()}`);
  }
  if (part.tv) homebrew(tag);
  if (swap) {
    const own = full[0], old = assets(latest).filter((a) => isIpk(a) && a.name !== path.basename(own));
    gh('release', 'upload', latest, own, '-R', REPO, '--clobber');
    verify(latest, [own]);
    // TVs may still hold the old list with the old address for five minutes
    if (LIVE && old.length) await new Promise((r) => setTimeout(r, 6 * 60000));
    for (const a of old) gh('release', 'delete-asset', latest, a.name, '-R', REPO, '--yes');
  }
  for (const t of swap ? [tag, latest] : [tag]) console.log(`${t}:\n` + assets(t).map((a) => `  ${a.name} ${a.digest}`).join('\n'));
}

async function publishAll() {
  const latest = latestTag(), found = versions();
  if (LIVE) {
    const tag = process.env.GITHUB_REF_NAME;
    return publish(tag, parts(tag.slice(1), found), latest);
  }
  await publish('v' + found.desktop, { desktop: true, tv: false }, latest);
  await publish('v' + found.tv, { desktop: false, tv: true }, 'v' + found.desktop);
}

module.exports = { parts };
if (require.main === module) Promise.resolve().then(() => ({ plan, bump, publish: publishAll })[process.argv[2]]()).catch((e) => { console.error(e.message); process.exit(1); });
