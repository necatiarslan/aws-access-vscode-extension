"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.StatusBarItem = void 0;
/* eslint-disable @typescript-eslint/naming-convention */
const vscode = __importStar(require("vscode"));
const api = __importStar(require("./API"));
const ui = __importStar(require("./UI"));
const fs_1 = require("fs");
const ProfileWebview_1 = require("./ProfileWebview");
class StatusBarItem {
    constructor(context) {
        this.Text = StatusBarItem.LoadingText;
        this.ToolTip = "Loading ...";
        this.ActiveProfile = "default";
        this.AwsLoginShellCommandList = {};
        this.IsAutoLoginPaused = false;
        this.IsMeWhoRefreshedTheCredentials = false;
        this.IsCopyCredentialsToDefaultProfile = false;
        this.HasCredentials = false;
        ui.logToOutput('StatusBarItem.constructor Started');
        this.context = context;
        StatusBarItem.Current = this;
        const statusBarClickedCommand = 'aws-access-vscode-extension.statusBarClicked';
        context.subscriptions.push(vscode.commands.registerCommand(statusBarClickedCommand, StatusBarItem.StatusBarClicked));
        this.awsAccessStatusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 2);
        this.awsAccessStatusBarItem.command = statusBarClickedCommand;
        this.awsAccessStatusBarItem.text = StatusBarItem.LoadingText;
        this.awsAccessStatusBarItem.tooltip = this.ToolTip;
        context.subscriptions.push(this.awsAccessStatusBarItem);
        this.awsAccessStatusBarItem.show();
        const refreshButtonClickedCommand = 'aws-access-vscode-extension.refreshButtonClicked';
        context.subscriptions.push(vscode.commands.registerCommand(refreshButtonClickedCommand, StatusBarItem.RefreshButtonClicked));
        this.awsRefreshStatusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 1);
        this.awsRefreshStatusBarItem.command = refreshButtonClickedCommand;
        context.subscriptions.push(this.awsRefreshStatusBarItem);
        const profileButtonClickedCommand = 'aws-access-vscode-extension.profileButtonClicked';
        context.subscriptions.push(vscode.commands.registerCommand(profileButtonClickedCommand, StatusBarItem.ProfileButtonClicked));
        this.awsProfileStatusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 1);
        this.awsProfileStatusBarItem.command = profileButtonClickedCommand;
        context.subscriptions.push(this.awsProfileStatusBarItem);
        this.ShowLoading();
        this.LoadState();
        this.GetCredentials();
    }
    StartTimer() {
        this.StopTimer();
        this.Timer = setInterval(StatusBarItem.OnTimerTicked, 1 * 1000);
    }
    StopTimer() {
        clearInterval(this.Timer);
    }
    get Profiles() {
        let result = [];
        if (this.IniData) {
            result = Object.keys(this.IniData);
        }
        return result;
    }
    get HasIniCredentials() {
        return this.IniData !== undefined;
    }
    get HasDefaultProfile() {
        return this.Profiles.includes("default");
    }
    OpenCredentialsFile() {
        if (this.HasIniCredentials) {
            let filePath = api.GetCredentialsFilepath();
            if ((0, fs_1.existsSync)(filePath)) {
                ui.openFile(filePath);
            }
            else {
                ui.showWarningMessage("Credentials File NOT Found Path=" + filePath);
            }
        }
        else {
            ui.showWarningMessage("Credentials File NOT Found");
        }
    }
    OpenConfigFile() {
        if (this.HasIniCredentials) {
            let filePath = api.GetConfigFilepath();
            if ((0, fs_1.existsSync)(filePath)) {
                ui.openFile(filePath);
            }
            else {
                ui.showWarningMessage("Config File NOT Found Path=" + filePath);
            }
        }
        else {
            ui.showWarningMessage("Config File NOT Found");
        }
    }
    async TestAwsConnectivity() {
        if (this.HasIniCredentials) {
            await api.TestAwsConnection();
        }
        else {
            ui.showWarningMessage("Config File NOT Found");
        }
    }
    async CopyCredentialsToDefaultProfile() {
        this.IsCopyCredentialsToDefaultProfile = !this.IsCopyCredentialsToDefaultProfile;
        this.RefreshText();
        this.SaveState();
    }
    get ExpirationDateString() {
        let result;
        if (this.IniData) {
            if (this.IniData[this.ActiveProfile] && this.IniData[this.ActiveProfile]["token_expiration"]) {
                result = this.IniData[this.ActiveProfile]["token_expiration"];
            }
        }
        return result;
    }
    get ExpireDate() {
        let result;
        if (this.ExpirationDateString) {
            result = new Date(this.ExpirationDateString);
        }
        return result;
    }
    get HasExpiration() {
        if (this.HasIniCredentials && this.ExpirationDateString) {
            return true;
        }
        return false;
    }
    get IsExpired() {
        if (this.ExpirationDateString) {
            let expireDate = new Date(this.ExpirationDateString);
            let now = new Date();
            return expireDate < now;
        }
        return false;
    }
    get ExpireTime() {
        if (this.ExpirationDateString) {
            let now = new Date();
            let expireDate = new Date(this.ExpirationDateString);
            if (this.IsExpired) {
                return ui.getDuration(expireDate, now);
            }
            else {
                return ui.getDuration(now, expireDate);
            }
        }
        return "";
    }
    async GetCredentials() {
        ui.logToOutput('StatusBarItem.GetDefaultCredentials Started');
        // Load the profiles first, so they can be selected even if the active one has no usable credentials
        const profileData = await api.GetIniProfileData();
        this.IniData = Object.keys(profileData).length > 0 ? profileData : undefined;
        if (!this.Profiles.includes(this.ActiveProfile) && this.Profiles.length > 0) {
            this.ActiveProfile = this.Profiles[0];
            this.AwsLoginShellCommand = this.GetAwsLoginCommand(this.ActiveProfile);
            this.SaveState();
        }
        const iniCredentials = await api.GetIniCredentials(this.ActiveProfile);
        if (iniCredentials) {
            this.HasCredentials = true;
            try {
                await this.SetDefaultCredentials();
            }
            catch (error) {
                ui.logToOutput('StatusBarItem.GetCredentials Error ' + error);
            }
        }
        else {
            this.HasCredentials = await api.GetCredentials() !== undefined;
        }
        if (iniCredentials && this.HasExpiration) {
            this.StartTimer();
        }
        else {
            this.StopTimer();
        }
        this.RefreshText();
    }
    async SetDefaultCredentials() {
        if (!this.IsCopyCredentialsToDefaultProfile) {
            return;
        }
        ui.logToOutput('StatusBarItem.SetDefaultCredentials Started');
        //active profile is default so no need to update
        if (this.ActiveProfile === "default") {
            return;
        }
        if (this.IniData) {
            if (this.IniData[this.ActiveProfile] && this.IniData["default"]) {
                var aws_access_key_id = this.GetCredentialValue(this.ActiveProfile, "aws_access_key_id");
                var aws_secret_access_key = this.GetCredentialValue(this.ActiveProfile, "aws_secret_access_key");
                var aws_session_token = this.GetCredentialValue(this.ActiveProfile, "aws_session_token");
                var aws_security_token = this.GetCredentialValue(this.ActiveProfile, "aws_security_token");
                var token_expiration = this.GetCredentialValue(this.ActiveProfile, "token_expiration");
                if (!aws_access_key_id || !aws_secret_access_key) {
                    //sso, role etc. profiles have no keys to copy
                    return;
                }
                await api.SetCredentials('default', aws_access_key_id, aws_secret_access_key, aws_session_token, aws_security_token, token_expiration);
                ui.logToOutput('StatusBarItem.SetDefaultCredentials Credentials copied to defauld profile');
            }
        }
    }
    GetCredentialValue(profileName, credentialName) {
        if (this.IniData) {
            if (this.IniData[profileName] && this.IniData[profileName][credentialName]) {
                return this.IniData[profileName][credentialName];
            }
        }
        return undefined;
    }
    async SetAwsLoginCommand() {
        ui.logToOutput('StatusBarItem.SetAwsLoginCommand Started');
        let shellCommand = await vscode.window.showInputBox({ placeHolder: 'Aws Login Shell Command' });
        if (shellCommand) {
            if (shellCommand.length > 0) {
                this.AwsLoginShellCommand = shellCommand;
                this.AwsLoginShellCommandList[this.ActiveProfile] = shellCommand;
            }
            else {
                this.AwsLoginShellCommand = undefined;
                this.AwsLoginShellCommandList[this.ActiveProfile] = undefined;
            }
            this.SaveState();
        }
    }
    GetAwsLoginCommand(profile) {
        var result = this.AwsLoginShellCommandList[profile];
        return result;
    }
    SetActiveProfile() {
        ui.logToOutput('StatusBarItem.SetAwsLoginCommand Started');
        if (this.Profiles && this.Profiles.length > 0) {
            let selected = vscode.window.showQuickPick(this.Profiles, { canPickMany: false, placeHolder: 'Select Profile' });
            selected.then(value => {
                if (value) {
                    this.ActiveProfile = value;
                    this.AwsLoginShellCommand = this.GetAwsLoginCommand(this.ActiveProfile);
                    this.ShowLoading();
                    this.GetCredentials();
                    this.SaveState();
                }
            });
        }
        else {
            ui.showWarningMessage("No Profiles Found !!!");
        }
    }
    ShowActiveCredentials() {
        ui.logToOutput('StatusBarItem.ShowActiveCredentials Started');
        ui.showOutputMessage("ActiveProfile: " + this.ActiveProfile, "");
        if (this.HasIniCredentials) {
            //ui.showOutputMessage(this.Credentials);
            if (this.IniData) {
                ui.showOutputMessage(this.IniData[this.ActiveProfile], "", false);
            }
        }
        else {
            ui.showWarningMessage("No Profiles Found !!!");
        }
        ui.showOutputMessage("AwsLoginShellCommand: " + this.AwsLoginShellCommand, "", false);
    }
    ShowDefaultCredentials() {
        ui.logToOutput('StatusBarItem.ShowDefaultCredentials Started');
        if (this.IniData && this.HasDefaultProfile) {
            ui.showOutputMessage(this.IniData["default"]);
        }
        else {
            ui.showWarningMessage("Default Credentials NOT Found");
        }
    }
    ListAwsProfiles() {
        ui.logToOutput('StatusBarItem.ListAwsProfiles Started');
        if (this.Profiles && this.Profiles.length > 0) {
            ui.showOutputMessage(this.Profiles);
        }
        else {
            ui.showWarningMessage("No Profiles Found !!!");
        }
        ui.showOutputMessage("AwsLoginShellCommands: ", "", false);
        ui.showOutputMessage(this.AwsLoginShellCommandList, "", false);
    }
    RunLoginCommand() {
        ui.logToOutput('StatusBarItem.AutoCallLoginCommand Started');
        if (this.AwsLoginShellCommand) {
            if (this.IsExpired) {
                this.AutoLoginHandledExpiration = this.ExpirationKey;
            }
            const terminal = vscode.window.createTerminal("Aws Login");
            terminal.show();
            // const exitCommandBash = `
            // echo "Terminal will close after all jobs finish...";
            // while true; do
            //     jobs_count=$(jobs -r | wc -l)
            //     if [ "$jobs_count" -eq 0 ]; then
            //         echo "No running jobs. Closing in 5 seconds..."
            //         sleep 5
            //         exit
            //     else
            //         echo "There are still $jobs_count running job(s). Waiting 5 seconds..."
            //         sleep 5
            //     fi
            // done
            // `;
            // const exitCommandWindows = `
            // Write-Output "Terminal will close after all jobs finish..."
            // while ($true) {
            //     $jobsCount = (Get-Job | Where-Object { $_.State -eq 'Running' }).Count
            //     if ($jobsCount -eq 0) {
            //         Write-Output "No running jobs. Closing in 5 seconds..."
            //         Start-Sleep -Seconds 5
            //         exit
            //     }
            //     else {
            //         Write-Output "There are still $jobsCount running job(s). Waiting 5 seconds..."
            //         Start-Sleep -Seconds 5
            //     }
            // }
            // `;
            let exitCommandBash = "echo 'Terminal Will Close In 5 Secs'; sleep 5; exit 0";
            let exitCommandWindows = "Write-Output 'Terminal Will Close In 5 Secs'; Start-Sleep -Seconds 5; exit 0";
            let exitCommand = exitCommandBash;
            if (process.platform === "win32") {
                exitCommand = exitCommandWindows;
            }
            let commandToRun = this.AwsLoginShellCommand + "; " + exitCommand;
            ui.logToOutput('StatusBarItem.AutoCallLoginCommand Executing Command=' + commandToRun);
            terminal.sendText(commandToRun);
        }
        else {
            ui.showWarningMessage("Set a Aws Login Shell Command To Run");
            StatusBarItem.OpenCommandPalette();
        }
    }
    get ExpirationKey() {
        return this.ActiveProfile + "|" + this.ExpirationDateString;
    }
    /**
     * Called when the active profile is found expired. Runs the login command at most once per
     * expiration. If this window should not renew, waits for the credentials to be renewed elsewhere.
     */
    OnExpired() {
        if (!this.AwsLoginShellCommand) {
            return;
        }
        if (this.IsMeWhoRefreshedTheCredentials && !this.IsAutoLoginPaused) {
            if (this.AutoLoginHandledExpiration !== this.ExpirationKey) {
                this.RunLoginCommand();
            }
            return;
        }
        if (!this.RefreshTimeout) {
            this.RefreshTimeout = setTimeout(() => {
                this.RefreshTimeout = undefined;
                this.GetCredentials();
            }, 60000);
        }
    }
    PauseAutoLogin() {
        this.IsAutoLoginPaused = !this.IsAutoLoginPaused;
    }
    onDidCloseTerminal(terminal) {
        ui.logToOutput('StatusBarItem.onDidCloseTerminal Started');
        if (terminal.creationOptions.name === "Aws Login") {
            this.IsMeWhoRefreshedTheCredentials = true;
            this.GetCredentials();
        }
    }
    ShowLoading() {
        ui.logToOutput('StatusBarItem.ShowLoading Started');
        this.awsAccessStatusBarItem.text = StatusBarItem.LoadingText;
    }
    RefreshText() {
        ui.logToOutput('StatusBarItem.Refresh Started');
        this.awsRefreshStatusBarItem.hide();
        this.awsProfileStatusBarItem.hide();
        if (this.Profiles && this.Profiles.length > 1) {
            this.awsProfileStatusBarItem.text = "$(account)";
            this.awsProfileStatusBarItem.tooltip = "Select Profile";
            this.awsProfileStatusBarItem.show();
        }
        if (!this.HasCredentials) {
            this.ToolTip = "No Aws Credentials Found !!!";
            this.Text = "$(cloud) Aws No Credentials";
        }
        else if (this.HasIniCredentials && this.HasExpiration && this.IsExpired) {
            this.ToolTip = "Profile:" + this.ActiveProfile + " Expired !!!";
            this.Text = "$(cloud) Expired";
            if (this.AwsLoginShellCommand) {
                this.awsRefreshStatusBarItem.text = "$(sync)";
                this.awsRefreshStatusBarItem.tooltip = "Refresh Aws Token";
                this.awsRefreshStatusBarItem.show();
            }
        }
        else if (this.HasIniCredentials && this.HasExpiration && !this.IsExpired) {
            this.ToolTip = "Profile:" + this.ActiveProfile + " will expire on " + this.ExpirationDateString;
            this.Text = "$(cloud) Expire In " + this.ExpireTime;
        }
        else if (this.HasIniCredentials && !this.HasExpiration) {
            this.ToolTip = "Profile:" + this.ActiveProfile;
            this.Text = "$(cloud) Aws $(check)";
        }
        else {
            this.ToolTip = "You have Aws Credentials";
            this.Text = "$(cloud) Aws $(check)";
        }
        let tooltipLastline = "";
        tooltipLastline += this.GetBoolChar(this.IsMeWhoRefreshedTheCredentials) + "Renew ";
        tooltipLastline += this.GetBoolChar(this.IsCopyCredentialsToDefaultProfile) + "Copy to Default Profile";
        this.ToolTip += "\n" + tooltipLastline;
        this.awsAccessStatusBarItem.tooltip = this.ToolTip;
        this.awsAccessStatusBarItem.text = this.Text;
    }
    GetBoolChar(value) {
        if (value) {
            return "✓";
        }
        else {
            return "x";
        }
    }
    static OnTimerTicked() {
        if (StatusBarItem.Current.HasExpiration) {
            if (StatusBarItem.Current.ExpirationDateString && StatusBarItem.Current.IsExpired) {
                let expireDate = new Date(StatusBarItem.Current.ExpirationDateString);
                StatusBarItem.Current.ToolTip = "Profile:" + StatusBarItem.Current.ActiveProfile + " Expired !!!";
                StatusBarItem.Current.ToolTip += "\nExpire Time:" + expireDate.toLocaleDateString() + " - " + expireDate.toLocaleTimeString();
                StatusBarItem.Current.Text = "$(cloud) Expired";
                StatusBarItem.Current.StopTimer();
                StatusBarItem.Current.OnExpired();
                if (StatusBarItem.Current.AwsLoginShellCommand) {
                    StatusBarItem.Current.awsRefreshStatusBarItem.text = "$(sync)";
                    StatusBarItem.Current.awsRefreshStatusBarItem.tooltip = "Refresh Aws Token";
                    StatusBarItem.Current.awsRefreshStatusBarItem.show();
                }
                else {
                    StatusBarItem.Current.awsRefreshStatusBarItem.hide();
                }
            }
            else {
                StatusBarItem.Current.ToolTip = "Profile:" + StatusBarItem.Current.ActiveProfile;
                StatusBarItem.Current.Text = "$(cloud) Expire In " + StatusBarItem.Current.ExpireTime;
                if (StatusBarItem.Current.IsAutoLoginPaused) {
                    StatusBarItem.Current.ToolTip += "\nAuto Login Paused";
                    StatusBarItem.Current.Text += "(P)";
                }
                if (StatusBarItem.Current.ExpirationDateString) {
                    let expireDate = new Date(StatusBarItem.Current.ExpirationDateString);
                    StatusBarItem.Current.ToolTip += "\nExpire Time:" + expireDate.toLocaleDateString() + " - " + expireDate.toLocaleTimeString();
                }
            }
            let tooltipLastline = "";
            tooltipLastline += StatusBarItem.Current.GetBoolChar(StatusBarItem.Current.IsMeWhoRefreshedTheCredentials) + "Renew ";
            tooltipLastline += StatusBarItem.Current.GetBoolChar(StatusBarItem.Current.IsCopyCredentialsToDefaultProfile) + "Copy to Default Profile ";
            StatusBarItem.Current.ToolTip += "\n" + tooltipLastline;
            StatusBarItem.Current.awsAccessStatusBarItem.tooltip = StatusBarItem.Current.ToolTip;
            StatusBarItem.Current.awsAccessStatusBarItem.text = StatusBarItem.Current.Text;
        }
    }
    static async StatusBarClicked() {
        ui.logToOutput('StatusBarItem.StatusBarClicked Started');
        vscode.commands.executeCommand(ProfileWebview_1.ProfileWebview.OpenCommand);
    }
    static async RefreshButtonClicked() {
        ui.logToOutput('StatusBarItem.RefreshButtonClicked Started');
        if (StatusBarItem.Current.HasExpiration && StatusBarItem.Current.IsExpired) {
            //the credentials may refreshed in another windows, check again
            await StatusBarItem.Current.GetCredentials();
            if (StatusBarItem.Current.HasExpiration && StatusBarItem.Current.IsExpired) {
                StatusBarItem.Current.RunLoginCommand();
            }
        }
    }
    static async ProfileButtonClicked() {
        ui.logToOutput('StatusBarItem.ProfileButtonClicked Started');
        if (StatusBarItem.Current.Profiles.length > 1) {
            StatusBarItem.Current.SetActiveProfile();
        }
    }
    static OpenCommandPalette() {
        const extensionPrefix = 'Aws Access';
        vscode.commands.executeCommand('workbench.action.quickOpen', `> ${extensionPrefix}`);
    }
    SaveState() {
        ui.logToOutput('StatusBarItem.SaveState Started');
        try {
            this.context.globalState.update('ActiveProfile', this.ActiveProfile);
            this.context.globalState.update('AwsLoginShellCommand', this.AwsLoginShellCommand);
            this.context.globalState.update('AwsLoginShellCommandList', this.AwsLoginShellCommandList);
            this.context.globalState.update('IsCopyCredentialsToDefaultProfile', this.IsCopyCredentialsToDefaultProfile);
        }
        catch (error) {
            ui.logToOutput("StatusBarItem.SaveState Error !!!");
        }
    }
    LoadState() {
        ui.logToOutput('StatusBarItem.LoadState Started');
        try {
            let ActiveProfileTemp = this.context.globalState.get('ActiveProfile');
            if (ActiveProfileTemp) {
                this.ActiveProfile = ActiveProfileTemp;
            }
            let AwsLoginShellCommandTemp = this.context.globalState.get('AwsLoginShellCommand');
            if (AwsLoginShellCommandTemp) {
                this.AwsLoginShellCommand = AwsLoginShellCommandTemp;
            }
            let AwsLoginShellCommandListTemp = this.context.globalState.get('AwsLoginShellCommandList');
            if (AwsLoginShellCommandListTemp) {
                this.AwsLoginShellCommandList = AwsLoginShellCommandListTemp;
            }
            let IsCopyCredentialsToDefaultProfileTemp = this.context.globalState.get('IsCopyCredentialsToDefaultProfile');
            if (IsCopyCredentialsToDefaultProfileTemp) {
                this.IsCopyCredentialsToDefaultProfile = IsCopyCredentialsToDefaultProfileTemp;
            }
        }
        catch (error) {
            ui.logToOutput("dagTreeView.LoadState Error !!!");
        }
    }
}
exports.StatusBarItem = StatusBarItem;
StatusBarItem.LoadingText = "$(cloud) Aws $(sync~spin)";
//# sourceMappingURL=StatusBarItem.js.map