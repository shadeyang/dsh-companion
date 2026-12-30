[Home](../../README.en.md) › **Install & build** · [User guide](usage.md) · [Architecture](architecture.md) · [简体中文](../zh-CN/install.md)

# Install DSH Companion on a Mac

Start with step 1. If the [Releases](https://github.com/shadeyang/dsh-companion/releases) page has a stable version, install it online with [Homebrew](#homebrew) or [npm](#npm), or as described in [Download a release](#download-a-release); otherwise build from source. GitHub's automatically generated source archives do not contain an app.

## 1. Check DeepSeek Harness

- In About This Mac, confirm you have Apple silicon and macOS 13 or later. The build script targets `arm64` only.
- Download **DeepSeek Harness** for desktop from [DeepSeek](https://www.deepseek.com/en/download/). Keep the name `DeepSeek Harness.app` and put it in `/Applications` or `~/Applications`.
- Launch DSH, sign in or configure a provider and send a test message. The first launch creates the desktop profile needed by the plugin. Companion 3.8.4 was tested with DSH 0.4.0-rc.1.

## Install online

Both paths fetch the same application payload from the same GitHub Release, verify the published SHA-256 and place the app in `/Applications`, or in `~/Applications` when that directory is not writable. **DeepSeek Harness is not included** — complete step 1 first.

### Homebrew

```sh
brew tap shadeyang/homebrew-dsh-companion
brew trust shadeyang/dsh-companion
brew install --cask shadeyang/dsh-companion/dsh-companion
```

`brew trust` is what Homebrew 7 and newer require for a third-party tap. Earlier versions have no such step and install directly. Trusting covers this tap only and does not open up any other source.

The cask in the tap is generated from the published release assets by `scripts/homebrew-cask.mjs`, so its version and SHA-256 always match the Release. The tap syncs itself within half an hour of a new release.

Update and uninstall:

```sh
brew update && brew upgrade --cask dsh-companion
brew uninstall --cask dsh-companion          # keeps characters, memories and conversations
brew uninstall --cask --zap dsh-companion     # also removes the data in ~/.dsh-companion
```

### npm

```sh
npm install -g @shadeyang/dsh-companion
```

The installer carries no application payload. After the package installs, `postinstall` downloads the latest arm64 archive and installs it. If the network blocks that download, run it later:

```sh
dsh-companion install
dsh-companion install --release 3.8.4   # install a specific version
```

**The signing and notarization status matches a manual download.** Both paths deliver the same ad hoc signed build, without a Developer ID signature and without Apple notarization, so macOS may block the first launch. Confirm that the source is trustworthy and the checksum matches, then open System Settings → Privacy & Security and choose **Open Anyway**. Do not disable Gatekeeper or System Integrity Protection. Homebrew verifies the SHA-256 during installation, and the npm installer verifies the same published value.

## Download a release

The repository's [Releases](https://github.com/shadeyang/dsh-companion/releases) page publishes packages built automatically by GitHub Actions: a push to `main` whose version has no release yet builds and publishes it, and pushing a `v*` tag rebuilds it. Each stable release provides `DSH-Companion-<version>-arm64.zip` and a matching `.sha256` file. It requires an **Apple silicon (arm64)** Mac, macOS 13 or later and step 1 first. Do not download GitHub's automatically generated **Source code** archives: they contain source only, not the app.

**Signing and notarization.** Automated builds use an ad hoc signature. They are not signed with a Developer ID and not notarized by Apple. When you open a quarantined download for the first time, macOS blocks it and says it cannot verify the developer or check for malicious software. Confirm that the source is trustworthy and the checksum matches, then use one of these options:

1. Open System Settings → Privacy & Security, click **Open Anyway** for the blocked app and confirm. On older macOS versions you can also right-click `DSH Companion.app` in Finder and choose **Open**.
2. If you do not trust the build, do not run it, and do not disable Gatekeeper or System Integrity Protection to run it. Build from source in step 2 instead. Release notes record whether a version was signed with a Developer ID and notarized; only notarized builds open without these steps.

**Updates are not installed automatically.** 下载与更新设置… only checks the latest stable release and opens its page; replacing the app remains manual. The check only accepts published, non-prerelease releases whose tag uses `v<major>.<minor>.<patch>` and is newer than the current version.

**Download, verify and replace.**

1. Download both the ZIP and its `.sha256` file from the same release page. The release notes also contain the SHA-256 value.
2. In the directory containing the ZIP, run `shasum -a 256 -c DSH-Companion-<version>-arm64.zip.sha256` and look for `OK` before unzipping.
3. Quit any running DSH Companion (cat icon in the menu bar → quit), unzip in Finder, drag `DSH Companion.app` into Applications and confirm the replacement. Conversations, memories and settings live in `~/.dsh-companion` and stay intact when the app is replaced. Back up first as described in [Upgrade, roll back or uninstall](#upgrade-roll-back-or-uninstall).
4. Each automated build has a different ad hoc signature, so macOS may ask again for access to `DSH Companion Safe Storage` and may request microphone access again after an update. Allow it only after confirming this is the build you downloaded and verified. Keep the voiceprint encryption key.

**The first launch still needs network access.** A release contains the app only, not characters, backgrounds, speech models or DeepSeek Harness. See step 4 and [Updates, mirrors and offline files](#updates-mirrors-and-offline-files) for download sizes and offline options. Hosted models still require a connection to your provider.

## 2. Build from source

You need Git, Xcode Command Line Tools (Swift, Clang and the macOS SDK), [Node.js](https://nodejs.org/) 22.12 or newer, and npm. Check the tools in Terminal.

```sh
uname -m
xcode-select -p
xcrun swiftc --version
node --version
npm --version
```

If Apple's tools are missing, run `xcode-select --install` and finish the installer. If an Apple silicon Mac reports `x86_64`, reopen your terminal in native arm64 mode.

**Get Cubism Core.** Review the [Live2D SDK for Web terms](https://www.live2d.com/en/sdk/download/web/) and obtain **Cubism SDK for Web 5 R1**. Place the original `CubismSdkForWeb-5-r.1.zip` in `~/Downloads/`. Alternatively, set one of the following in the shell you use to build.

| Source | Setting |
| --- | --- |
| SDK archive elsewhere | `export CUBISM_SDK_ZIP="/path/to/CubismSdkForWeb-5-r.1.zip"` |
| Extracted Core folder | `export CUBISM_CORE_DIR="/path/to/Core"` containing `live2dcubismcore.js` and `live2dcubismcore.d.ts` |
| Official download after accepting the terms for this SDK version | `export CUBISM_SDK_ACCEPTED=1` |

```sh
git clone https://github.com/shadeyang/dsh-companion.git
cd dsh-companion
npm run setup
npm run typecheck
npm run build
npm test
```

Setup uses both npm lockfiles. The build verifies Core, prepares Electron, retrieves pinned native sherpa-onnx libraries from PyPI, compiles the voice and retrieval workers, packages the app and checks its signature. You need network access on the first build. No Python installation or existing VTuber checkout is required. Find the arm64 ZIP and its `.sha256` file in `release/`. Building leaves the installed app untouched.

### Optional local self-signing

A default build uses an ad hoc signature and leaves Keychain trust settings unchanged. For repeated builds on your own development Mac, review the [signing script](../../scripts/local-signing.mjs) and run these commands after installing dependencies.

```sh
npm run signing:setup
npm run build
codesign --verify --deep --strict "run/build.noindex/mac-arm64/DSH Companion.app"
codesign -d -r- "run/build.noindex/mac-arm64/DSH Companion.app"
```

- Setup creates a self-signed certificate named `DSH Companion Local Code Signing` valid for about ten years. It imports the private key as non-exportable into your login keychain, removes temporary files and requests code signing trust for the current user only. macOS may ask you to confirm trust or let the system signing tool use the key. Approve only when you initiated setup or a build. Trust applies to code signed with this certificate. Protect your development account.
- Subsequent builds check the login keychain against the public certificate at `~/Library/Application Support/DSH Companion/Signing/local-signing.cer`. The build signs native workers, frameworks, helpers and the app from the inside out. The last command should show the app identifier and a certificate requirement. An expired certificate, incomplete configuration or identity mismatch stops the build. If the trust request was interrupted, rerun setup to reuse the existing identity.
- A change of signing identity may trigger a prompt for `DSH Companion Safe Storage`. Choose Always Allow only for your own trusted build. macOS controls [Electron’s Keychain access](https://www.electronjs.org/docs/latest/api/safe-storage) and may prompt again on future builds. Keep the voiceprint encryption key intact.
- On builds with a pinned local signing identity, the first match reads the original voiceprints and may prompt for permission. A separate Keychain key (`DSH Companion Voice Cache`) protects the matching cache across reinstalls. Editing or deleting a profile clears the cache. Changes to the helper, signature or voiceprint registry may require authorization again. To clear the cache manually, quit the app and remove `~/.dsh-companion/speakers.cache`. Keep the original registry and Keychain keys.
- To revoke trust, locate this certificate in the login keychain in Keychain Access and set Code Signing under Trust to Use System Defaults. Keep the key and public certificate for reactivation. Generate a new identity on a new Mac. Keep certificates, keys, keychains and local configuration out of Git.
- [Self-signed certificates](https://support.apple.com/en-ie/guide/keychain-access/kyca8916/mac) are for local development. Public binary releases should use a Developer ID Application certificate and Apple notarization. Never ask users to trust your personal certificate or disable system protection.

## 3. Verify and install

Run this **in the directory containing the ZIP**. For builds supplied by others, verify the source of both the archive and its checksum.

```sh
shasum -a 256 -c DSH-Companion-3.8.4-arm64.zip.sha256
```

Look for `OK`. Unzip in Finder, drag `DSH Companion.app` into Applications or your personal Applications folder, then open it. Development builds use an ad hoc or local self-signed identity and have not been notarized by Apple. If macOS blocks a download, check its origin or build locally. Keep system protection enabled. For builds downloaded from Releases, see [Download a release](#download-a-release). The packaged app runs without a separate Node.js installation, compiler or SDK.

## 4. First run

| When | What the app fetches | Approximate download |
| --- | --- | --- |
| Initial startup | Mao and a background | 4.6 MB |
| In the background | Local speech synthesis and recognition | 330 MB |
| macOS 15 and newer, enabled by default | Qwen3-TTS and its self-contained runtime | 1.83 GB download, allow 3 GB free |
| First voice enrollment | Speaker recognition model | 28 MB |
| Switching to Haru | Additional character and motions | On demand |

Look for the cat in the menu bar. Pet mode keeps the Dock clear. Send a text message and look for the session under **DSH Companion** in DSH. If the workspace is missing, quit and reopen DSH to load the plugin. Try the microphone after speech assets finish downloading. Choose **检查语音资源更新** to retry a paused download.

Open DSH 权限 in the menu bar. Check 下轮 (next turn) before sending a message, then 当前 (current) or 上次 (last). If 等待 DSH persists, check the service under 管理对话服务, reopen DSH and select 刷新 DSH 权限. Group memory requires opt-in. See the [user guide](usage.md).

## Updates, mirrors and offline files

<img src="../images/downloads.png" width="458" alt="Download settings showing the GitHub release repository and the optional resource mirror">

Open **下载与更新设置…** (Download and update settings). The first field takes the GitHub repository `shadeyang/dsh-companion`. Leave it blank to use the build default. The update checker queries the latest public release and opens the release page for manual installation. Until a stable release is published, the check will report that it cannot check for updates. Chat and resource downloads operate independently.

The second field accepts a trusted HTTPS mirror root. Leave it empty for upstream downloads. Host the original files at `<root>/<upstream-host>/<upstream-path>`. Keep credentials and query parameters out of the address. Failed downloads fall back to the original source. Version queries still use the GitHub API.

- Run `npm run assets:offline` in an online source checkout and put the resulting `release/DSH-Assets` directory beside the app. An optional `DSH-Voice` directory should contain matching `tts/` and `asr/` files. This prepares local resources. Hosted models still need network access.
- At build time, `SHERPA_PYPI_MIRROR` sets the PyPI file mirror. The default release repository is resolved from `COMPANION_REPOSITORY`, `GITHUB_REPOSITORY`, then the GitHub `origin`. Keep access tokens out of these settings.

## Verify and troubleshoot

After building with DSH installed, run the checks from the repository root. The last two use a temporary home directory and a random loopback port to test the service, characters, rendering and a synthetic microphone. To use an existing offline bundle, point `COMPANION_TEST_ASSETS` at `DSH-Assets`.

```sh
npm run check:source
npm run test:app
npm run test:desktop
```

| Symptom | What to check |
| --- | --- |
| DSH or desktop profile missing | Verify the app name, location and first login. Installing only the CLI leaves the desktop profile missing. |
| Core checksum mismatch | Use the original **5 R1** files. Remove environment overrides for other SDK versions. Keep checksum verification enabled. |
| Missing assets | Check connectivity, free space and mirror settings. Retry from the corresponding menu in the [user guide](usage.md). |
| Service failed to start | Choose 管理对话服务 → 查看服务日志. Check whether another instance is using local port 12493. Keep raw logs private. |

## Automated builds and releases (maintainers)

- On pushes to `main` and pull requests, `.github/workflows/ci.yml` installs dependencies on an `ubuntu-latest` runner and runs `npm run check:source` and `npm test`.
- On a push to `main`, `.github/workflows/release.yml` checks the root and desktop versions and the changelog. The release builds automatically only when GitHub confirms the version is missing. An existing release is skipped and lookup errors stop the run. Pushing a matching `v*` tag rebuilds and replaces assets. Manual runs only save an artifact unless you select `publish`.
- Tests run on Ubuntu. Automatic packaging first cross-compiles on `macos-15-intel`, checks Electron, helpers and speech binaries for arm64, and verifies the app signature. **The app still requires Apple silicon**. A separate Ubuntu job verifies SHA-256 and publishes the package.
- If the build host times out in the queue, open the Release run in Actions and choose **Re-run failed jobs**. Automatic mode switches to native arm64 on `macos-26` for reruns. Manual runs can pin a host with `runner`. If only `publish` fails, rerun failed jobs while the artifact is available to reuse the package.
- Cubism Core is never committed. After accepting the [Live2D SDK terms](https://www.live2d.com/en/sdk/download/web/), create the repository variable `CUBISM_SDK_ACCEPTED` with the value `1` under Settings → Secrets and variables → Actions → Variables. The build downloads the official `CubismSdkForWeb-5-r.1.zip` from `cubism.live2d.com` and verifies the Core checksums; the workflow fails with a clear error when it is missing. Core is not kept in a GitHub secret: secrets are limited to 48 KB each and the compressed Core still exceeds that.
- Runners have no local signing identity, so `scripts/package-mac` produces an ad hoc signed, non-notarized build, as stated in the release notes and installation guide. To publish a Developer ID signed and notarized build, sign and notarize locally following Apple's process, then replace the Release assets manually and update the notes.
- To release, update the version in both `package.json` files and in `CHANGELOG.md`, commit and push to `main`, then wait for the Release workflow. Push a `v<version>` tag only to rebuild a version that was already released. `scripts/release-notes.mjs` builds the release body from the matching `CHANGELOG.md` entry and appends download caveats and the SHA-256.
- After the Release is published, the workflow also publishes the npm package `@shadeyang/dsh-companion` (source in the repository's `npm/` directory). It carries no application payload and downloads the release archive at install time. The npm scope is granted with the account, so **no separate organization is needed**.
- The npm publish uses **trusted publishing (OIDC)**: open the package settings on npmjs.com and find **Trusted Publisher**, choose GitHub Actions, and fill in Organization or user = `shadeyang`, Repository = `dsh-companion` and Workflow filename = `release.yml` (the filename only). Allow `npm publish` there; with staged publish only, every release needs a manual review. The CI then publishes with the GitHub OIDC identity and the repository keeps **no npm credential**. This registration has to happen in the browser: npm does not allow a token with *bypass 2FA* to change account or package settings. The workflow pins Node 24 and checks the npm version before publishing, because trusted publishing needs npm 11.5.1 or later. The publish uses `--provenance`, so npm shows the matching build record.
  - To tighten it further, set **Publishing access** to "Require two-factor authentication and disallow tokens" on the same settings page, which closes the token path completely.
  - The other route is **staged publishing**: the CI publishes a staged version and a maintainer approves each one with 2FA. It suits setups where a trusted publisher cannot be configured, but every release needs a manual click.
  - Note that npm has announced that direct publishing with bypass-2FA tokens ends on **2027-02-28**, and that it expires those tokens automatically. A token-only setup stops working on that date; trusted publishing has no such limit.
- The npm package carries no application payload, so it can be published **without a macOS build host**: run the Release workflow manually and tick `npm_only`. That mode reuses the existing release, skips the packaging and the release asset upload, and only publishes the npm package and triggers the tap sync. It fails outright when the release does not exist yet.
- The Homebrew cask lives in the separate repository `shadeyang/homebrew-dsh-companion`, and the only copy of the cask template is the application repository's `scripts/homebrew-cask.mjs`. After a release the main repository checks the tap out with an **SSH deploy key** (repository secret `TAP_DEPLOY_KEY`, write access to the tap repository and nothing else), regenerates the cask and commits it. The tap repository also carries a half-hourly schedule as a backstop, but GitHub can take hours to activate a cron on a new repository, so do not rely on the schedule alone. Without the deploy key the cask keeps pointing at the previous release until the next release or until the schedule finally fires.

## Upgrade, roll back or uninstall

1. Export any active persona in 分身与记忆. Choose 退出桌宠并停止服务 to quit Companion and stop its service, then quit DSH. Back up the old app, `~/.dsh-companion` and the DSH user profile privately. Include `~/.dsh/sessions` if you need chat history.
2. Replace the app in the same location and reopen it. To roll back, stop both apps first and restore the former app and matching data. Compare the DSH configuration with the backup to preserve unrelated changes.
3. To uninstall completely, quit both apps and move Companion out of Applications. In `~/.dsh/profiles/desktop/cordis.patch.yml` remove only the complete block from `# BEGIN local.dsh-companion managed workspace` through `# END local.dsh-companion managed workspace`. Move the adjacent `dsh-companion/` directory aside. If either marker is missing, compare with `~/.dsh-companion/backups/` first.
4. Reopen DSH and verify previous sessions. Decide whether to remove Companion's data only after verifying your backup. Preserve the rest of the DSH profile, credentials and sessions.

Continue with the [user guide](usage.md) or explore the [startup and session architecture](architecture.md).
