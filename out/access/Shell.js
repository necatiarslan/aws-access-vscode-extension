"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AddCloseCommand = AddCloseCommand;
/**
 * Appends a "wait 5 seconds and close" step to the login command, in the syntax of the user's shell.
 * @param shell path of the default terminal shell, may be empty
 */
function AddCloseCommand(command, shell, platform) {
    const name = (shell.split(/[\\/]/).pop() || "").toLowerCase().replace(/\.exe$/, "");
    if (name === "cmd") {
        return command + " & echo Terminal Will Close In 5 Secs & timeout /t 5 /nobreak >nul & exit 0";
    }
    if (name === "powershell" || name === "pwsh" || (name === "" && platform === "win32")) {
        return command + "; Write-Output 'Terminal Will Close In 5 Secs'; Start-Sleep -Seconds 5; exit 0";
    }
    return command + "; echo 'Terminal Will Close In 5 Secs'; sleep 5; exit 0";
}
//# sourceMappingURL=Shell.js.map