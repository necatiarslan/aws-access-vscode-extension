// Bundles the extension into out/, with the files its webview needs.
// Usage: node esbuild.js [--watch | --production]
const { cpSync, rmSync } = require('fs');
const esbuild = require('esbuild');

const watch = process.argv.includes('--watch');
const production = process.argv.includes('--production');

const options = {
  entryPoints: ['src/extension.ts'],
  outfile: 'out/extension.js',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  external: ['vscode'],
  minify: production,
  sourcemap: !production,
  logLevel: 'info',
};

async function main() {
  rmSync('out', { recursive: true, force: true });
  cpSync('node_modules/@vscode-elements/elements/dist/bundled.js', 'out/webview/vscode-elements.js');

  if (watch) {
    const context = await esbuild.context(options);
    await context.watch();
  } else {
    await esbuild.build(options);
  }
}

main().catch(() => process.exit(1));
