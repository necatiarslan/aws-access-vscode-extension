import { calls, credentialsPath, integrationListeners, loginTerminal, vscodeStub, writeAwsFiles } from './helpers';
import { strict as assert } from 'assert';
import { readFileSync } from 'fs';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { ExtensionContext, Terminal } from 'vscode';
import { StatusBarItem } from '../access/StatusBarItem';

const context = {
  subscriptions: [],
  globalState: { get() {}, update() {} },
} as unknown as ExtensionContext;

function profile(name: string, expiresInSeconds?: number): string {
  const expiration = expiresInSeconds === undefined
    ? ''
    : `token_expiration = ${new Date(Date.now() + expiresInSeconds * 1000).toISOString()}\n`;
  return `[${name}]\naws_access_key_id = KEY-${name}\naws_secret_access_key = s\n${expiration}`;
}

let item: StatusBarItem;

/** The constructor starts a refresh that can not be awaited, so it is skipped here */
function createItem(): StatusBarItem {
  const original = StatusBarItem.prototype.GetCredentials;
  StatusBarItem.prototype.GetCredentials = async () => {};
  try {
    return new StatusBarItem(context);
  } finally {
    StatusBarItem.prototype.GetCredentials = original;
  }
}

/** Loads the files into the extension, then does what the one second timer does */
async function refresh(credentials: string) {
  writeAwsFiles(credentials);
  await item.GetCredentials();
  StatusBarItem.OnTimerTicked();
}

beforeEach(() => {
  delete process.env.AWS_PROFILE;
  calls.terminal.length = 0;
  calls.output.length = 0;
  writeAwsFiles('');
  item = createItem();
  item.AwsLoginShellCommand = 'login';
});

afterEach(() => item.Dispose());

describe('active profile', () => {
  it('falls back to an existing profile, with its own login command', async () => {
    item.AwsLoginShellCommandList = { dev: 'login dev' };
    await refresh(profile('dev'));
    assert.equal(item.ActiveProfile, 'dev');
    assert.equal(item.AwsLoginShellCommand, 'login dev');
    assert.equal(item.HasCredentials, true);
  });

  it('is shared through AWS_PROFILE', async () => {
    item.ActiveProfile = 'b';
    await refresh(profile('a') + profile('b'));
    assert.equal(process.env.AWS_PROFILE, 'b');
  });

  it('starts as AWS_PROFILE if none was saved', () => {
    process.env.AWS_PROFILE = 'dev';
    item.Dispose();
    item = createItem();
    assert.equal(item.ActiveProfile, 'dev');
  });
});

describe('expiration', () => {
  it('tells if the token is expired', async () => {
    await refresh(profile('default', 3600));
    assert.equal(item.IsExpired, false);
    await refresh(profile('default', -5));
    assert.equal(item.IsExpired, true);
    await refresh(profile('default'));
    assert.equal(item.HasExpiration, false);
    assert.equal(item.IsExpired, false);
  });

  it('runs the login command once per expiration', async () => {
    item.IsMeWhoRefreshedTheCredentials = true;
    const expired = profile('default', -3600);
    await refresh(expired);
    await refresh(expired);
    assert.equal(calls.terminal.length, 1);
    await refresh(profile('default', -5));
    assert.equal(calls.terminal.length, 2);
  });

  it('does not run the login command before the expiration', async () => {
    item.IsMeWhoRefreshedTheCredentials = true;
    await refresh(profile('default', 60));
    assert.equal(calls.terminal.length, 0);
  });

  it('does not run it while paused, but a manual run works', async () => {
    item.IsMeWhoRefreshedTheCredentials = true;
    item.IsAutoLoginPaused = true;
    await refresh(profile('default', -5));
    assert.equal(calls.terminal.length, 0);
    item.RunLoginCommand();
    assert.equal(calls.terminal.length, 1);
  });

  it('picks up credentials renewed by another window', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    await refresh(profile('default', -5));
    assert.equal(calls.terminal.length, 0);

    writeAwsFiles(profile('default', 3600));
    const getCredentials = t.mock.method(item, 'GetCredentials');
    t.mock.timers.tick(60000);
    assert.equal(getCredentials.mock.callCount(), 1);
    await getCredentials.mock.calls[0].result;
    assert.equal(item.IsExpired, false);
  });
});

describe('commands', () => {
  it('sets, keeps on cancel and clears the login command', async () => {
    calls.inputAnswer = ' my login ';
    await item.SetAwsLoginCommand();
    assert.equal(item.AwsLoginShellCommand, 'my login');
    calls.inputAnswer = undefined;
    await item.SetAwsLoginCommand();
    assert.equal(item.AwsLoginShellCommand, 'my login');
    calls.inputAnswer = '';
    await item.SetAwsLoginCommand();
    assert.equal(item.AwsLoginShellCommand, undefined);
  });

  it('does not log the login command', () => {
    item.AwsLoginShellCommand = 'login --password hunter2';
    item.RunLoginCommand();
    assert.match(calls.terminal[0], /hunter2/);
    assert.doesNotMatch(calls.output.join('\n'), /hunter2/);
  });

  it('copies the active profile to default, but not a profile without keys', async () => {
    item.IsCopyCredentialsToDefaultProfile = true;
    item.ActiveProfile = 'dev';
    await refresh(profile('default') + profile('dev'));
    assert.match(readFileSync(credentialsPath, 'utf8'), /^\[default\]\naws_access_key_id = KEY-dev\n/);

    const withSso = profile('default') + '[sso]\nsso_session = s\n';
    writeAwsFiles(withSso);
    item.ActiveProfile = 'sso';
    item.IniData = { default: { aws_access_key_id: 'x' }, sso: { sso_session: 's' } }; // eslint-disable-line @typescript-eslint/naming-convention
    await item.SetDefaultCredentials();
    assert.equal(readFileSync(credentialsPath, 'utf8'), withSso);
  });

  it('copies to default on request while automatic copy is off, using the current file', async () => {
    item.ActiveProfile = 'dev';
    await refresh(profile('default') + profile('dev'));
    assert.match(readFileSync(credentialsPath, 'utf8'), /KEY-default/);

    writeAwsFiles(profile('default') + profile('dev').replace('KEY-dev', 'KEY-renewed'));
    await item.CopyActiveProfileToDefault();
    assert.match(readFileSync(credentialsPath, 'utf8'), /^\[default\]\naws_access_key_id = KEY-renewed\n/);
    assert.equal(item.GetCredentialValue('default', 'aws_access_key_id'), 'KEY-renewed');
    assert.equal(item.IsCopyCredentialsToDefaultProfile, false);
  });

  it('does not copy to default if it is active, missing or the profile has no keys', async () => {
    for (const [active, content] of [
      ['default', profile('default') + profile('dev')],
      ['dev', profile('dev')],
      ['sso', profile('default') + '[sso]\nsso_session = s\n'],
      ['removed', profile('default') + profile('dev')],
    ]) {
      writeAwsFiles(content);
      item.ActiveProfile = active;
      await item.CopyActiveProfileToDefault();
      assert.equal(readFileSync(credentialsPath, 'utf8'), content, active);
    }
  });
});

describe('login terminal startup', () => {
  function ready(terminal: ReturnType<typeof loginTerminal>) {
    for (const listener of integrationListeners) {
      listener({ terminal });
    }
  }

  it('waits for its own shell and sends the original command only once', t => {
    const terminal = loginTerminal(false);
    t.mock.method(vscodeStub.window, 'createTerminal', () => terminal);
    item.RunLoginCommand();
    item.AwsLoginShellCommand = 'other';
    ready(loginTerminal());
    assert.deepEqual(calls.terminal, []);
    ready(terminal);
    ready(terminal);
    assert.equal(calls.terminal.length, 1);
    assert.match(calls.terminal[0], /^login; echo/);
    assert.equal(integrationListeners.size, 0);
  });

  it('cancels a pending login when the terminal closes', t => {
    const terminal = loginTerminal(false);
    t.mock.method(vscodeStub.window, 'createTerminal', () => terminal);
    t.mock.method(item, 'GetCredentials', async () => {});
    item.RunLoginCommand();
    item.onDidCloseTerminal(terminal as unknown as Terminal);
    ready(terminal);
    assert.deepEqual(calls.terminal, []);
    assert.equal(integrationListeners.size, 0);
  });

  it('requires confirmation to run without shell integration', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const terminal = loginTerminal(false);
    t.mock.method(vscodeStub.window, 'createTerminal', () => terminal);
    t.mock.method(vscodeStub.window, 'showInformationMessage', async () => 'Run now');
    item.RunLoginCommand();
    t.mock.timers.tick(10000);
    assert.deepEqual(calls.terminal, []);
    await Promise.resolve();
    assert.equal(calls.terminal.length, 1);
    ready(terminal);
    assert.equal(calls.terminal.length, 1);
  });
});
