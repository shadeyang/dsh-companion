[Home](../../README.en.md) › [Install & build](install.md) · [User guide](usage.md) · **Architecture** · [简体中文](../zh-CN/architecture.md)

# How DSH Companion works

The pet handles interaction. DSH runs the model, tools and sessions. Companion launches a separate DSH process using the CLI in the official app bundle. This process can run when the desktop app has quit. When the desktop plugin is available, Companion delegates session operations to it.

## Components

```mermaid
flowchart TB
  UI["React · Live2D · Chat"] <-->|IPC| Main["Electron main process<br/>Menus, assets and approvals"]
  Main -->|Lifecycle| Bridge["DSH CLI · companion profile<br/>Local chat service"]
  UI <-->|WebSocket| Bridge
  Bridge <-->|Local workers| Media["Speech and speaker recognition"]
  Bridge -->|Desktop available| Desktop["DSH desktop plugin<br/>Fixed workspace"]
  Bridge -->|Desktop offline| Local["Standalone DSH agent"]
  Desktop --> Session["DSH sessions and model services"]
  Local --> Session
  Session --> Provider["Selected model provider"]
  Session --> Tools["DSH tools and Computer Use"]
  Tools -. Approval requests .-> Main
```

| Component | Responsibility and code |
| --- | --- |
| Desktop host | [Startup and resources](../../desktop/src/main/portable.ts), [menus](../../desktop/src/main/menu-manager.ts) and [approval UI](../../desktop/src/main/tool-approval.ts). The main process owns windows, OS permission requests and child processes. |
| Renderer | The [preload interface](../../desktop/src/preload/index.ts) exposes selected main process operations. The [event handler](../../desktop/src/renderer/src/services/websocket-handler.tsx) drives Live2D, captions and the audio queue. |
| Service | The [host](../../portable/host.mjs) prepares profiles. The [plugin entry point](../../plugin/index.mjs) starts the loopback service. Each [Peer](../../plugin/peer.mjs) manages a client connection, speaker, turns and interruptions. |
| DSH integration | The [desktop plugin](../../integration/desktop.mjs) attaches sessions to the workspace. The [router](../../plugin/agent.mjs) selects desktop or standalone execution. [Tool policy](../../plugin/system-tools.mjs) limits supported actions. |
| Local processing | The [speech worker](../../media/voice.mm) runs sherpa-onnx. [Semantic search](../../media/semantic.swift) uses macOS Natural Language. The [persona module](../../plugin/soul.mjs) retrieves relevant memories and preferences. |

## Startup and upgrades

1. Electron searches the system and user Applications folders for DSH and its CLI, checks the desktop profile, and prepares verified assets for the default character.
2. The [profile installer](../../portable/host.mjs) places plugin modules under `~/.dsh/profiles/desktop/dsh-companion/<content-id>/`. It backs up the profile before updating its marked BEGIN/END block in `cordis.patch.yml`. Incomplete markers stop the write.
3. The host starts `dsh --profile companion` with the fixed working directory `~/.dsh-companion/run/work`. The service has its own profile and uses the DSH credential and session stores. The official DSH app bundle remains intact. After a DSH upgrade, recheck the CLI path, plugin interfaces and session compatibility.
4. The renderer connects to the local service. Speech resources are prepared separately so text chat can start first. Quitting Companion and stopping its service shuts down the child process.

## One conversation turn

```mermaid
sequenceDiagram
  participant UI as Pet
  participant P as Local plugin
  participant D as DSH
  participant V as Speech worker
  UI->>P: Text or audio
  opt Validated text enters the queue
    P-->>UI: Acknowledge admission by submission ID before task completion
  end
  opt Voice input
    P->>V: Recognize speech and optional voiceprint
    V-->>P: Transcript and speaker result
    break Short or unclear speech
      P-->>UI: Bubble only, keep the current task and playback
    end
  end
  P-->>UI: Show received input
  P->>D: Session ID, model, character and request
  loop Generation and tool calls
    D-->>P: Visible text, tool progress or approval
    P-->>UI: Caption parts and status bubbles
    opt Speakable segment
      P->>V: Normalize and synthesize
      V-->>P: Audio
      P-->>UI: Audio and expression cues
      UI-->>P: Playback acknowledgement
    end
  end
  D-->>P: Turn complete
  P-->>UI: Finish after queued audio drains
```

- The [speech segment check](../../desktop/src/renderer/src/utils/speech-segment.ts) counts voiced audio without echo or silence padding. A candidate needs about 250 ms of speech and sufficient continuity and confidence. [Local input checks](../../plugin/speech-input.mjs) filter hiss, clipping, steady tones, unusable transcripts and ambiguous voice matches. Recognition and synthesis run in separate processes. Only accepted speech may start a turn and interrupt playback. Turning off the mic, changing sessions or submitting text cancels pending recognition.
- The [desktop client](../../plugin/desktop-client.mjs) validates the workspace and connection descriptor. It sends requests over a local Unix socket and receives text deltas and progress as newline-delimited JSON. A missing host or a refusal before connection allows standalone execution. An interrupted request that may already have been submitted is never automatically replayed, avoiding duplicate tool actions.
- [Turn handling](../../plugin/turn.mjs) sends visible text to the [speech stream](../../plugin/voice.mjs). Reasoning and internal events stay in DSH. [Playback tracking](../../desktop/src/renderer/src/utils/spoken-turn.ts) keys updates by stream and part. Captions can lead by up to three readable characters. The [audio manager](../../desktop/src/renderer/src/utils/audio-manager.ts) drives mouth movement from actual playback and stops previous audio on interruption.
- The [natural voice worker](../../plugin/natural.mjs) streams [offline MLX output](../../media/natural.py) over local pipes. A single device clock schedules consecutive buffers. Interruption stops all scheduled buffers. The player acknowledges each phrase once. The [installer](../../portable/natural.mjs) validates pinned downloads and runs a local probe before activation.
- The [timeout policy](../../plugin/turn-timeout.mjs) counts genuine progress. Model inactivity expires after three minutes, tool or approval inactivity after six. A turn has a 30-minute ceiling. Individual prompts can expire sooner. Status bubbles and connection keepalives do not extend the deadline.

## Desktop and standalone modes

| Behavior | DSH desktop connected | DSH desktop offline |
| --- | --- | --- |
| Model discovery | Reads providers and models via the desktop plugin | Loads available models from a standalone profile. The [adapter](../../portable/providers.mjs) accepts supported provider fields and excludes inline keys and custom headers. |
| Sessions | Attaches, creates or resumes sessions in the fixed workspace | Creates or resumes sessions in the shared DSH store and releases the handle after each turn |
| Tools | Depends on DSH tools and application grants | Depends on standalone capabilities. Desktop-dependent Computer Use operations may be unavailable. |

DSH owns the conversation context. `run/history/` provides a local view for the history drawer. Clearing the floating panel leaves saved history intact. Speaker changes can select a different session. Neither voice recognition nor typed speaker selection authenticates a system user.

When the desktop app exits, Companion still uses the installed DSH CLI. The standalone `attachment-local` plugin uses `~/.dsh` to resolve the same durable objects under `attachments/v1` and the associated image cache. The CLI retains its private `DSH_HOME` under `~/.dsh-companion/run/dsh`. Back up both `~/.dsh/sessions` and `~/.dsh/attachments` when migrating sessions with images or files. Restore missing objects or start a new session. Desktop-only tools and providers can still require the desktop app.

## Local conversation history

1. The [conversation plugin](../../plugin/peer.mjs) captures the resolved speaker at input time. The [local history record](../../plugin/agent.mjs) stores only the speaker role, identification method, name and form of address as speaker metadata. The browser does not need voice embeddings.
2. The [history reader](../../portable/conversations.mjs) selects active or archived records in `run/history/`. For older entries missing model information, it can recover times and model names from matching local events in the same DSH session. Unknown identities stay unknown. Unreadable files are skipped and counted.
3. The [history window](../../desktop/src/main/history.ts) uses a [main process handler](../../portable/history-panel.mjs) to index the selected archive scope in memory. A `history-saved` event reloads only the affected session. The [history page](../../portable/history.html) requests separate pages of summaries and turns through the [preload script](../../portable/history-preload.cjs), identifying each session by its full ID. Searches include records on other pages. The Companion browser profile stores the font preference. Searches make no model requests and leave the active DSH session and group memory unchanged.
4. Automatic greetings use push delivery. While the window is open, it watches `run/proactive-state.json` and merges confirmed deliveries from `recent` and `log` by exact timestamp in the unarchived view. For copy operations, the main process checks the session revision and writes the requested selection to the system clipboard.

## Conversation starters and growth

The [scheduler](../../plugin/schedule.mjs) calls the [topic selector](../../plugin/initiative.mjs) for an idle owner with an active client. It combines time, coarse activity, screened recent excerpts, earlier feelings, stable preferences and optional weather. Each evaluation allows two generations. Failures back off for 5, 15, 30, 60 and then 120 minutes across restarts. The client confirms playback completion for spoken greetings and actual display for text-only greetings. The scheduler increments the daily count at most once per turn. The last ten owner greetings stay local for deduplication. Optional public greetings for other speakers use a separate in-memory history. The same session can refer to the latest greeting for ten minutes. Input, speaker, model, memory revision and quiet hours are checked before delivery.

[Background completions](../../plugin/auxiliary.mjs) use the selected DSH model via the authenticated desktop connection or directly in standalone mode. They have no agent session or tools. Unavailable models skip the job. Weather requires an explicit city and uses a twenty-minute cache.

[Review](../../plugin/reflection.mjs) extracts evidence from screened owner events. Eligible answers from ordinary conversation and public knowledge lookups may become unverified notes. Raw tool output and approvals are excluded. An upgrade can rescan unarchived owner history in the designated workspace. A persona import marker prevents historical backfill. [Learning rules](../../plugin/learning.mjs) validate evidence and count distinct sessions for predefined habits. Up to three can apply at once. Hiding evidence changes the calculation. Automatic reviews wait at least two hours after success or thirty minutes after failure.

The [speech pipeline](../../plugin/voice.mjs) converts inline expressions into playback positions. Serena synthesizes related clauses together, ramps gain and buffers additional audio before playback when synthesis falls behind. The client follows audio progress, spacing changes within a turn by at least 1.8 seconds and keeping only the latest pending reaction.

The [tool policy](../../plugin/system-tools.mjs) prefers the live DSH session preset. Read Only declines actions requiring approval before asking, while preserving system overview and supported reads already permitted without confirmation. The approval bridge and pet UI check the preset as well. Other presets follow the rules below.

## Captions, storage and pronunciation

- **Single-line captions.** [Playback tracking](../../desktop/src/renderer/src/utils/spoken-turn.ts) maintains `captionAt` and the current sentence position. The [caption track](../../desktop/src/renderer/src/utils/caption-track.ts) maps audio-part offsets back to Markdown source offsets, and the [caption line](../../desktop/src/renderer/src/components/electron/caption-line.tsx) measures glyph widths so only an overflowing sentence scrolls with playback. Merged audio containing several sentences still advances sentence by sentence. Without audio progress, overflowing text scrolls automatically and keeps its position as more text arrives. Manual review pauses movement until the user returns to the end. The caption toggle and manual group visibility persist locally. The question and reply hide five minutes after the last question, caption update or scroll. The input, draft, microphone and history remain.
- **Storage management.** The [storage module](../../portable/storage.mjs) lists only re-downloadable public resources and verifies their file sets and sizes against the manifest. The main process rechecks resource state and in-use markers before opening the window, before review and before moving items to the macOS Trash; cleanup never deletes files directly. The path and a directory digest of every trashed item are recorded in `run/trash.json`, so the recycle bin at the bottom of the window can find it again in the system Trash. `voice/removed.json` records speech recognition and lightweight speech packages the user removed, so startup and routine updates keep them omitted until they are downloaded again from Storage. Private characters, conversations, persona, memories, speaker profiles, grants and rollback backups stay outside cleanup.
- **Pronunciation hints.** The [pronunciation module](../../plugin/pronunciation.mjs) builds local speech-only hints from context before synthesis. MeloTTS also uses word segmentation and an offline dictionary; Serena and Vivian receive targeted hints for a few unambiguous phrases. Streaming splits keep nearby context so a word is not divided across synthesis requests. Captions, history and model input keep the original text, and nothing is sent over the network.
- The [MeloTTS worker](../../media/voice.mm) applies [English readings](../../media/english.h) after speech segmentation. It checks technical terms, initialisms and the local vocabulary before splitting compounds or estimating sounds from spelling. An anonymous temporary file adds phoneme and stress mappings during model loading. It closes after initialization. If unavailable, the worker keeps the original dictionary. The downloaded files, captions, history and expression timing stay unchanged.

## Character management and restart behavior

### Preview and selection

The [character window](../../desktop/src/main/characters.ts) validates and serializes download, import, export, switch and removal requests. The list refreshes after completion or cancellation. The [preview entry](../../desktop/src/renderer/src/preview/index.ts) builds separately as `out/preview/preview.js`. It loads Cubism Core, reads models from the local asset server and fits the model to the canvas. Zoom, pan and reset affect the preview only. The preview opens no chat connection and leaves the saved selection intact.

| Event | Behavior |
| --- | --- |
| Switch in character management | The [main process](../../desktop/src/main/portable.ts) saves the name before notifying the renderer. |
| Switch from the context menu | The [session service](../../plugin/peer.mjs) checks the filename against installed characters and saves the selection when it switches. |
| Start or reconnect | The [renderer](../../desktop/src/renderer/src/services/websocket-service.tsx) requests `/client-ws?resume=1`. The [service](../../plugin/index.mjs) enables streaming and continues to support explicit `?pet=` requests from older clients. |
| Cannot restore | The service matches the full saved name against installed characters. For a missing or unreadable selection or an unavailable model, it uses `mianyin` if installed, then the first available model. |

The [selection helpers](../../plugin/expressions.mjs) update `run/active-pet.json` using unique temporary files and atomic renames. Names no longer pass through URL character restrictions. Stale browser data cannot override the saved name. See the [character window example](usage.md#character-management).

### Expressions and motion groups

The [character inventory](../../portable/characters.mjs) reads expressions and motion groups from `model3.json` and builds `model_dict.json`. Chat uses the model’s expression names and can use emotion aliases for placeholder names. Models with motion groups alone still receive motion tags. The [speech module](../../plugin/voice.mjs) generates `actions.motions` and timed `actions.motion_cues`. Captions, speech and group memory omit the tags. Idle animation prefers `Idle`, then an idle-related group name, then the first nonempty group.

### Package validation

The [package reader](../../portable/character-package.mjs) checks ZIP paths, file types, size limits, referenced files, texture dimensions and model parameters. It accepts Unicode names and a unique model definition whose filename differs from its directory. It can recover UTF-8 names misread as CP437, skips unrelated files and registers unlisted `.exp3.json` expressions. Import and export correct unsupported parameter values while preserving valid files. Imported models are registered in `assets/imported-models.json` and merged into `assets/model_dict.json`.

## Session permissions and group memory

The [menu bar](../../desktop/src/main/management.ts) polls the authenticated `/health` endpoint about every three seconds. The service prefers the desktop plugin and uses the standalone runtime when desktop is offline. The [access module](../../plugin/access.mjs) intersects `permissionPresets.names` from DSH with the three supported presets. Only a live agent matching the session and workspace supplies the current value. Without one, the UI distinguishes a previous verified value from the next default.

[Speaker mapping](../../plugin/speakers.mjs) resolves the owner, an enrolled member or a visitor. Before submitting a turn, the plugin checks the workspace, session and idle state, calls `set` if needed and verifies the result with `current`. An unavailable preset or a mismatch stops that turn. When both the saved role preset and the live session show Full Access, the plugin preserves the native tool decision without adding an approval. For Computer Use initiated by the pet, it also answers the DSH session prompts for app access and input. Explicit denials and OS permissions still apply.

[Session grants](../../desktop/src/main/tool-approval.ts) live in the Companion main process only. The DSH tool approval interface accepts a single-use grant. The [bridge](../../plugin/approval-bridge.mjs) matches the admitted pet turn, tool call and approval event. After a session choice, the corresponding `approval/decided` must report `allowed-once` before Companion remembers it. DSH still records each subsequent decision. The key includes the workspace, session, speaker, preset, requested permission level, tool and approval source. Requests that cannot be displayed safely stay with DSH. Native app access and system input prompts are handled separately.

[Group memory](../../plugin/group-memory.mjs) listens to [session events](../../plugin/soul.mjs). A turn must finish successfully with one plain-text user message and a visible answer. Tool calls, approvals, mixed input and sensitive content are excluded. On startup with sharing enabled, the desktop plugin [backfills](../../plugin/moments.mjs) unarchived Companion sessions in the fixed workspace. A marker records the counts after success. The old index remains available for rollback. Both new and historical turns can retain short user remarks and separately filtered replies of up to 150 characters each. Hidden persona records are matched by source message ID and excluded.

The local store keeps 240 records. Each turn uses the latest six plus up to five relevant older matches in chronological order. Group context includes speaker aliases and is retrieved separately from private persona memories. Filtering can miss sensitive information. [Regression tests](../../tests/group-access.test.mjs) cover role changes, menu refresh, deferred changes, group filtering and saved preferences.

[Speaker recognition](../../plugin/speakers.mjs) compares primary templates and margins between candidates. Short phrases, individual enrollment samples and optional conversational examples can corroborate a borderline match. Existing profiles continue to work. New enrollment encrypts three individual embeddings and their average locally. Normal conversations never update templates.

## Storage and trust boundaries

All relative paths below start at `~/.dsh-companion/`.

| Location | Purpose |
| --- | --- |
| `run/work/`, `run/history/` | Workspace and local history view |
| `run/dsh/profiles/companion/` | Standalone profile and link to the plugin in the app |
| `run/chat-model.json`, `run/tool-approval.json`, `run/computer-approval.json` | Model selection and two independent approval preferences |
| `run/access.json`, `run/speaker-sessions/` | Role defaults, group opt-in and session-to-member mappings |
| `run/group-memory-v2/`, `run/group-index.v2.json` | Shared remarks, replies, event types and historical scan counts. Excluded from persona exports. |
| `run/nuannuan/`, `speakers.json` | Optional persona, memories and speaker registry. Voiceprint templates are encrypted. |
| `assets/`, `voice/`, `downloads.json` | Character and speech files, removed-speech markers in `voice/removed.json`, mirror and release settings |
| `backups/`, `run/server.log` | Private profile and persona backups, diagnostic logs |

- **Connections and approvals.** The service binds to `127.0.0.1:12493` by default. The WebSocket handshake checks a local token. A separate [approval bridge](../../plugin/approval-bridge.mjs) uses its own socket and key to reach the main process. Ordinary tools and [Computer Use](../../plugin/computer-consent.mjs) have separate approval checks. The fixed working directory does not confine every path an approved command can access.
- **Memory and speech.** With a persona enabled, [local retrieval](../../plugin/semantic.mjs) uses Simplified Chinese word embeddings and, where available, sentence embeddings to help rank memories. Selected snippets, names, transcripts and tool results can reach the model. [Persona exports](../../portable/identity.mjs) use scrypt key derivation and AES-256-GCM. Export encryption does not cover all runtime data.
- **Assets and versions.** The [character manifest](../../portable/characters.json) pins an upstream commit, sizes and hashes. The [speech resource manager](../../portable/resources.mjs) verifies and tests models before replacement. Speaker model versions are pinned. The [app updater](../../portable/channel.mjs) separately checks stable GitHub releases.

## Verification after changes

Run `npm test` after building to exercise protocols, approvals, persona handling, speech, pronunciation hints, caption tracking and storage cleanup. `npm run test:app` checks the isolated service, assets and restart. `npm run test:desktop` also loads Mao, Haru, voice activity detection, single-line caption layout and storage review. A synthetic microphone cannot validate physical devices, provider login or OS grants. Follow the [user guide](usage.md) for a live conversation and speech check.
