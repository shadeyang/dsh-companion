# Multi-platform porting plan (direction under consideration, not implemented)

> **Status: a direction under consideration. Not implemented.**
> This document records the feasibility analysis and porting plan drafted on 2026-12-25 for three targets: macOS arm64, macOS x64 and Windows x64.
> **The repository has not made any cross-platform change based on this document**: the build chain still produces only the macOS arm64 ZIP, and the native layer still depends on Objective-C++, Accelerate, NaturalLanguage and MLX.
> This is not a release commitment and not a roadmap commitment. Whether, when and in what form to implement is decided separately later.

The file and line references below reflect the code state on **2026-12-25**. Re-check them before implementing; do not treat the line numbers as current facts.

---

## 0. What this document is / is not

| Is | Is not |
| --- | --- |
| Feasibility conclusions and evidence for three target platforms | An approved implementation plan |
| A porting draft split into work items | A branch that is under way or code that has been merged |
| A reference for "how it would be done if we do it" | User-facing feature documentation (see `install.md`, `usage.md`, `architecture.md`) |

## 1. Summary of conclusions

| Target | Framework feasibility | Main cost | Real blocker |
| --- | --- | --- | --- |
| macOS arm64 | Supported today | — | — |
| macOS x64 (Intel) | Technically feasible | Small | Upstream DSH does not support Intel; the app installs but cannot reach DSH |
| Windows x64 | Partially feasible (a port, not just "another build target") | Large | The speech and semantic native code must be rewritten; the DSH Windows layout is unverified |

## 2. Hard-coded points in the current build chain

| Location | Today |
| --- | --- |
| `scripts/package-mac:26` | `electron-builder --mac --dir --arm64`, the artifact is always arm64 |
| `scripts/package-mac:49` | Runs `lipo -verify_arch arm64` on every binary and aborts on mismatch |
| `scripts/package-mac:57` | `codesign --verify --strict --deep` |
| `scripts/package-mac:65-66` | Artifact name `DSH-Companion-<version>-arm64.zip`, packed with `ditto` |
| `desktop/companion-builder.yml:21-29` | Only a `mac:` block (`target: dir`, `identity: null`, `notarize: false`, `LSUIElement`), no `win:` block |
| `scripts/electron-runtime:5` | Electron distribution fixed to `darwin-arm64` |
| `scripts/build-voice:8-12` | `clang++ -arch arm64 -framework Foundation -framework Accelerate`, `swiftc -target arm64-apple-macosx12.0` |
| `scripts/prepare-sdk:6-7`, `:21` | Fixed `sherpa_onnx-1.10.46-cp311-cp311-macosx_11_0_arm64.whl` plus its SHA-256, unpacks `*.dylib` |
| `scripts/icon:4-11` | `swift` + `sips` + `iconutil` produce the `.icns` |
| `scripts/payload:27`, `portable/natural.json:7` | Copies `media/natural.py`; the Python runtime is fixed to `aarch64-apple-darwin`, MLX / MLX-Metal to arm64 wheels |

Real platform dependencies of the three native pieces:

| File | Dependency | Portability |
| --- | --- | --- |
| `media/voice.mm:4`, `:194-195` | Foundation (`NSJSONSerialization` / `NSString` / `NSData`) | The Objective-C runtime exists only on macOS / iOS, so it must be rewritten in plain C++ |
| `media/denoise.h:2` | `#include <Accelerate/Accelerate.h>` (vDSP) | macOS only; Windows needs a portable FFT or the second denoise pass disabled |
| `media/english.h` | Plain C++17 | Directly reusable |
| `media/semantic.swift:3` | `import NaturalLanguage` | A macOS-only framework with no Windows equivalent |
| `media/natural.py` | `mlx.core` / `mlx_audio` | MLX runs on Apple Silicon only |

## 3. Target A: macOS x64 (Intel)

Technically feasible and cheap:

- Electron ships an official x64 build, so `electron-builder --x64` is enough.
- sherpa-onnx 1.10.46 has `cp311-cp311-macosx_11_0_x86_64.whl` (verified on PyPI), so the ASR / TTS native libraries have an x86_64 version.
- `media/voice.mm` only needs `-arch arm64` replaced by `-arch x86_64`; Foundation and Accelerate exist on Intel macOS as well, so `media/denoise.h` needs no change.
- `media/semantic.swift` only needs `-target x86_64-apple-macosx12.0`; the NaturalLanguage framework is available too.
- Natural voice was never available on Intel: the gate in `plugin/natural-settings.mjs:5-6` is `darwin && arch === 'arm64' && macOS >= 24`, so Intel falls back to MeloTTS — the fallback path already exists, so this is not extra work.

But the product premise does not hold:

- The official DSH download page states that Intel chips are not supported. On 2026-12-25 `dsh-latest-macos-x64.dmg` was indeed downloadable (289,480,824 bytes, 2026-10-17, older than the arm64 build of 2026-12-23), but the vendor does not claim support for it.
- The DSH CLI ships inside `DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh`. On an Intel Mac there is no official DSH to install, so Companion stays on "please install and open DeepSeek Harness".
- macOS 15 is the last system version for Intel, so CI needs an Intel runner that can run macOS 15.

Conclusion: unless DSH restores official Intel support, this is not worth pursuing — it would produce an empty shell with no usable product.

## 4. Target B: Windows x64

What can be reused as is (the majority):

- The Electron + React renderer and Live2D WebGL layer, cross-platform with no native dependency.
- All 35 Cordis plugins in `plugin/*.mjs`: plain Node ESM using only `node:fs` / `node:path`, with no POSIX assumptions (the single exception is `plugin/natural-settings.mjs:40`, which hard-codes `PATH: '/usr/bin:/bin'`).
- The local pages and downloader logic in `portable/*.mjs`.
- sherpa-onnx 1.10.46 has `cp311-cp311-win_amd64.whl` (21,960,150 bytes, verified on PyPI), so the ASR / TTS / speaker-embedding native libraries have a Windows version.
- DSH ships an official Windows x64 build: `dsh-latest-windows-x64.exe` (312,752,944 bytes, updated 2026-12-23), requiring Windows 10 or newer.

Native code that must be rewritten or replaced (the main workload):

1. `media/voice.mm` → drop Foundation: JSON parsing needs `nlohmann/json` or a minimal parser, the WAV envelope can stay; the vDSP calls in `media/denoise.h` need a portable FFT (or a downgrade on Windows).
2. `media/semantic.swift` → NaturalLanguage has no Windows equivalent. Semantic retrieval (history / memory recall) needs a new model and runtime (an ONNX sentence embedding model plus onnxruntime). This is the heaviest piece.
3. `media/natural.py` → MLX has no Windows build. On Windows natural voice can only use MeloTTS (the same fallback as on Intel Macs), or a different ONNX TTS (new assets plus a changed worker); the Python runtime moves from `aarch64-apple-darwin` to `x86_64-pc-windows-msvc`.

Platform adaptation points (each has a code location):

| Location | Problem |
| --- | --- |
| `portable/host.mjs:126` | `symlinkSync` creates the plugin link — on Windows creating a symbolic link needs administrator rights or developer mode, so it fails for ordinary users; copy the file or use a forwarding module instead |
| `integration/desktop.mjs:45`, `:491-492` | Unix domain socket `host-*.sock` plus `chmod 0600` — Node maps a path to a named pipe on Windows, where the permission model and `unlink` semantics do not hold; switch to a 127.0.0.1 TCP loopback with the existing token, and update `plugin/desktop-client.mjs:32`, `plugin/approval-bridge.mjs:16`, `plugin/speakers.mjs:483` and the stale-socket cleanup (`integration/desktop.mjs:69-74`) |
| `portable/host.mjs:166` | The child process environment hard-codes `PATH: '/usr/bin:/bin:...'` |
| `portable/host.mjs:144` | `p.kill('SIGTERM')` has different semantics on Windows; the whole child process tree must be confirmed to die |
| `portable/natural.mjs:27`, `:59`, `portable/characters.mjs:59`, `portable/resources.mjs:101`, `:146` | `/usr/bin/curl` plus `/usr/sbin/scutil --proxy` read the macOS system proxy — Windows needs `curl.exe` and a registry or environment-variable proxy; the sha256 verification and atomic rename invariants must stay |
| `desktop/src/main/portable.ts:32-35`, `:222-226` | The DSH path hard-codes `/Applications/DeepSeek Harness.app` and `Contents/Resources/runtime/cli/bin/dsh` — the Windows install location and CLI entry differ, and a `.cmd` cannot be spawned directly |
| `desktop/src/main/management.ts:32` | Same: the `harness` default is the macOS path |
| `desktop/src/main/management.ts:348` | Opens `/System/Applications/System Settings.app` — Windows needs `ms-settings:privacy-microphone` |
| `desktop/src/main/permissions.ts:5-13` | `systemPreferences.askForMediaAccess('microphone')` is a macOS-only flow; Windows needs a per-platform branch |
| `desktop/src/main/window-manager.ts:9`, `:302-344`, `desktop/src/renderer/src/components/electron/title-bar.tsx:11` | macOS traffic lights and window buttons; Windows needs self-drawn minimize / close |
| `desktop/src/main/menu-manager.ts:90-105` | Already has a `win32` branch that resizes the tray icon, so it can be reused |
| `desktop/src/main/index.ts:15-17`, `:171` | `app.dock` and `LSUIElement` are macOS-only; Windows uses the tray |
| `plugin/natural-settings.mjs:40` | The child `PATH` is hard-coded; the executable names spawned by `plugin/voice.mjs` and the Python entry in `plugin/natural.mjs:91-92` differ on Windows |
| `scripts/package-mac` | `lipo` / `codesign` / `ditto` / `plutil` are macOS tools; a new `scripts/package-win` is needed |
| `.github/workflows/release.yml` | The build job runs on a macOS runner; Windows needs `windows-latest` (native compilation needs MSVC or clang-cl plus the `win_amd64` wheel), and asset naming and publishing must extend to several platforms |

## 5. Platform matrix

| Dimension | macOS arm64 | macOS x64 | Windows x64 |
| --- | --- | --- | --- |
| DSH host | Officially supported | The official page states Intel is unsupported | Officially supported |
| Electron | Supported | Supported | Supported |
| sherpa-onnx native library | Supported | Supported `macosx_11_0_x86_64` | Supported `win_amd64` |
| ASR / TTS worker | Available | Needs a new compile target | Must be rewritten in plain C++ |
| Semantic retrieval | NaturalLanguage | Available | Needs a new implementation |
| Natural voice (MLX) | Available | Unavailable (no x86_64 wheel) | Unavailable (no Windows build) |
| Desktop pet plugin channel | Unix socket | Unix socket | Needs a new mechanism |
| Packaging signature | Local self-sign / not notarized | Same | Unsigned, triggers SmartScreen |

## 6. Proposed layering

If this is implemented, introduce a single new structure, and allow platform branches in only three places:

```
platform/                      platform adaptation layer (plain JS / TS, unit-testable)
  harness-paths.mjs            DSH install path and CLI entry discovery
  fetch-binary.mjs             curl path and system proxy
  child-env.mjs                child process PATH and termination semantics
  channel.mjs                  process channel (socket / TCP) selection and descriptor IO
media/                         native layer (platform-specific dependencies removed)
  voice.cpp                    migrated from voice.mm (plain C++17)
  denoise.h                    vDSP → portable FFT (Windows branch)
  semantic_worker.*            migrated from semantic.swift (design open)
scripts/                       build layer (per-platform branches)
```

Principle: the business logic in `plugin/` and `portable/` must not branch on `process.platform`. The two existing occurrences (`portable/natural.mjs:26`, `plugin/natural-settings.mjs:5`) are capability gates rather than platform branches and stay.

## 7. Work items

### Phase 0 — Prerequisites (spike, no product code)

| ID | Content | Acceptance |
| --- | --- | --- |
| W0.1 | Install DSH x64 on Windows and record the install path, the `dsh` CLI entry and how it is wrapped, whether `--profile companion` works, the `%USERPROFILE%/.dsh` layout, whether `cordis.patch.yml` has the same shape, and what the desktop plugin expects | `dsh --profile desktop` runs on Windows and `dsh plugin` recognizes it (requires Windows hardware) |
| W0.2 | Decide whether `plugin/*.mjs` (plain Node ESM) loads directly inside the DSH Windows process | Same as above |

Phase 0 is a gate: if the conclusion is "the Windows build of DSH does not support Cordis plugins or the CLI", the whole Windows route is dropped.

### Phase 1 — Make the native layer cross-platform (serves macOS x64 and Windows alike)

| ID | Location | Change |
| --- | --- | --- |
| W1.1 | `media/voice.mm:4`, `:194-195` | Port to `media/voice.cpp` (plain C++17): JSON parsing via a single-header `nlohmann/json` (MIT, so `licenses/` and `THIRD_PARTY.md` need updating); keep the WAV envelope; `access()` → `std::filesystem::exists`; the `/dev/fd/N` lexicon swap has no Windows equivalent, so write a temporary file and pass its path |
| W1.2 | `media/denoise.h:2` | Bring in pffft for the Windows branch; `vDSP_measqv` (RMS) can be hand-written; keep the vDSP path on macOS to avoid behavioural drift |
| W1.3 | `media/semantic.swift:3` | One of three: an ONNX Chinese sentence embedding model (recommended) / keyword fallback / disable the capability off Apple Silicon |
| W1.4 | `plugin/natural-settings.mjs:5-6` | If natural voice is not extended, no change: Intel and Windows fall back to MeloTTS |
| W1.5 | New `tests/voice-worker.test.mjs` | `media/voice.mm` has no protocol-level unit test today (`tests/english.test.mjs` only covers `english.h`); add request/response regression tests for the ASR, TTS and speaker operations |

Hard constraint for W1.1: the voice output on macOS arm64 must stay byte-identical (WAV header, base64, volumes array), otherwise published behaviour changes.

### Phase 2 — Platform adaptation layer

| ID | Location | Change |
| --- | --- | --- |
| W2.1 | `desktop/src/main/portable.ts:32-35`, `:222-226`; `desktop/src/main/management.ts:32` | Extract `platform/harness-paths.mjs`; the Windows CLI entry and launch method depend on the W0.1 result, and a `.cmd` cannot be spawned directly, so it needs `cmd.exe /c` or an `.exe` |
| W2.2 | `integration/desktop.mjs:45`, `:491-492` and others | Channel contract change: move to a 127.0.0.1 TCP loopback plus the existing 64-hex token; the descriptor field `socket` → `port`, with the reader falling back by priority so old versions still work |
| W2.3 | `portable/host.mjs:126` | Copy the file or write a forwarding module; the content comparison in `overlay()` has to change with it |
| W2.4 | `portable/natural.mjs:27`, `:59` and others | Extract `platform/fetch-binary.mjs`; read the proxy from environment variables or the Windows registry; keep the sha256 and atomic rename invariants |
| W2.5 | `portable/host.mjs:166`, `:144` | Build PATH per platform; re-check Windows termination semantics so no orphan DSH process survives |
| W2.6 | `desktop/src/main/permissions.ts:5-13`; `desktop/src/main/management.ts:348` | Branch the microphone permission flow per platform; open `ms-settings:privacy-microphone` for system settings |
| W2.7 | `desktop/src/main/window-manager.ts:9`, `:302-344` and others | macOS traffic lights → self-drawn buttons; `LSUIElement` → tray |
| W2.8 | `plugin/natural-settings.mjs:40`, `plugin/voice.mjs`, `plugin/natural.mjs:91-92` | Executable names and the Python entry per platform |

### Phase 3 — Build and packaging

| ID | Location | Change |
| --- | --- | --- |
| W3.1 | `scripts/prepare-sdk:6-7`, `:21` | Pick the wheel and its SHA-256 per platform and architecture; unpack `*.dylib` vs `*.dll` |
| W3.2 | `scripts/build-voice:8-12` | `clang++` / `swiftc` on macOS, clang-cl or MSVC on Windows; artifacts `voice` / `voice.exe` and `semantic` / `semantic.exe`; `codesign` → none |
| W3.3 | `scripts/electron-runtime:5` | Electron distribution name per platform: `darwin-arm64` / `darwin-x64` / `win32-x64` |
| W3.4 | `scripts/icon:4-11` | Add `.ico` (256×256) output; `design/menu-icon.swift` is macOS-specific drawing, so Windows needs another icon path |
| W3.5 | `desktop/companion-builder.yml:21-29` | Add a `win:` block (`target: nsis` or `portable`, `icon: resources/companion.ico`); the block in `scripts/package-mac:38-43` that re-copies `ws` / `pinyin-pro` because electron-builder filters node_modules becomes a platform-neutral function |
| W3.6 | New `scripts/package-win` | Produce `release/DSH-Companion-<version>-win-x64.zip` and the matching `.sha256`, keeping the zip shape so the npm installer can reuse one mechanism |
| W3.7 | `scripts/payload:27`, `portable/natural.json:7` | Split the payload and asset manifests per platform; if natural voice is not extended, Windows skips the `natural.json` block entirely |

### Phase 4 — Distribution and documentation

| ID | Scope | Points |
| --- | --- | --- |
| W4.1 | `.github/workflows/release.yml` | Matrix the build job; asset name `DSH-Companion-<version>-<platform>-<arch>.zip`; the Windows job needs MSVC or clang-cl and the `win_amd64` wheel |
| W4.2 | `npm/lib/install.mjs`, `scripts/homebrew-cask.mjs` | The npm installer picks the asset per platform; the Homebrew tap stays macOS-only |
| W4.3 | `docs/zh-CN/` and `docs/en/` install / usage / architecture, `README.md` / `README.en.md`, `CHANGELOG.md` | Platform matrix, requirements, notes on unequal capabilities; both languages must match |
| W4.4 | `tests/portable-clean.mjs` | The temporary HOME and random port logic is reusable, but shell and path assumptions need review |

## 8. Recommended key decisions

| Decision | Recommendation | Reason |
| --- | --- | --- |
| Process channel | Unix socket → 127.0.0.1 TCP + token | Consistent across platforms, no ACL semantics, reuses the existing token; the descriptor needs backward compatibility |
| Speech worker | Objective-C++ → plain C++17 + `nlohmann/json` | One rewrite unlocks both macOS x64 and Windows; `media/english.h` is already portable C++ and can serve as the style template |
| Denoise FFT | Keep vDSP on macOS, use pffft on Windows | Leaves the existing macOS numeric behaviour untouched |
| Natural voice (non Apple Silicon) | Keep the MeloTTS fallback, do not extend it | MLX has no build for those platforms; extending it means new model assets, a new inference backend and a roughly 1.8 GB resource chain — a separate project |
| Semantic retrieval (non Apple Silicon) | ONNX Chinese sentence embeddings | Keeps the "semantic retrieval happens locally" product constraint; a keyword fallback visibly weakens the feature |
| Distribution shape | Keep the zip (no NSIS installer) | The existing macOS artifact, the npm installer and the tap all reuse one zip mechanism, so this is the smallest change |

## 9. Milestones and gates

| Phase | Content | Gate (stop if not met) |
| --- | --- | --- |
| 0 | W0.1 / W0.2 spike | The Windows DSH plugin mechanism is the same shape |
| 1 | W1.1 – W1.5 native layer | Zero behaviour change on macOS arm64; the new voice protocol tests pass |
| 2 | W2.1 – W2.8 adaptation layer | `npm run test:app` still passes on macOS |
| 3 | W3.1 – W3.7 build | The macOS arm64 artifact keeps its signing flow; the Windows artifact starts and reaches the local service |
| 4 | W4.1 – W4.4 distribution | Assets and checksums exist for all platforms, documentation matches in both languages |

## 10. Acceptance criteria

| Work item | Verifiable locally | Needs target hardware |
| --- | --- | --- |
| W1.1 voice rewrite | `npm test` (including the new voice protocol tests), byte comparison of the macOS arm64 audio output | — |
| W1.2 denoise FFT | Numeric unit test on the Windows branch (steady noise input, compare energy suppression) | Listening test on Windows |
| W1.3 semantics | Offline recall-rate comparison script | Windows in the loop |
| W2.2 channel | Unit tests: descriptor read/write, fallback for the old format, port in use | Joint test with both ends |
| W2.3 symlink | Unit test: profile preparation flow | Windows in the loop (symbolic link permissions) |
| W3.6 packaging | — | Windows startup, tray, microphone |
| W4.1 release | Check the output of `node scripts/release-notes.mjs` | Download the real release asset and verify the checksum |

## 11. Risks

1. The DSH Windows plugin mechanism is not the same shape → the whole Windows route is dropped. Phase 0 verifies exactly this, before any code is written.
2. The channel contract change affects the DSH-side plugin version: `integration/desktop.mjs` runs inside the DSH process, and mismatched versions on different machines fail to connect, so the descriptor needs backward compatibility.
3. Semantic equivalence: after NaturalLanguage → ONNX, Chinese short-sentence recall quality and latency change, which can affect the "recall / memory" experience; quantify it with an offline set first.
4. Unsigned on Windows → SmartScreen blocks the app, the same nature as the current un-notarized macOS build, and the prompt is more visible.
5. The onnxruntime DLL dependency of the sherpa-onnx `win_amd64` wheel may need the VC++ runtime or static linking; it must be tested on a clean machine.
6. How Electron composites and scales a transparent frameless window on Windows; the Live2D pet is the visual core, so this needs a real machine.
7. Unequal capabilities off Apple Silicon (natural voice, semantics) are a long-term product difference, not a bug, and have to be stated in the documentation and the UI copy.
8. macOS regression risk: every cross-platform rewrite assumes unchanged arm64 behaviour; commit each Phase separately so a regression can be bisected.

## 12. Rollback

- One commit per Phase; Phase 1 can be rolled back on its own, keeping `media/voice.mm` until the new implementation passes the arm64 regression.
- The channel protocol change uses write-both, read-one: the descriptor carries both `socket` and `port`, and the reader falls back by priority.
- The BEGIN / END markers and the atomic write strategy in `~/.dsh/profiles/desktop/cordis.patch.yml` stay unchanged (`portable/host.mjs:41-95`).
- The existing data formats in `~/.dsh/sessions` and `~/.dsh/attachments` are not touched.

## 13. Open questions

| ID | Question | Impact |
| --- | --- | --- |
| Q1 | Is Windows worth the investment | Depends on the Phase 0 result; if not, only the low-value macOS x64 line remains |
| Q2 | What replaces semantic retrieval off Apple Silicon | Sets the size of Phase 1 and the language assets involved |
| Q3 | Is natural voice extended off Apple Silicon | Extending it is separate-project scale work |
| Q4 | Should macOS x64 be shipped | DSH does not support Intel, so the recommendation is not to, unless DSH restores support |
| Q5 | Windows distribution shape: zip / NSIS installer / both | Decides the implementation size of W3.6 and W4.2 |

## 14. Maintaining this document

- This document records direction and evidence only; it does not update itself with the code. Re-check the line numbers and external facts before implementing.
- If it is implemented later, this document should be rewritten as an implementation record (actual changes, verification results and deviations) and updated together with `CHANGELOG.md` and the user documentation.
- Until then, the repository's release artifacts remain macOS arm64 only; there is no Windows or macOS x64 installation path.
