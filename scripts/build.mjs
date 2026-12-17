// esbuild で src/ をまとめて docs/ に出力する
import * as esbuild from 'esbuild';
const watch = process.argv.includes('--watch');
const common = { bundle: true, format: 'iife', target: ['es2020'], minify: !watch, sourcemap: false, legalComments: 'none', logLevel: 'info' };
const ctxs = [
  await esbuild.context({ ...common, entryPoints: ['src/main.js'], outfile: 'docs/app.js' }),
  await esbuild.context({ ...common, entryPoints: ['src/worker.js'], outfile: 'docs/ai-worker.js' }),
];
if (watch) { for (const c of ctxs) await c.watch(); }
else { for (const c of ctxs) { await c.rebuild(); await c.dispose(); } }
