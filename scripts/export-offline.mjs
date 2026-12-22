// Build a portable single-file edition using the same ES modules and assets
// as the development server. No package installation or bundler required.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = process.argv[2] || 'APEX-KART-V6.html';
const read = file => readFileSync(path.join(root, file));
const data = (type, bytes) => 'data:' + type + ';base64,' + Buffer.from(bytes).toString('base64');
const imports = { three: data('text/javascript', read('vendor/three.module.min.js')) };
const textures = {};

function bundle(file) {
  const specifier = 'apex/' + file;
  if (specifier in imports) return specifier;
  imports[specifier] = null;
  const src = read(file).toString('utf8')
    .replace(/\bfrom\s+['"](\.\.?\/[^'"]+\.js)['"]/g, (_, rel) => {
      const target = path.posix.join(path.posix.dirname(file), rel);
      return "from '" + bundle(target) + "'";
    })
    .replace(/['"]\.\/(assets\/textures\/[\w-]+\.(?:jpg|webp|png))['"]/g, (_, key) => {
      const type = path.extname(key).slice(1);
      textures[key] ??= data('image/' + (type === 'jpg' ? 'jpeg' : type), read(key));
      return 'globalThis.apexTextures[' + JSON.stringify(key) + ']';
    });
  imports[specifier] = data('text/javascript', src);
  return specifier;
}

const entry = bundle('src/main.js');
const html = read('index.html').toString('utf8')
  .replace(/<link rel="stylesheet"[^>]*>/, () => '<style>' + read('styles.css') + '</style>')
  .replace(/<script type="importmap">[\s\S]*?<\/script>/, () =>
    '<script>globalThis.apexTextures=' + JSON.stringify(textures) + '</script>\n' +
    '<script type="importmap">' + JSON.stringify({ imports }) + '</script>')
  .replace(/<script type="module" src="\.\/src\/main\.js"><\/script>/, () =>
    "<script type=\"module\">import '" + entry + "';</script>");
if (html.includes('src="./') || html.includes('href="./') || !html.includes('globalThis.apexTextures=')) {
  throw new Error('Unresolved external resources in offline entry point');
}
writeFileSync(output, html);
console.log(output, Object.keys(imports).length, 'modules,', Object.keys(textures).length, 'images');
