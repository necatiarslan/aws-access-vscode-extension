import { calls, createTerminal, makeReady, shellIntegrationChanged, terminalClosed } from './helpers';
import { strict as assert } from 'assert';
import { beforeEach, describe, it } from 'node:test';
import type { Terminal } from 'vscode';
import { RunWhenReady } from '../access/LoginTerminal';
import { GetReadyTimeout } from '../access/Shell';

const newTerminal = (isReady = false) => createTerminal(isReady) as unknown as Terminal;

function assertNotWaiting() {
  assert.equal(shellIntegrationChanged.listeners.size, 0);
  assert.equal(terminalClosed.listeners.size, 0);
}

describe('RunWhenReady', () => {
  beforeEach(() => {
    calls.terminal.length = 0;
  });

  it('waits for its own terminal, and runs once', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const terminal = newTerminal();
    RunWhenReady(terminal, 'login', '/bin/zsh');
    t.mock.timers.tick(10000);
    makeReady(newTerminal());
    assert.deepEqual(calls.terminal, []);

    makeReady(terminal);
    makeReady(terminal);
    t.mock.timers.tick(60000);
    assert.deepEqual(calls.terminal, ['login']);
    assertNotWaiting();
  });

  it('runs at once if the shell is ready', () => {
    RunWhenReady(newTerminal(true), 'login', '/bin/zsh');
    assert.deepEqual(calls.terminal, ['login']);
    assertNotWaiting();
  });

  it('sends the command after the timeout without shell integration', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const terminal = newTerminal();
    RunWhenReady(terminal, 'login', '/bin/zsh');
    t.mock.timers.tick(30000);
    makeReady(terminal);
    assert.deepEqual(calls.terminal, ['sendText: login']);
    assertNotWaiting();
  });

  it('does not run if the terminal is closed or the wait is cancelled', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const terminal = newTerminal();
    RunWhenReady(terminal, 'login', '/bin/zsh');
    terminalClosed.fire(terminal);
    RunWhenReady(terminal, 'login', '/bin/zsh').dispose();
    t.mock.timers.tick(60000);
    assert.deepEqual(calls.terminal, []);
    assertNotWaiting();
  });

  it('sends the command at once in cmd', () => {
    RunWhenReady(newTerminal(), 'login', 'C:\\Windows\\System32\\cmd.exe');
    assert.deepEqual(calls.terminal, ['sendText: login']);
  });
});

describe('GetReadyTimeout', () => {
  const cases: [string, boolean, number][] = [
    ['/bin/zsh', true, 30000],
    ['C:\\Program Files\\Git\\bin\\bash.exe', true, 30000],
    ['/bin/zsh', false, 3000],
    ['/usr/bin/pwsh', true, 3000],
    ['', true, 3000],
    ['C:\\Windows\\System32\\cmd.exe', true, 0],
  ];
  for (const [shell, isEnabled, expected] of cases) {
    it(`is ${expected} for "${shell}", integration ${isEnabled}`, () => assert.equal(GetReadyTimeout(shell, isEnabled), expected));
  }
});
