// Releases what is on dev: raises the version, writes CHANGELOG.md, merges dev into main and
// publishes a GitHub release. Needs only Node, Git and a logged-in gh. See docs/hosting.md.
//
// Everything it needs to finish a release that broke off is in Git and on GitHub:
// the commit "Release v<version>" on dev, whether main has it, and whether the release exists.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const root = fileURLToPath(new URL('..', import.meta.url));
const live = 'https://virtualarenas.com/lightshow/';
const usage = `node scripts/release.mjs [patch|minor|major]           ask in the terminal
node scripts/release.mjs [patch|minor|major] --plan [--notes <file>]    only show the plan
node scripts/release.mjs [patch|minor|major] --release <dev> --main <main> --confirm <fingerprint> [--notes <file>]
                                                       release the plan that was shown`;

class Stop extends Error {}
const stop = message => { throw new Stop(message); };

const run = (command, args, cwd) => execFileSync(command, args,
  {cwd, encoding:'utf8', stdio:['ignore','pipe','pipe'], maxBuffer:64 << 20});
let scratch, checkout;
// core.autocrlf: on Windows too, the scratch checkout has the line endings that are in the repo.
const git = (...args) => run('git', ['-c','core.autocrlf=false', ...args], checkout || root).trim();
const gh = (...args) => run('gh', args, checkout || root).trim();
const has = (ancestor, commit) => {
  try { git('merge-base','--is-ancestor',ancestor,commit); return true; }
  catch (error) { if (error.status === 1) return false; throw error; }
};
function fetch() {
  git('fetch','--quiet','origin','+refs/heads/dev:refs/remotes/origin/dev','+refs/heads/main:refs/remotes/origin/main');
  return {dev:git('rev-parse','origin/dev'), main:git('rev-parse','origin/main')};
}
function unmoved(shown, now) {
  for (const branch of ['dev','main'])
    if (now[branch] !== shown[branch])
      stop(branch+' moved since the plan was shown: it was '+shown[branch]+', it is '+now[branch]+
        '. Nothing more was done. Run it again for a new plan.');
}

// The version, in the three places it is saved.
const read = file => readFileSync(join(checkout, file), 'utf8');
const write = (file, text) => writeFileSync(join(checkout, file), text);
const meta = /(<meta name="app-version" content=")([^"]*)(">)/;
const rcNumbers = /^((?:FILEVERSION|PRODUCTVERSION) )([\d,]+)/gm;
const rcStrings = /(VALUE "(?:FileVersion|ProductVersion)", ")([^"]*)(")/g;
function changelog() {
  let text = '';
  try { text = read('CHANGELOG.md'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const [, ...entries] = text.split(/^## /m);
  const newest = entries[0]?.match(/^(\S+).*\n([\s\S]*)/);
  return {entries, version:newest?.[1], notes:newest?.[2].trim()};
}
function savedVersion() {
  const version = read('web/index.html').match(meta)?.[2];
  const rc = read('src/luma.rc');
  const found = [...rc.matchAll(rcNumbers)].map(match => match[2].replace(/,0$/,'').replaceAll(',','.'))
    .concat([...rc.matchAll(rcStrings)].map(match => match[2]));
  const newest = changelog().version;
  if (!/^\d+\.\d+\.\d+$/.test(version) || found.length !== 4 || found.some(other => other !== version) ||
      newest && newest !== version)
    stop('The versions on dev differ: web/index.html has '+version+', src/luma.rc '+found.join(' ')+
      ', CHANGELOG.md '+(newest || 'none')+'. Make them match first.');
  return version;
}
function raise(version, kind) {
  const [major, minor, patch] = version.split('.').map(Number);
  return kind === 'major' ? (major+1)+'.0.0' : kind === 'minor' ? major+'.'+(minor+1)+'.0'
    : major+'.'+minor+'.'+(patch+1);
}
function writeVersion(version, notes) {
  write('web/index.html', read('web/index.html').replace(meta, (_, before, old, after) => before+version+after));
  write('src/luma.rc', read('src/luma.rc')
    .replace(rcNumbers, (_, name) => name+version.replaceAll('.',',')+',0')
    .replace(rcStrings, (_, before, old, after) => before+version+after));
  const {entries} = changelog();
  if (entries[0]?.startsWith(version+' ')) entries.shift(); // the same release, started before
  const date = new Date().toLocaleDateString('sv-SE'); // year-month-day, here
  write('CHANGELOG.md', '# Changelog\n\n## '+version+' - '+date+'\n\n'+notes+'\n'+
    (entries.length ? '\n## '+entries.join('## ') : ''));
}

// Titles of the pull requests merged into dev whose commit is in the range, oldest first.
function pullRequests(range) {
  const commits = git('rev-list','--reverse',range).split('\n');
  const merged = JSON.parse(gh('pr','list','--base','dev','--state','merged','--limit','1000',
    '--json','number,title,url,mergeCommit'));
  const byCommit = new Map(merged.map(pr => [pr.mergeCommit?.oid, pr]));
  return commits.flatMap(commit => byCommit.get(commit) || [])
    .map(pr => '- '+pr.title+' ([#'+pr.number+']('+pr.url+'))');
}
// The newest release commit on dev, if any.
function lastRelease() {
  const log = git('log','--format=%H %s','--grep=^Release v','origin/dev');
  const found = log.match(/^(\w+) Release v(\d+\.\d+\.\d+)$/m);
  return found && {commit:found[1], version:found[2]};
}
function releaseUrl(version) {
  try { return JSON.parse(gh('release','view','v'+version,'--json','url')).url; }
  catch (error) { if (/release not found/.test(error.stderr)) return; throw error; }
}

function testWeb() {
  const env = {...process.env};
  delete env.NODE_TEST_CONTEXT; // set when the release tests run this script
  try {
    execFileSync(process.execPath, ['--test','tests/sequence.test.mjs','tests/version.test.mjs'],
      {cwd:checkout, env, encoding:'utf8', stdio:'pipe'});
  } catch (error) {
    stop(error.stdout+error.stderr+'\nThe web tests fail on dev. Nothing was released.');
  }
}

// What a release would do now. Changes nothing.
function makePlan(kind, shown) {
  const at = fetch();
  if (shown) unmoved(shown, at);
  git('worktree','add','--quiet','--detach',join(scratch, 'dev'),at.dev);
  checkout = join(scratch, 'dev');
  const last = lastRelease();
  const url = last && releaseUrl(last.version);
  const pending = last && !url ? last : undefined;
  if (pending && kind && raise(versionAt(pending.commit+'~'), kind) !== pending.version)
    stop('The release of v'+pending.version+' has started. Run it again without "'+kind+'" to finish it.');

  if (pending && has(pending.commit, at.main)) {
    // Merged, not published. The merge commit is the oldest one on main that has the release commit.
    let merge;
    for (const commit of git('rev-list','--first-parent',at.main).split('\n')) {
      if (!has(pending.commit, commit)) break;
      merge = commit;
    }
    git('checkout','--quiet','--detach',merge);
    return {...at, version:pending.version, notes:changelog().notes, merge};
  }

  const fresh = git('rev-list',at.main+'..'+at.dev);
  if (!fresh) stop('Nothing new on dev.'+(url ? ' v'+last.version+' is released: '+url : ''));
  testWeb();
  const saved = savedVersion();
  if (!pending) return {...at, version:raise(saved, kind), notes:pullRequests(at.main+'..'+at.dev).join('\n')
    || '- No pull requests.'};
  // Pushed to dev, not merged. Keep the list, and add what reached dev since.
  const added = pullRequests(pending.commit+'..'+at.dev);
  return {...at, version:pending.version, notes:[changelog().notes, ...added].join('\n'), started:true};
}
function versionAt(commit) {
  return git('show',commit+':web/index.html').match(meta)[2];
}

// Publication can change the next action without moving either ref.
function fingerprint({dev, main, version, started, merge, notes}) {
  const action = merge ? 'publish' : started ? 'resume' : 'start';
  return createHash('sha256').update(JSON.stringify([dev, main, version, action, merge, notes])).digest('hex');
}
function show(plan) {
  console.log('\nRelease v'+plan.version+
    (plan.merge ? ' is merged into main. It only needs to be published.' :
     plan.started ? ' has started. It goes on where it broke off.' : '')+
    '\ndev:  '+plan.dev+'\nmain: '+plan.main+(plan.merge ? '\ntarget: '+plan.merge : '')+'\n\n'+plan.notes+'\n');
}
function readNotes(file) {
  const data = readFileSync(file);
  // Windows editors and PowerShell may add a byte order mark, or write UTF-16.
  const notes = new TextDecoder(data[0] === 0xff && data[1] === 0xfe ? 'utf-16le' : 'utf-8')
    .decode(data).replace(/\r\n/g,'\n').trim();
  if (!notes || /^## /m.test(notes)) stop('The changelist in '+file+' is empty or has a "## " heading.');
  return notes;
}
async function ask(plan) {
  const input = createInterface({input:process.stdin});
  const lines = input[Symbol.asyncIterator]();
  const answer = async question => {
    process.stdout.write(question);
    return ((await lines.next()).value ?? '').trim().toLowerCase();
  };
  try {
    for (;;) {
      show(plan);
      const choice = await answer('Release it? [y]es, '+(plan.merge ? '' : '[e]dit the list, ')+'[n]o: ');
      if (choice === 'y' || choice === 'yes') return;
      if (plan.merge || choice !== 'e' && choice !== 'edit') stop('Stopped. Nothing was released.');
      const file = join(scratch, 'changelist.md');
      writeFileSync(file, plan.notes+'\n');
      await answer('Edit this file, save it, then press Enter:\n'+file+'\n');
      plan.notes = readNotes(file);
    }
  } finally {
    input.close();
  }
}

// A Hermes chat has no Git identity of its own. Then the gh account signs the release commit.
function identity() {
  try { git('-c','user.useConfigOnly=true','var','GIT_COMMITTER_IDENT'); return []; }
  catch {
    const user = JSON.parse(gh('api','user'));
    return ['-c','user.name='+(user.name || user.login),
      '-c','user.email='+user.id+'+'+user.login+'@users.noreply.github.com'];
  }
}
function publish(plan) {
  const notesFile = join(scratch, 'notes.md');
  writeFileSync(notesFile, plan.notes+'\n');
  const tag = 'v'+plan.version;
  unmoved(plan, fetch());
  if (!plan.merge) {
    let head = plan.dev;
    if (!plan.started || changelog().notes !== plan.notes) {
      writeVersion(plan.version, plan.notes);
      git('add','web/index.html','src/luma.rc','CHANGELOG.md');
      git(...identity(),'commit','--quiet','-m','Release '+tag);
      head = git('rev-parse','HEAD');
      git('push','--quiet','origin',head+':refs/heads/dev'); // never forced
      console.log('Pushed '+head+' to dev.');
    }
    let pr = JSON.parse(gh('pr','list','--base','main','--head','dev','--state','open','--json','number'))[0]?.number;
    pr ||= gh('pr','create','--base','main','--head','dev','--title','Release '+tag,'--body-file',notesFile)
      .match(/\/pull\/(\d+)/)[1];
    unmoved({dev:head, main:plan.main}, fetch());
    gh('pr','merge',String(pr),'--merge','--admin','--match-head-commit',head);
    console.log('Merged pull request #'+pr+' into main.');
    const {dev, main} = fetch();
    if (dev !== head) stop('dev moved after the merge. Run it again to publish '+tag+'.');
    if (git('show','-s','--format=%P',main) !== plan.main+' '+head)
      stop('main moved unexpectedly or the merge is not visible yet. Check main before retrying '+tag+'.');
    plan.merge = main;
  }
  gh('release','create',tag,'--target',plan.merge,'--title','Luma '+tag,'--notes-file',notesFile);
  console.log('\nReleased '+tag+'\nRelease: '+releaseUrl(plan.version)+'\nLive page: '+live+
    ' (it follows in about five minutes)');
}

async function main() {
  // Only Mat decides on a release. This guards against mistakes, it is no security barrier.
  // Tool subprocesses can keep the workspace and branch but lose the task ID.
  if (process.env.HERMES_KANBAN_TASK !== undefined || process.env.HERMES_KANBAN_WORKSPACE ||
      process.env.HERMES_KANBAN_BRANCH) stop('A kanban worker never releases.');
  if (process.env.HERMES_CRON_SESSION) stop('A scheduled job never releases.');
  let args;
  try {
    args = parseArgs({allowPositionals:true, options:{plan:{type:'boolean'}, release:{type:'string'},
      main:{type:'string'}, confirm:{type:'string'}, notes:{type:'string'}}});
  } catch (error) { stop(error.message+'\n'+usage); }
  const {values, positionals:[kind, ...rest]} = args;
  const shown = values.release !== undefined && {dev:values.release, main:values.main};
  if (rest.length || kind && !['patch','minor','major'].includes(kind) || values.plan && shown ||
      !shown && (values.main !== undefined || values.confirm !== undefined || !values.plan && values.notes !== undefined) ||
      shown && (!/^[0-9a-f]{64}$/.test(values.confirm) ||
        ![shown.dev, shown.main].every(sha => /^[0-9a-f]{40}$/.test(sha)))) stop(usage);

  scratch = mkdtempSync(join(tmpdir(), 'luma-release-'));
  try {
    const plan = makePlan(kind, shown);
    if (values.notes !== undefined) {
      if (plan.merge) stop('v'+plan.version+' is already in main, so its list is fixed. Run it without --notes.');
      plan.notes = readNotes(resolve(values.notes));
    }
    if (values.plan) {
      show(plan);
      console.log('Nothing was changed. After a yes to this plan, run:\nnode scripts/release.mjs '+
        (kind ? kind+' ' : '')+'--release '+plan.dev+' --main '+plan.main+' --confirm '+fingerprint(plan)+
        (values.notes !== undefined ? '\nAppend --notes with the same file as above.' :
         plan.merge ? '' : '\nFor an edited list, preview again with --plan --notes <file>.'));
      return;
    }
    if (shown) {
      if (values.confirm !== fingerprint(plan)) stop('The release plan changed. Run --plan again for approval.');
      show(plan);
    } else await ask(plan);
    publish(plan);
  } finally {
    if (checkout) {
      checkout = undefined;
      try { git('worktree','remove','--force',join(scratch,'dev')); } catch {}
    }
    rmSync(scratch, {recursive:true, force:true});
  }
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Stop ? error.message :
    (error.stderr || error.message)+'\nThe release broke off. Run it again to finish it.');
  process.exitCode = 1;
}
