# Aws CLI Credentials release

Follow these steps only when asked to prepare an **Aws CLI Credentials** release.
Keep development on `main`. Make all branding changes on the release branch and
keep them out of `main`. Use the existing build tools.

## 1. Branch from main

Check `git status` and preserve any local work. Read the version from the
committed `main` manifest and keep it unchanged throughout the release.

```sh
version=$(git show main:package.json | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).version')
git switch -c "release/aws-credentials-$version" main
```

If the branch exists, inspect it and resume the same release without resetting it.

## 2. Rebrand on the release branch

- In `package.json`, set `name` to `aws-credentials-vscode-extension`,
  `displayName` to `Aws CLI Credentials` and `icon` to
  `media/aws-credentials-logo.png`. Keep publisher `NecatiARSLAN`.
  Copy only the description from `git show aws-credentials:package.json`.
  Keep the repository and issue links pointing to the original repo.
- Update both root package names in `package-lock.json`. Keep dependencies,
  VS Code requirements and build scripts from `main`.
- Restore the original logo with
  `git restore --source=aws-credentials -- media/aws-credentials-logo.png`.
  Use `origin/aws-credentials` if the local branch is unavailable.
- Replace the command prefix `aws-access-vscode-extension.` with
  `aws-credentials-vscode-extension.` in the manifest and throughout `src/`,
  including internal status bar commands and the profiles webview.
- Update command titles, palette search, output channels, logs, webview ID and
  README branding. Use `Aws CLI Credentials` consistently in the UI. Review the
  changelog for this release. Preserve saved settings and credential backup paths.

## 3. Build and verify

```sh
npm test
mkdir -p vsix
vsce package --githubBranch main --out "vsix/aws-credentials-vscode-extension-$version.vsix"
```

Stop on failure. Inspect the VSIX manifest and packaged `extension/package.json`.
Verify the publisher, name, version, command prefixes, logo, bundled extension
and webview assets. Report the branch, test result and VSIX path.
Leave the package ready for manual publication. Do not publish, push or merge
unless explicitly requested.
