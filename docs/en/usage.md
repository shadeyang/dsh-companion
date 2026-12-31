[Home](../../README.en.md) › [Install & build](install.md) · **User guide** · [Architecture](architecture.md) · [简体中文](../zh-CN/usage.md)

# Use the desktop companion

Right-click the pet to toggle the microphone, stop reading, interrupt a task, browse history, set chat visibility or hide the pet. To bring it back, click the cat in the menu bar and choose 显示桌宠.

<img src="../images/pet-menu-3.9.3.png" width="191" alt="The six actions in the pet’s context menu">

![Mao beside a Chinese demo conversation, with the Live2D pet and chat panel animated.](../images/mao-chat.gif)

*Animated capture recorded frame by frame from the real Live2D renderer in an isolated profile, with sample dialogue. Mao © Live2D Inc. See the [sample models](https://www.live2d.com/en/learn/sample/).*

## Quick chat and multiple displays

Double-click the pet to open chat and focus the input. Dragging or double-clicking a transparent area won’t open chat. Double-clicking a character preview still resets it. If the pet is hidden or click-through is on, use the quick chat shortcut once enabled. Click-through stays on.

### Record global shortcuts

Click the cat in the menu bar and choose **全局快捷键…**. All three shortcuts start disabled. Enable each one separately.

<img src="../images/shortcuts-3.9.3.png" width="520" alt="Three shortcut rows with individual switches, key combinations and reset buttons">

| Action | Default keys |
| --- | --- |
| Open chat and focus the input | ⌥⌘I |
| Show or hide the pet | ⌥⌘P |
| Stop reading this reply | ⌥⌘S |

Click a combination and press the new keys to save it. Press Esc to cancel. Hold at least one of ⌘, ⌥ or ⌃ and press a letter, digit, Space or F1 through F24. Shift is optional. If another action uses those keys, try a different combination. Editing or choosing 恢复默认 (restore default) preserves the switch setting. Changes persist across restarts.

If a shortcut is marked 被占用或不可用, choose another combination or free the keys and click 重试不可用的快捷键 to retry. Some conflicts go unreported. If an enabled shortcut does nothing, free the combination and choose 重新注册已启用的快捷键 to register the enabled shortcuts again.

### Show and hide chat with clicks

In pet mode, right-click the pet and choose **桌宠对话框**, or open **桌宠与窗口 → 桌宠对话框** in the menu bar. Choose 始终显示 (always show), 跟随焦点 (follow focus) or 隐藏 (hide). With follow focus, click the pet to show chat. Click inside to keep typing, or click outside or × to dismiss it. Moving the pointer or switching windows with the keyboard leaves chat as it is. Double-clicking the pet and using the quick chat shortcut still focus the input. Only while this dialog is open in follow mode does macOS monitor outside mouse presses. The app receives just a click notification.

### Screen edges and multiple displays

Choose a display under **桌宠与窗口 → 移到显示器**. Release the pet or chat box near a work area edge to snap it into place. You can leave the pet partly offscreen. It moves back automatically only when completely outside the visible area. Positions are saved separately for each display. Disconnecting the selected display moves both to the primary screen. Reconnecting it restores the preferred display. Use 恢复桌宠与对话框位置和大小 to reset the layout on the current display.

## Menu bar and conversation history

Click the cat in the menu bar. The first action toggles between 隐藏桌宠 (hide) and 显示桌宠 (show). Below it you can browse history, open the task panel or switch the chat model.

<img src="../images/menu-bar-3.9.3.png" width="311" alt="Menu bar with direct access to global shortcuts below pet and window settings">

- **桌宠与窗口** controls characters, window modes, chat visibility, displays, zoom and click-through. **全局快捷键…** opens the shortcut editor.
- **语音与朗读** groups voices, muting, microphone and speaker profiles. Use **主动问候** to enable greetings, check deliveries or set the weather city.
- **分身与记忆** manages private memories and group sharing. **DSH 权限** includes tool approvals.
- **资源与更新** manages downloads and storage. **管理对话服务** provides service controls and logs.

Choose **查询对话历史…** in the menu bar. Sessions appear in order of latest activity. Select one to read its turns in chronological order. Each new turn records the speaker’s role, name or preferred address and how the speaker was selected, such as a voice match, a manual selection or following the last voice. Older entries with no identity data show 身份未记录. Companion never infers past identities from current profiles.

Prompts and replies support Markdown headings, lists, quotes, code blocks and tables. Links appear as text and images as descriptions. The viewer loads no external content. Copy and export preserve the original Markdown.

Use ⌘F to search messages, names or aliases. Filter by local date, input method, role, provider and model, or archive status. The session list and conversation have separate page controls. Search covers every page in the selected archive scope. Use ↑ and ↓ to switch sessions and ‹ and › to jump between matching turns.

![The first and third turns contain 湖边. A blue line marks the selected third turn.](../images/history-search-3.9.3.png)

In this fictional example, **2 / 3** in the sidebar means two of the three turns contain 湖边 (lakeside). **2 / 2** above the conversation means you are on the second match, which is the third turn.

### Copy and export

| What to share | Which control to use |
| --- | --- |
| One message | Choose 复制输入 for the input or 复制回复 for a reply. |
| One exchange | Choose 复制本轮 for the input and its replies. |
| Matching turns in the selected session | 复制命中轮次 includes matches on every page. In the example, it copies only the first and third turns. |
| The full session | Choose 复制整段会话 or 导出整段 Markdown. **Check before sharing.** Both include turns outside the filter. |

### Find delivered greetings

Keep 未归档 selected and change 全部方式 to 主动问候. Recent greetings appear newest first. Filter by date or search the available text. Choose 复制问候 to copy one greeting. The toolbar lets you copy matching greetings, copy all greetings or export them as Markdown.

![Four delivered greetings appear. The newest three include text and the oldest shows only its delivery time.](../images/history-greetings-3.9.3.png)

**Why do some entries show only a time?** Companion keeps the last 10 personal greeting texts and the last 12 scheduling results on this device. History matches them by timestamp and shows only confirmed deliveries. In the example, the oldest entry still has a delivery record but no saved text. The list cannot tell you whether an older greeting was delivered once its record expires.

### Refresh and reading preferences

When a new turn is saved, the unarchived list updates automatically and keeps your filters, selected session and reading position. Choose 刷新 to reread the records in the selected archive scope.

Drag **字号** in the lower right to resize the list and conversation. Text defaults to **13px** and ranges from **10 to 20px** in 1px steps. Your choice persists locally across restarts. Choose 默认 to restore 13px. The toolbar’s 重置 button only resets the filters.

History is read-only. Input time is when the pet received the text or accepted a transcript. Reply time is when the answer was complete. For older entries, Companion checks matching local DSH events for timing and model information. Missing information appears as 未记录. Search stays on the device. Anyone using the same macOS account can view different speakers’ local conversations. Group sharing controls what the model may recall.

## Send your first message

1. Choose **桌宠对话框 → 始终显示** (always show chat) if the panel is hidden. Pick a model on the left of the toolbar. The menu's 对话模型 selector uses the same choice for your next message.
2. Choose 本人 (myself) as the speaker. Try “Plan a Saturday afternoon with a walk and some reading.” Press Enter to send or Shift + Enter for a newline. The panel shows the received message above the reply.
3. Choose **桌宠与窗口 → 窗口模式** (window mode) or open the matching session in the **DSH Companion** workspace in DSH. Ask “Can we swap reading for music?” in that session to check continuity.
4. Choose 桌宠模式 to return to the floating character. When the panel hides the current exchange, you can still find it in history.

Expressions can change several times within a reply as the tone changes, using the active character’s supported reactions. Tags stay out of speech and captions. Notifications appear above the character and below the chat panel.

Both text inputs clear the sent draft once the local service accepts it. Pressing Enter again while waiting won’t send duplicates. New edits stay in the input. If the message was rejected, fix the problem and retry. If the connection drops after sending or five seconds pass without confirmation, the task may already have started. Check the conversation before retrying. Companion never resends automatically.

### Controls during a reply

| Control | Action |
| --- | --- |
| Microphone | Allow microphone access when prompted by macOS. Start talking. Listening resumes after a reply. Click again to end voice mode. |
| Arrow or square | With no draft, the square stops a reply. With a draft, the arrow interrupts the reply and sends your new message. |
| Esc | With the input focused, interrupt the reply and keep your draft. This shortcut waits for any input method composition to finish. |
| Playback counter | Shows characters spoken / characters received so far. The total grows as more text arrives. Captions can lead the audio slightly. Silent captions do not advance the spoken count. |
| Drag and resize | Drag a blank part of the panel or drag the character. Enable 滚轮缩放开关 to zoom with the scroll wheel. The app remembers position and panel visibility. |

Right-click and choose 停止本轮朗读 to stop speech while text and tool tasks continue. Choose 中断任务 to request cancellation. Completed actions cannot be undone. Find text-only mode and temporary mute under 语音与朗读 in the menu bar.

In pet mode, click 查看任务 in the progress bubble to open the dialog. The top bar appears when the current turn uses a tool or requests approval. Click it to see recent tasks. Results stay visible until the reply times out or a new turn starts. Hiding captions manually leaves the task bar visible. In window mode, the task panel opens in the lower right. You can also choose 任务面板… from the menu bar in either mode.

The app keeps the last eight tasks in memory until you switch conversations or restart. It shows elapsed time, the categories of the last 12 tool calls and the error count. After 30 seconds without a progress update, it prompts you to check the conversation. 回复已完成 confirms only that a reply arrived. If the connection drops, the result is unknown or a tool reports an error, use 核对对话历史 and check what actually happened before repeating an action.

Mute for 30 minutes, one hour or until midnight. The mute survives restarts. When it expires or you end it early, the previous settings return. To adjust the volume, change the speed or preview a voice, open 语音与朗读 → 音色与播放 in the menu bar.

Under 语音与朗读 → 语音输入与声纹, turn **全双工语音打断** on to speak over a reply. If speaker audio triggers unwanted interruptions, use headphones or turn this off and use the stop button. **允许主动问候** enables optional greetings. Set the idle delay, daily greeting and quiet hours in window mode settings. You can also set the daily limit and minimum interval there.

### When speech is unclear

A brief bubble reports a short or noisy clip, an unusable transcript or an unconfirmed short voice match. Try a few more words at your normal speaking volume. Playback and ongoing tasks continue and the microphone stays on. The clip does not switch speakers, enter chat history or reach the model. Notices are at least three seconds apart. Detected playback echo alone is ignored silently.

In full duplex mode the previous reply may continue briefly while you speak. Interruption waits for the end of the phrase and local recognition. Use the stop button for an immediate interruption. Clear, sufficiently long speech from an unidentified visitor can still enter the conversation.

### Mandarin pronunciation

Companion checks ambiguous readings locally before synthesis. For example, 调 is read as tiáo in 重新调 (adjust again) and diào in 重新调用 (invoke again). MeloTTS uses word boundaries, an offline dictionary and context to handle common phrases such as 第一行代码 and 行走. Serena and Vivian rely on their own context with targeted hints for adjustment verbs.

Hints affect speech only. Captions, history and model input retain the original wording. No setting or network request is needed. Names, place names and ambiguous phrases can still be misread. When reporting a mistake, include the sentence, voice and intended pronunciation.

### English speech

Choose 语音与朗读 → 音色与播放 → 播报音色 → MeloTTS in the menu bar. Try “Open GitHub Desktop and check the workspace.” Mixed Mandarin and English also work. These readings apply when a natural voice falls back to MeloTTS. No new voice download is required.

| Example | Reading |
| --- | --- |
| Computer, Python | Existing local dictionary entry |
| GitHub, WebSocket, README, JSON | Added whole-word pronunciation |
| VoiceAssistant | Voice followed by Assistant |
| API, CPU, DSH | Letter by letter |

Unfamiliar words may get a pronunciation estimated from spelling. Brands, names and unusual abbreviations can still sound wrong. Serena and Vivian use their own English pronunciations. To report a mistake, include the original sentence, the voice and the intended reading.

## Ask about a screenshot

Choose 框选截图识字 beside the input and select a region. Allow screen capture when macOS prompts you. You can also paste or drop one static PNG or JPEG up to 16 MiB and 32 megapixels.

Vision extracts text on your Mac. Check the preview, remove sensitive details and enter your question. The question and edited text share a 4,096-character limit. The image stays on your Mac. If recognition fails, type the text or try another image. Choose 移除 to clear both the image and extracted text.

## Single-line captions

Click the captions icon next to Close to enable single-line captions. During playback, captions display one sentence at a time. Each sentence starts at the left edge and stays still if it fits. Only an overflowing sentence scrolls left as it plays. The position is estimated from playback progress. Turn captions off to see the full reply.

In text-only mode, while temporarily muted or after you stop reading aloud, long replies scroll left automatically. Short replies stay still. Place the pointer over the reply and use the mouse wheel or trackpad to scroll back and forth. Scrolling back pauses automatic movement. Return to the end to follow new text.

![A single caption scrolls left with playback; the eye icon hides and restores both rows.](../images/caption-3.7.5.gif)

*Real interaction capture from the isolated renderer with sample dialogue.*

Click the eye icon to hide or show the question and reply together. Reopening follows the current playback position. Both the caption setting and manual visibility persist across restarts.

Both rows hide five minutes after the question appears. Caption updates and scrolling, whether automatic or manual, reset the timer. Editing a draft and receiving queued text leave this timer unchanged. The input box, microphone, unsent draft and chat history remain available. Sending a new message or starting playback of a delayed reply brings the rows back. If you hid them manually, use the eye icon to show them again.

## Manage storage

Open 资源与更新 → 存储管理… in the menu bar. Select resources and click 检查选择 to review the list. 移入废纸篓 moves the selected items to the macOS Trash, and they can be restored from the recycle bin at the bottom of the window. Space becomes available after emptying the Trash. Check its other contents first.

![Storage management lists removable public resources, then reviews selected items before moving them to Trash.](../images/storage-3.7.5.gif)

*Storage interaction capture from an isolated window with sample resource data.*

| Resource | Effect and recovery |
| --- | --- |
| Serena and Vivian | Both voices use one package. Switch to MeloTTS before removing it. Select a natural voice to download again. |
| MeloTTS | Removable when an installed natural voice is active. A synthesis failure may leave only text. Download it again in Storage. |
| SenseVoice | Voice input pauses. Typing still works. Download it again in Storage. |
| Speaker model | Protected while enrolled profiles exist. Otherwise it can be removed and downloaded during enrollment. |
| Public characters and partial downloads | Inactive verified public characters are available again from 角色管理. Removing partial downloads discards their progress. |

Removed speech recognition and lightweight speech packages stay removed during startup and routine updates. Private characters, conversations, persona, memories, speaker profiles, permissions and rollback backups stay outside the cleanup list.

## Let the pet start a conversation

Enable 允许主动问候 under 主动问候 in the menu bar. 问候记录 shows daily model calls and deliveries, the reason for waiting, pause or retry times and the last six results. The menu omits conversation text.

- **Timing**. Window mode settings control the idle delay (at least 30 seconds), daily time, quiet hours, daily limit (1–8, default 3) and minimum interval (10–240 minutes, default 30). The daily window lasts one hour and ends at midnight at the latest. Unlocking at 09:20 can still qualify for a 09:00 greeting. Locking, typing, playback, quiet hours and 15 minutes away pause greetings. The pet waits 15 seconds after you return.
- **Conversation**. The selected model can use time, screened recent dialogue, style and earlier feelings. It may follow up on an afternoon plan in the evening without assuming it happened. It can also choose silence. Greetings pause after about 45 seconds of sustained activity or when a window covers a display. A borderless window may count as full screen. The local check uses idle time, lock state and window geometry. It reads no screen content or keystrokes.
- **Pauses and preferences**. The owner can say 我在忙 to pause for two hours, 今天不要打扰我 to pause until local midnight and 恢复问候 to resume early. 以后工作时少打扰 saves a preference to wait whenever there has been recent keyboard or mouse activity. 取消工作时少打扰 turns it off.
- **Pacing**. With no reply, idle greetings stop for the day. Daily greetings remain eligible. With adaptive pacing on, ten minutes without a reply temporarily slows greetings. Two consecutive missed replies or early playback stops shorten greetings for up to a day. Two timely replies restore normal pacing. A single stop has no lasting effect. You can turn off adaptation in window mode.
- **Usage**. The daily model call budget (1–24, default 6) resets at local midnight. Each evaluation makes up to two requests. Failed calls, retries and silent decisions consume the budget and may incur charges. Local checks cost no calls. Each greeting counts once after playback finishes or text appears in text-only mode. Either limit stops evaluations for the day. Failures increase the retry delay. A silent decision defers the next check by 45 minutes.
- **Speakers**. Greetings are owner-only by default. Enable 也向成员和访客问候（仅公共话题） for generic greetings without owner memory, persona, greeting history or weather. Everyone shares both daily limits.

设置天气城市… is empty by default. If you enter a city, [Open-Meteo geocoding](https://open-meteo.com/en/docs/geocoding-api) receives its name and the [weather service](https://open-meteo.com/en/docs) receives the city center coordinates. Only conditions and temperature enter the model request. Device location is unnecessary. Clear the field to disable weather.

## Reminders and follow-ups

### Get a macOS alert

As the owner, enter 明天下午三点提醒我取快递 to schedule a pickup reminder for 3 pm tomorrow. Check the time and text. For relative times such as 2 分钟后, the app rounds up to the next minute.

Choose 授权并检查列表 and allow Reminders access. Select a personal list. If it syncs, check that it is private. Click 确认写入一次. After the app confirms the entry, choose 打开提醒事项 to review, reschedule, cancel or complete it. If the result is uncertain, check the list before trying again.

macOS schedules the alert even if you quit the pet. Check **System Settings → Notifications → Reminders** and your macOS Focus settings if alerts do not appear.

### Resume a conversation from a bubble

As the owner, enter 明天下午三点再问我练琴怎么样 to arrange a follow-up about piano practice. Select a date in the chat calendar, enter the hour and minute, then confirm the question. The calendar works in follow-focus mode. Toggle 我的约定与专注 to manage your plans.

When the app is running and the pet is visible to the owner, the question appears in a bubble. Choose 回复 to see it above an empty input, then type and send your answer. Choose 改天 to reschedule, 结束 to delete the plan or 忽略 to dismiss the prompt. Deleting the original conversation cancels its follow-ups.

## Start a focus timer

As the owner, right-click the pet and choose 开始专注. Select 5, 15, 30 or 60 minutes, or choose 自定义时长… and enter a whole number from 1 to 180 in the separate dialog.

You can pause, resume or end the timer early. The break bubble lets you repeat the same duration or finish. Greetings pause while follow-ups, tasks and approval prompts remain available. Resume manually after sleep or screen lock. Quitting the app or switching speakers ends the timer.

## Character management

Changing appearance preserves the current conversation. During a task or playback, the last selection takes effect when the turn ends.

Open **桌宠与窗口 → 角色管理…** from the menu bar cat icon. Click an installed character’s name to preview it. To use it on the desktop, click **切换** (Switch) in its row and check that the 使用中 (In use) badge moves to it. In pet mode, you can also choose an installed character under 桌宠与窗口 → 切换角色 in the menu bar.

![Mao is in use while Haru previews the F02 expression and TapBody motion.](../images/character-manager-3.8.4.png)

*In this example Mao will return after a restart because Haru is only in the preview. Haru © Live2D Inc.*

### Idle motions and interaction

Switching appearances changes the visible model and its available motions. Personality, memory and voice settings stay shared. Idle motions, gaze and poses run locally without calling the chat model.

- When multiple idle motions are available, the pet avoids consecutive repeats. If there is no idle group, it uses another playable group. Models can also appear without motion files.
- The pet follows the pointer, then looks back to center when it leaves or stays still for about 1.6 seconds. Repeated approaches have a cooldown. After three minutes without interaction, the pet lowers its head to rest. Move the pointer over the pet or start typing to wake it. Rest leaves proactive greetings unchanged.
- Subtle head movements follow typing, listening, thinking, tool use and speech. The pet nods briefly on completion and settles after interruption. Explicit reply motions take priority. The effect depends on the model’s head and eye parameters.

### Which character returns after a restart?

The app restores the last character you switched to when the app or service restarts or the connection drops. Version 3.8.4 fixes resets for names containing Chinese characters, spaces or middle dots. **If an earlier version already reset your selection, switch once more after upgrading.** If the model is missing or the selection is unreadable, the app picks an available default. Reinstall a missing character before switching back to it.

### Preview expressions and motions

| Control | Result |
| --- | --- |
| Character name | Loads the local model without joining a chat or changing the DSH model. For a public character that is missing, choose 下载并安装 first. |
| 表情 (Expressions) or 动作 (Motions) | Plays the selected expression or motion group. Clicking the model can also trigger a motion. |
| Scroll and drag | Zoom around the pointer and pan. Use − or ＋ to zoom, then double-click the model or choose 复位 to fit it back into view. |

Chat can pair expressions with gestures at each phrase, with no per-reply limit. Spoken replies follow playback. Text-only replies play cues in order. Tags stay out of captions and speech. Placeholder names such as `exp_01` can use the character’s emotion aliases. Without an `Idle` group, the pet looks for idle, 待机, 待機 or 待命 in group names, then tries the first nonempty group.

### Customize click responses and chat gestures

Select an installed appearance in the character window. Enable 显示区域 to see where to click. Hover over a region to see its source, then click to try the response without switching pets. In both the preview and the desktop pet, temporary expressions fade out and the idle motion resumes as the gesture ends. The app estimates head and body regions when needed.

Open 区域与动作, select a body part, click 框选 and drag a rectangle. Choose a motion, try it with 试播 and click the region to check the result. Select a chat intent to assign a gesture to it. Click 保存 to apply. To reset, clear the marking, select 自动匹配 and save. Only regions and motion bindings belong to the appearance. Personality, memory and voice are shared.

- **If clicks seem to do nothing**, wait for listening, thinking or playback to finish. Click a visible part of the model and allow at least 0.8 seconds between clicks on the same region. Clicks stay local and never send a message or write to memory.
- **If a gesture clashes with an expression**, try another motion in the preview. Some motions include facial changes such as closing the eyes. Nods, head shakes, tilts and bows can use model parameters. Waves require a motion file.
- **After replacing a character pack**, check the regions and bindings again if the name, model path or model definition changed. Custom rectangles follow zoom and pan but do not bend with the joints.

### Import, export and restore

1. Choose 导入角色包… and select a ZIP. Review the details before confirming. Chinese folder and motion group names are supported. The model filename can differ from its directory name. A public name conflict creates a copy such as `Mao-2`.
2. Import checks the directory structure, model definition, texture dimensions and referenced files. It skips unrelated files and registers unlisted `.exp3.json` expressions. Import and export correct out-of-range expression weights, motion speeds and targets.
3. Search by name or sort by source, name, size or file count. Select multiple rows to export or remove them together. Check the model license before sharing a package.
4. Switch away from the active character before removing it. Private characters require an extra confirmation. Restore items from the recycle bin at the bottom of the window before emptying macOS Trash. An entry alone cannot recover a deleted file.

## Characters, language and speakers

- **Language.** In 桌宠与窗口 → 窗口模式, open 设置 → 常规 → 语言 (Settings → General → Language). Choose English or 中文. Some menus, voice prompts and pet controls remain in Chinese. The speech model is independent of the interface language.
- Open 语音与朗读 → 音色与播放 → 播报音色 in the menu bar to choose Serena, Vivian or lightweight MeloTTS. The choice persists across restarts. Natural voices require macOS 15 or newer. While downloading or if synthesis fails before playback, Companion uses MeloTTS. A partially played sentence keeps its captions without repeating audio.
- **Voice enrollment.** Open 语音与朗读 → 语音输入与声纹 → 声纹与称呼… → 登记本人, enter your preferred form of address and read the three prompts. Obtain consent before enrolling anyone else. Use 测试声纹 to test recognition. If short utterances are unreliable, choose 补录短句 to record three more examples. If normal speech is often marked as a visitor, choose 编辑 → 补录日常说话 and record three phrases at your usual microphone distance. Your original voice and short clips are preserved as encrypted templates. The test panel reports voiced duration and similarity. A similarity score is not a probability.
- Use 追加短句 for common short phrases and 追加日常说话 for typical speech. Each category keeps the last nine encrypted templates. Newly enrolled short clips also get a simulated-noise template. Existing profiles remain valid. Keychain waits time out after 30 seconds with a notice. A failed voice service never submits the turn as a guest.
- If macOS asks for access to `DSH Companion Safe Storage`, verify the app’s source first. This key protects voiceprints. Microphone access is a separate permission. [Locally signed builds](install.md#optional-local-self-signing) can reuse an encrypted cache across updates.
- **Typed speaker.** The default is 本人 (myself). Choose a specific person to use their form of address, or 自动 (automatic) to follow recent speaker recognition. Check the displayed name. An uncertain match can appear as 待识别 (pending) or 访客 (guest). Changing speakers can switch sessions. Voice recognition can be wrong and should never be used to authorize operations.

Serena keeps short clauses together even when the expression changes. Tags no longer change playback speed. When a busy Mac synthesizes more slowly than playback, buffering can add a few seconds before speech starts to reduce gaps within a sentence. Prosody still varies with the local model.

## Continue a group conversation

In the menu bar, enable 分身与记忆 → 群聊记忆 · 包括访客 (group memory including visitors). It is off by default and works without a persona. Ask participants first. Reopen DSH after enabling sharing to start the initial backfill. Upgrading from 3.6.1 or earlier with sharing enabled also triggers a fresh scan of unarchived Companion sessions. Everyone, including unidentified visitors, may hear other speakers’ remarks and names.

As the owner, say “Picnic tomorrow! I’ll bring cake.” Wait for the reply, switch to another enrolled speaker and say “Picnic drinks? I’ll bring juice.” A third speaker can now ask “What are we bringing?” Companion uses recent remarks and relevant older topics to keep track of who said what.

- Both live turns and historical backfill can retain short user messages. Visible assistant replies pass a separate check. Records distinguish questions, preferences, plans, reported events and casual chat. Plans may change and suggestions can be wrong. Brief acknowledgments and longer English sentences may be filtered out.
- Turns involving tools or approvals are excluded. Filters try to exclude credentials, finances, health issues and server operations. They can miss sensitive details. Shared context may reach the selected model. Turn sharing off and start a new session before discussing private matters.
- Turning this option off stops new collection and retrieval. Existing local entries and context already in DSH sessions remain. Persona exports omit group memory.
- The owner can open 分身与记忆 → 清理群聊记忆… and check the count and dates before clearing shared excerpts for everyone on this Mac. Clearing permanently stops historical backfill, even after enabling sharing again. It leaves personal memories, source conversations and the sharing switch intact. Turn sharing off separately to stop collecting new excerpts.

## Memory and migration

DSH sessions hold conversation context. An optional persona adds cross-session recall and preferences. A fresh installation can chat without a persona.

1. On the Mac with the existing persona, choose 分身与记忆 → 导出分身… (export). Set a password of at least eight characters. Store the `.dshsoul` file separately from the password. A lost password cannot be recovered.
2. On the destination Mac, install and sign in, finish any active task and choose 导入分身… (import). Check the decrypted preview and counts. Confirmation backs up and replaces the local persona while preserving current chats, model choices and approval settings.
3. Use 查看与编辑人格… to inspect the active persona text. Open 查看和管理记忆… to search, filter by type or status, and pause the persona. Stars help filter memories and travel with visible entries in exports. They do not affect recall priority.

Only the active owner session can manage the persona. Changing appearance preserves memories. Say or type “忘掉关于折纸的记忆” to search locally for 折纸. Review each match before confirming an action.

![Search the sample memories for 折纸, confirm hiding one event, then find its restore button under 已隐藏.](../images/memory-3.9.3.gif)

The demo hides only the event about folding a paper crane. Filter by 已隐藏 and choose 恢复 to restore it.

- The 仅限本机 filter shows topics incompatible with the current export format. To export other memories, hide those topics first and restore them afterward.
- Correcting a plain event clears its previous reflection. Existing shared excerpts keep their original wording.
- Hiding excludes an entry from recall and export until restored. Deletion permanently removes the local entry and retains its ID to prevent replay. Both actions hide linked shared excerpts.
- Source conversations and existing backups remain unchanged. Speaker recognition can make mistakes. People using the same macOS account can still access local files and the history window.

An export includes the persona, visible memories and preferences. Raw conversations, credentials, tool grants and voiceprints stay behind. Import trusted `.dshsoul` files only. Generic archives are unsupported. Recall depends on the current question and may omit past events.

### Inspect learned habits

Open 分身与记忆 → 查看和管理记忆… → 成长记录 to inspect established habits, tentative patterns, earlier moods and learning notes. Choose 立即回顾 for a manual review or 开启自动回顾 for automatic review, which starts off. The selected model receives screened excerpts from the owner and may charge for usage. Filters can miss sensitive details. Visible memories in exports may include short quotations.

Idle reviews take up to eight records at a time, usually after three accumulate or the oldest has waited six hours. A habit needs support in two separate sessions within 90 days. Explicit preferences take priority. Ask “我们最近学到了什么？” for recent learning notes. These come from eligible answers and need verification. Hide evidence to withdraw its influence or pause the persona.

## Choose DSH permissions by speaker

Open the menu bar icon → DSH 权限, choose a role, then pick an available DSH preset. The radio selection marks the saved default. Companion applies the speaker’s default at the start of each turn it submits.

| Role | Fresh installation | How it is selected |
| --- | --- | --- |
| 本人 (owner) | Workspace Write | Default for typed messages or an enrolled owner voice match |
| 已登记成员 (member) | Workspace Write | A different enrolled speaker, selected or recognized |
| 访客 (visitor) | Read Only | Unenrolled, unidentified or removed speaker |

**Read Only** suits lookups. **Workspace Write** supports changes in the workspace. **Full Access** can extend commands and file access to the limits of your OS account. DSH and macOS still control tool availability. A voice match can be wrong and anyone using the computer can select 本人. Take care with Full Access and automatic approvals on a shared Mac.

- 当前 (current) shows the live session value from DSH. 上次 (last) shows the most recent verified standalone value. 下轮 (next) indicates the default to try when no session value is available.
- For an idle connected desktop session, Companion applies and verifies a change to the active speaker immediately. Changes during a task apply on the next turn. Another role’s changes apply when that speaker next sends a message.
- Choose 刷新 DSH 权限 to refresh. If 等待 DSH persists or verification fails, check the connection and plugin version, then pick an available preset. A manual change in DSH may be replaced by the saved default on the next Companion turn.

## Tools and approvals

**Full Access automatically approves supported actions for any role.** Companion skips prompts for commands, file operations and Computer Use. Selecting Full Access for visitors lets unrecognized voices initiate these actions, including file changes or deletion. Upgrades preserve existing selections. Review all three roles. Explicit DSH denials, unavailable services and macOS permission requirements still apply.

**Read Only** keeps queries that require no approval, such as the system overview. Companion declines commands, file actions and Computer Use requiring approval and explains the restriction in chat. It skips approval cards and ignores earlier grants.

With **Workspace Write**, 工具授权 controls the owner's command, file and Computer Use approvals. Other speakers at this level use individual DSH approvals by default. Check any saved owner approval preferences when lowering access.

### Allow for this session

1. Check the speaker, access level, working directory and 请求说明 (request reason). The model’s description is only a summary. Select 查看授权详情 to inspect the full command, code, arguments and handling notes. Expanding or collapsing this section does not approve anything.
2. 仅允许这一次 approves one request. 当前会话允许 covers later uses of the same tool by this speaker in this session at the same permission level. **Approving shell commands for the session includes different commands.** Computer Use scripts, reads, writes and edits each have separate grants. The original DSH app and input permission prompts retain their session options.
3. Use DSH 权限 → 工具授权 → 撤销当前会话授权 in the menu bar to clear temporary Companion approvals. Switching conversations or speakers, changing approval preferences or quitting Companion also clears them. Revocation leaves running actions, Full Access, persistent automatic approvals, DSH grants and OS permissions unchanged.

**Why does the same prompt keep appearing?** One task can run many scripts. Approving each one only once prompts for the next. The 自动 option for typed messages follows the last voice match. An unidentified speaker uses visitor permissions. Select 本人 when typing as the owner. Each new unidentified voice turn starts a separate visitor session.

### Other permission checks

Try “Check current CPU, memory and disk usage.” The built-in status tool uses fixed local APIs without asking to run a shell command or read a file.

| Layer | What to expect |
| --- | --- |
| Companion 工具授权 | New profiles ask for each command or file operation. 仅允许这一次 grants one request. Denying, closing or ignoring this local prompt for 60 seconds prevents execution. Automatic approval can allow commands and file changes that cause data loss. |
| DSH | Supported decisions can be accepted or denied from the pet. If you see 留在 DSH 处理, open the session in DSH to review it. Unsupported tools can be denied without a prompt. |
| Computer Use and macOS | 电脑操作静默授权 separately controls application and keyboard/mouse requests initiated from the pet. DSH must support and permit the action. macOS may still require a decision from you. |

Approval preferences survive restarts. Your chosen provider may receive permitted file contents, window images, tool output, messages, transcripts and related memories. Review permissions before working with sensitive files or sharing your screen.

## Performance and diagnostics

The visible avatar runs at up to 60 fps during interaction, idle animations and rest. Unlocking the screen resumes drawing only if the avatar is visible. Drawing pauses while the window is hidden or minimized, the screen is locked or the Mac is asleep. Hiding the window pauses proactive greetings and lets current speech continue.

Opening a voice session preloads the local recognition model. It unloads after ten idle minutes once all voice sessions have ended and the recognition queue is empty. Temporarily pausing the microphone during a reply keeps the session open. Both speech synthesis engines release their models after ten idle minutes. The next spoken response may take a few extra seconds to start. Audio output pauses after one idle minute and resumes on demand.

The menu bar checks service health every three seconds, or every twelve seconds when the connection is stable and idle. Waking the Mac or requesting a manual check triggers an immediate check.

Open 管理对话服务 in the menu bar to check connectivity, speech synthesis and speech recognition.

- 最近语音生成 adds up synthesis time across the segments of a spoken response. 首句起播 measures the time from the service receiving a request until the player reports playback, including model response time and buffering. Text-only turns keep the previous speech measurements.
- Companion checks the connection when your Mac wakes. Select 立即自检并恢复连接 to check it manually. Companion keeps healthy connections and reconnects if needed without resubmitting the last message. Check task results before retrying.
- For speech problems, wait for the current task to finish, then select 重启语音合成 to restart synthesis or 重启语音识别 to reset recognition. The recognition model loads on next use.
- 导出脱敏诊断日志… saves a local JSON file with the app version and up to 60 recent state changes from this run. It includes relative times, service states, counts and timings. It excludes messages, media, credentials and local paths. Review the file before sharing.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Missing character or panel | Try 显示桌宠 (show pet), 桌宠对话框 → 始终显示 (always show chat) and 鼠标穿透开关 (mouse pass-through). |
| Missing image in an earlier conversation after DSH quits | Check that the attachment still exists in `~/.dsh/attachments`. When moving to another Mac, transfer DSH sessions and attachments together. Restore deleted files from backup or start a new session. |
| Fewer models when DSH quits | Standalone mode can load fewer providers. Reopen DSH, then select 刷新模型列表 (refresh) or pick another available model. |
| Conversation seems missing | Check the workspace, active speaker and session. After first installation, restart DSH and reopen the session from history. |
| Text without sound | Check 检查语音资源更新 (speech downloads), the audio output device and the progress indicator. Microphone access affects input only. |
| Microphone does nothing | Open 系统设置 · 麦克风… to review permission. Check the default input device and recognition model download. |
| Long task seems stuck | Look for progress bubbles and approval prompts. Check the same session in DSH for completed actions before retrying. |
| Service disconnected | Select 立即自检并恢复连接 under 管理对话服务. Once no tasks are running, select 重启服务 to restart. |

When reporting an issue, include the macOS, Companion and DSH versions, reproducible steps and a redacted error. Keep real chat history, recordings, raw configuration, private keys and full logs out of the report.
