/* eslint-disable @typescript-eslint/naming-convention */
import * as vscode from 'vscode';
import * as api from './API';
import * as ui from './UI';
import { ParsedIniData } from "@aws-sdk/types";
import { existsSync } from 'fs';
import { ProfileWebview } from './ProfileWebview';
import { MaskProfileData } from './Secrets';
import { AddCloseCommand } from './Shell';
import { GetExportFileName, ParseLoginCommands, SerializeLoginCommands } from './LoginCommands';
import { homedir } from 'os';
import { join } from 'path';

export class StatusBarItem {

    public static LoadingText:string = "$(cloud) Aws $(sync~spin)";
    public static Current: StatusBarItem;
    public context: vscode.ExtensionContext;
    public awsAccessStatusBarItem: vscode.StatusBarItem;
    public awsRefreshStatusBarItem: vscode.StatusBarItem;
    public awsProfileStatusBarItem: vscode.StatusBarItem;

    public Text: string = StatusBarItem.LoadingText;
    public ToolTip:string = "Loading ...";

    public ActiveProfile:string = "default";
    public IniData:ParsedIniData | undefined;
    public AwsLoginShellCommand:string | undefined;
    public AwsLoginShellCommandList:{[key:string]:string|undefined;} = {};
    public Timer: NodeJS.Timeout | undefined;

    public AutoLoginHandledExpiration:string | undefined;
    private RefreshTimeout: NodeJS.Timeout | undefined;
    private readonly PendingLogins = new Map<vscode.Terminal, () => void>();
    private IsDisposed:boolean = false;
    public IsAutoLoginPaused:boolean = false;
    public IsMeWhoRefreshedTheCredentials:boolean = false;
    public IsCopyCredentialsToDefaultProfile:boolean = false;
    public HasCredentials:boolean = false;


	constructor(context: vscode.ExtensionContext) {
		ui.logToOutput('StatusBarItem.constructor Started');
		this.context = context;
		StatusBarItem.Current = this;

        const statusBarClickedCommand = 'aws-credentials-vscode-extension.statusBarClicked';
        context.subscriptions.push(vscode.commands.registerCommand(statusBarClickedCommand, StatusBarItem.StatusBarClicked));

        this.awsAccessStatusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 2);
        this.awsAccessStatusBarItem.command = statusBarClickedCommand;
        this.awsAccessStatusBarItem.text = StatusBarItem.LoadingText;
        this.awsAccessStatusBarItem.tooltip = this.ToolTip;
        context.subscriptions.push(this.awsAccessStatusBarItem);
        this.awsAccessStatusBarItem.show();

        const refreshButtonClickedCommand = 'aws-credentials-vscode-extension.refreshButtonClicked';
        context.subscriptions.push(vscode.commands.registerCommand(refreshButtonClickedCommand, StatusBarItem.RefreshButtonClicked));
        this.awsRefreshStatusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 1);
        this.awsRefreshStatusBarItem.command = refreshButtonClickedCommand;
        context.subscriptions.push(this.awsRefreshStatusBarItem);
        
        const profileButtonClickedCommand = 'aws-credentials-vscode-extension.profileButtonClicked';
        context.subscriptions.push(vscode.commands.registerCommand(profileButtonClickedCommand, StatusBarItem.ProfileButtonClicked));
        this.awsProfileStatusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 1);
        this.awsProfileStatusBarItem.command = profileButtonClickedCommand;
        context.subscriptions.push(this.awsProfileStatusBarItem);

        this.ShowLoading();
        this.LoadState();
        this.GetCredentials();
	}

    public StartTimer()
    {
        this.StopTimer();
        if(this.IsDisposed)
        {
            return;
        }
        this.Timer = setInterval(StatusBarItem.OnTimerTicked, 1 * 1000);
    }

    public StopTimer(){
        clearInterval(this.Timer);
    }

    public Dispose()
    {
        this.IsDisposed = true;
        for(const cancel of this.PendingLogins.values())
        {
            cancel();
        }
        this.StopTimer();
        clearTimeout(this.RefreshTimeout);
        this.RefreshTimeout = undefined;
    }

    public get Profiles():string[]{
        let result:string[] = [];
        if(this.IniData)
        {
            result = Object.keys(this.IniData);
        }
        return result;
    }

    public get HasIniCredentials():boolean
    {
        return this.IniData !== undefined;
    }

    public get HasDefaultProfile():boolean
    {
        return this.Profiles.includes("default");
    }

    public OpenCredentialsFile()
    {
        if(this.HasIniCredentials)
        {
            let filePath = api.GetCredentialsFilepath();
            if (existsSync(filePath))
            {
                ui.openFile(filePath);
            }
            else
            {
                ui.showWarningMessage("Credentials File NOT Found Path=" + filePath);
            }
        }
        else
        {
            ui.showWarningMessage("Credentials File NOT Found");
        }
    }

    public OpenConfigFile()
    {
        if(this.HasIniCredentials)
        {
            let filePath = api.GetConfigFilepath();
            if (existsSync(filePath))
            {
                ui.openFile(filePath);
            }
            else
            {
                ui.showWarningMessage("Config File NOT Found Path=" + filePath);
            }
        }
        else
        {
            ui.showWarningMessage("Config File NOT Found");
        }
    }

    public async TestAwsConnectivity()
    {
        if(this.HasIniCredentials)
        {
            await api.TestAwsConnection();
        }
        else
        {
            ui.showWarningMessage("Config File NOT Found");
        }
    }

    public async CopyCredentialsToDefaultProfile(){
        this.IsCopyCredentialsToDefaultProfile = !this.IsCopyCredentialsToDefaultProfile;
        this.RefreshText();
        this.SaveState();
    }

    public get ExpirationDateString():string | undefined
    {
        let result:string | undefined;

        if(this.IniData)
        {
            if(this.IniData[this.ActiveProfile] && this.IniData[this.ActiveProfile]["token_expiration"])
            {
                result = this.IniData[this.ActiveProfile]["token_expiration"];
            }            
        }

        return result;
    }

    public get ExpireDate():Date | undefined
    {
        let result:Date | undefined;

        if(this.ExpirationDateString)
        {
            result = new Date(this.ExpirationDateString);         
        }

        return result;
    }

    public get HasExpiration():boolean{
        if(this.HasIniCredentials && this.ExpirationDateString)
        {
            return true;
        }

        return false;
    }

    public get IsExpired():boolean{

        if(this.ExpirationDateString)
        {
            let expireDate = new Date(this.ExpirationDateString);
            let now = new Date();
            return expireDate < now;
        }
        
        return false;
    }

    public get ExpireTime():string{
        if(this.ExpirationDateString)
        {
            let now = new Date();
            let expireDate = new Date(this.ExpirationDateString);
            if(this.IsExpired)
            {
                return ui.getDuration(expireDate, now);
            }
            else
            {
                return ui.getDuration(now, expireDate);
            }
            
        }
        return "";
    }

    public async GetCredentials(){
        ui.logToOutput('StatusBarItem.GetDefaultCredentials Started');

        // Load the profiles first, so they can be selected even if the active one has no usable credentials
        const profileData = await api.GetIniProfileData();
        this.IniData = Object.keys(profileData).length > 0 ? profileData : undefined;

        if(!this.Profiles.includes(this.ActiveProfile) && this.Profiles.length > 0)
        {
            this.ActiveProfile = this.Profiles[0];
            this.AwsLoginShellCommand = this.GetAwsLoginCommand(this.ActiveProfile);
            this.SaveState();
        }

        this.ShareActiveProfile();

        const iniCredentials = await api.GetIniCredentials(this.ActiveProfile);
        if (iniCredentials){ 
            this.HasCredentials = true;
            try
            {
                await this.SetDefaultCredentials();
            }
            catch(error)
            {
                ui.logToOutput('StatusBarItem.GetCredentials Error ' + error);
            }            
        }
        else{
            this.HasCredentials = await api.GetCredentials() !== undefined;
        }

        if(iniCredentials && this.HasExpiration)
        {
            this.StartTimer();
        }
        else
        {
            this.StopTimer();
        }

        this.RefreshText();
 
    }

    /**
     * Other extensions run in the same process, so they use the active profile through AWS_PROFILE.
     * A profile that does not exist is not shared, since it would hide credentials in environment variables.
     */
    private ShareActiveProfile()
    {
        if(this.Profiles.includes(this.ActiveProfile))
        {
            process.env.AWS_PROFILE = this.ActiveProfile;
        }
    }

    /** Copies the active profile to default, if automatic copy is enabled */
    public async SetDefaultCredentials(){
        if(!this.IsCopyCredentialsToDefaultProfile || this.CopyToDefaultBlocker)
        {
            return;
        }

        await this.WriteDefaultCredentials();
    }

    /** Why the active profile can not be copied to the default profile, undefined if it can be */
    public get CopyToDefaultBlocker():string | undefined
    {
        if(this.ActiveProfile === "default")
        {
            return "The active profile is already the default profile.";
        }
        if(!this.HasDefaultProfile)
        {
            return "There is no default profile to copy to.";
        }
        if(!this.GetCredentialValue(this.ActiveProfile, "aws_access_key_id") || !this.GetCredentialValue(this.ActiveProfile, "aws_secret_access_key"))
        {
            //sso, role etc. profiles
            return "Profile " + this.ActiveProfile + " has no access keys to copy.";
        }
        return undefined;
    }

    /** Copies the active profile to default once, even if automatic copy is disabled */
    public async CopyActiveProfileToDefault()
    {
        ui.logToOutput('StatusBarItem.CopyActiveProfileToDefault Started');
        const profile = this.ActiveProfile;
        try
        {
            //the files may have changed since they were loaded, do not copy old credentials
            await this.GetCredentials();
            if(this.ActiveProfile !== profile)
            {
                ui.showWarningMessage("Profile " + profile + " NOT Found");
                return;
            }
            if(this.CopyToDefaultBlocker)
            {
                ui.showWarningMessage(this.CopyToDefaultBlocker);
                return;
            }

            await this.WriteDefaultCredentials();
            await this.GetCredentials();
            ui.showInfoMessage("Credentials of " + profile + " are copied to the default profile");
        }
        catch(error: any)
        {
            ui.showErrorMessage("Copy to default profile failed", error);
            ui.logToOutput('StatusBarItem.CopyActiveProfileToDefault Error !!!', error);
        }
    }

    private async WriteDefaultCredentials()
    {
        const value = (name:string) => this.GetCredentialValue(this.ActiveProfile, name);
        await api.SetCredentials(
            'default',
            value("aws_access_key_id")!,
            value("aws_secret_access_key")!,
            value("aws_session_token"),
            value("aws_security_token"),
            value("token_expiration"),
        );
        ui.logToOutput('StatusBarItem.WriteDefaultCredentials Credentials copied to default profile');
    }

    public GetCredentialValue(profileName:string, credentialName:string):string|undefined{
        if(this.IniData)
        {
            if(this.IniData[profileName] && this.IniData[profileName][credentialName])
            {
                return this.IniData[profileName][credentialName];
            }
        }
        return undefined;
    }

    public async SetAwsLoginCommand(){
        ui.logToOutput('StatusBarItem.SetAwsLoginCommand Started');
        
        const profile = this.ActiveProfile;
        const input = await vscode.window.showInputBox({
            prompt: 'Aws Login Shell Command for profile ' + profile + '. Leave empty to clear.',
            placeHolder: 'Aws Login Shell Command',
            value: this.GetAwsLoginCommand(profile),
        });
        if(input === undefined)
        {
            return; //cancelled
        }

        const shellCommand = input.trim() || undefined;
        this.AwsLoginShellCommandList[profile] = shellCommand;
        if(profile === this.ActiveProfile)
        {
            this.AwsLoginShellCommand = shellCommand;
        }
        this.SaveState();
        this.RefreshText();
    }

    public get HasLoginCommands():boolean
    {
        return Object.values(this.AwsLoginShellCommandList).some(command => command);
    }

    /** Saves the login commands of all profiles to a JSON file */
    public async ExportLoginCommands()
    {
        ui.logToOutput('StatusBarItem.ExportLoginCommands Started');
        if(!this.HasLoginCommands)
        {
            ui.showWarningMessage("No login commands to export");
            return;
        }

        try
        {
            const file = await vscode.window.showSaveDialog({
                title: 'Export Login Commands',
                defaultUri: vscode.Uri.file(join(homedir(), GetExportFileName(new Date()))),
                filters: { 'JSON': ['json'] },
            });
            if(!file)
            {
                return; //cancelled
            }

            await vscode.workspace.fs.writeFile(file, Buffer.from(SerializeLoginCommands(this.AwsLoginShellCommandList), 'utf8'));
            ui.showInfoMessage("Login commands are exported to " + file.fsPath);
        }
        catch(error: any)
        {
            ui.showErrorMessage("Export of login commands failed", error);
            ui.logToOutput('StatusBarItem.ExportLoginCommands Error !!!', error);
        }
    }

    /**
     * Adds the login commands of a JSON file. Commands of profiles that are not in the file are kept.
     * The commands may run automatically later, so they are shown to be confirmed first.
     */
    public async ImportLoginCommands()
    {
        ui.logToOutput('StatusBarItem.ImportLoginCommands Started');
        try
        {
            const files = await vscode.window.showOpenDialog({
                title: 'Import Login Commands',
                defaultUri: vscode.Uri.file(homedir()),
                canSelectMany: false,
                filters: { 'JSON': ['json'] },
            });
            if(!files || files.length === 0)
            {
                return; //cancelled
            }

            const imported = ParseLoginCommands(Buffer.from(await vscode.workspace.fs.readFile(files[0])).toString('utf8'));
            const changes = Object.entries(imported).filter(([profile, command]) => this.GetAwsLoginCommand(profile) !== command);
            if(changes.length === 0)
            {
                ui.showInfoMessage("Nothing to import, the login commands are the same");
                return;
            }

            const replaced = changes.filter(([profile]) => this.GetAwsLoginCommand(profile)).length;
            const maxShown = 10;
            const detail = changes.slice(0, maxShown).map(([profile, command]) =>
                profile + (this.GetAwsLoginCommand(profile) ? " (replaces the current command)" : "") + ":\n" + command);
            if(changes.length > maxShown)
            {
                detail.push(`and ${changes.length - maxShown} more, open the file to see them`);
            }
            const answer = await vscode.window.showWarningMessage(
                `Import ${changes.length} login command(s)? ${replaced} of them will replace a current command.`,
                { modal: true, detail: "These commands run in your terminal, import them only if you trust the file.\n\n" + detail.join("\n\n") },
                'Import',
            );
            if(answer !== 'Import')
            {
                return;
            }

            for(const [profile, command] of changes)
            {
                this.AwsLoginShellCommandList[profile] = command;
            }
            if(imported[this.ActiveProfile])
            {
                this.AwsLoginShellCommand = imported[this.ActiveProfile];
            }
            this.SaveState();
            this.RefreshText();
            ui.showInfoMessage(changes.length + " login command(s) imported");
        }
        catch(error: any)
        {
            ui.showErrorMessage("Import of login commands failed", error);
            ui.logToOutput('StatusBarItem.ImportLoginCommands Error !!!', error);
        }
    }

    public GetAwsLoginCommand(profile:string):string|undefined
    {
        var result = this.AwsLoginShellCommandList[profile];
        return result;
    }

    public SetActiveProfile(){
        ui.logToOutput('StatusBarItem.SetAwsLoginCommand Started');
        if(this.Profiles && this.Profiles.length > 0)
        {
            let selected = vscode.window.showQuickPick(this.Profiles, {canPickMany:false, placeHolder: 'Select Profile'});
            selected.then(value=>{
                if(value){
                    this.ActiveProfile = value;
                    this.AwsLoginShellCommand = this.GetAwsLoginCommand(this.ActiveProfile);
                    this.ShowLoading();
                    this.GetCredentials();
                    this.SaveState();
                }
            });
        }
        else
        {
            ui.showWarningMessage("No Profiles Found !!!");
        }
    }

    public ShowActiveCredentials(){
        ui.logToOutput('StatusBarItem.ShowActiveCredentials Started');

        ui.showOutputMessage("ActiveProfile: " + this.ActiveProfile, "");
        if(this.HasIniCredentials)
        {
            //ui.showOutputMessage(this.Credentials);
            if(this.IniData)
            {
                ui.showOutputMessage(MaskProfileData(this.IniData[this.ActiveProfile]), "", false);
            }
        }
        else
        {
            ui.showWarningMessage("No Profiles Found !!!");
        }
        ui.showOutputMessage("AwsLoginShellCommand: " + this.AwsLoginShellCommand, "", false);
    }

    public ShowDefaultCredentials(){
        ui.logToOutput('StatusBarItem.ShowDefaultCredentials Started');
        if(this.IniData && this.HasDefaultProfile)
        {
            ui.showOutputMessage(MaskProfileData(this.IniData["default"]));
        }
        else
        {
            ui.showWarningMessage("Default Credentials NOT Found");
        }
    }

    public ListAwsProfiles(){
        ui.logToOutput('StatusBarItem.ListAwsProfiles Started');
        if(this.Profiles && this.Profiles.length > 0)
        {
            ui.showOutputMessage(this.Profiles);
        }
        else
        {
            ui.showWarningMessage("No Profiles Found !!!");
        }
        ui.showOutputMessage("AwsLoginShellCommands: ", "", false);
        ui.showOutputMessage(this.AwsLoginShellCommandList, "", false);
    }

    public RunLoginCommand(){
        ui.logToOutput('StatusBarItem.AutoCallLoginCommand Started');
        
        if(this.AwsLoginShellCommand)
        {
            if(this.IsExpired)
            {
                this.AutoLoginHandledExpiration = this.ExpirationKey;
            }

            const terminal = vscode.window.createTerminal("Aws Login");
            const profile = this.ActiveProfile;
            const command = AddCloseCommand(this.AwsLoginShellCommand, vscode.env.shell, process.platform);
            terminal.show();

            const run = () => {
                ui.logToOutput('StatusBarItem.RunLoginCommand Executing login command of profile ' + profile);
                terminal.sendText(command);
            };
            if(terminal.shellIntegration)
            {
                run();
                return;
            }

            // A running terminal process may still be reading input in .zshrc.
            const runOnce = () => {
                const cancel = this.PendingLogins.get(terminal);
                if(cancel)
                {
                    cancel();
                    run();
                }
            };
            const listener = vscode.window.onDidChangeTerminalShellIntegration(event => {
                if(event.terminal === terminal)
                {
                    runOnce();
                }
            });
            // Shell integration can be disabled. Never assume a timeout means the prompt is ready.
            const reminder = setTimeout(async () => {
                const action = await vscode.window.showInformationMessage(
                    `Waiting for the Aws Login terminal for ${profile}. If you see the shell prompt, you can run login now.`,
                    "Run now"
                );
                if(action === "Run now")
                {
                    runOnce();
                }
            }, 10000);
            this.PendingLogins.set(terminal, () => {
                clearTimeout(reminder);
                listener.dispose();
                this.PendingLogins.delete(terminal);
            });
        }
        else
        {
            ui.showWarningMessage("Set a Aws Login Shell Command To Run");
            StatusBarItem.OpenCommandPalette();
        }
    }

    private get ExpirationKey():string
    {
        return this.ActiveProfile + "|" + this.ExpirationDateString;
    }

    /**
     * Called when the active profile is found expired. Runs the login command at most once per
     * expiration. If this window should not renew, waits for the credentials to be renewed elsewhere.
     */
    private OnExpired()
    {
        if(!this.AwsLoginShellCommand)
        {
            return;
        }

        if(this.IsMeWhoRefreshedTheCredentials && !this.IsAutoLoginPaused)
        {
            if(this.AutoLoginHandledExpiration !== this.ExpirationKey)
            {
                this.RunLoginCommand();
            }
            return;
        }

        if(!this.RefreshTimeout && !this.IsDisposed)
        {
            this.RefreshTimeout = setTimeout(() => {
                this.RefreshTimeout = undefined;
                this.GetCredentials();
            }, 60000);
        }
    }

    public PauseAutoLogin(){
        this.IsAutoLoginPaused = !this.IsAutoLoginPaused;
    }

    public onDidCloseTerminal(terminal:vscode.Terminal)
    {
        ui.logToOutput('StatusBarItem.onDidCloseTerminal Started');
        this.PendingLogins.get(terminal)?.();
        if(terminal.creationOptions.name === "Aws Login")
        {
            this.IsMeWhoRefreshedTheCredentials = true;
            this.GetCredentials();
        }
    }

    public ShowLoading(){
        ui.logToOutput('StatusBarItem.ShowLoading Started');
        this.awsAccessStatusBarItem.text = StatusBarItem.LoadingText;
    }

    public RefreshText(){
        ui.logToOutput('StatusBarItem.Refresh Started');
        this.awsRefreshStatusBarItem.hide();
        this.awsProfileStatusBarItem.hide();

        if(this.Profiles && this.Profiles.length > 1)
        {
            this.awsProfileStatusBarItem.text = "$(account)";
            this.awsProfileStatusBarItem.tooltip = "Select Profile";
            this.awsProfileStatusBarItem.show();
        }

        if(!this.HasCredentials)
        {
            this.ToolTip = "No Aws Credentials Found !!!";
            this.Text = "$(cloud) Aws No Credentials";
        }
        else if(this.HasIniCredentials && this.HasExpiration && this.IsExpired)
        {
            this.ToolTip = "Profile:" + this.ActiveProfile + " Expired !!!";
            this.Text = "$(cloud) Expired";
            if(this.AwsLoginShellCommand)
            {
                this.awsRefreshStatusBarItem.text = "$(sync)";
                this.awsRefreshStatusBarItem.tooltip = "Refresh Aws Token";
                this.awsRefreshStatusBarItem.show();
            }
        }
        else if(this.HasIniCredentials && this.HasExpiration && !this.IsExpired)
        {
            this.ToolTip = "Profile:" + this.ActiveProfile + " will expire on " + this.ExpirationDateString;
            this.Text = "$(cloud) Expire In " + this.ExpireTime;
        }
        else if (this.HasIniCredentials && !this.HasExpiration)
        {
            this.ToolTip = "Profile:" + this.ActiveProfile;
            this.Text = "$(cloud) Aws $(check)";
        }
        else
        {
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

    public GetBoolChar(value:boolean){
        if(value)
        {
            return "✓";
        }
        else{
            return "x";
        }

    }

    public static OnTimerTicked()
    {
        if(StatusBarItem.Current.HasExpiration)
        {
            if(StatusBarItem.Current.ExpirationDateString && StatusBarItem.Current.IsExpired)
            {
                let expireDate = new Date(StatusBarItem.Current.ExpirationDateString);   
                StatusBarItem.Current.ToolTip = "Profile:" + StatusBarItem.Current.ActiveProfile + " Expired !!!";
                StatusBarItem.Current.ToolTip += "\nExpire Time:" + expireDate.toLocaleDateString() + " - " + expireDate.toLocaleTimeString();
                StatusBarItem.Current.Text = "$(cloud) Expired";

                StatusBarItem.Current.StopTimer();
                StatusBarItem.Current.OnExpired();

                if(StatusBarItem.Current.AwsLoginShellCommand)
                {
                    StatusBarItem.Current.awsRefreshStatusBarItem.text = "$(sync)";
                    StatusBarItem.Current.awsRefreshStatusBarItem.tooltip = "Refresh Aws Token";
                    StatusBarItem.Current.awsRefreshStatusBarItem.show();
                }
                else
                {
                    StatusBarItem.Current.awsRefreshStatusBarItem.hide();
                }
            }
            else 
            {
                StatusBarItem.Current.ToolTip = "Profile:" + StatusBarItem.Current.ActiveProfile;
                StatusBarItem.Current.Text = "$(cloud) Expire In " + StatusBarItem.Current.ExpireTime;

                if(StatusBarItem.Current.IsAutoLoginPaused)
                {
                    StatusBarItem.Current.ToolTip += "\nAuto Login Paused";
                    StatusBarItem.Current.Text += "(P)";
                }

                if(StatusBarItem.Current.ExpirationDateString)
                {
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

    public static async StatusBarClicked()
    {
        ui.logToOutput('StatusBarItem.StatusBarClicked Started');
        vscode.commands.executeCommand(ProfileWebview.OpenCommand);
    }

    public static async RefreshButtonClicked()
    {
        ui.logToOutput('StatusBarItem.RefreshButtonClicked Started');
        
        if(StatusBarItem.Current.HasExpiration && StatusBarItem.Current.IsExpired)
        {
            //the credentials may refreshed in another windows, check again
            await StatusBarItem.Current.GetCredentials();
            if (StatusBarItem.Current.HasExpiration && StatusBarItem.Current.IsExpired)
            {
                StatusBarItem.Current.RunLoginCommand();
            }
        }
    }

    public static async ProfileButtonClicked()
    {
        ui.logToOutput('StatusBarItem.ProfileButtonClicked Started');
        
        if(StatusBarItem.Current.Profiles.length > 1)
        {
            StatusBarItem.Current.SetActiveProfile();
        }
    }

    public static OpenCommandPalette()
    {
        const extensionPrefix = 'Aws CLI Credentials';
        vscode.commands.executeCommand('workbench.action.quickOpen', `> ${extensionPrefix}`);
    }

    public SaveState() {
		ui.logToOutput('StatusBarItem.SaveState Started');
		try {
			this.context.globalState.update('ActiveProfile', this.ActiveProfile);
            this.context.globalState.update('AwsLoginShellCommand', this.AwsLoginShellCommand);
            this.context.globalState.update('AwsLoginShellCommandList', this.AwsLoginShellCommandList);
            this.context.globalState.update('IsCopyCredentialsToDefaultProfile', this.IsCopyCredentialsToDefaultProfile);
		} catch (error) {
			ui.logToOutput("StatusBarItem.SaveState Error !!!");
		}
	}

    public LoadState() {
		ui.logToOutput('StatusBarItem.LoadState Started');
		try {
			let ActiveProfileTemp:string | undefined  = this.context.globalState.get('ActiveProfile');
			if (ActiveProfileTemp) { this.ActiveProfile = ActiveProfileTemp; }
			else if (process.env.AWS_PROFILE) { this.ActiveProfile = process.env.AWS_PROFILE; }

            let AwsLoginShellCommandTemp:string | undefined  = this.context.globalState.get('AwsLoginShellCommand');
			if (AwsLoginShellCommandTemp) { this.AwsLoginShellCommand = AwsLoginShellCommandTemp; }

            let AwsLoginShellCommandListTemp:{[key:string]:string|undefined;} | undefined  = this.context.globalState.get('AwsLoginShellCommandList');
			if (AwsLoginShellCommandListTemp) { this.AwsLoginShellCommandList = AwsLoginShellCommandListTemp; }

            let IsCopyCredentialsToDefaultProfileTemp:boolean|undefined = this.context.globalState.get('IsCopyCredentialsToDefaultProfile');
			if (IsCopyCredentialsToDefaultProfileTemp) { this.IsCopyCredentialsToDefaultProfile = IsCopyCredentialsToDefaultProfileTemp; }

		} catch (error) {
			ui.logToOutput("dagTreeView.LoadState Error !!!");
		}
	}

}