# Aws CLI Credentials
![screenshot](./media/MainScreen.png)

Manage your local AWS access credentials with ease! \
This powerful VSCode extension is designed to help you test, renew, and monitor your AWS access tokens. \
With a variety of features and a sleek, intuitive UI, you'll have all the tools you need to manage your credentials with ease.

Here are some features
- Monitor your AWS credentials status with a status bar item that updates in real-time
- Test your credentials to ensure they are valid and up-to-date
- Set a login command for each profile to automate the renewal process
- Export and import your login commands as a JSON file
- Open your local credentials and config files with a single click
- View your profiles, the time left until they expire and their details, with secrets masked until you reveal them
- Share the active profile with other extensions through the AWS_PROFILE environment variable
- Copy the active profile to the default profile, once or automatically
- Auto login runs only in the VS Code window you logged in from, so other windows do not renew the same credentials

Say goodbye to manual credential management and focus on what matters most - your code! \
Try our extension now and experience the convenience of automatic credential renewal.

## Aws Credentials Setup
To Access Aws, you need to configure aws credentials.
For more detail on aws credentials \
https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-files.html \
https://www.youtube.com/watch?v=SON8sY1iOBU

## Shared credentials and config ini files
Aws access credentials live in the files below
- On Linux, Unix, and macOS: `~/.aws/credentials` and `~/.aws/config`
- On Windows: `C:\Users\USER_NAME\.aws\credentials` and `C:\Users\USER_NAME\.aws\config`

## Profiles
You can have more than one set of credentials, which are called profiles. \
If you do not set a profile while calling an AWS resource through the AWS API, the API uses the default profile.

## To use this extension effectively
Click the Aws item in the status bar to open the Profiles page, then
- Select the profile you use, and click Set as active
- Enter its login command, and click Save

You can also do these from the Command Palette (Cmd+Shift+P, or Ctrl+Shift+P on Windows and Linux) with Aws CLI Credentials:Set Active Profile and Aws CLI Credentials:Set Login Command.

A login command is any command that renews the credentials of the profile, for example
```
saml2aws login --profile my-profile
```
Manual and automatic login wait for VS Code shell integration so startup commands in files like `.zshrc` can finish. If VS Code has not signaled readiness after 10 seconds, you can select **Run now** once you see the prompt in the **Aws Login** terminal. If shell integration is disabled, this step is required for each login.

The countdown and auto login need a `token_expiration` value in the profile, such as `token_expiration = 2026-01-31T09:05:07Z`. Not every login tool writes it: `saml2aws` uses the name `x_security_token_expires`, and `aws sso login` does not add an expiration to the profile. The login command still works for these with Run login.

### Copy to default profile
This replaces the credentials of the default profile with those of the active profile. Your credentials file is backed up once, before the first change, as `credentials.aws-access-backup` in the same folder.

### Export and import login commands
Use the links at the bottom of the profile list. The exported file is plain text, so do not share it if your commands contain passwords. Import only files you trust, since the commands run in your terminal.

## Commands
Search for Aws CLI Credentials in the Command Palette
- Open Profiles Webview
- Set Active Profile, List Profiles
- Set Login Command, Run Login Command, Pause/UnPause Auto Login
- Refresh Credentials, Test Aws Connectivity With Active User
- Show Active Credentials, Show Default Credentials
- Copy Credentials To Default Profile: turns the automatic copy on or off
- Open Credentials File, Open Config File


## Bug Report
To report your bugs or request new features, use link below\
https://github.com/necatiarslan/aws-access-vscode-extension/issues/new

## TODO:
- Support SSO expiration: profiles that use `aws sso login` have no `token_expiration`, so they get no countdown or auto login
    - Read the expiration (`expiresAt`) from the login token the AWS CLI caches in `~/.aws/sso/cache`
    - Some of these tokens can be renewed without a new login, so an expired one should not always run the login command
    - Needs testing with a real SSO profile

Thanks, \
Necati ARSLAN \
necatia@gmail.com