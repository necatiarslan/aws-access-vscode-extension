import { strict as assert } from 'assert';
import { describe, it } from 'node:test';
import { IsSecretKey, MaskProfileData, MaskSecret } from '../access/Secrets';
import { AddCloseCommand } from '../access/Shell';

describe('secrets', () => {
  it('knows which keys are secret', () => {
    for (const key of ['aws_secret_access_key', 'aws_session_token', 'aws_security_token']) {
      assert.equal(IsSecretKey(key), true, key);
    }
    for (const key of ['aws_access_key_id', 'token_expiration', 'web_identity_token_file', 'region']) {
      assert.equal(IsSecretKey(key), false, key);
    }
  });

  it('shows the last characters of long values only', () => {
    assert.equal(MaskSecret('1234567890abcdef'), '••••cdef');
    assert.equal(MaskSecret('short'), '••••');
  });

  it('masks only the secrets of a profile', () => {
    assert.deepEqual(MaskProfileData({ region: 'r', aws_secret_access_key: 'short' }), { aws_secret_access_key: '••••', region: 'r' }); // eslint-disable-line @typescript-eslint/naming-convention
    assert.deepEqual(MaskProfileData(undefined), {});
  });
});

describe('AddCloseCommand', () => {
  const cases: [string, string, RegExp][] = [
    ['C:\\Windows\\System32\\cmd.exe', 'win32', /^login & .*timeout/],
    ['C:\\Program Files\\PowerShell\\7\\pwsh.exe', 'win32', /^login; .*Start-Sleep/],
    ['', 'win32', /^login; .*Start-Sleep/],
    ['C:\\Program Files\\Git\\bin\\bash.exe', 'win32', /^login; .*sleep 5/],
    ['/usr/bin/pwsh', 'linux', /^login; .*Start-Sleep/],
    ['', 'linux', /^login; .*sleep 5/],
  ];
  for (const [shell, platform, expected] of cases) {
    it(`supports "${shell}" on ${platform}`, () => assert.match(AddCloseCommand('login', shell, platform), expected));
  }
});
