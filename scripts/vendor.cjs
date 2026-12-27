// Only local, lockfile-pinned code is used at runtime. No CDN, Node bindings, PDF scripting or WASM.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const assets = [
  ['fflate','esm/browser.js','fflate.mjs'],
  ['fflate','LICENSE','LICENSE_fflate'],
  ['pdfjs-dist','LICENSE','LICENSE_pdfjs'],
  ...['build/pdf.min.mjs','build/pdf.worker.min.mjs','wasm/jbig2_nowasm_fallback.js',
    'wasm/openjpeg_nowasm_fallback.js'].map(name => ['pdfjs-dist',name,name])
];
for (const dir of ['cmaps','standard_fonts','wasm']) {
  for (const name of fs.readdirSync(path.join(root,'node_modules/pdfjs-dist',dir)).sort()) {
    if (/^(?:LICENSE(?:_(?:PDFJS_)?(?:JBIG2|OPENJPEG|FOXIT|LIBERATION))?|[\w.-]+\.(?:bcmap|ttf|pfb))$/.test(name)) {
      assets.push(['pdfjs-dist',dir + '/' + name,dir + '/' + name]);
    }
  }
}
const hashes = {};
for (const [pkg, file, relative] of assets) {
  const data = fs.readFileSync(path.join(root,'node_modules',pkg,file));
  const target = path.join(root,'vendor',relative);
  fs.mkdirSync(path.dirname(target), { recursive:true });
  fs.writeFileSync(target,data);
  hashes[relative] = require('node:crypto').createHash('sha256').update(data).digest('hex');
}
fs.writeFileSync(path.join(root,'vendor/assets.json'),JSON.stringify(hashes,null,2) + '\n');
console.log('Prepared ' + assets.length + ' offline document assets.');
