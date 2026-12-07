// Inlines the scripts of previews/preview.html into one self-contained file: koi-preview.html
'use strict';
const fs = require('fs');
const path = require('path');
const dir = __dirname;
let html = fs.readFileSync(path.join(dir, 'preview.html'), 'utf8');
html = html.replace(/<script src="([^"]+)"><\/script>/g, (_m, src) => {
  const code = fs.readFileSync(path.join(dir, src), 'utf8').replace(/<\/script/gi, '<\\/script');
  return `<script>\n${code}\n</script>`;
});
fs.writeFileSync(path.join(dir, 'koi-preview.html'), html);
console.log('wrote koi-preview.html', html.length, 'bytes');
