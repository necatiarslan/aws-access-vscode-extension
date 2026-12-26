/* eslint-disable @typescript-eslint/naming-convention */
import * as vscode from 'vscode';
import * as api from './API';
import { StatusBarItem } from './StatusBarItem';
import { IsSecretKey, MaskProfileData } from './Secrets';

type WebviewMessage =
    | { command: 'ready' }
    | { command: 'refreshCredentials' }
    | { command: 'openCredentialsFile' }
    | { command: 'openConfigFile' }
    | { command: 'testConnection' }
    | { command: 'runLoginCommand' }
    | { command: 'setAutoLoginEnabled'; value: boolean }
    | { command: 'setSidebarWidth'; value: number }
    | { command: 'exportLoginCommands' }
    | { command: 'importLoginCommands' }
    | { command: 'copyToDefault' }
    | { command: 'setCopyToDefaultEnabled'; value: boolean }
    | { command: 'setActiveProfile'; profile: string }
    | { command: 'selectProfile'; profile: string }
    | { command: 'revealSecret'; profile: string; key: string }
    | { command: 'setLoginCommand'; value: string; profile?: string };

type ProfileWebviewState = {
    profiles: string[];
    activeProfile: string;
    hasCredentials: boolean;
    /** token_expiration of the profiles which have one */
    expirationByProfile: Record<string, string>;
    autoLoginEnabled: boolean;
    copyToDefaultEnabled: boolean;
    /** Why the active profile can not be copied to default, empty if it can be */
    copyToDefaultBlocker: string;
    loginCommandByProfile: Record<string, string>;
    /** Also counts the commands of profiles that do not exist on this machine */
    hasLoginCommands: boolean;
    /** Profile shown in the details, its secrets are masked */
    detailsProfile: string;
    profileData: Record<string, string>;
    secretKeys: string[];
    credentialsFilePath: string;
    configFilePath: string;
};

export class ProfileWebview {
    public static readonly OpenCommand = 'aws-credentials-vscode-extension.OpenProfilesWebview';
    private static Current: ProfileWebview | undefined;

    private panel: vscode.WebviewPanel | undefined;
    private syncTimer: NodeJS.Timeout | undefined;
    private selectedProfile: string | undefined;

    public static Create(context: vscode.ExtensionContext): ProfileWebview {
        if (!ProfileWebview.Current) {
            ProfileWebview.Current = new ProfileWebview(context);
        }

        return ProfileWebview.Current;
    }

    public static GetCurrent(): ProfileWebview | undefined {
        return ProfileWebview.Current;
    }

    private constructor(private readonly context: vscode.ExtensionContext) {
        // Singleton is created through Create().
    }

    public Open() {
        if (this.panel) {
            this.panel.reveal(vscode.ViewColumn.One);
            this.PostState();
            return;
        }

        this.panel = vscode.window.createWebviewPanel(
            'aws-credentials-profiles',
            'AWS Profiles',
            vscode.ViewColumn.One,
            {
                enableScripts: true,
                retainContextWhenHidden: true,
                localResourceRoots: [
                    vscode.Uri.joinPath(this.context.extensionUri, 'out', 'webview'),
                ],
            },
        );

        this.panel.webview.html = this.GetHtml(this.panel.webview);

        this.panel.webview.onDidReceiveMessage(
            async (rawMessage: unknown) => {
                const message = rawMessage as WebviewMessage;
                try {
                    await this.OnMessage(message);
                } finally {
                    this.panel?.webview.postMessage({ type: 'done', command: message.command });
                }
            },
            undefined,
            this.context.subscriptions,
        );

        this.panel.onDidDispose(
            () => {
                this.StopSyncTimer();
                this.panel = undefined;
                this.selectedProfile = undefined;
            },
            undefined,
            this.context.subscriptions,
        );

        this.StartSyncTimer();
        this.PostState();
    }

    public Dispose() {
        this.StopSyncTimer();
        this.panel?.dispose();
        ProfileWebview.Current = undefined;
    }

    public PostState() {
        if (!this.panel) {
            return;
        }

        const state = this.GetState();
        this.panel.webview.postMessage({ type: 'state', data: state });
    }

    private async OnMessage(message: WebviewMessage) {
        const current = StatusBarItem.Current;

        if (!current) {
            return;
        }

        switch (message.command) {
            case 'ready':
                this.PostState();
                break;
            case 'refreshCredentials':
                await current.GetCredentials();
                this.PostState();
                break;
            case 'openCredentialsFile':
                current.OpenCredentialsFile();
                break;
            case 'openConfigFile':
                current.OpenConfigFile();
                break;
            case 'testConnection':
                await current.TestAwsConnectivity();
                break;
            case 'runLoginCommand':
                current.RunLoginCommand();
                break;
            case 'setAutoLoginEnabled':
                if (current.IsAutoLoginPaused === message.value) {
                    current.PauseAutoLogin();
                    current.RefreshText();
                }
                this.PostState();
                break;
            case 'setSidebarWidth':
                await this.context.globalState.update('ProfilesSidebarWidth', message.value);
                break;
            case 'exportLoginCommands':
                await current.ExportLoginCommands();
                break;
            case 'importLoginCommands':
                await current.ImportLoginCommands();
                this.PostState();
                break;
            case 'copyToDefault':
                await current.CopyActiveProfileToDefault();
                this.PostState();
                break;
            case 'setCopyToDefaultEnabled':
                if (current.IsCopyCredentialsToDefaultProfile !== message.value) {
                    await current.CopyCredentialsToDefaultProfile();
                }
                this.PostState();
                break;
            case 'setActiveProfile':
                if (!current.Profiles.includes(message.profile)) {
                    return;
                }

                current.ActiveProfile = message.profile;
                current.AwsLoginShellCommand = current.GetAwsLoginCommand(message.profile);
                current.ShowLoading();
                await current.GetCredentials();
                current.SaveState();
                this.PostState();
                break;
            case 'selectProfile':
                this.selectedProfile = message.profile;
                this.PostState();
                break;
            case 'revealSecret': {
                const value = current.IniData?.[message.profile]?.[message.key];
                if (value !== undefined && IsSecretKey(message.key)) {
                    this.panel?.webview.postMessage({ type: 'secret', profile: message.profile, key: message.key, value });
                }
                break;
            }
            case 'setLoginCommand': {
                const targetProfile = message.profile || current.ActiveProfile;
                const value = message.value.trim();
                if (value.length === 0) {
                    current.AwsLoginShellCommandList[targetProfile] = undefined;
                    if (targetProfile === current.ActiveProfile) {
                        current.AwsLoginShellCommand = undefined;
                    }
                } else {
                    current.AwsLoginShellCommandList[targetProfile] = value;
                    if (targetProfile === current.ActiveProfile) {
                        current.AwsLoginShellCommand = value;
                    }
                }

                current.SaveState();
                current.RefreshText();
                this.PostState();
                break;
            }
            default:
                break;
        }
    }

    private StartSyncTimer() {
        this.StopSyncTimer();
        this.syncTimer = setInterval(() => {
            this.PostState();
        }, 1000);
    }

    private StopSyncTimer() {
        if (!this.syncTimer) {
            return;
        }

        clearInterval(this.syncTimer);
        this.syncTimer = undefined;
    }

    private GetState(): ProfileWebviewState {
        const current = StatusBarItem.Current;

        if (!current) {
            return {
                profiles: [],
                activeProfile: 'default',
                hasCredentials: false,
                expirationByProfile: {},
                autoLoginEnabled: true,
                copyToDefaultEnabled: false,
                copyToDefaultBlocker: '',
                loginCommandByProfile: {},
                hasLoginCommands: false,
                detailsProfile: 'default',
                profileData: {},
                secretKeys: [],
                credentialsFilePath: api.GetCredentialsFilepath(),
                configFilePath: api.GetConfigFilepath(),
            };
        }

        if (this.selectedProfile === current.ActiveProfile || !current.Profiles.includes(this.selectedProfile || '')) {
            this.selectedProfile = undefined;
        }
        const detailsProfile = this.selectedProfile || current.ActiveProfile;

        const loginCommandByProfile: Record<string, string> = {};
        const expirationByProfile: Record<string, string> = {};
        current.Profiles.forEach((profile) => {
            loginCommandByProfile[profile] = current.GetAwsLoginCommand(profile) || '';
            const expiration = current.GetCredentialValue(profile, 'token_expiration');
            if (expiration) {
                expirationByProfile[profile] = expiration;
            }
        });

        const profileData = MaskProfileData(current.IniData?.[detailsProfile]);

        return {
            profiles: current.Profiles,
            activeProfile: current.ActiveProfile,
            hasCredentials: current.HasCredentials,
            expirationByProfile,
            autoLoginEnabled: !current.IsAutoLoginPaused,
            copyToDefaultEnabled: current.IsCopyCredentialsToDefaultProfile,
            copyToDefaultBlocker: current.CopyToDefaultBlocker || '',
            loginCommandByProfile,
            hasLoginCommands: current.HasLoginCommands,
            detailsProfile,
            profileData,
            secretKeys: Object.keys(profileData).filter(IsSecretKey),
            credentialsFilePath: api.GetCredentialsFilepath(),
            configFilePath: api.GetConfigFilepath(),
        };
    }

    private GetHtml(webview: vscode.Webview): string {
        const nonce = this.GetNonce();
        const sidebarWidth = Number(this.context.globalState.get('ProfilesSidebarWidth')) || 240;
        const elementsUri = webview.asWebviewUri(
            vscode.Uri.joinPath(this.context.extensionUri, 'out', 'webview', 'vscode-elements.js'),
        );

        return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta
        http-equiv="Content-Security-Policy"
        content="default-src 'none'; img-src ${webview.cspSource} https:; style-src ${webview.cspSource} 'unsafe-inline'; script-src ${webview.cspSource} 'nonce-${nonce}';"
    />
    <style>
        :root {
            color-scheme: light dark;
            --line: var(--vscode-panel-border, var(--vscode-contrastBorder, transparent));
            --muted: var(--vscode-descriptionForeground);
            --sidebar-width: ${sidebarWidth}px;
            --mono: var(--vscode-editor-font-family, monospace);
        }

        * {
            box-sizing: border-box;
        }

        [hidden] {
            display: none !important;
        }

        body {
            margin: 0;
            padding: 0;
            font-family: var(--vscode-font-family);
            font-size: var(--vscode-font-size, 13px);
            line-height: 1.45;
            color: var(--vscode-foreground);
            background: var(--vscode-editor-background);
        }

        h1, h2, p, dl, dd {
            margin: 0;
        }

        .layout {
            display: grid;
            grid-template-columns: clamp(160px, var(--sidebar-width), 60vw) minmax(0, 1fr);
            height: 100vh;
        }

        /* Profile list */

        .sidebar {
            position: relative;
            display: flex;
            flex-direction: column;
            min-height: 0;
            border-right: 1px solid var(--line);
            color: var(--vscode-sideBar-foreground, var(--vscode-foreground));
            background: var(--vscode-sideBar-background, var(--vscode-editor-background));
        }

        .resizer {
            position: absolute;
            z-index: 1;
            top: 0;
            right: -3px;
            bottom: 0;
            width: 5px;
            cursor: col-resize;
            touch-action: none;
        }

        .resizer:hover,
        .resizer:focus-visible,
        .resizer.dragging {
            outline: none;
            background: var(--vscode-sash-hoverBorder, var(--vscode-focusBorder));
        }

        .sidebar-header {
            display: flex;
            align-items: center;
            justify-content: space-between;
            padding: 12px 8px 8px 16px;
        }

        .sidebar-header h2 {
            font-size: inherit;
            font-weight: 600;
        }

        .filter {
            padding: 0 12px 8px;
        }

        .filter vscode-textfield {
            width: 100%;
        }

        .profiles {
            flex: 1;
            min-height: 0;
            overflow-y: auto;
        }

        .profile {
            display: grid;
            grid-template-columns: 16px minmax(0, 1fr) auto;
            gap: 6px;
            align-items: center;
            width: 100%;
            min-height: 28px;
            padding: 4px 12px 4px 10px;
            border: 0;
            font: inherit;
            text-align: left;
            color: inherit;
            background: none;
            cursor: pointer;
        }

        .profile:hover {
            background: var(--vscode-list-hoverBackground);
        }

        .profile[aria-current="true"] {
            color: var(--vscode-list-activeSelectionForeground);
            background: var(--vscode-list-activeSelectionBackground);
            outline: 1px solid var(--vscode-contrastActiveBorder, transparent);
            outline-offset: -1px;
        }

        .profile:focus-visible {
            outline: 1px solid var(--vscode-focusBorder);
            outline-offset: -1px;
        }

        .profile-name {
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }

        .profile.active .profile-name {
            font-weight: 600;
        }

        .profile .check {
            visibility: hidden;
        }

        .profile.active .check {
            visibility: visible;
        }

        .profile-time {
            font-size: 0.92em;
            font-variant-numeric: tabular-nums;
            color: var(--muted);
        }

        .profile[aria-current="true"] .profile-time {
            color: inherit;
        }

        .note {
            padding: 4px 16px;
            color: var(--muted);
        }

        .files {
            padding: 10px 16px 12px;
            border-top: 1px solid var(--line);
        }

        /* Selected profile */

        main {
            min-width: 0;
            overflow-y: auto;
            padding: 24px 32px 40px;
        }

        .content {
            max-width: 760px;
        }

        .heading {
            display: flex;
            flex-wrap: wrap;
            gap: 12px 24px;
            align-items: flex-start;
            justify-content: space-between;
        }

        h1 {
            font-size: 1.6em;
            font-weight: 600;
            line-height: 1.25;
            overflow-wrap: anywhere;
        }

        .status {
            margin-top: 4px;
            font-variant-numeric: tabular-nums;
            color: var(--muted);
        }

        .status.ok {
            color: var(--vscode-foreground);
        }

        .status.warning {
            color: var(--vscode-editorWarning-foreground);
        }

        .status.error {
            color: var(--vscode-errorForeground);
        }

        .actions {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
        }

        section {
            margin-top: 28px;
        }

        section h2 {
            margin-bottom: 8px;
            font-size: 1.08em;
            font-weight: 600;
        }

        .hint {
            margin-top: 6px;
            color: var(--muted);
        }

        .command {
            display: flex;
            gap: 8px;
        }

        .command vscode-textfield {
            flex: 1;
            width: auto;
            min-width: 0;
            --vscode-font-family: var(--mono);
        }

        .option {
            margin-top: 16px;
        }

        .option .hint {
            margin: 0 0 0 27px;
        }

        .property {
            display: grid;
            grid-template-columns: minmax(140px, 220px) minmax(0, 1fr) auto;
            gap: 16px;
            padding: 7px 0;
            border-top: 1px solid var(--line);
        }

        .property:last-child {
            border-bottom: 1px solid var(--line);
        }

        .property dt {
            color: var(--muted);
            overflow-wrap: anywhere;
        }

        .property dd {
            font-family: var(--mono);
            overflow-wrap: anywhere;
        }

        .link {
            padding: 0;
            border: 0;
            font: inherit;
            text-align: left;
            color: var(--vscode-textLink-foreground);
            background: none;
            cursor: pointer;
        }

        .link:hover {
            color: var(--vscode-textLink-activeForeground);
            text-decoration: underline;
        }

        .link:focus-visible {
            outline: 1px solid var(--vscode-focusBorder);
            outline-offset: 2px;
        }

        .link:disabled {
            color: var(--vscode-disabledForeground, var(--muted));
            text-decoration: none;
            cursor: default;
        }

        .files .link {
            display: block;
            padding: 2px 0;
        }

        /* Narrow editor groups: list above the details */

        @media (max-width: 620px) {
            .layout {
                display: block;
                height: auto;
            }

            .sidebar {
                border-right: 0;
                border-bottom: 1px solid var(--line);
            }

            .resizer {
                display: none;
            }

            .profiles {
                flex: none;
                max-height: 176px;
            }

            .files {
                display: flex;
                flex-wrap: wrap;
                gap: 0 16px;
                border-top: 0;
            }

            main {
                padding: 20px 16px 32px;
            }

            .property {
                grid-template-columns: minmax(0, 1fr) auto;
                gap: 2px 12px;
            }

            .property dt {
                grid-column: 1 / -1;
            }
        }
    </style>
</head>
<body>
    <div class="layout">
        <div class="sidebar">
            <div class="sidebar-header">
                <h2>Profiles</h2>
                <vscode-button id="refreshBtn" secondary title="Read the AWS credentials and config files again">Reload</vscode-button>
            </div>
            <div id="filterRow" class="filter" hidden>
                <vscode-textfield id="filterInput" placeholder="Filter profiles" label="Filter profiles"></vscode-textfield>
            </div>
            <nav id="profileList" class="profiles" aria-label="AWS profiles"></nav>
            <p id="noMatch" class="note" hidden>No matching profiles</p>
            <div class="files">
                <button id="credentialsFile" class="link" type="button">Open credentials file</button>
                <button id="configFile" class="link" type="button">Open config file</button>
                <button id="exportLoginCommands" class="link" type="button" title="Save the login commands of all profiles to a JSON file">Export login commands…</button>
                <button id="importLoginCommands" class="link" type="button" title="Add login commands from a JSON file">Import login commands…</button>
            </div>
            <div id="resizer" class="resizer" role="separator" aria-orientation="vertical" aria-label="Resize profile list" tabindex="0"></div>
        </div>

        <main>
            <div id="empty" class="content" hidden>
                <h1>No profiles found</h1>
                <p id="emptyStatus" class="status"></p>
                <p class="hint">Add a profile to one of these files, then select Reload.</p>
                <section>
                    <dl>
                        <div class="property"><dt>Credentials file</dt><dd id="credentialsPath"></dd></div>
                        <div class="property"><dt>Config file</dt><dd id="configPath"></dd></div>
                    </dl>
                </section>
            </div>

            <div id="details" class="content" hidden>
                <div class="heading">
                    <div>
                        <h1 id="profileName"></h1>
                        <p id="statusText" class="status"></p>
                    </div>
                    <div class="actions">
                        <vscode-button id="setActiveBtn">Set as active</vscode-button>
                        <vscode-button id="runLoginBtn">Run login</vscode-button>
                        <vscode-button id="testConnectionBtn" secondary>Test connection</vscode-button>
                    </div>
                </div>

                <section>
                    <h2>Login command</h2>
                    <div class="command">
                        <vscode-textfield id="loginCommandInput" label="Login command"></vscode-textfield>
                        <vscode-button id="saveLoginBtn" secondary>Save</vscode-button>
                    </div>
                    <p class="hint">Runs in a terminal to renew this profile's credentials. Leave empty to remove it.</p>
                    <div class="option">
                        <vscode-checkbox id="autoLoginCheckbox">Log in automatically when the token expires</vscode-checkbox>
                        <p class="hint">Applies to the active profile, once you have logged in from this window.</p>
                    </div>
                </section>

                <section>
                    <h2>Copy to default profile</h2>
                    <vscode-button id="copyToDefaultBtn" secondary>Copy now</vscode-button>
                    <p id="copyToDefaultHint" class="hint"></p>
                    <div class="option">
                        <vscode-checkbox id="copyToDefaultCheckbox">Copy automatically</vscode-checkbox>
                        <p class="hint">Copies the active profile each time its credentials are loaded, such as after a login or a profile change.</p>
                    </div>
                </section>

                <section>
                    <h2>Properties</h2>
                    <dl id="properties"></dl>
                    <p id="noProperties" class="hint" hidden>This profile has no properties.</p>
                </section>
            </div>
        </main>
    </div>

    <script nonce="${nonce}" type="module">
        import '${elementsUri}';

        const vscode = acquireVsCodeApi();
        const byId = (id) => document.getElementById(id);

        const refreshBtn = byId('refreshBtn');
        const filterInput = byId('filterInput');
        const profileList = byId('profileList');
        const statusText = byId('statusText');
        const setActiveBtn = byId('setActiveBtn');
        const runLoginBtn = byId('runLoginBtn');
        const testConnectionBtn = byId('testConnectionBtn');
        const loginCommandInput = byId('loginCommandInput');
        const saveLoginBtn = byId('saveLoginBtn');
        const autoLoginCheckbox = byId('autoLoginCheckbox');
        const copyToDefaultBtn = byId('copyToDefaultBtn');
        const copyToDefaultCheckbox = byId('copyToDefaultCheckbox');
        const properties = byId('properties');

        const FILTER_FROM = 10;
        const WARN_BELOW_MS = 10 * 60 * 1000;

        // Buttons of the actions which take a while, by command
        const slowActions = {
            refreshCredentials: { button: refreshBtn, label: 'Reload', busyLabel: 'Reloading…' },
            testConnection: { button: testConnectionBtn, label: 'Test connection', busyLabel: 'Testing…' },
            copyToDefault: { button: copyToDefaultBtn, label: 'Copy now', busyLabel: 'Copying…' },
            setActiveProfile: { button: setActiveBtn, label: 'Set as active', busyLabel: 'Activating…' },
        };

        let state = undefined;
        let pendingProfile = undefined; // selected in the list, but not the active one
        let listKey = undefined;
        let propertiesKey = undefined;
        let rows = new Map();
        let secrets = new Map();
        const drafts = new Map(); // unsaved login commands by profile
        const busy = new Set();

        function post(command, payload = {}) {
            vscode.postMessage({ command, ...payload });
        }

        function startSlowAction(command, payload) {
            if (busy.has(command)) {
                return;
            }
            busy.add(command);
            render();
            post(command, payload);
        }

        function selectedProfile() {
            return pendingProfile && state.profiles.includes(pendingProfile) ? pendingProfile : state.activeProfile;
        }

        function selectProfile(profile) {
            pendingProfile = profile;
            post('selectProfile', { profile });
            render();
        }

        /** Time left until the token of the profile expires, undefined if it is not known */
        function millisecondsLeft(profile) {
            const time = Date.parse(state.expirationByProfile[profile] || '');
            return Number.isNaN(time) ? undefined : time - Date.now();
        }

        /** The two largest units, like 3d 4h, 1h 05m or 9m 40s */
        function formatDuration(ms) {
            const pad = (value) => String(value).padStart(2, '0');
            const seconds = Math.floor(Math.abs(ms) / 1000);
            const minutes = Math.floor(seconds / 60);
            const hours = Math.floor(minutes / 60);
            const days = Math.floor(hours / 24);
            if (days > 0) {
                return days + 'd ' + (hours % 24) + 'h';
            }
            if (hours > 0) {
                return hours + 'h ' + pad(minutes % 60) + 'm';
            }
            return minutes > 0 ? minutes + 'm ' + pad(seconds % 60) + 's' : seconds + 's';
        }

        function getStatus(profile) {
            const isActive = profile === state.activeProfile;
            const prefix = isActive ? 'Active profile. ' : '';
            const left = millisecondsLeft(profile);

            if (isActive && !state.hasCredentials) {
                return { level: 'error', text: prefix + 'No usable credentials found.' };
            }
            if (left === undefined) {
                return { level: isActive ? 'ok' : '', text: prefix + 'No token expiration recorded.' };
            }
            if (left <= 0) {
                return { level: 'error', text: prefix + 'Token expired ' + formatDuration(left) + ' ago.' };
            }
            const date = new Date(state.expirationByProfile[profile]);
            const at = date.toDateString() === new Date().toDateString()
                ? date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
                : date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
            return {
                level: left < WARN_BELOW_MS ? 'warning' : 'ok',
                text: prefix + 'Token expires in ' + formatDuration(left) + ', at ' + at + '.',
            };
        }

        function setText(element, text) {
            if (element.textContent !== text) {
                element.textContent = text;
            }
        }

        function createRow(profile) {
            const row = document.createElement('button');
            const icon = document.createElement('span');
            const name = document.createElement('span');
            const time = document.createElement('span');
            row.type = 'button';
            row.title = profile;
            icon.className = 'check';
            icon.textContent = '✓';
            icon.setAttribute('aria-hidden', 'true');
            name.className = 'profile-name';
            name.textContent = profile;
            time.className = 'profile-time';
            row.append(icon, name, time);
            row.addEventListener('click', () => selectProfile(profile));
            return { row, time };
        }

        function renderList(selected) {
            // Keep the rows while the profiles are the same, so focus and scroll are not lost
            const key = JSON.stringify(state.profiles);
            if (key !== listKey) {
                listKey = key;
                rows = new Map(state.profiles.map((profile) => [profile, createRow(profile)]));
                profileList.replaceChildren(...[...rows.values()].map(({ row }) => row));
            }

            const canFilter = state.profiles.length >= FILTER_FROM;
            const filter = canFilter ? (filterInput.value || '').trim().toLowerCase() : '';
            let matches = 0;
            for (const [profile, { row, time }] of rows) {
                const isActive = profile === state.activeProfile;
                const left = millisecondsLeft(profile);
                row.className = isActive ? 'profile active' : 'profile';
                row.setAttribute('aria-current', String(profile === selected));
                row.title = isActive ? profile + ' (active)' : profile;
                row.hidden = !profile.toLowerCase().includes(filter);
                matches += row.hidden ? 0 : 1;
                setText(time, left === undefined ? '' : left <= 0 ? 'Expired' : formatDuration(left));
            }
            byId('filterRow').hidden = !canFilter;
            byId('noMatch').hidden = matches > 0 || state.profiles.length === 0;
        }

        function createProperty(profile, key, value, isSecret) {
            const row = document.createElement('div');
            const term = document.createElement('dt');
            const detail = document.createElement('dd');
            row.className = 'property';
            term.textContent = key;
            detail.textContent = value;
            row.append(term, detail);
            if (isSecret) {
                const toggle = document.createElement('button');
                const setRevealed = (secret) => {
                    const revealed = secret !== undefined;
                    detail.textContent = revealed ? secret : value;
                    toggle.textContent = revealed ? 'Hide' : 'Reveal';
                    toggle.setAttribute('aria-label', toggle.textContent + ' ' + key);
                };
                toggle.type = 'button';
                toggle.className = 'link';
                toggle.addEventListener('click', () => {
                    if (toggle.textContent === 'Hide') {
                        setRevealed(undefined);
                    } else {
                        post('revealSecret', { profile, key });
                    }
                });
                setRevealed(undefined);
                secrets.set(key, { profile, setRevealed });
                row.append(toggle);
            }
            return row;
        }

        function renderProperties(selected) {
            // The data of a newly selected profile arrives with the next state
            const loaded = state.detailsProfile === selected;
            const key = loaded ? JSON.stringify([selected, state.profileData]) : undefined;
            const entries = loaded ? Object.entries(state.profileData) : [];
            byId('noProperties').hidden = !loaded || entries.length > 0;
            if (key !== undefined && key === propertiesKey) {
                return;
            }
            propertiesKey = key;
            secrets = new Map();
            properties.replaceChildren(...entries.map(([name, value]) =>
                createProperty(selected, name, value, state.secretKeys.includes(name))));
        }

        function renderActions(selected) {
            const isActive = selected === state.activeProfile;
            const savedCommand = state.loginCommandByProfile[selected] || '';
            const command = drafts.has(selected) ? drafts.get(selected) : savedCommand;
            const isUnsaved = command.trim() !== savedCommand;

            for (const [name, { button, label, busyLabel }] of Object.entries(slowActions)) {
                setText(button, busy.has(name) ? busyLabel : label);
                button.disabled = busy.has(name);
            }

            // Login, connection test and copy always use the active profile
            setActiveBtn.hidden = isActive;
            runLoginBtn.hidden = !isActive;
            testConnectionBtn.hidden = !isActive;

            const left = millisecondsLeft(selected);
            const needsLogin = !state.hasCredentials || (left !== undefined && left < WARN_BELOW_MS);
            runLoginBtn.secondary = !needsLogin;
            runLoginBtn.disabled = !savedCommand || isUnsaved;
            runLoginBtn.title = isUnsaved
                ? 'Save the login command first'
                : savedCommand || 'Add a login command first';

            if (loginCommandInput.value !== command) {
                loginCommandInput.value = command;
            }
            loginCommandInput.placeholder = 'Example: aws sso login --profile ' + (/\\s/.test(selected) ? '"' + selected + '"' : selected);
            saveLoginBtn.disabled = !isUnsaved;
            autoLoginCheckbox.checked = state.autoLoginEnabled;

            copyToDefaultBtn.hidden = !isActive;
            copyToDefaultBtn.disabled = busy.has('copyToDefault') || state.copyToDefaultBlocker !== '';
            copyToDefaultCheckbox.checked = state.copyToDefaultEnabled;
            setText(byId('copyToDefaultHint'), !isActive
                ? 'Set this profile as active to copy it.'
                : state.copyToDefaultBlocker || 'Replaces the credentials of the default profile with those of ' + selected + '.');
        }

        function render() {
            if (!state) {
                return;
            }
            if (pendingProfile === state.activeProfile) {
                pendingProfile = undefined;
            }
            const selected = selectedProfile();
            const isEmpty = state.profiles.length === 0;

            byId('empty').hidden = !isEmpty;
            byId('details').hidden = isEmpty;
            byId('credentialsFile').title = state.credentialsFilePath;
            byId('configFile').title = state.configFilePath;
            byId('exportLoginCommands').disabled = !state.hasLoginCommands;
            setText(byId('credentialsPath'), state.credentialsFilePath);
            setText(byId('configPath'), state.configFilePath);
            setText(byId('emptyStatus'), state.hasCredentials
                ? 'AWS credentials are available from another source, such as environment variables.'
                : 'No AWS credentials are available.');

            const status = getStatus(selected);
            setText(byId('profileName'), selected);
            setText(statusText, status.text);
            statusText.className = 'status ' + status.level;

            renderList(selected);
            renderActions(selected);
            renderProperties(selected);
        }

        function saveLoginCommand() {
            const profile = selectedProfile();
            const value = (loginCommandInput.value || '').trim();
            drafts.delete(profile);
            state.loginCommandByProfile[profile] = value;
            post('setLoginCommand', { value, profile });
            render();
        }

        // The width is limited by the clamp in the style, so what is shown is what gets saved
        const resizer = byId('resizer');
        const sidebar = resizer.parentElement;
        const setSidebarWidth = (width) => document.documentElement.style.setProperty('--sidebar-width', width + 'px');
        const saveSidebarWidth = () => post('setSidebarWidth', { value: Math.round(sidebar.getBoundingClientRect().width) });
        let dragOffset = 0;

        resizer.addEventListener('pointerdown', (event) => {
            if (event.button !== 0) {
                return;
            }
            event.preventDefault();
            dragOffset = sidebar.getBoundingClientRect().right - event.clientX;
            resizer.setPointerCapture(event.pointerId);
            resizer.classList.add('dragging');
        });
        resizer.addEventListener('pointermove', (event) => {
            if (resizer.hasPointerCapture(event.pointerId)) {
                setSidebarWidth(event.clientX + dragOffset);
            }
        });
        resizer.addEventListener('lostpointercapture', () => {
            resizer.classList.remove('dragging');
            saveSidebarWidth();
        });
        resizer.addEventListener('dblclick', () => {
            setSidebarWidth(240);
            saveSidebarWidth();
        });
        resizer.addEventListener('keydown', (event) => {
            const step = { ArrowLeft: -20, ArrowRight: 20 }[event.key];
            if (step) {
                event.preventDefault();
                setSidebarWidth(sidebar.getBoundingClientRect().width + step);
                saveSidebarWidth();
            }
        });

        profileList.addEventListener('keydown', (event) => {
            const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
            if (!step) {
                return;
            }
            event.preventDefault();
            const visible = [...rows.values()].map(({ row }) => row).filter((row) => !row.hidden);
            visible[visible.indexOf(document.activeElement) + step]?.focus();
        });

        filterInput.addEventListener('input', render);
        refreshBtn.addEventListener('click', () => startSlowAction('refreshCredentials'));
        testConnectionBtn.addEventListener('click', () => startSlowAction('testConnection'));
        setActiveBtn.addEventListener('click', () => startSlowAction('setActiveProfile', { profile: selectedProfile() }));
        runLoginBtn.addEventListener('click', () => post('runLoginCommand'));
        byId('credentialsFile').addEventListener('click', () => post('openCredentialsFile'));
        byId('configFile').addEventListener('click', () => post('openConfigFile'));
        byId('exportLoginCommands').addEventListener('click', () => post('exportLoginCommands'));
        byId('importLoginCommands').addEventListener('click', () => post('importLoginCommands'));

        autoLoginCheckbox.addEventListener('change', () => {
            state.autoLoginEnabled = autoLoginCheckbox.checked;
            post('setAutoLoginEnabled', { value: autoLoginCheckbox.checked });
        });

        copyToDefaultBtn.addEventListener('click', () => startSlowAction('copyToDefault'));
        copyToDefaultCheckbox.addEventListener('change', () => {
            state.copyToDefaultEnabled = copyToDefaultCheckbox.checked;
            post('setCopyToDefaultEnabled', { value: copyToDefaultCheckbox.checked });
        });

        loginCommandInput.addEventListener('input', () => {
            drafts.set(selectedProfile(), loginCommandInput.value || '');
            render();
        });
        loginCommandInput.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' && !saveLoginBtn.disabled) {
                saveLoginCommand();
            }
        });
        saveLoginBtn.addEventListener('click', saveLoginCommand);

        window.addEventListener('message', (event) => {
            const message = event.data;
            if (message.type === 'state') {
                // Arrives every second, which also keeps the countdowns running
                state = message.data;
                render();
            } else if (message.type === 'secret') {
                const secret = secrets.get(message.key);
                if (secret && secret.profile === message.profile) {
                    secret.setRevealed(message.value);
                }
            } else if (message.type === 'done' && busy.delete(message.command)) {
                render();
            }
        });

        post('ready');
    </script>
</body>
</html>`;
    }

    private GetNonce(): string {
        const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
        let result = '';

        for (let i = 0; i < 32; i++) {
            result += chars.charAt(Math.floor(Math.random() * chars.length));
        }

        return result;
    }
}
