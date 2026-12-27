// Checks how web.mjs stamps a build, in scratch copies of the web app.
import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';

const root=new URL('../',import.meta.url);

function scratch(t) {
  const folder=mkdtempSync(join(tmpdir(),'luma-'));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  return folder;
}
function copy(folder) {
  for(const name of ['web','web.mjs']) cpSync(new URL(name,root),join(folder,name),{recursive:true});
  return folder;
}
const git=(cwd,...args)=>execFileSync('git',
  ['-c','user.name=Test','-c','user.email=test@localhost',...args],{cwd,encoding:'utf8'}).trim();
function commit(folder) {
  git(folder,'init','-q');
  git(folder,'add','web','web.mjs');
  git(folder,'commit','-q','--allow-empty','-m','change');
  return git(folder,'rev-parse','HEAD').slice(0,7);
}
function identity(html,json) {
  const meta=name=>html.match(new RegExp('<meta name="'+name+'" content="([^"]*)">'))[1];
  const {version,build,builtAt,...rest}=JSON.parse(json);
  assert.deepEqual(rest,{});
  assert.match(version,/^\d+\.\d+\.\d+$/);
  assert.equal(new Date(builtAt).toISOString(),builtAt);
  assert.deepEqual([meta('app-version'),meta('app-build')],[version,build]);
  return build;
}
function pack(folder,...args) {
  execFileSync(process.execPath,['web.mjs','--pack',...args],{cwd:folder});
  return identity(...['Luma.html','version.json'].map(name=>readFileSync(join(folder,name),'utf8')));
}

test('A packed commit has its own build in the page and in version.json',t=>{
  const folder=copy(scratch(t));
  const first=commit(folder);
  assert.equal(pack(folder),first);
  const second=commit(folder);
  assert.notEqual(second,first);
  assert.equal(pack(folder),second);
});

test('Uncommitted changes, a copy without Git and a copy inside another repo are dev',t=>{
  const folder=copy(scratch(t));
  assert.equal(pack(folder),'dev');
  commit(folder);
  const inner=join(folder,'copy');
  mkdirSync(inner);
  assert.equal(pack(copy(inner)),'dev');
  appendFileSync(join(folder,'web/app.js'),'\n');
  assert.equal(pack(folder),'dev');
});

test('The online test version has one label and one commit in About',t=>{
  const folder=copy(scratch(t));
  assert.equal(pack(folder,'--test=abc1234'),'abc1234');
  const html=readFileSync(join(folder,'Luma.html'),'utf8');
  assert.ok(html.includes('<title>Test version abc1234 · Luma'));
  assert.equal(html.split('abc1234').length-1,2); // The title and the build, which About shows.
});

test('The local server is dev, serves version.json and sends the cache headers',async t=>{
  const folder=copy(scratch(t));
  commit(folder);
  const port=20000+process.pid%20000;
  const server=spawn(process.execPath,['web.mjs',String(port)],{cwd:folder,stdio:['ignore','pipe','inherit']});
  t.after(()=>server.kill());
  await new Promise((resolve,reject)=>{
    server.stdout.on('data',data=>String(data).includes('running') && resolve());
    server.on('exit',()=>reject(Error('The server stopped')));
  });
  const get=path=>fetch('http://127.0.0.1:'+port+path);
  const page=await get('/'), version=await get('/version.json?x');
  assert.equal(page.headers.get('cache-control'),'no-cache');
  assert.equal(version.headers.get('cache-control'),'no-store');
  assert.equal(version.headers.get('content-type'),'application/json');
  assert.equal(identity(await page.text(),await version.text()),'dev');
  assert.equal((await get('/web.mjs')).status,404);
});
