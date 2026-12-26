import * as vscode from 'vscode';
import * as ui from './UI';
import { GetReadyTimeout } from './Shell';

/**
 * Runs a command once the shell of a new terminal has finished its startup files (.zshrc, .bashrc ...).
 * Text sent earlier can be swallowed by the commands in those files. VS Code activates the shell
 * integration after the startup files, so that is the ready signal. If it never activates, the
 * command is sent after a timeout.
 * @returns cancels the wait when disposed
 */
export function RunWhenReady(terminal: vscode.Terminal, command: string, shell: string): vscode.Disposable {
  const listeners: vscode.Disposable[] = [];
  let timeout: NodeJS.Timeout | undefined;

  const stopWaiting = () => {
    clearTimeout(timeout);
    listeners.splice(0).forEach(listener => listener.dispose());
  };

  const run = (shellIntegration: vscode.TerminalShellIntegration) => {
    stopWaiting();
    shellIntegration.executeCommand(command);
  };

  if (terminal.shellIntegration) {
    run(terminal.shellIntegration);
    return { dispose: stopWaiting };
  }

  const isIntegrationEnabled = vscode.workspace.getConfiguration('terminal.integrated.shellIntegration').get<boolean>('enabled', true);
  const readyTimeout = GetReadyTimeout(shell, isIntegrationEnabled);
  if (readyTimeout === 0) {
    terminal.sendText(command);
    return { dispose: stopWaiting };
  }

  listeners.push(
    vscode.window.onDidChangeTerminalShellIntegration(event => {
      if (event.terminal === terminal) { run(event.shellIntegration); }
    }),
    vscode.window.onDidCloseTerminal(closed => {
      if (closed === terminal) { stopWaiting(); }
    }),
  );
  timeout = setTimeout(() => {
    stopWaiting();
    ui.logToOutput('RunWhenReady Shell integration did not activate, sending the login command anyway');
    terminal.sendText(command);
  }, readyTimeout);

  return { dispose: stopWaiting };
}
