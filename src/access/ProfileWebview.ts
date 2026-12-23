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
    | { command: 'setActiveProfile'; profile: string }
    | { command: 'selectProfile'; profile: string }
    | { command: 'revealSecret'; profile: string; key: string }
    | { command: 'setLoginCommand'; value: string; profile?: string };

type ProfileWebviewState = {
    profiles: string[];
    activeProfile: string;
    hasCredentials: boolean;
    hasIniCredentials: boolean;
    hasExpiration: boolean;
    isExpired: boolean;
    expirationDate: string;
    expireTime: string;
    autoLoginEnabled: boolean;
    copyToDefaultEnabled: boolean;
    loginCommand: string;
    loginCommandByProfile: Record<string, string>;
    /** Profile shown in the details, its secrets are masked */
    detailsProfile: string;
    profileData: Record<string, string>;
    secretKeys: string[];
    credentialsFilePath: string;
    configFilePath: string;
};

export class ProfileWebview {
    public static readonly OpenCommand = 'aws-access-vscode-extension.OpenProfilesWebview';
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
            'aws-access-profiles',
            'AWS Profiles',
            vscode.ViewColumn.One,
            {
                enableScripts: true,
                retainContextWhenHidden: true,
                localResourceRoots: [
                    this.context.extensionUri,
                    vscode.Uri.joinPath(this.context.extensionUri, 'node_modules'),
                ],
            },
        );

        this.panel.webview.html = this.GetHtml(this.panel.webview);

        this.panel.webview.onDidReceiveMessage(
            async (rawMessage: unknown) => {
                const message = rawMessage as WebviewMessage;
                await this.OnMessage(message);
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
                hasIniCredentials: false,
                hasExpiration: false,
                isExpired: false,
                expirationDate: '',
                expireTime: '',
                autoLoginEnabled: true,
                copyToDefaultEnabled: false,
                loginCommand: '',
                loginCommandByProfile: {},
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
        current.Profiles.forEach((profile) => {
            loginCommandByProfile[profile] = current.GetAwsLoginCommand(profile) || '';
        });

        const profileData = MaskProfileData(current.IniData?.[detailsProfile]);

        return {
            profiles: current.Profiles,
            activeProfile: current.ActiveProfile,
            hasCredentials: current.HasCredentials,
            hasIniCredentials: current.HasIniCredentials,
            hasExpiration: current.HasExpiration,
            isExpired: current.IsExpired,
            expirationDate: current.ExpirationDateString || '',
            expireTime: current.ExpireTime,
            autoLoginEnabled: !current.IsAutoLoginPaused,
            copyToDefaultEnabled: current.IsCopyCredentialsToDefaultProfile,
            loginCommand: current.AwsLoginShellCommand || '',
            loginCommandByProfile,
            detailsProfile,
            profileData,
            secretKeys: Object.keys(profileData).filter(IsSecretKey),
            credentialsFilePath: api.GetCredentialsFilepath(),
            configFilePath: api.GetConfigFilepath(),
        };
    }

    private GetHtml(webview: vscode.Webview): string {
        const nonce = this.GetNonce();
        const elementsUri = webview.asWebviewUri(
            vscode.Uri.joinPath(this.context.extensionUri, 'node_modules', '@vscode-elements', 'elements', 'dist', 'bundled.js'),
        );
        const codiconsUri = webview.asWebviewUri(
            vscode.Uri.joinPath(this.context.extensionUri, 'node_modules', '@vscode', 'codicons', 'dist', 'codicon.css'),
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
    <link href="${codiconsUri}" rel="stylesheet" />
    <style>
        :root {
            color-scheme: light dark;
        }

        body {
            margin: 0;
            padding: 16px;
            font-family: var(--vscode-font-family);
            color: var(--vscode-editor-foreground);
            background: var(--vscode-editor-background);
        }

        .layout {
            display: grid;
            gap: 16px;
        }

        .card {
            border: 1px solid var(--vscode-panel-border);
            border-radius: 8px;
            padding: 12px;
            background: color-mix(in srgb, var(--vscode-editor-background) 85%, var(--vscode-editor-foreground) 15%);
        }

        .top-row {
            display: grid;
            grid-template-columns: minmax(200px, 1fr) auto auto;
            gap: 12px;
            align-items: center;
        }

        .active-pill {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 6px 10px;
            border-radius: 999px;
            background: var(--vscode-testing-iconPassed);
            color: var(--vscode-editor-background);
            font-weight: 600;
        }

        .active-pill.pending {
            background: var(--vscode-button-secondaryBackground);
            color: var(--vscode-button-secondaryForeground);
        }

        .status {
            font-size: 13px;
            line-height: 1.4;
        }

        .status.expired {
            color: var(--vscode-errorForeground);
        }

        .status.ok {
            color: var(--vscode-testing-iconPassed);
        }

        .button-row {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
            gap: 10px;
        }

        .field-row {
            display: grid;
            grid-template-columns: 1fr auto;
            gap: 10px;
            align-items: end;
        }

        .meta {
            margin-top: 8px;
            font-size: 12px;
            opacity: 0.9;
            word-break: break-all;
        }

        .meta a, td a {
            color: var(--vscode-textLink-foreground);
            text-decoration: underline;
            cursor: pointer;
        }

        .meta a:hover, td a:hover {
            color: var(--vscode-textLink-activeForeground);
        }

        table {
            width: 100%;
            border-collapse: collapse;
            font-size: 12px;
        }

        td {
            word-break: break-all;
        }

        th, td {
            text-align: left;
            border-bottom: 1px solid var(--vscode-panel-border);
            padding: 8px 6px;
            vertical-align: top;
        }

        th {
            width: 35%;
            color: var(--vscode-descriptionForeground);
            font-weight: 600;
        }

        .empty {
            color: var(--vscode-descriptionForeground);
            font-style: italic;
        }

        h2, h3 {
            margin: 0 0 10px;
            font-weight: 700;
        }
    </style>
</head>
<body>
    <div class="layout">
        <section class="card">
            <h2>AWS Profiles</h2>
            <div class="top-row">
                <vscode-single-select id="profileSelect"></vscode-single-select>
                <vscode-button id="setActiveBtn">Set Active</vscode-button>
                <span id="activePill" class="active-pill">
                    Active
                </span>
            </div>
            <div class="meta">
                <div>Credentials: <a id="credentialsPath" href="#"></a></div>
                <div>Config: <a id="configPath" href="#"></a></div>
            </div>
        </section>

        <section class="card">
            <h3>Actions</h3>
            <div class="button-row">
                <vscode-button id="refreshBtn">Refresh Credentials</vscode-button>
                <vscode-button id="testConnectionBtn">Test Connection</vscode-button>
            </div>
        </section>

        <section class="card">
            <h3>Profile Details</h3>
            <div id="statusText" class="status"></div>
            <table>
                <tbody id="profileDetailsBody"></tbody>
            </table>
        </section>

        <section class="card">
            <h3>Auto Login</h3>
            <div class="field-row">
                <vscode-textfield id="loginCommandInput" placeholder="aws sso login --profile my-profile"></vscode-textfield>
                <vscode-checkbox id="autoLoginCheckbox">Enabled</vscode-checkbox>
                <vscode-button id="saveLoginBtn">Save</vscode-button>
            </div>
            <div class="button-row" style="margin-top: 10px;">
                <vscode-button id="runLoginBtn">Run</vscode-button>
            </div>
        </section>
    </div>

    <script nonce="${nonce}" type="module">
        import '${elementsUri}';

        const vscode = acquireVsCodeApi();

        const profileSelect = document.getElementById('profileSelect');
        const setActiveBtn = document.getElementById('setActiveBtn');
        const activePill = document.getElementById('activePill');
        const statusText = document.getElementById('statusText');
        const credentialsPath = document.getElementById('credentialsPath');
        const configPath = document.getElementById('configPath');
        const refreshBtn = document.getElementById('refreshBtn');
        const testConnectionBtn = document.getElementById('testConnectionBtn');
        const runLoginBtn = document.getElementById('runLoginBtn');
        const autoLoginCheckbox = document.getElementById('autoLoginCheckbox');
        const loginCommandInput = document.getElementById('loginCommandInput');
        const saveLoginBtn = document.getElementById('saveLoginBtn');
        const profileDetailsBody = document.getElementById('profileDetailsBody');

        let currentState = undefined;
        let pendingProfile = undefined;
        let lastStateKey = undefined;
        let loginInputProfile = undefined;
        let loginInputDirty = false;
        let secretCells = {};

        function post(command, payload = {}) {
            vscode.postMessage({ command, ...payload });
        }

        function setActionsDisabled(disabled) {
            [refreshBtn, testConnectionBtn, runLoginBtn, saveLoginBtn, setActiveBtn].forEach((btn) => {
                btn.disabled = disabled;
            });
        }

        function updateSetActiveButtonState() {
            if (!currentState) {
                setActiveBtn.disabled = true;
                return;
            }

            const selectedProfile = pendingProfile || profileSelect.value || currentState.activeProfile;
            setActiveBtn.disabled = !selectedProfile || selectedProfile === currentState.activeProfile;
        }

        function getSelectedProfile(state) {
            return pendingProfile && state.profiles.includes(pendingProfile)
                ? pendingProfile
                : state.activeProfile;
        }

        function renderProfileOptions(state) {
            const selectedProfile = getSelectedProfile(state);

            profileSelect.innerHTML = '';

            for (const profile of state.profiles) {
                const option = document.createElement('vscode-option');
                option.value = profile;
                option.textContent = profile;
                if (profile === selectedProfile) {
                    option.setAttribute('selected', 'true');
                }
                profileSelect.appendChild(option);
            }

            profileSelect.value = selectedProfile;
            if (selectedProfile === state.activeProfile) {
                activePill.classList.remove('pending');
                activePill.textContent = state.activeProfile;
            } else {
                activePill.classList.add('pending');
                activePill.textContent = selectedProfile;
            }
            activePill.title = 'Active profile: ' + state.activeProfile;
            updateSetActiveButtonState();
        }

        function renderStatus(state, selectedProfile) {
            const selectedData = state.detailsProfile === selectedProfile ? state.profileData : {};
            const tokenExpiration = selectedData.token_expiration;

            if (!state.hasCredentials) {
                statusText.className = 'status expired';
                statusText.textContent = 'No AWS credentials found.';
                return;
            }

            if (!state.hasIniCredentials) {
                statusText.className = 'status ok';
                statusText.textContent = 'Credentials are available from provider chain.';
                return;
            }

            if (!tokenExpiration) {
                statusText.className = 'status ok';
                statusText.textContent = 'Profile has no token expiration.';
                return;
            }

            const expireDate = new Date(tokenExpiration);
            const now = new Date();
            const isExpired = expireDate < now;
            const ms = Math.abs(expireDate.valueOf() - now.valueOf());
            const totalSeconds = Math.floor(ms / 1000);
            const totalMinutes = Math.floor(totalSeconds / 60);
            const hours = Math.floor(totalMinutes / 60);
            const minutes = totalMinutes % 60;
            const seconds = totalSeconds % 60;
            const pad = (value) => String(value).padStart(2, '0');
            const expireTime = hours === 0
                ? pad(minutes) + ':' + pad(seconds)
                : pad(hours) + ':' + pad(minutes);

            if (isExpired) {
                statusText.className = 'status expired';
                statusText.textContent = 'Token expired (' + expireTime + ' ago).';
                return;
            }

            statusText.className = 'status ok';
            statusText.textContent = 'Token expires in ' + expireTime + ' (' + tokenExpiration + ').';
        }

        function addSecret(cell, profile, key, maskedValue) {
            const text = document.createElement('span');
            const link = document.createElement('a');
            text.textContent = maskedValue + ' ';
            link.href = '#';
            link.textContent = 'Reveal';
            link.addEventListener('click', (event) => {
                event.preventDefault();
                if (link.textContent === 'Hide') {
                    text.textContent = maskedValue + ' ';
                    link.textContent = 'Reveal';
                } else {
                    post('revealSecret', { profile, key });
                }
            });
            cell.append(text, link);
            secretCells[key] = { profile, text, link };
        }

        function showSecret(message) {
            const cell = secretCells[message.key];
            if (cell && cell.profile === message.profile) {
                cell.text.textContent = message.value + ' ';
                cell.link.textContent = 'Hide';
            }
        }

        function renderDetails(state, selectedProfile) {
            const selectedData = state.detailsProfile === selectedProfile ? state.profileData : {};
            const entries = Object.entries(selectedData);
            if (entries.length === 0) {
                profileDetailsBody.innerHTML = '<tr><td class="empty" colspan="2">No profile data available.</td></tr>';
                return;
            }

            profileDetailsBody.innerHTML = '';
            secretCells = {};
            for (const [key, value] of entries) {
                const row = document.createElement('tr');
                const keyCell = document.createElement('th');
                const valueCell = document.createElement('td');
                keyCell.textContent = key;
                if (state.secretKeys.includes(key)) {
                    addSecret(valueCell, selectedProfile, key, value);
                } else {
                    valueCell.textContent = value;
                }
                row.appendChild(keyCell);
                row.appendChild(valueCell);
                profileDetailsBody.appendChild(row);
            }
        }

        function render(state) {
            currentState = state;
            if (pendingProfile === state.activeProfile) {
                pendingProfile = undefined;
            }
            const selectedProfile = getSelectedProfile(state);
            renderProfileOptions(state);
            renderStatus(state, selectedProfile);
            renderDetails(state, selectedProfile);
            autoLoginCheckbox.checked = state.autoLoginEnabled;
            // keep unsaved typing unless another profile is selected
            if (!loginInputDirty || loginInputProfile !== selectedProfile) {
                loginCommandInput.value = (state.loginCommandByProfile && state.loginCommandByProfile[selectedProfile]) || '';
                loginInputProfile = selectedProfile;
                loginInputDirty = false;
            }
            credentialsPath.textContent = state.credentialsFilePath;
            credentialsPath.title = state.credentialsFilePath;
            configPath.textContent = state.configFilePath;
            configPath.title = state.configFilePath;
        }

        profileSelect.addEventListener('change', () => {
            pendingProfile = profileSelect.value;
            post('selectProfile', { profile: pendingProfile });
            updateSetActiveButtonState();
            if (currentState) {
                render(currentState);
            }
        });

        setActiveBtn.addEventListener('click', () => {
            const selectedProfile = pendingProfile || profileSelect.value;
            if (!selectedProfile || !currentState || selectedProfile === currentState.activeProfile) {
                updateSetActiveButtonState();
                return;
            }

            setActionsDisabled(true);
            post('setActiveProfile', { profile: selectedProfile });
            setActionsDisabled(false);
        });

        refreshBtn.addEventListener('click', async () => {
            setActionsDisabled(true);
            post('refreshCredentials');
            setActionsDisabled(false);
        });

        credentialsPath.addEventListener('click', (event) => {
            event.preventDefault();
            post('openCredentialsFile');
        });

        configPath.addEventListener('click', (event) => {
            event.preventDefault();
            post('openConfigFile');
        });

        testConnectionBtn.addEventListener('click', () => {
            post('testConnection');
        });

        runLoginBtn.addEventListener('click', () => {
            post('runLoginCommand');
        });

        autoLoginCheckbox.addEventListener('change', () => {
            post('setAutoLoginEnabled', { value: autoLoginCheckbox.checked });
        });

        loginCommandInput.addEventListener('input', () => {
            loginInputDirty = true;
        });

        saveLoginBtn.addEventListener('click', () => {
            const selectedProfile = currentState ? getSelectedProfile(currentState) : undefined;
            post('setLoginCommand', { value: loginCommandInput.value || '', profile: selectedProfile });
            loginInputDirty = false;
        });

        window.addEventListener('message', (event) => {
            const message = event.data;
            if (message.type === 'secret') {
                showSecret(message);
            } else if (message.type === 'state') {
                // State arrives every second. Rebuild the page only when it really changed,
                // otherwise just update the countdown.
                const stateKey = JSON.stringify({ ...message.data, expireTime: undefined });
                if (stateKey !== lastStateKey) {
                    lastStateKey = stateKey;
                    render(message.data);
                } else {
                    currentState = message.data;
                    renderStatus(currentState, getSelectedProfile(currentState));
                    updateSetActiveButtonState();
                }
            }
        });

        if (!currentState) {
            post('ready');
        }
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
