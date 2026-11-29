import { readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const output = await build({
  entryPoints: ['scripts/penlili/viewer.js'],
  bundle: true,
  minify: true,
  legalComments: 'inline',
  format: 'iife',
  target: ['chrome109', 'safari16'],
  write: false,
});
const js = output.outputFiles[0].text.replace(/[ \t]+$/gm,'').replace(/^ +\t/gm,'\t').replace(/<\/script/gi,'<\\/script');
const model = (await readFile('assets/penlili/penlili.glb')).toString('base64');
const html = '<!doctype html><html lang="zh-CN"><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">' +
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; connect-src blob:; img-src data: blob:; style-src \'unsafe-inline\'; script-src \'unsafe-inline\';">' +
  '<title>penlili</title><style>html,body,canvas{width:100%;height:100%;margin:0;overflow:hidden;touch-action:none}' +
  'canvas{display:block}html{color-scheme:light}html[data-scheme=dark]{color-scheme:dark}'+
  'html.standalone{background:#f8f4f9}html.standalone[data-scheme=dark]{background:#201d2a}</style>' +
  '<canvas role="img" aria-label="可旋转及触摸的 Penlili 三维角色"></canvas>' +
  '<script id="asset" type="application/octet-stream">'+model+'</script>' +
  '<script>if(location.search.includes("proof"))document.documentElement.classList.add("standalone");'+js+'</script></html>';
await writeFile('assets/penlili/mobile.html',html);
