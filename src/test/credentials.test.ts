import { calls, configPath, credentialsPath, writeAwsFiles } from './helpers';
import { strict as assert } from 'assert';
import { readFileSync, rmSync, statSync } from 'fs';
import { beforeEach, describe, it } from 'node:test';
import { STSClient } from '@aws-sdk/client-sts';
import * as api from '../access/API';

describe('UpdateCredential', () => {
  const cases: [string, string, string | undefined, string][] = [
    ['replaces only in the given profile', '[default]\nk = 1\n[b]\nk = 2\n', '9', '[default]\nk = 9\n[b]\nk = 2\n'],
    ['adds a missing key before the blank line', '[default]\na = 1\n\n[b]\nk = 2\n', '9', '[default]\na = 1\nk = 9\n\n[b]\nk = 2\n'],
    ['adds a missing profile', '[b]\nk=2', '9', '[b]\nk=2\n[default]\nk = 9\n'],
    ['writes into an empty file', '', '9', '[default]\nk = 9\n'],
    ['keeps Windows line endings', '[default]\r\nk = 1\r\n', '9', '[default]\r\nk = 9\r\n'],
    ['removes the key, not keys with the same start', '[default] # note\nkk=1\n k = 3\n', undefined, '[default] # note\nkk=1\n'],
    ['leaves the text alone if there is nothing to remove', '[default]\na = 1\n', undefined, '[default]\na = 1\n'],
  ];
  for (const [name, text, value, expected] of cases) {
    it(name, () => assert.equal(api.UpdateCredential(text, 'default', 'k', value), expected));
  }
});

describe('SetCredentials', () => {
  const backupPath = credentialsPath + '.aws-access-backup';
  const original = '[default]\naws_access_key_id = ORIGINAL\naws_secret_access_key = s\naws_session_token = STALE\n';

  beforeEach(() => {
    rmSync(backupPath, { force: true });
    writeAwsFiles(original);
  });

  it('removes a stale session token', async () => {
    await api.SetCredentials('default', 'NEW', 's2', undefined, undefined, undefined);
    assert.equal(readFileSync(credentialsPath, 'utf8'), '[default]\naws_access_key_id = NEW\naws_secret_access_key = s2\n');
  });

  it('backs up the original file only once', async () => {
    await api.SetCredentials('default', 'NEW', 's', undefined, undefined, undefined);
    await api.SetCredentials('default', 'NEWER', 's', undefined, undefined, undefined);
    assert.equal(readFileSync(backupPath, 'utf8'), original);
    if (process.platform !== 'win32') {
      assert.equal(statSync(backupPath).mode & 0o777, 0o600);
    }
  });

  it('does nothing if the values are the same', async () => {
    await api.SetCredentials('default', 'ORIGINAL', 's', 'STALE', undefined, undefined);
    assert.equal(readFileSync(credentialsPath, 'utf8'), original);
    assert.throws(() => statSync(backupPath));
  });
});

describe('profiles', () => {
  it('uses the file paths in the environment variables', () => {
    assert.equal(api.GetCredentialsFilepath(), credentialsPath);
    assert.equal(api.GetConfigFilepath(), configPath);
  });

  it('reads both files, names with spaces included, sso sessions excluded', async () => {
    writeAwsFiles('[dev]\na = 1\n', '[default]\na = 1\n[profile "my prof"]\na = 1\n[profile q]\na = 1\n[sso-session s]\na = 1\n');
    assert.deepEqual(Object.keys(await api.GetIniProfileData()).sort(), ['default', 'dev', 'my prof', 'q']);
  });

  it('gets the credentials of the given profile', async () => {
    writeAwsFiles('[dev]\naws_access_key_id = A\naws_secret_access_key = s\n[my prof]\naws_access_key_id = B\naws_secret_access_key = s\n');
    assert.equal((await api.GetIniCredentials('dev'))?.accessKeyId, 'A');
    assert.equal((await api.GetIniCredentials('my prof'))?.accessKeyId, 'B');
    assert.equal(await api.GetIniCredentials('default'), undefined);
  });

  it('finds the region, also if the profile is in both files', async () => {
    writeAwsFiles('[dev]\na = 1\n', '[profile dev]\nregion = us-gov-west-1\n[profile sso]\nsso_region = cn-north-1\n');
    assert.equal(await api.GetProfileRegion('dev'), 'us-gov-west-1');
    assert.equal(await api.GetProfileRegion('sso'), 'cn-north-1');
    assert.equal(await api.GetProfileRegion('other'), 'us-east-1');
  });
});

describe('TestAwsConnection', () => {
  beforeEach(() => {
    calls.info.length = 0;
    calls.error.length = 0;
    process.env.AWS_PROFILE = 'dev';
    writeAwsFiles('[dev]\naws_access_key_id = A\naws_secret_access_key = s\n');
  });

  it('reports an error, and no success, if AWS rejects the credentials', async (t) => {
    t.mock.method(STSClient.prototype, 'send', async () => { throw new Error('token invalid'); });
    await api.TestAwsConnection();
    assert.equal(calls.info.length, 0);
    assert.match(calls.error[0], /token invalid/);
  });

  it('reports success if AWS accepts them', async (t) => {
    t.mock.method(STSClient.prototype, 'send', async () => ({ Account: '123', UserId: 'u' })); // eslint-disable-line @typescript-eslint/naming-convention
    await api.TestAwsConnection();
    assert.match(calls.info[0], /123/);
    assert.equal(calls.error.length, 0);
  });
});
