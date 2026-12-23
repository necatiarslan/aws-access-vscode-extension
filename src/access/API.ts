import { chmodSync, constants, copyFileSync, existsSync, readFileSync, writeFileSync } from "fs";
import { getConfigFilepath } from "../aws-sdk/getConfigFilepath";
import { getCredentialsFilepath } from "../aws-sdk/getCredentialsFilepath";
import { loadSharedConfigFiles } from "../aws-sdk/loadSharedConfigFiles";
import { parseKnownFiles, SourceProfileInit } from "../aws-sdk/parseKnownFiles";
import { ParsedIniData, AwsCredentialIdentity } from "@aws-sdk/types";
import * as ui from './UI';
import { fromNodeProviderChain, fromIni } from "@aws-sdk/credential-providers";
import { STSClient, GetCallerIdentityCommand } from "@aws-sdk/client-sts";

let CurrentCredentials: AwsCredentialIdentity | undefined = undefined;

export async function StartConnection() {
  ui.logToOutput("Starting Connection");
  CurrentCredentials = await GetCredentials();
  //CurrentS3Client = await GetS3Client();
  ui.logToOutput("Connection Started");
}

export async function StopConnection() {
  ui.logToOutput("Stopping Connection");
  CurrentCredentials = undefined;
  //CurrentS3Client = undefined;
  ui.logToOutput("Connection Stopped");
}

export async function GetIniCredentials(profile: string): Promise<AwsCredentialIdentity | undefined> {
  let credentials: AwsCredentialIdentity | undefined;

  try {
    const spacedProfileCredentials = await GetSpacedProfileCredentials(profile);
    if (spacedProfileCredentials) { return spacedProfileCredentials; }

    const providerIni = fromIni({profile, ignoreCache: true});
    credentials = await providerIni();
  } catch (error: any) {
    ui.logToOutput("GetIniCredentials Error !!!", error);
  }

  return credentials;
}

export async function GetCredentials(): Promise<AwsCredentialIdentity | undefined> {
  let credentials: AwsCredentialIdentity | undefined;

  if (CurrentCredentials !== undefined) { 
    ui.logToOutput("Aws credentials From Pool AccessKeyId=" + CurrentCredentials.accessKeyId);
    return CurrentCredentials; 
  }

  try {
    // the active profile is shared through AWS_PROFILE, see StatusBarItem.ShareActiveProfile
    const spacedProfileCredentials = await GetSpacedProfileCredentials(process.env.AWS_PROFILE);
    if (spacedProfileCredentials) { return spacedProfileCredentials; }

    const provider = fromNodeProviderChain({ignoreCache: true});
    credentials = await provider();

    if (!credentials) {
      throw new Error("Aws credentials not found !!!");
    }

    return credentials;
  } catch (error: any) {
    ui.logToOutput("GetCredentials Error !!!", error);
    return credentials;
  }
}

export async function GetIniProfileData(init: SourceProfileInit = {}): Promise<ParsedIniData> {
  const profiles = await parseKnownFiles(init);
  return profiles;
}

export const GetCredentialsFilepath = getCredentialsFilepath;

export const GetConfigFilepath = getConfigFilepath;

/** Region of the profile, so the right partition (GovCloud, China) is used */
export async function GetProfileRegion(profile: string | undefined): Promise<string> {
  const { configFile, credentialsFile } = await loadSharedConfigFiles();
  const config = configFile[profile || "default"];
  const credentials = credentialsFile[profile || "default"];
  return config?.region || credentials?.region || config?.sso_region || "us-east-1";
}

/**
 * The AWS SDK can not read profiles with a space in the name, so their keys are read here.
 */
async function GetSpacedProfileCredentials(profile: string | undefined): Promise<AwsCredentialIdentity | undefined> {
  if (!profile || !/\s/.test(profile)) { return undefined; }

  const data = (await parseKnownFiles({}))[profile];
  if (!data?.aws_access_key_id || !data.aws_secret_access_key) { return undefined; }

  return {
    accessKeyId: data.aws_access_key_id,
    secretAccessKey: data.aws_secret_access_key,
    sessionToken: data.aws_session_token,
  };
}

export async function GetSTSClient(region: string) {
    const credentials = await GetCredentials();
    const stsClient = new STSClient({region, credentials});
    return stsClient;
}

export async function TestAwsConnection() {
    if (!await GetCredentials()) {
        ui.showErrorMessage('No AWS credentials available', new Error('No AWS credentials available'));
        return;
    }

    try {
        const caller = await GetCallerIdentity();
        ui.showInfoMessage(`AWS Connection Test Successful. Account: ${caller.Account}, UserId: ${caller.UserId}`);
        ui.logToOutput(`AWS Connection Test Successful. Account: ${caller.Account}, UserId: ${caller.UserId}, Arn: ${caller.Arn}`);
    } catch (error: any) {
        ui.showErrorMessage('AWS Connection Test Failed', error);
        ui.logToOutput('TestAwsConnection Error !!!', error);
    }
}

export async function GetCallerIdentity() {
    const sts = await GetSTSClient(await GetProfileRegion(process.env.AWS_PROFILE));
    const command = new GetCallerIdentityCommand({});
    const result = await sts.send(command);
    return result;
}

export async function SetCredentials(profileName: string, accessKeyId: string, secretAccessKey: string, sessionToken: string | undefined, securityToken: string | undefined, tokenExpiration: string | undefined) {
    const credentialsFilePath = GetCredentialsFilepath();
    const originalContent = readFileSync(credentialsFilePath, 'utf8');

    let fileContent = originalContent;
    fileContent = UpdateCredential(fileContent, profileName, "aws_access_key_id", accessKeyId);
    fileContent = UpdateCredential(fileContent, profileName, "aws_secret_access_key", secretAccessKey);
    fileContent = UpdateCredential(fileContent, profileName, "aws_session_token", sessionToken);
    fileContent = UpdateCredential(fileContent, profileName, "aws_security_token", securityToken);
    fileContent = UpdateCredential(fileContent, profileName, "token_expiration", tokenExpiration);

    if (fileContent === originalContent) { return; }

    BackupCredentialsFileOnce(credentialsFilePath);
    writeFileSync(credentialsFilePath, fileContent, 'utf8');
}

/**
 * Keeps a copy of the credentials file as it was before this extension first changed it.
 * An existing backup is never overwritten, so the original keys stay recoverable.
 */
function BackupCredentialsFileOnce(credentialsFilePath: string) {
    const backupPath = credentialsFilePath + ".aws-access-backup";
    if (existsSync(backupPath)) { return; }

    copyFileSync(credentialsFilePath, backupPath, constants.COPYFILE_EXCL);
    chmodSync(backupPath, 0o600);
    ui.logToOutput("Credentials file backed up to " + backupPath);
}

/**
 * Sets a key in a profile section, adding the key (and the section) if missing.
 * An undefined value removes the key, so no stale value is left behind.
 */
export function UpdateCredential(credentialText: string, profileName: string, credentialName: string, newCredentialValue: string | undefined): string {
    const eol = credentialText.includes('\r\n') ? '\r\n' : '\n';
    const result: string[] = [];
    let inProfile = false;
    let headerIndex = -1;
    let keyWritten = false;

    for (const line of credentialText.split(/\r?\n/)) {
      // same comment handling as parseIni
      const content = line.split(/(^|\s)[;#]/)[0].trim();

      if (content.startsWith("[") && content.endsWith("]")) {
        inProfile = content === "[" + profileName + "]";
        if (inProfile && headerIndex === -1) { headerIndex = result.length; }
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
        if (result[result.length - 1] === "") { result.pop(); }
        result.push("[" + profileName + "]", newLine, "");
      }
      else {
        // insert after the last non-blank line of the section
        let insertAt = headerIndex + 1;
        for (let i = headerIndex + 1; i < result.length && !result[i].trim().startsWith("["); i++) {
          if (result[i].trim() !== "") { insertAt = i + 1; }
        }
        result.splice(insertAt, 0, newLine);
      }
    }

    return result.join(eol);
}
