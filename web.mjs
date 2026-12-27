import {execFileSync} from 'node:child_process';
import {readFileSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';

const read = (file, encoding='utf8') => readFileSync(new URL('./web/'+file, import.meta.url), encoding);
const test = process.argv.find(arg => arg.startsWith('--test='))?.slice(7); // the commit, only for the online test version
const pack = process.argv.includes('--pack');
const build = test || pack && commit() || 'dev';
const builtAt = new Date().toISOString();

// The commit of this checkout. None without Git, in a copy inside another repo, or with uncommitted changes.
function commit() {
  const git = (...args) => execFileSync('git', args,
    {cwd:new URL('.', import.meta.url),encoding:'utf8',stdio:['ignore','pipe','ignore']});
  try {
    const [prefix,sha] = git('rev-parse','--show-prefix','HEAD').split('\n');
    if (prefix) return;
    git('diff','--quiet','HEAD','--','web','web.mjs');
    return sha.slice(0,7);
  } catch {}
}
// The version number is only in web/index.html.
function versionFile() {
  const version = read('index.html').match(/<meta name="app-version" content="([^"]+)">/)[1];
  return JSON.stringify({version,build,builtAt})+'\n';
}
function bundle() {
  const html = read('index.html')
    .replace('<meta name="app-build" content="dev">', '<meta name="app-build" content="'+build+'">')
    .replace('<link rel="stylesheet" href="style.css">', () => '<style>'+read('style.css')+'</style>')
    .replace('</head>', () => '<script id="wgsl" type="text/wgsl">'+read('light.wgsl')+'</script></head>')
    .replace(/<script src="([\w-]+\.js)"><\/script>/g, (_,file) => '<script>'+read(file)+'</script>')
    .replace('src="demo.mp3"', () => 'src="data:audio/mpeg;base64,'+read('demo.mp3','base64')+'"');
  if (!test) return html;
  return html
    .replace('<title>', '<meta name="robots" content="noindex">\n<title>Test version '+test+' · ')
    .replace('<p class="byline">', '<p><strong>Test version</strong></p>\n  <p class="byline">');
}
writeFileSync(new URL('./Luma.html', import.meta.url),bundle());
writeFileSync(new URL('./version.json', import.meta.url),versionFile());
console.log('Built Luma.html and version.json, build '+build);
if (!pack) {
  const server = createServer((req,res) => {
    const path = req.url.split('?')[0];
    if (path === '/version.json') {
      res.writeHead(200, {'Content-Type':'application/json','Cache-Control':'no-store'});
      return res.end(versionFile());
    }
    if (path !== '/') return res.writeHead(404).end();
    res.writeHead(200, {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'});
    res.end(bundle());
  });
  const port = Number(process.argv[2] || 4620);
  server.listen(port,'127.0.0.1',()=>console.log('Luma running on http://127.0.0.1:'+port+'/'));
}
