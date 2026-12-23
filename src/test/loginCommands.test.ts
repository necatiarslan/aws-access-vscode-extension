import { calls, loginCommandsPath, writeAwsFiles } from './helpers';
import { strict as assert } from 'assert';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { ExtensionContext } from 'vscode';
import { GetExportFileName, ParseLoginCommands, SerializeLoginCommands } from '../access/LoginCommands';
import { StatusBarItem } from '../access/StatusBarItem';

describe('login command file', () => {
  it('has the local time in its name', () => {
    assert.equal(GetExportFileName(new Date(2026, 0, 31, 9, 5, 7)), 'aws-login-commands-2026-01-31-090507.json');
  });

  it('keeps the commands, but not the cleared ones', () => {
    const commands = { b: 'aws sso login --profile "my dev"', cleared: undefined, a: 'x' };
    assert.deepEqual(ParseLoginCommands(SerializeLoginCommands(commands)), { a: 'x', b: commands.b });
  });

  for (const text of ['', 'text', '[]', 'null', '"x"', '{"a": 1}', '{"a": " "}', '{"a": "x", "b": null}', '{"a": "x\\ny"}']) {
    it(`rejects ${text || 'an empty file'}`, () => {
      assert.throws(() => ParseLoginCommands(text));
    });
  }
});

describe('login command export and import', () => {
  let item: StatusBarItem;
  let saved: Record<string, unknown>;

  beforeEach(() => {
    writeAwsFiles('');
    rmSync(loginCommandsPath, { force: true });
    saved = {};
    const context = {
      subscriptions: [],
      globalState: { get() {}, update: (key: string, value: unknown) => { saved[key] = value; } },
    } as unknown as ExtensionContext;
    const original = StatusBarItem.prototype.GetCredentials;
    StatusBarItem.prototype.GetCredentials = async () => {};
    item = new StatusBarItem(context);
    StatusBarItem.prototype.GetCredentials = original;
    item.ActiveProfile = 'dev';
    item.AwsLoginShellCommandList = { dev: 'old', other: 'keep' };
    item.AwsLoginShellCommand = 'old';
    calls.dialogFile = loginCommandsPath;
    calls.warningAnswer = 'Import';
    calls.error.length = 0;
    calls.output.length = 0;
  });

  afterEach(() => {
    item.Dispose();
    calls.dialogFile = undefined;
    calls.warningAnswer = undefined;
  });

  it('exports to the selected file, and nothing if cancelled', async () => {
    calls.dialogFile = undefined;
    await item.ExportLoginCommands();
    assert.equal(existsSync(loginCommandsPath), false);

    calls.dialogFile = loginCommandsPath;
    await item.ExportLoginCommands();
    assert.deepEqual(JSON.parse(readFileSync(loginCommandsPath, 'utf8')), { dev: 'old', other: 'keep' });
  });

  it('imports into the current commands, including the active one', async () => {
    writeFileSync(loginCommandsPath, '{"dev": "new", "added": "x"}');
    await item.ImportLoginCommands();
    assert.deepEqual(item.AwsLoginShellCommandList, { dev: 'new', other: 'keep', added: 'x' });
    assert.equal(item.AwsLoginShellCommand, 'new');
    assert.equal(saved.AwsLoginShellCommand, 'new');
    assert.match(calls.warningDetail, /dev \(replaces the current command\):\nnew/);
    assert.match(calls.warningDetail, /added:\nx/);
    assert.ok(!calls.output.join().includes('new'));
  });

  it('limits the length of the confirmation', async () => {
    const many = Object.fromEntries(Array.from({ length: 12 }, (item, i) => ['p' + i, 'x']));
    writeFileSync(loginCommandsPath, JSON.stringify(many));
    await item.ImportLoginCommands();
    assert.match(calls.warningDetail, /p9:\nx\n\nand 2 more, open the file to see them$/);
  });

  it('changes nothing if not confirmed or the file is not valid', async () => {
    writeFileSync(loginCommandsPath, '{"dev": "new"}');
    calls.warningAnswer = undefined;
    await item.ImportLoginCommands();

    writeFileSync(loginCommandsPath, '{"dev": "new", "added": 1}');
    calls.warningAnswer = 'Import';
    await item.ImportLoginCommands();

    assert.equal(calls.error.length, 1);
    assert.deepEqual(item.AwsLoginShellCommandList, { dev: 'old', other: 'keep' });
    assert.equal(item.AwsLoginShellCommand, 'old');
    assert.deepEqual(saved, {});
  });
});
