<p align="center">
  <img src="desktop/resources/companion.png" width="86" alt="DSH Companion">
</p>
<h1 align="center">DSH Companion</h1>
<p align="center"><a href="README.md">简体中文</a> · <strong>English</strong></p>
<p align="center">Chat with a Live2D character on your Mac and pick up the same conversation in DeepSeek Harness.</p>
<p align="center"><a href="docs/en/install.md">Install &amp; build</a> · <a href="docs/en/usage.md">User guide</a> · <a href="docs/en/architecture.md">Architecture</a> · <a href="docs/en/porting.md">Porting plan</a> · <a href="CHANGELOG.md">Changelog</a></p>

![Haru beside a Chinese demo conversation, with the Live2D pet and chat panel animated.](docs/images/haru-chat.gif)

*Animated capture recorded frame by frame from the real Live2D renderer in an isolated profile, with a sample conversation. Haru © Live2D Inc. See the [sample models](https://www.live2d.com/en/learn/sample/).*

DSH Companion is an independent macOS client for [DeepSeek Harness](https://www.deepseek.com/harness/en/) (DSH). Type a message, interrupt a spoken answer, or follow a long task from the corner of your screen. DSH runs the model, sessions and tools. Companion handles speech, animation and desktop controls without modifying the DSH app bundle.

## Get started

**Requirements** are an Apple Silicon Mac running macOS 13 or later and a configured DSH desktop app. [GitHub Releases](https://github.com/shadeyang/dsh-companion/releases/latest) provides the arm64 app with an ad hoc signature and no Apple notarization. **Code → Download ZIP** contains only the source.

1. Install [DeepSeek Harness for desktop](https://www.deepseek.com/en/download/), sign in and try a model in DSH.
2. Choose one installation method. The following commands use Homebrew and npm respectively.

   ```sh
   brew tap shadeyang/homebrew-dsh-companion
   brew trust shadeyang/dsh-companion
   brew install --cask shadeyang/dsh-companion/dsh-companion
   ```

   ```sh
   npm install -g @shadeyang/dsh-companion
   ```

   Both installers verify the SHA-256 checksum. If the system Applications folder is read-only, npm uses `~/Applications`. You can also [download and verify the ZIP](docs/en/install.md#download-a-release) or [build from source](docs/en/install.md).
3. The first launch downloads Mao and a background. Look for the cat in the menu bar, then ask the character to introduce itself. Speech resources download in the background.
4. Open the **DSH Companion** workspace in DSH and look for that conversation. If DSH hasn't picked up the plugin yet, quit and reopen DSH.

On macOS 15 and newer, Qwen3-TTS downloads about 1.83 GB in the background. Choose Serena, Vivian or lightweight MeloTTS under 语音与朗读 → 音色与播放 → 播报音色. Speech synthesis runs locally.

**Optional local signing.** Builds use an ad hoc signature by default. For repeated builds on one Mac, follow the [installation guide](docs/en/install.md) and run `npm run signing:setup` once to reuse your own code signing certificate. Never import another contributor’s certificate. Development builds are not notarized by Apple.

## What you can do

| Goal | How to start |
| --- | --- |
| Open chat | Double-click to type. Right-click and choose 桌宠对话框 → 跟随焦点 to show chat on a pet click and dismiss it on an outside click. |
| Set shortcuts | Choose 全局快捷键… from the menu bar cat icon. Click a combination and press the new keys. |
| Position the pet | Leave part of the pet offscreen. It returns automatically when completely out of view. Choose a display or reset the layout under 桌宠与窗口. |
| Browse past conversations | Choose 查询对话历史… from the menu bar cat icon. History renders Markdown. Press ⌘F to search across pages, copy matching turns or export the original Markdown. Choose 主动问候 to see recent greetings. |
| Change models and follow a task | Select a model in the menu bar or chat panel for the next message. Click 查看任务 in the progress bubble and expand the top bar for the last eight tasks in this conversation. In window mode, use the bottom-right panel. |
| [Ask about a screenshot](docs/en/usage.md#ask-about-a-screenshot) | Select a screen region, paste an image or drop it into chat. Review the text extracted on your Mac. Only the edited text and your question are sent. |
| [Reminders and follow-ups](docs/en/usage.md#reminders-and-follow-ups) | Confirm a one-time alert in macOS Reminders or arrange to resume a conversation from a pet bubble. |
| [Start a focus timer](docs/en/usage.md#start-a-focus-timer) | Right-click the pet and pick a duration. Greetings pause until the timer ends. |
| Talk and interrupt | Click the microphone. Speech recognition and synthesis run locally. Captions lead slightly while mouth movement follows playback. |
| Follow captions | Toggle captions next to Close. Only the current sentence scrolls if it overflows. Hide both rows with the eye button or wait five minutes without a caption update. |
| Pronunciation | Mandarin readings follow context. MeloTTS reads terms such as GitHub and workspace as words and spells out API. See [English speech](docs/en/usage.md#english-speech). |
| Manage storage | Open 资源与更新 → 存储管理… in the menu bar to inspect resource sizes, review selections or restore voice input. |
| Switch characters | Download or import a character under 桌宠与窗口 → 角色管理…, then choose 切换. The pet remembers your selection across restarts. |
| Customize click responses | Select an installed appearance, enable 显示区域 and click the preview. Open [区域与动作](docs/en/usage.md#customize-click-responses-and-chat-gestures) to draw regions, try motions and save. |
| Manage private memories | As the owner, open 分身与记忆 → 查看和管理记忆… to filter, star, hide or restore memories and correct ordinary events. |
| Continue a group conversation | Enable 群聊记忆 · 包括访客 in the menu bar to share filtered messages, replies and events from current and older conversations with all speakers, including unidentified visitors. |
| Set DSH permissions | Open DSH 权限 in the menu bar to inspect the session and set separate defaults for the owner, enrolled members and visitors. |
| Identify speakers | Open 语音与朗读 → 语音输入与声纹 → 声纹与称呼… to enroll a speaker. For typed messages, choose yourself, a named speaker, or automatic selection based on speech. |
| Start a conversation | Enable greetings under 主动问候. Greetings pause during tasks and full-screen use. Say 今天不要打扰我 to pause until midnight or 恢复问候 to resume sooner. |
| Inspect learned habits | Open 分身与记忆 → 查看和管理记忆… to review habits, feelings and learning notes or schedule reviews. |
| Move a persona | Import your own encrypted backup under 分身与记忆. A fresh installation has no personal profile. |

## Record global shortcuts

![Record a quick chat shortcut, resolve a duplicate by pressing ⌃⇧J and enable it.](docs/images/shortcuts-3.9.3.gif)

All three shortcuts start disabled. In this example ⌥⌘P already toggles the pet, so pressing ⌃⇧J saves a different combination. Turn on 快速聊天 to use it. See [recording and conflict recovery](docs/en/usage.md#record-global-shortcuts).

## Preview and switch characters

![Mao is marked as active on the left while Haru performs the TapBody motion in the preview.](docs/images/character-manager-3.8.4.png)

The 使用中 badge identifies the active pet. Here, you can try Haru’s expressions and motions while Mao stays on the desktop. Click 切换 beside Haru to use her now and after a restart. See [character management and imports](docs/en/usage.md#character-management). Haru © Live2D Inc.

## Browse conversation history

![Search for 湖边, jump to the second match, copy both turns, then switch to greetings and watch a new delivery appear.](docs/images/history-search-3.9.3.gif)

*In this fictional example, searching for 湖边 (lakeside) and choosing 复制命中轮次 copies only the first and third turns of the selected session. Clear the search and select 未归档 → 主动问候 to see new greetings appear automatically. See the [conversation history guide](docs/en/usage.md#menu-bar-and-conversation-history).*

See the [iteration roadmap](docs/zh-CN/roadmap.md) (in Chinese) for upcoming work and acceptance criteria.

The [user guide](docs/en/usage.md) covers shortcuts, approvals, memory, troubleshooting and the other character animation. The [architecture guide](docs/en/architecture.md) traces a turn through DSH, explains local caption and pronunciation handling, and describes why the model list can change when DSH desktop quits.

## Data and permissions

Group memory and automatic reviews start off. Greetings and reviews use the selected model and may incur fees. Read Only explains permission limits in chat without opening a card. Workspace Write asks before commands or file access by default. Choose 当前会话允许 on the pet’s card to approve subsequent uses of the same tool at the same permission level for this speaker and session. Revoke it in the menu bar under 工具授权. The owner and enrolled members start with Workspace Write. Visitors start with Read Only. **Full Access automatically approves supported commands, file operations and Computer Use for any role, including visitors.** Voice matches can be wrong. Review saved presets before upgrading. The selected model may receive messages, transcripts, retrieved memories, tool output and authorized screen content. Keep private data directories, raw logs, persona exports, credentials and unredacted screenshots out of issues.

## Licensing

Original additions are licensed under [MIT](LICENSE). The desktop client incorporates [Open-LLM-VTuber](desktop/LICENSE) code with additional terms. The Live2D SDK, characters shown in screenshots, speech models and other dependencies retain their respective terms. See [third-party notices](THIRD_PARTY.md).
