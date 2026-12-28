// A stand-in for gh, for tests/release.test.mjs. Loaded with --import, it answers every call to gh
// from a JSON file and merges in the local "GitHub" repo. No call reaches the real gh.
import childProcess from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';

const file = process.env.FAKE_GH;
const real = childProcess.execFileSync;
const site = 'https://github.example/luma';

childProcess.execFileSync = (command, args, options) => {
  if (command !== 'gh') return real(command, args, options);
  const state = JSON.parse(readFileSync(file, 'utf8'));
  const save = () => writeFileSync(file, JSON.stringify(state));
  const fail = message => { throw Object.assign(Error(message), {status:1, stderr:message+'\n'}); };
  const git = (...rest) => real('git', ['--git-dir', state.origin,
    '-c','user.name=GitHub','-c','user.email=github@localhost', ...rest], {encoding:'utf8'}).trim();
  const option = name => args[args.indexOf(name)+1];
  const name = args.slice(0,2).join(' ');
  // state.broken breaks one call off, before or after it did its work.
  const broken = when => {
    if (state.broken?.[name] !== when) return;
    delete state.broken[name];
    save();
    fail('connection lost ('+name+')');
  };
  broken('before');
  let output = '';
  if (name === 'api user') {
    output = JSON.stringify({id:7, login:'amtivey', name:'Mat Tivey'});
  } else if (name === 'pr list') {
    output = JSON.stringify(state.prs.filter(pr => pr.base === option('--base') &&
      pr.state === option('--state') && (!args.includes('--head') || pr.head === option('--head'))));
  } else if (name === 'pr create') {
    if (state.prs.some(pr => pr.base === 'main' && pr.state === 'open')) fail('a pull request already exists');
    const number = 100+state.prs.length;
    state.prs.push({number, title:option('--title'), url:site+'/pull/'+number,
      base:option('--base'), head:option('--head'), state:'open'});
    output = site+'/pull/'+number+'\n';
  } else if (name === 'pr merge') {
    const pr = state.prs.find(other => other.number === Number(args[2]) && other.state === 'open');
    if (!pr) fail('no open pull request '+args[2]);
    if (!args.includes('--merge') || !args.includes('--admin') || args.includes('--delete-branch'))
      fail('wrong flags: '+args.join(' '));
    const advance = branch => git('update-ref','refs/heads/'+branch,
      git('commit-tree',branch+'^{tree}','-p',branch,'-m','Concurrent change'));
    if (state.moveBeforeMerge) advance('main');
    const head = git('rev-parse', pr.head), base = git('rev-parse', pr.base);
    if (option('--match-head-commit') !== head) fail('Head branch was modified');
    const merge = git('commit-tree', git('merge-tree','--write-tree',base,head),
      '-p',base,'-p',head,'-m','Merge pull request #'+pr.number);
    git('update-ref','refs/heads/'+pr.base,merge,base);
    pr.state = 'merged';
    pr.mergeCommit = {oid:merge};
    if (state.moveAfterMerge) advance(state.moveAfterMerge);
  } else if (name === 'release view') {
    if (!state.releases[args[2]]) fail('release not found');
    output = JSON.stringify({url:state.releases[args[2]].url});
  } else if (name === 'release create') {
    if (state.releases[args[2]]) fail('a release with the same tag name already exists');
    state.releases[args[2]] = {url:site+'/releases/tag/'+args[2], target:option('--target'),
      title:option('--title'), notes:readFileSync(option('--notes-file'), 'utf8')};
  } else fail('unexpected: gh '+args.join(' '));
  save();
  broken('after');
  return output;
};
syncBuiltinESMExports();
