<p align="center">
  <img src="desktop/resources/companion.png" width="86" alt="DSH Companion">
</p>
<h1 align="center">DSH Companion</h1>
<p align="center"><a href="README.md">简体中文</a> · <strong>English</strong></p>
<p align="center">Chat with a Live2D character on your Mac and pick up the same conversation in DeepSeek Harness.</p>
<p align="center"><a href="docs/en/install.md">Install &amp; build</a> · <a href="docs/en/usage.md">User guide</a> · <a href="docs/en/architecture.md">Architecture</a> · <a href="CHANGELOG.md">Changelog</a></p>

![Haru beside a Chinese demo conversation, with the Live2D pet and chat panel animated.](docs/images/haru-chat.gif)

*Animated capture recorded frame by frame from the real Live2D renderer in an isolated profile, with a sample conversation. Haru © Live2D Inc. See the [sample models](https://www.live2d.com/en/learn/sample/).*

DSH Companion is an independent macOS client for [DeepSeek Harness](https://www.deepseek.com/harness/en/) (DSH). Type a message, interrupt a spoken answer, or follow a long task from the corner of your screen. DSH runs the model, sessions and tools. Companion handles speech, animation and desktop controls without modifying the DSH app bundle.

## Get started

**Requirements** are an Apple Silicon Mac running macOS 13 or later and a configured DSH desktop app. Version 3.7.8 was tested with DSH 0.3.0-rc.4. The Releases page provides arm64 packages built and published automatically by GitHub Actions (ad hoc signed, not notarized by Apple); pushing a new version to `main` builds and releases it. **Code → Download ZIP** gives you source files only and is not runnable.

1. Install [DeepSeek Harness for desktop](https://www.deepseek.com/en/download/), sign in and try a model in DSH.
2. If a release is available, install it online or download it directly:

   ```sh
   brew tap shadeyang/homebrew-dsh-companion
   brew trust shadeyang/dsh-companion
   brew install --cask shadeyang/dsh-companion/dsh-companion
   ```

   ```sh
   npm install -g @shadeyang/dsh-companion
   ```

   Both paths verify the published SHA-256 before placing the app in `/Applications`. For a manual download, read [Download a release](docs/en/install.md#download-a-release) for its signing status, checksum verification and replacement steps; otherwise follow the [build guide](docs/en/install.md) to obtain Cubism SDK for Web 5 R1 and build the app.
3. The first launch downloads Mao and a background. Look for the cat in the menu bar, then ask the character to introduce itself. Speech resources download in the background.
4. Open the **DSH Companion** workspace in DSH and look for that conversation. If DSH hasn't picked up the plugin yet, quit and reopen DSH.

On macOS 15 and newer, Qwen3-TTS downloads about 1.83 GB in the background. Choose Serena, Vivian or lightweight MeloTTS in the 播报音色 menu. Speech synthesis runs locally.

**Optional local signing.** Builds use an ad hoc signature by default. For repeated builds on one Mac, follow the [installation guide](docs/en/install.md) and run `npm run signing:setup` once to reuse your own code signing certificate. Never import another contributor’s certificate. Development builds are not notarized by Apple.

## New in 3.7.9

Two online install paths are now available. Both fetch the same application payload from the same GitHub Release and verify the published SHA-256 first:

- **Homebrew:** run `brew tap shadeyang/homebrew-dsh-companion`, `brew trust shadeyang/dsh-companion` and then `brew install --cask shadeyang/dsh-companion/dsh-companion`. The cask is generated from the published assets by the repository's `scripts/homebrew-cask.mjs`, so its version and SHA-256 always match the Release, and the tap syncs itself every half hour.
- **npm:** `npm install -g @shadeyang/dsh-companion`. The installer carries no application payload and only downloads and verifies the archive at install time.

After the version is bumped and pushed to `main`, GitHub Actions publishes the npm package alongside the GitHub Release and notifies the tap. See [Install online](docs/en/install.md#install-online) and the [changelog](CHANGELOG.md).

## New in 3.7.8

Open **查询对话历史…** from the menu bar cat icon while the pet stays on your desktop. Each session appears once on the left. The right pane shows the entire exchange in chronological order. Press ⌘F to search, filter by speaker role, date, input method or model, and use ‹ or › to jump between matching turns without losing the surrounding conversation.

![The session browser shows a manual speaker selection, a voice match and a typed follow-up using the last voice.](docs/images/history-3.7.8.png)

*This preview uses sample dialogue. Drag the slider at the bottom right to change the font size from 10 to 20px. The default is 13px. See the [search example and speaker labels](docs/en/usage.md#menu-bar-and-conversation-history).*

This release also reorganizes the menu bar and places notifications between the pet and the chat panel. Expressions can change as a reply unfolds. When the DSH desktop app closes, standalone mode can still open earlier attachments that remain on disk. See the [changelog](CHANGELOG.md).

## What you can do

| Goal | How to start |
| --- | --- |
| Change models and follow a task | Select a model in the chat panel for the next message. Progress and approval prompts appear beside the character. |
| Talk and interrupt | Click the microphone. Speech recognition and synthesis run locally. Captions lead slightly while mouth movement follows playback. |
| Follow captions | Toggle captions next to Close. Only the current sentence scrolls if it overflows. Hide both rows with the eye button or wait five minutes without a caption update. |
| Pronunciation | Mandarin readings follow context. MeloTTS reads terms such as GitHub and workspace as words and spells out API. See [English speech](docs/en/usage.md#english-speech). |
| Manage storage | Open 资源与更新 → 存储管理… in the menu bar to inspect resource sizes, review selections or restore voice input. |
| Switch characters | Download Haru from 桌宠与窗口 → 角色资源. Drag and resize the character independently of the chat panel. |
| Continue a group conversation | Enable 群聊记忆 · 包括访客 in the menu bar to share filtered messages, replies and events from current and older conversations with all speakers, including unidentified visitors. |
| Set DSH permissions | Open DSH 权限 in the menu bar to inspect the session and set separate defaults for the owner, enrolled members and visitors. |
| Identify speakers | Enroll a speaker in 声纹与称呼. For typed messages, choose yourself, a named speaker, or automatic selection based on speech. |
| Start a conversation | Enable greetings under 语音与主动交流. The selected model can draw on recent conversation. Weather is optional and off by default. |
| Inspect learned habits | Open 分身与记忆 → 查看和管理记忆… to review habits, feelings and learning notes or schedule reviews. |
| Move a persona | Import your own encrypted backup under 分身与记忆. A fresh installation has no personal profile. |

The [user guide](docs/en/usage.md) covers shortcuts, approvals, memory, troubleshooting and the other character animation. The [architecture guide](docs/en/architecture.md) traces a turn through DSH, explains local caption and pronunciation handling, and describes why the model list can change when DSH desktop quits.

## Data and permissions

Group memory and automatic reviews start off. Greetings and reviews use the selected model and may incur fees. Read Only explains permission limits in chat without opening a card. Workspace Write asks before commands or file access by default. Choose 当前会话允许 on the pet’s card to approve subsequent uses of the same tool at the same permission level for this speaker and session. Revoke it in the menu bar under 工具授权. The owner and enrolled members start with Workspace Write. Visitors start with Read Only. **Full Access automatically approves supported commands, file operations and Computer Use for any role, including visitors.** Voice matches can be wrong. Review saved presets before upgrading. The selected model may receive messages, transcripts, retrieved memories, tool output and authorized screen content. Keep private data directories, raw logs, persona exports, credentials and unredacted screenshots out of issues.

## Licensing

Original additions are licensed under [MIT](LICENSE). The desktop client incorporates [Open-LLM-VTuber](desktop/LICENSE) code with additional terms. The Live2D SDK, characters shown in screenshots, speech models and other dependencies retain their respective terms. See [third-party notices](THIRD_PARTY.md).
