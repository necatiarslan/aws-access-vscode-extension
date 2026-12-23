import { IniSection } from "@aws-sdk/types";

const secretKeyRegex = /(secret|password|private_key|token$)/i;

/** aws_secret_access_key, aws_session_token etc. but not token_expiration or web_identity_token_file */
export function IsSecretKey(key: string): boolean {
  return secretKeyRegex.test(key);
}

/** Shows the last 4 characters only if the value is long enough not to be given away by them */
export function MaskSecret(value: string): string {
  return "••••" + (value.length >= 16 ? value.slice(-4) : "");
}

/** Returns a sorted copy of the profile data, safe to display */
export function MaskProfileData(data: IniSection | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  for (const key of Object.keys(data || {}).sort()) {
    const value = data![key] ?? "";
    result[key] = IsSecretKey(key) ? MaskSecret(value) : value;
  }
  return result;
}
