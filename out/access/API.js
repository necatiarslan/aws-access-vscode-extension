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
exports.GetConfigFilepath = exports.GetCredentialsFilepath = void 0;
exports.StartConnection = StartConnection;
exports.StopConnection = StopConnection;
exports.GetIniCredentials = GetIniCredentials;
exports.GetCredentials = GetCredentials;
exports.GetIniProfileData = GetIniProfileData;
exports.GetProfileRegion = GetProfileRegion;
exports.GetSTSClient = GetSTSClient;
exports.TestAwsConnection = TestAwsConnection;
exports.GetCallerIdentity = GetCallerIdentity;
exports.SetCredentials = SetCredentials;
exports.UpdateCredential = UpdateCredential;
const fs_1 = require("fs");
const getConfigFilepath_1 = require("../aws-sdk/getConfigFilepath");
const getCredentialsFilepath_1 = require("../aws-sdk/getCredentialsFilepath");
const loadSharedConfigFiles_1 = require("../aws-sdk/loadSharedConfigFiles");
const parseKnownFiles_1 = require("../aws-sdk/parseKnownFiles");
const ui = __importStar(require("./UI"));
const credential_providers_1 = require("@aws-sdk/credential-providers");
const client_sts_1 = require("@aws-sdk/client-sts");
let CurrentCredentials = undefined;
async function StartConnection() {
    ui.logToOutput("Starting Connection");
    CurrentCredentials = await GetCredentials();
    //CurrentS3Client = await GetS3Client();
    ui.logToOutput("Connection Started");
}
async function StopConnection() {
    ui.logToOutput("Stopping Connection");
    CurrentCredentials = undefined;
    //CurrentS3Client = undefined;
    ui.logToOutput("Connection Stopped");
}
async function GetIniCredentials(profile) {
    let credentials;
    try {
        const spacedProfileCredentials = await GetSpacedProfileCredentials(profile);
        if (spacedProfileCredentials) {
            return spacedProfileCredentials;
        }
        const providerIni = (0, credential_providers_1.fromIni)({ profile, ignoreCache: true });
        credentials = await providerIni();
    }
    catch (error) {
        ui.logToOutput("GetIniCredentials Error !!!", error);
    }
    return credentials;
}
async function GetCredentials() {
    let credentials;
    if (CurrentCredentials !== undefined) {
        ui.logToOutput("Aws credentials From Pool AccessKeyId=" + CurrentCredentials.accessKeyId);
        return CurrentCredentials;
    }
    try {
        // the active profile is shared through AWS_PROFILE, see StatusBarItem.ShareActiveProfile
        const spacedProfileCredentials = await GetSpacedProfileCredentials(process.env.AWS_PROFILE);
        if (spacedProfileCredentials) {
            return spacedProfileCredentials;
        }
        const provider = (0, credential_providers_1.fromNodeProviderChain)({ ignoreCache: true });
        credentials = await provider();
        if (!credentials) {
            throw new Error("Aws credentials not found !!!");
        }
        return credentials;
    }
    catch (error) {
        ui.logToOutput("GetCredentials Error !!!", error);
        return credentials;
    }
}
async function GetIniProfileData(init = {}) {
    const profiles = await (0, parseKnownFiles_1.parseKnownFiles)(init);
    return profiles;
}
exports.GetCredentialsFilepath = getCredentialsFilepath_1.getCredentialsFilepath;
exports.GetConfigFilepath = getConfigFilepath_1.getConfigFilepath;
/** Region of the profile, so the right partition (GovCloud, China) is used */
async function GetProfileRegion(profile) {
    const { configFile, credentialsFile } = await (0, loadSharedConfigFiles_1.loadSharedConfigFiles)();
    const config = configFile[profile || "default"];
    const credentials = credentialsFile[profile || "default"];
    return config?.region || credentials?.region || config?.sso_region || "us-east-1";
}
/**
 * The AWS SDK can not read profiles with a space in the name, so their keys are read here.
 */
async function GetSpacedProfileCredentials(profile) {
    if (!profile || !/\s/.test(profile)) {
        return undefined;
    }
    const data = (await (0, parseKnownFiles_1.parseKnownFiles)({}))[profile];
    if (!data?.aws_access_key_id || !data.aws_secret_access_key) {
        return undefined;
    }
    return {
        accessKeyId: data.aws_access_key_id,
        secretAccessKey: data.aws_secret_access_key,
        sessionToken: data.aws_session_token,
    };
}
async function GetSTSClient(region) {
    const credentials = await GetCredentials();
    const stsClient = new client_sts_1.STSClient({ region, credentials });
    return stsClient;
}
async function TestAwsConnection() {
    if (!await GetCredentials()) {
        ui.showErrorMessage('No AWS credentials available', new Error('No AWS credentials available'));
        return;
    }
    try {
        const caller = await GetCallerIdentity();
        ui.showInfoMessage(`AWS Connection Test Successful. Account: ${caller.Account}, UserId: ${caller.UserId}`);
        ui.logToOutput(`AWS Connection Test Successful. Account: ${caller.Account}, UserId: ${caller.UserId}, Arn: ${caller.Arn}`);
    }
    catch (error) {
        ui.showErrorMessage('AWS Connection Test Failed', error);
        ui.logToOutput('TestAwsConnection Error !!!', error);
    }
}
async function GetCallerIdentity() {
    const sts = await GetSTSClient(await GetProfileRegion(process.env.AWS_PROFILE));
    const command = new client_sts_1.GetCallerIdentityCommand({});
    const result = await sts.send(command);
    return result;
}
async function SetCredentials(profileName, accessKeyId, secretAccessKey, sessionToken, securityToken, tokenExpiration) {
    const credentialsFilePath = (0, exports.GetCredentialsFilepath)();
    const originalContent = (0, fs_1.readFileSync)(credentialsFilePath, 'utf8');
    let fileContent = originalContent;
    fileContent = UpdateCredential(fileContent, profileName, "aws_access_key_id", accessKeyId);
    fileContent = UpdateCredential(fileContent, profileName, "aws_secret_access_key", secretAccessKey);
    fileContent = UpdateCredential(fileContent, profileName, "aws_session_token", sessionToken);
    fileContent = UpdateCredential(fileContent, profileName, "aws_security_token", securityToken);
    fileContent = UpdateCredential(fileContent, profileName, "token_expiration", tokenExpiration);
    if (fileContent === originalContent) {
        return;
    }
    BackupCredentialsFileOnce(credentialsFilePath);
    (0, fs_1.writeFileSync)(credentialsFilePath, fileContent, 'utf8');
}
/**
 * Keeps a copy of the credentials file as it was before this extension first changed it.
 * An existing backup is never overwritten, so the original keys stay recoverable.
 */
function BackupCredentialsFileOnce(credentialsFilePath) {
    const backupPath = credentialsFilePath + ".aws-access-backup";
    if ((0, fs_1.existsSync)(backupPath)) {
        return;
    }
    (0, fs_1.copyFileSync)(credentialsFilePath, backupPath, fs_1.constants.COPYFILE_EXCL);
    (0, fs_1.chmodSync)(backupPath, 0o600);
    ui.logToOutput("Credentials file backed up to " + backupPath);
}
/**
 * Sets a key in a profile section, adding the key (and the section) if missing.
 * An undefined value removes the key, so no stale value is left behind.
 */
function UpdateCredential(credentialText, profileName, credentialName, newCredentialValue) {
    const eol = credentialText.includes('\r\n') ? '\r\n' : '\n';
    const result = [];
    let inProfile = false;
    let headerIndex = -1;
    let keyWritten = false;
    for (const line of credentialText.split(/\r?\n/)) {
        // same comment handling as parseIni
        const content = line.split(/(^|\s)[;#]/)[0].trim();
        if (content.startsWith("[") && content.endsWith("]")) {
            inProfile = content === "[" + profileName + "]";
            if (inProfile && headerIndex === -1) {
                headerIndex = result.length;
            }
        }
        else if (inProfile && content.includes("=") && content.split("=")[0].trim() === credentialName) {
            if (newCredentialValue !== undefined) {
                result.push(credentialName + " = " + newCredentialValue);
                keyWritten = true;
            }
            continue;
        }
        result.push(line);
    }
    if (newCredentialValue !== undefined && !keyWritten) {
        const newLine = credentialName + " = " + newCredentialValue;
        if (headerIndex === -1) {
            if (result[result.length - 1] === "") {
                result.pop();
            }
            result.push("[" + profileName + "]", newLine, "");
        }
        else {
            // insert after the last non-blank line of the section
            let insertAt = headerIndex + 1;
            for (let i = headerIndex + 1; i < result.length && !result[i].trim().startsWith("["); i++) {
                if (result[i].trim() !== "") {
                    insertAt = i + 1;
                }
            }
            result.splice(insertAt, 0, newLine);
        }
    }
    return result.join(eol);
}
//# sourceMappingURL=API.js.map