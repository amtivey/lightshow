// Checks scripts/release.mjs with local Git repos and a stand-in for gh. Nothing touches GitHub.
import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {chmodSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync,
  writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

const root = new URL('../', import.meta.url);
const fake = new URL('fake-gh.mjs', import.meta.url).href;
const titles = ['Add "quotes", `backticks` and $HOME $(x) %PATH%', 'Tänzerin: ünïcode & 日本 (#7)'];

const git = (cwd, ...args) => execFileSync('git',
  ['-c','user.name=Test','-c','user.email=test@localhost', ...args],
  {cwd, encoding:'utf8', stdio:['ignore','pipe','pipe']}).trim();

// "GitHub" (origin), a clone to push work from, and Mat's checkout with uncommitted work.
function setup(t, {prs=titles, sequence=''}={}) {
  const folder = mkdtempSync(join(tmpdir(), 'luma-release-test-'));
  t.after(() => rmSync(folder, {recursive:true, force:true}));
  const origin = join(folder, 'origin.git'), work = join(folder, 'work'), mat = join(folder, 'mat');
  const temp = join(folder, 'tmp'), state = join(folder, 'gh.json');
  mkdirSync(temp);
  git(folder, 'init','-q','--bare','-b','dev', origin);
  git(folder, 'init','-q','-b','dev', work);
  for (const name of ['web/index.html','src/luma.rc','scripts/release.mjs'])
    cpSync(new URL(name, root), join(work, name), {recursive:true});
  // The real files, at version 1.0.0 whatever has been released since.
  edit(work, 'web/index.html', /(name="app-version" content=")[^"]*/, '$11.0.0');
  edit(work, 'src/luma.rc', /^(\w*VERSION )[\d,]+/gm, '$11,0,0,0');
  edit(work, 'src/luma.rc', /(Version", ")[^"]*/g, '$11.0.0');
  mkdirSync(join(work, 'tests'));
  writeFileSync(join(work, 'tests/sequence.test.mjs'), sequence);
  writeFileSync(join(work, 'tests/version.test.mjs'), '');
  git(work, 'add','.');
  git(work, 'commit','-q','-m','Old work (#1)');
  git(work, 'remote','add','origin', origin);
  git(work, 'push','-q','origin','dev','dev:main');
  const repo = {folder, origin, work, mat, temp, state};
  writeFileSync(state, JSON.stringify({origin, releases:{}, prs:[{number:1, title:'Old work', url:'u1',
    base:'dev', state:'merged', mergeCommit:{oid:git(work, 'rev-parse','HEAD')}}]}));
  prs.forEach(title => merged(repo, title));
  git(folder, 'clone','-q', origin, mat);
  git(mat, 'config','user.name','Mat');
  git(mat, 'config','user.email','mat@localhost');
  writeFileSync(join(mat, 'web/index.html'), 'uncommitted');
  return repo;
}
function edit(folder, file, from, to) {
  writeFileSync(join(folder, file), readFileSync(join(folder, file), 'utf8').replace(from, to));
}
const gh = repo => JSON.parse(readFileSync(repo.state, 'utf8'));
const change = (repo, edit) => {
  const state = gh(repo);
  edit(state);
  writeFileSync(repo.state, JSON.stringify(state));
};
// A pull request merged into dev.
function merged(repo, title) {
  git(repo.work, 'pull','-q','origin','dev');
  const number = 2+gh(repo).prs.length;
  git(repo.work, 'commit','-q','--allow-empty','-m', title+' (#'+number+')');
  git(repo.work, 'push','-q','origin','dev');
  change(repo, state => state.prs.push({number, title, url:'https://github.example/luma/pull/'+number,
    base:'dev', state:'merged', mergeCommit:{oid:git(repo.work, 'rev-parse','HEAD')}}));
  return '- '+title+' ([#'+number+'](https://github.example/luma/pull/'+number+'))';
}
const at = (repo, ref) => git(repo.origin, 'rev-parse', ref);
const file = (repo, ref, path) => git(repo.origin, 'show', ref+':'+path);
const releaseCommits = repo => git(repo.origin, 'log','--format=%s','--grep=^Release v','dev').split('\n')
  .filter(Boolean);
const releasePrs = repo => gh(repo).prs.filter(pr => pr.base === 'main');

function start(repo, args, env={}) {
  const clean = {...process.env, FAKE_GH:repo.state, TMPDIR:repo.temp, TEMP:repo.temp, TMP:repo.temp};
  // These tests may themselves run in a kanban worker or a scheduled job.
  delete clean.HERMES_KANBAN_TASK;
  delete clean.HERMES_KANBAN_WORKSPACE;
  delete clean.HERMES_KANBAN_BRANCH;
  delete clean.HERMES_CRON_SESSION;
  const child = spawn(process.execPath, ['--import', fake, join(repo.mat, 'scripts/release.mjs'), ...args],
    {cwd:repo.folder, env:{...clean, ...env}});
  let output = '';
  child.stdout.on('data', data => output += data);
  child.stderr.on('data', data => output += data);
  const done = new Promise(resolve => child.on('close', code => resolve({code, output})));
  const see = text => new Promise((resolve, reject) => {
    const look = () => output.includes(text) && resolve(output);
    child.stdout.on('data', look);
    child.on('close', () => reject(Error('Never printed '+text+':\n'+output)));
    look();
  });
  return {input:child.stdin, done, see};
}
function release(repo, args=[], input='y\n', env) {
  const running = start(repo, args, env);
  running.input.end(input);
  return running.done;
}
async function ok(...args) {
  const {code, output} = await release(...args);
  assert.equal(code, 0, output);
  return output;
}
async function stops(message, ...args) {
  const {code, output} = await release(...args);
  assert.equal(code, 1, output);
  assert.match(output, message);
  return output;
}
// The plan, and the arguments of the command it gives for the release.
async function plan(repo, args=[]) {
  const output = await ok(repo, [...args, '--plan'], '');
  return {output, command:output.match(/^node scripts\/release\.mjs (.*)$/m)[1].split(' ')};
}
function untouched(repo, before) {
  assert.deepEqual([at(repo, 'dev'), at(repo, 'main')], before);
  assert.equal(releasePrs(repo).length, 0);
  assert.deepEqual(gh(repo).releases, {});
}
function released(repo, version) {
  assert.deepEqual(releaseCommits(repo).filter(subject => subject === 'Release v'+version).length, 1);
  assert.equal(releasePrs(repo).filter(pr => pr.title === 'Release v'+version).length, 1);
  const {target} = gh(repo).releases['v'+version];
  assert.equal(target, at(repo, 'main'));
  assert.equal(git(repo.origin, 'rev-list','--parents','-n1', target).split(' ').length, 3);
  assert.match(file(repo, 'main', 'web/index.html'), new RegExp('"app-version" content="'+version+'"'));
  const commas = version.replaceAll('.', ',')+',0';
  const rc = file(repo, 'main', 'src/luma.rc');
  assert.deepEqual([...rc.matchAll(/^\w*VERSION (\S+)/gm)].map(m => m[1]), [commas, commas]);
  assert.deepEqual([...rc.matchAll(/Version", "([^"]*)/g)].map(m => m[1]), [version, version]);
  assert.equal(file(repo, 'main', 'CHANGELOG.md').match(/^## (\S+)/m)[1], version);
}

test('The versions in the repo match', () => {
  const read = name => readFileSync(new URL(name, root), 'utf8');
  const version = read('web/index.html').match(/name="app-version" content="([^"]*)"/)[1];
  const commas = version.replaceAll('.', ',')+',0';
  assert.deepEqual([...read('src/luma.rc').matchAll(/^\w*VERSION (\S+)/gm)].map(m => m[1]), [commas, commas]);
  assert.deepEqual([...read('src/luma.rc').matchAll(/Version", "([^"]*)/g)].map(m => m[1]), [version, version]);
});

for (const [kind, version] of [[undefined,'1.0.1'], ['patch','1.0.1'], ['minor','1.1.0'], ['major','2.0.0']])
  test((kind || 'The default')+' gives '+version, async t => {
    const repo = setup(t);
    await ok(repo, kind ? [kind] : []);
    released(repo, version);
  });

test('A yes releases dev, with the titles unchanged, and leaves Mat\'s checkout alone', async t => {
  const repo = setup(t, {prs:[]});
  const list = titles.map(title => merged(repo, title)).join('\n');
  git(repo.mat, 'pull','-q','--autostash','origin','dev');
  const mine = () => [git(repo.mat, 'rev-parse','HEAD'), git(repo.mat, 'status','--porcelain'),
    git(repo.mat, 'worktree','list'), readFileSync(join(repo.mat, 'web/index.html'), 'utf8')];
  const before = mine(), dev = at(repo, 'dev'), main = at(repo, 'main');
  const output = await ok(repo);
  released(repo, '1.0.1');
  assert.deepEqual(mine(), before);
  assert.deepEqual(readdirSync(repo.temp).filter(name => name.startsWith('luma-release-')), []);
  assert.equal(at(repo, 'main^1'), main);
  assert.equal(at(repo, 'main^2'), at(repo, 'dev'));
  assert.equal(at(repo, 'dev~'), dev);
  const changelog = file(repo, 'main', 'CHANGELOG.md');
  assert.match(changelog, /^# Changelog\n\n## 1\.0\.1 - \d{4}-\d\d-\d\d\n\n/);
  assert.ok(changelog.endsWith('\n\n'+list), changelog);
  assert.ok(!changelog.includes('Old work'));
  assert.equal(gh(repo).releases['v1.0.1'].notes, list+'\n');
  assert.ok(output.includes(list) && output.includes(dev), output);
  assert.match(output, /Released v1\.0\.1\nRelease: https:\S+\/v1\.0\.1\nLive page: https:\/\/virtualarenas\.com\/lightshow\/ \(it follows in about five minutes\)/);
});

test('The next release goes on top, with only what is new', async t => {
  const repo = setup(t);
  await ok(repo);
  await stops(/Nothing new on dev\. v1\.0\.1 is released: https:/, repo);
  const line = merged(repo, 'Next thing');
  await ok(repo, ['minor']);
  released(repo, '1.1.0');
  assert.equal(gh(repo).releases['v1.1.0'].notes, line+'\n');
  assert.match(file(repo, 'main', 'CHANGELOG.md'),
    /^# Changelog\n\n## 1\.1\.0 - .*\n\n- Next thing .*\n\n## 1\.0\.1 - .*\n\n- Add /);
});

test('Showing the plan changes nothing', async t => {
  const repo = setup(t);
  const before = [at(repo, 'dev'), at(repo, 'main')], state = readFileSync(repo.state, 'utf8');
  const {output, command} = await plan(repo, ['minor']);
  assert.match(output, /Release v1\.1\.0\ndev: /);
  assert.deepEqual(command.slice(0,-1), ['minor','--release',before[0],'--main',before[1],'--confirm']);
  assert.match(command.at(-1), /^[a-f0-9]{64}$/);
  await stops(/--confirm/, repo, command.slice(0,-2), '');
  untouched(repo, before);
  assert.equal(readFileSync(repo.state, 'utf8'), state);
});

test('Anything but a clear yes releases nothing', async t => {
  const repo = setup(t);
  const before = [at(repo, 'dev'), at(repo, 'main')];
  for (const input of ['n\n', '\n', '', 'yess\n'])
    await stops(/Stopped\. Nothing was released\./, repo, [], input);
  untouched(repo, before);
});

test('An edited list is released, in the terminal', async t => {
  const repo = setup(t);
  const running = start(repo, []);
  running.input.write('e\n');
  const path = (await running.see('press Enter:\n')+await running.see('changelist.md\n'))
    .match(/^(.*changelist\.md)$/m)[1];
  writeFileSync(path, '- My own words `$x` ü\n');
  running.input.end('\ny\n');
  const {code, output} = await running.done;
  assert.equal(code, 0, output);
  released(repo, '1.0.1');
  assert.equal(gh(repo).releases['v1.0.1'].notes, '- My own words `$x` ü\n');
  assert.ok(file(repo, 'main', 'CHANGELOG.md').endsWith('\n\n- My own words `$x` ü'));
});

for (const [name, data] of [
  ['with CRLF and a byte order mark', Buffer.from('\ufeff- Ein "Wort" ü\r\n- Two\r\n')],
  ['in UTF-16, as PowerShell writes it', Buffer.from('\ufeff- Ein "Wort" ü\r\n- Two\r\n', 'utf16le')]])
  test('A chat releases the plan with an edited list '+name, async t => {
    const repo = setup(t);
    writeFileSync(join(repo.folder, 'list.md'), data);
    const {command} = await plan(repo, ['--notes','list.md']);
    writeFileSync(join(repo.folder, 'list.md'), 'Changed');
    await stops(/plan changed/, repo, [...command, '--notes','list.md'], '');
    writeFileSync(join(repo.folder, 'list.md'), data);
    await ok(repo, [...command, '--notes','list.md'], '');
    released(repo, '1.0.1');
    assert.equal(gh(repo).releases['v1.0.1'].notes, '- Ein "Wort" ü\n- Two\n');
  });

test('Chat approval does not cover a renamed PR or a different version', async t => {
  const repo = setup(t);
  const before = [at(repo, 'dev'), at(repo, 'main')];
  const {command} = await plan(repo);
  change(repo, state => state.prs.at(-1).title = 'Not shown');
  await stops(/plan changed/, repo, command, '');
  await stops(/plan changed/, repo, ['major', ...(await plan(repo)).command], '');
  untouched(repo, before);
});

test('A chat releases nothing if dev or main moved since the plan', async t => {
  const repo = setup(t);
  const {command} = await plan(repo);
  merged(repo, 'Late');
  let before = [at(repo, 'dev'), at(repo, 'main')];
  await stops(/dev moved since the plan was shown/, repo, command, '');
  untouched(repo, before);

  const next = (await plan(repo)).command;
  git(repo.work, 'push','-q','origin', git(repo.work, 'commit-tree','HEAD~^{tree}','-p',before[1],
    '-m','hotfix')+':main');
  before = [at(repo, 'dev'), at(repo, 'main')];
  await stops(/main moved since the plan was shown/, repo, next, '');
  untouched(repo, before);
});

test('It stops if dev moves while Mat is asked', async t => {
  const repo = setup(t);
  const running = start(repo, []);
  await running.see('[n]o: ');
  merged(repo, 'Late');
  const before = [at(repo, 'dev'), at(repo, 'main')];
  running.input.end('y\n');
  const {code, output} = await running.done;
  assert.equal(code, 1, output);
  assert.match(output, /dev moved since the plan was shown/);
  untouched(repo, before);
});

for (const branch of ['dev','main']) {
  test('Publication retry checks '+branch+' after the prompt', async t => {
    const repo = setup(t);
    change(repo, state => state.broken = {'release create':'before'});
    await stops(/connection lost/, repo);
    const running = start(repo, []);
    await running.see('[n]o: ');
    const next = git(repo.origin, 'commit-tree',branch+'^{tree}','-p',branch,'-m','Late');
    git(repo.origin, 'update-ref','refs/heads/'+branch,next);
    running.input.end('y\n');
    const {code, output} = await running.done;
    assert.equal(code, 1, output);
    assert.ok(output.includes(branch+' moved'), output);
    assert.deepEqual(gh(repo).releases, {});
  });

  test('No publication if '+branch+' advances after merge', async t => {
    const repo = setup(t);
    change(repo, state => state.moveAfterMerge = branch);
    await stops(new RegExp(branch+' moved'), repo);
    assert.deepEqual(gh(repo).releases, {});
  });
}

test('No publication if the merge used a different main parent', async t => {
  const repo = setup(t);
  change(repo, state => state.moveBeforeMerge = true);
  await stops(/main moved/, repo);
  assert.deepEqual(gh(repo).releases, {});
});

for (const call of ['pr create', 'pr merge', 'release create'])
  for (const when of ['before', 'after'])
    test('Run again, it finishes a release that broke off '+when+' gh '+call, async t => {
      const repo = setup(t);
      change(repo, state => state.broken = {[call]:when});
      await stops(/connection lost[\s\S]*Run it again/, repo);
      if (call === 'release create' && when === 'after') await stops(/v1\.0\.1 is released/, repo);
      else await ok(repo);
      released(repo, '1.0.1');
      assert.equal(Object.keys(gh(repo).releases).length, 1);
      assert.equal(releaseCommits(repo).length, 1);
    });

test('Run again, it finishes a release whose push to dev failed', {skip:process.platform === 'win32'}, async t => {
  const repo = setup(t);
  const hook = join(repo.origin, 'hooks/pre-receive');
  writeFileSync(hook, '#!/bin/sh\nexit 1\n');
  chmodSync(hook, 0o755);
  const before = [at(repo, 'dev'), at(repo, 'main')];
  await stops(/Run it again/, repo);
  untouched(repo, before);
  rmSync(hook);
  await ok(repo);
  released(repo, '1.0.1');
});

test('A chat finishes a broken off release with a new plan', async t => {
  const repo = setup(t);
  change(repo, state => state.broken = {'release create':'before'});
  await stops(/connection lost/, repo, (await plan(repo)).command, '');
  merged(repo, 'For the release after this one');
  const {output, command} = await plan(repo);
  assert.match(output, /v1\.0\.1 is merged into main\. It only needs to be published\./);
  writeFileSync(join(repo.folder, 'list.md'), '- Other\n');
  await stops(/list is fixed/, repo, [...command, '--notes','list.md'], '');
  await ok(repo, command, '');
  assert.equal(gh(repo).releases['v1.0.1'].target, at(repo, 'main'));
  assert.ok(!gh(repo).releases['v1.0.1'].notes.includes('after this one'));
  const before = [at(repo, 'dev'), at(repo, 'main'), gh(repo)];
  await stops(/plan changed/, repo, command, '');
  assert.deepEqual([at(repo, 'dev'), at(repo, 'main'), gh(repo)], before);
  await ok(repo);
  released(repo, '1.0.2');
});

test('Work that reaches dev after a broken off push joins the same version', async t => {
  const repo = setup(t);
  writeFileSync(join(repo.folder, 'list.md'), '- Mat\'s words\n');
  change(repo, state => state.broken = {'pr merge':'before'});
  const notes = ['--notes','list.md'];
  await stops(/connection lost/, repo, [...(await plan(repo, notes)).command, ...notes], '');
  const line = merged(repo, 'Late');
  await stops(/Run it again without "major"/, repo, ['major']);
  assert.match((await plan(repo)).output, /v1\.0\.1 has started/);
  await ok(repo, ['patch']);
  assert.equal(releaseCommits(repo).length, 2); // The second one only extends the list.
  assert.equal(releasePrs(repo).length, 1);
  assert.equal(gh(repo).releases['v1.0.1'].notes, '- Mat\'s words\n'+line+'\n');
  const changelog = file(repo, 'main', 'CHANGELOG.md');
  assert.equal(changelog.match(/^## /gm).length, 1);
  assert.ok(changelog.endsWith('- Mat\'s words\n'+line));
  assert.match(file(repo, 'main', 'web/index.html'), /content="1\.0\.1"/);
});

test('It stops if the web tests fail or the versions differ', async t => {
  const repo = setup(t, {sequence:'throw Error("broken web test");'});
  let before = [at(repo, 'dev'), at(repo, 'main')];
  await stops(/broken web test[\s\S]*The web tests fail on dev/, repo);
  untouched(repo, before);

  const other = setup(t);
  git(other.work, 'pull','-q','origin','dev');
  edit(other.work, 'src/luma.rc', '"1.0.0"', '"0.9.0"');
  git(other.work, 'commit','-qam','Differ');
  git(other.work, 'push','-q','origin','dev');
  before = [at(other, 'dev'), at(other, 'main')];
  await stops(/The versions on dev differ/, other);
  untouched(other, before);
});

test('Without a Git identity, as in a Hermes chat, the gh account signs the release commit', async t => {
  const repo = setup(t);
  git(repo.mat, 'config','--unset','user.name');
  git(repo.mat, 'config','--unset','user.email');
  await ok(repo, (await plan(repo)).command, '', {GIT_CONFIG_GLOBAL:join(repo.folder, 'none'),
    GIT_CONFIG_NOSYSTEM:'1'});
  released(repo, '1.0.1');
  assert.equal(git(repo.origin, 'log','-1','--format=%an <%ae>','dev'),
    'Mat Tivey <7+amtivey@users.noreply.github.com>');
});

test('Kanban workers and scheduled jobs never release, a chat may', async t => {
  const repo = setup(t);
  const before = [at(repo, 'dev'), at(repo, 'main')];
  for (const args of [[], ['--plan'], (await plan(repo)).command]) {
    await stops(/A kanban worker never releases/, repo, args, 'y\n', {HERMES_KANBAN_TASK:'t_1'});
    await stops(/A kanban worker never releases/, repo, args, 'y\n',
      {HERMES_KANBAN_WORKSPACE:repo.folder, HERMES_KANBAN_BRANCH:'task/test'});
    await stops(/A scheduled job never releases/, repo, args, 'y\n', {HERMES_CRON_SESSION:'true'});
  }
  untouched(repo, before);
  await ok(repo, [], 'y\n', {HERMES_CRON_SESSION:''});
  released(repo, '1.0.1');
});
