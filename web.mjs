import {readFileSync, writeFileSync} from 'node:fs';
import {createServer} from 'node:http';

const read = (file, encoding='utf8') => readFileSync(new URL('./web/'+file, import.meta.url), encoding);
const test = process.argv.find(arg => arg.startsWith('--test='))?.slice(7); // the commit, only for the online test version
function bundle() {
  const html = read('index.html')
    .replace('<link rel="stylesheet" href="style.css">', () => '<style>'+read('style.css')+'</style>')
    .replace('</head>', () => '<script id="wgsl" type="text/wgsl">'+read('light.wgsl')+'</script></head>')
    .replace(/<script src="([\w-]+\.js)"><\/script>/g, (_,file) => '<script>'+read(file)+'</script>')
    .replace('src="demo.mp3"', () => 'src="data:audio/mpeg;base64,'+read('demo.mp3','base64')+'"');
  if (!test) return html;
  return html
    .replace('<title>', '<meta name="robots" content="noindex">\n<title>Test '+test+' · ')
    .replace('<p class="byline">', '<p><strong>Test version '+test+'</strong></p>\n  <p class="byline">');
}
writeFileSync(new URL('./Luma.html', import.meta.url),bundle());
console.log('Built Luma.html');
if (!process.argv.includes('--pack')) {
  const server = createServer((req,res) => {
    if (req.url.split('?')[0] !== '/') return res.writeHead(404).end();
    res.writeHead(200, {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
    res.end(bundle());
  });
  const port = Number(process.argv[2] || 4620);
  server.listen(port,'127.0.0.1',()=>console.log('Luma running on http://127.0.0.1:'+port+'/'));
}
