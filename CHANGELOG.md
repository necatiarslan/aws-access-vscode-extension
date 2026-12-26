# Unreleased
    - The login command waits until the shell has finished its startup files, such as .zshrc
# v1.4.1
    - The profile list can be resized by dragging its edge
# v1.4.0
    - New Profiles page: a list of your profiles with the time left, details, login command and auto login settings
    - Copy the active profile to the default profile from the Profiles page, once or automatically
    - Export and import the login commands of all profiles as a JSON file
    - Secrets are masked until you reveal them
    - The active profile is always shared with other extensions through AWS_PROFILE
    - Profiles can be selected without a default profile
    - Profile names can contain spaces
    - Auto login also runs if the token expired while the computer was asleep
    - Copy to default profile removes stale tokens and backs up the original credentials file once
    - Test connectivity shows success only if AWS accepts the credentials, and uses the region of the profile
    - Open config file respects AWS_CONFIG_FILE
    - The login command can be cleared, and is no longer written to the log
    - The login terminal closes in cmd and Git Bash too
    - Smaller package
# v1.3.3
    - Login terminal closes without an exit code warning
# v1.3.0
    - Select Profile Button
    - Auto Refresh issue fixed 
# v1.2.0
    - Copy new credentials to default profile
    - Do not renew the credentials if this vscode has not renewed them
# v1.0.7
    - New Logo
# v1.0.6
    - Test Aws Connectivity
# v1.0.5
    - Aws Login shell commands for different profiles
    - New Icon
# v1.0.4
    - Pause/UnPause Auto Login
    - Show Expire Time in the tooltip
# v0.0.1
    -initial release