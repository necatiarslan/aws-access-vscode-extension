/* Import this file before any module that uses 'vscode' */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { after } from 'node:test';

export const calls = {
  info: [] as string[],
  error: [] as string[],
  terminal: [] as string[],
  output: [] as string[],
  inputAnswer: undefined as string | undefined,
  /** File picked in the save and open dialogs, undefined cancels them */
  dialogFile: undefined as string | undefined,
  warningAnswer: undefined as string | undefined,
  warningDetail: '',
};

type Listener = (event: any) => void;

function eventStub() {
  const listeners = new Set<Listener>();
  return {
    listeners,
    fire: (event: unknown) => [...listeners].forEach(listener => listener(event)),
    subscribe: (listener: Listener) => {
      listeners.add(listener);
      return { dispose: () => { listeners.delete(listener); } };
    },
  };
}

export const shellIntegrationChanged = eventStub();
export const terminalClosed = eventStub();

const shellIntegration = { executeCommand: (text: string) => { calls.terminal.push(text); } };

/** A terminal whose shell is ready at once, unless told otherwise */
export function createTerminal(isReady = true) {
  return {
    show() {},
    sendText: (text: string) => { calls.terminal.push('sendText: ' + text); },
    shellIntegration: isReady ? shellIntegration : undefined,
  };
}

/** Does what VS Code does when the shell has finished its startup files */
export function makeReady(terminal: unknown) {
  shellIntegrationChanged.fire({ terminal, shellIntegration });
}

const file = (fsPath: string) => ({ fsPath });

const statusBarItem = () => ({ show() {}, hide() {}, dispose() {} });

const vscodeStub = {
  window: {
    createOutputChannel: () => ({
      appendLine: (line: string) => { calls.output.push(line); },
      clear() {}, show() {}, dispose() {},
    }),
    createStatusBarItem: statusBarItem,
    createTerminal: () => createTerminal(),
    onDidChangeTerminalShellIntegration: shellIntegrationChanged.subscribe,
    onDidCloseTerminal: terminalClosed.subscribe,
    showInputBox: async () => calls.inputAnswer,
    showInformationMessage: (message: string) => { calls.info.push(message); },
    showWarningMessage: async (message: string, options?: { detail: string }) => {
      calls.warningDetail = options?.detail ?? '';
      return calls.warningAnswer;
    },
    showSaveDialog: async () => calls.dialogFile && file(calls.dialogFile),
    showOpenDialog: async () => calls.dialogFile && [file(calls.dialogFile)],
    showErrorMessage: (message: string) => { calls.error.push(message); },
  },
  workspace: {
    getConfiguration: () => ({ get: (_name: string, defaultValue: unknown) => defaultValue }),
    fs: {
      readFile: async (uri: { fsPath: string }) => readFileSync(uri.fsPath),
      writeFile: async (uri: { fsPath: string }, content: Uint8Array) => writeFileSync(uri.fsPath, content),
    },
  },
  Uri: { file }, // eslint-disable-line @typescript-eslint/naming-convention
  commands: { registerCommand: () => ({ dispose() {} }), executeCommand() {} },
  env: { shell: '/bin/bash' },
  StatusBarAlignment: { Left: 1 }, // eslint-disable-line @typescript-eslint/naming-convention
};

const nodeModule = require('module');
const originalLoad = nodeModule._load;
nodeModule._load = (name: string, ...args: unknown[]) =>
  name === 'vscode' ? vscodeStub : originalLoad(name, ...args);

// Never touch the real AWS files or credentials of the machine
for (const name of Object.keys(process.env)) {
  if (name.startsWith('AWS_')) { delete process.env[name]; }
}
const folder = mkdtempSync(join(tmpdir(), 'aws-access-test-'));
after(() => rmSync(folder, { recursive: true, force: true }));

export const credentialsPath = join(folder, 'credentials');
export const configPath = join(folder, 'config');
export const loginCommandsPath = join(folder, 'login-commands.json');
process.env.AWS_SHARED_CREDENTIALS_FILE = credentialsPath;
process.env.AWS_CONFIG_FILE = configPath;
process.env.AWS_EC2_METADATA_DISABLED = 'true';

export function writeAwsFiles(credentials: string, config: string = '') {
  writeFileSync(credentialsPath, credentials);
  writeFileSync(configPath, config);
}
