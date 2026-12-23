/* Import this file before any module that uses 'vscode' */
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { after } from 'node:test';

export const calls = {
  info: [] as string[],
  error: [] as string[],
  terminal: [] as string[],
  output: [] as string[],
  inputAnswer: undefined as string | undefined,
};

const statusBarItem = () => ({ show() {}, hide() {}, dispose() {} });

const vscodeStub = {
  window: {
    createOutputChannel: () => ({
      appendLine: (line: string) => { calls.output.push(line); },
      clear() {}, show() {}, dispose() {},
    }),
    createStatusBarItem: statusBarItem,
    createTerminal: () => ({ show() {}, sendText: (text: string) => { calls.terminal.push(text); } }),
    showInputBox: async () => calls.inputAnswer,
    showInformationMessage: (message: string) => { calls.info.push(message); },
    showWarningMessage() {},
    showErrorMessage: (message: string) => { calls.error.push(message); },
  },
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
process.env.AWS_SHARED_CREDENTIALS_FILE = credentialsPath;
process.env.AWS_CONFIG_FILE = configPath;
process.env.AWS_EC2_METADATA_DISABLED = 'true';

export function writeAwsFiles(credentials: string, config: string = '') {
  writeFileSync(credentialsPath, credentials);
  writeFileSync(configPath, config);
}
