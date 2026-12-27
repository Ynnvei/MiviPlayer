const fs = require('node:fs'), path = require('node:path'), esbuild = require('esbuild');
const root = path.resolve(__dirname, '..');
esbuild.build({
  absWorkingDir: root,
  entryPoints: ['vendor/amll-background/entry.ts'],
  outfile: 'src/vendor/amll-background.js', bundle: true, format: 'esm',
  target: 'es2022', minify: true, legalComments: 'inline',
  alias: { '#utils': path.join(root, 'vendor/amll-background/src/utils') },
  plugins: [{ name: 'raw-glsl', setup(build) {
    build.onResolve({ filter: /\.glsl\?raw$/ }, args => ({ path: path.resolve(args.resolveDir, args.path.slice(0, -4)), namespace: 'raw-glsl' }));
    build.onLoad({ filter: /.*/, namespace: 'raw-glsl' }, args => ({ contents: fs.readFileSync(args.path, 'utf8'), loader: 'text' }));
  } }],
}).catch(error => { console.error(error); process.exitCode = 1; });
