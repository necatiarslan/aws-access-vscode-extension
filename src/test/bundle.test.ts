import './helpers';
import { strict as assert } from 'assert';
import { existsSync } from 'fs';
import { join } from 'path';
import { it } from 'node:test';

const out = join(__dirname, '..', '..', 'out');

it('the bundled extension loads and has its webview files', () => {
  const extension = require(join(out, 'extension.js'));
  assert.equal(typeof extension.activate, 'function');
  assert.equal(typeof extension.deactivate, 'function');
  assert.ok(existsSync(join(out, 'webview', 'vscode-elements.js')));
});
