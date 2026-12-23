"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.IsSecretKey = IsSecretKey;
exports.MaskSecret = MaskSecret;
exports.MaskProfileData = MaskProfileData;
const secretKeyRegex = /(secret|password|private_key|token$)/i;
/** aws_secret_access_key, aws_session_token etc. but not token_expiration or web_identity_token_file */
function IsSecretKey(key) {
    return secretKeyRegex.test(key);
}
/** Shows the last 4 characters only if the value is long enough not to be given away by them */
function MaskSecret(value) {
    return "••••" + (value.length >= 16 ? value.slice(-4) : "");
}
/** Returns a sorted copy of the profile data, safe to display */
function MaskProfileData(data) {
    const result = {};
    for (const key of Object.keys(data || {}).sort()) {
        const value = data[key] ?? "";
        result[key] = IsSecretKey(key) ? MaskSecret(value) : value;
    }
    return result;
}
//# sourceMappingURL=Secrets.js.map