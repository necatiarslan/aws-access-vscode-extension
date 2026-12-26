function getShellName(shell: string): string {
  return (shell.split(/[\\/]/).pop() || "").toLowerCase().replace(/\.exe$/, "");
}

/**
 * Milliseconds to wait for the shell integration of a new terminal before running a command without it.
 * @param shell path of the default terminal shell, may be empty
 */
export function GetReadyTimeout(shell: string, isIntegrationEnabled: boolean): number {
  const name = getShellName(shell);

  // cmd has no shell integration, and keeps typed text until it is ready
  if (name === "cmd") {
    return 0;
  }

  // These activate the integration reliably, so a long wait means slow startup files
  if (isIntegrationEnabled && ["zsh", "bash", "fish"].includes(name)) {
    return 30000;
  }

  // The integration may never activate, e.g. the PowerShell execution policy can block it
  return 3000;
}

/**
 * Appends a "wait 5 seconds and close" step to the login command, in the syntax of the user's shell.
 * @param shell path of the default terminal shell, may be empty
 */
export function AddCloseCommand(command: string, shell: string, platform: string): string {
  const name = getShellName(shell);

  if (name === "cmd") {
    return command + " & echo Terminal Will Close In 5 Secs & timeout /t 5 /nobreak >nul & exit 0";
  }

  if (name === "powershell" || name === "pwsh" || (name === "" && platform === "win32")) {
    return command + "; Write-Output 'Terminal Will Close In 5 Secs'; Start-Sleep -Seconds 5; exit 0";
  }

  return command + "; echo 'Terminal Will Close In 5 Secs'; sleep 5; exit 0";
}
