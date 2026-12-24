// node tools/build.mjs — inline every script into one self-contained page: dist/ef5.html (and dist/index.html for publishing)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
const src = path.resolve('src'), html = readFileSync(path.join(src, 'game.html'), 'utf8');
const [a, b] = ['<!--scripts-->', '<!--/scripts-->'].map(k => html.indexOf(k)); if (a < 0 || b < a) throw new Error('script markers missing');
const files = [...html.slice(a, b).matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1]);
const body = files.map(f => { const s = readFileSync(path.join(src, f), 'utf8').replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--').trim(); return `<script>/* ${path.basename(f)} */\n${s}\n</script>`; }).join('\n');
const out = html.slice(0, a) + body + html.slice(b + '<!--/scripts-->'.length);
if (/<script src=/.test(out)) throw new Error('external script left');
mkdirSync('dist', { recursive: true }); for (const n of ['EF5.html', 'index.html']) writeFileSync(path.join('dist', n), out);
console.log(files.length + ' scripts, ' + (Buffer.byteLength(out) / 1048576).toFixed(2) + ' MB');
