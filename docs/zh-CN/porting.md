# 多平台移植方案（考虑方向，暂不实施）

> **状态：考虑方向，暂不实施。**
> 本文记录 2026-12-25 对「macOS arm64 / macOS x64 / Windows x64」三个目标的可行性分析与移植方案草案。
> **仓库当前没有按本文做任何跨平台改造**：构建链仍然只产出 macOS arm64 的 ZIP，原生层仍依赖 Objective-C++、Accelerate、NaturalLanguage 与 MLX。
> 本文不是发版承诺，也不是路线图承诺。是否实施、何时实施、以何种形态实施，由后续单独决定。

本文引用的文件与行号反映 **2026-12-25** 的代码状态；实施前需重新核对，不要把这里的行号当作当前事实。

---

## 0. 这份文档是什么 / 不是什么

| 是 | 不是 |
| --- | --- |
| 三个目标平台的可行性结论与依据 | 已批准的实施计划 |
| 一份按工作项拆开的移植草案 | 已开工的分支或已合并的代码 |
| 一份「如果要实施，该怎么做」的参考 | 用户可见的功能说明（用户文档见 `install.md` / `usage.md` / `architecture.md`） |

## 1. 结论速览

| 目标 | 框架可行性 | 主要代价 | 真实阻断 |
| --- | --- | --- | --- |
| macOS arm64 | 现状已支持 | — | — |
| macOS x64（Intel） | 技术可行 | 小 | 上游 DSH 官方不支持 Intel，装得上但连不上 DSH |
| Windows x64 | 部分可行（是一次移植，不是「加个构建目标」） | 大 | 语音与语义两层原生代码必须重写；DSH Windows 版布局未验证 |

## 2. 当前构建链路的硬编码点

| 位置 | 现状 |
| --- | --- |
| `scripts/package-mac:26` | `electron-builder --mac --dir --arm64`，产物固定为 arm64 |
| `scripts/package-mac:49` | 对每个二进制执行 `lipo -verify_arch arm64`，不符即中止 |
| `scripts/package-mac:57` | `codesign --verify --strict --deep` |
| `scripts/package-mac:65-66` | 产物名 `DSH-Companion-<版本>-arm64.zip`，用 `ditto` 打包 |
| `desktop/companion-builder.yml:21-29` | 只有 `mac:` 段（`target: dir`、`identity: null`、`notarize: false`、`LSUIElement`），无 `win:` 段 |
| `scripts/electron-runtime:5` | Electron 发行包固定 `darwin-arm64` |
| `scripts/build-voice:8-12` | `clang++ -arch arm64 -framework Foundation -framework Accelerate`、`swiftc -target arm64-apple-macosx12.0` |
| `scripts/prepare-sdk:6-7`、`:21` | 固定 `sherpa_onnx-1.10.46-cp311-cp311-macosx_11_0_arm64.whl` 与其 SHA-256，解包 `*.dylib` |
| `scripts/icon:4-11` | `swift` + `sips` + `iconutil` 产出 `.icns` |
| `scripts/payload:27`、`portable/natural.json:7` | 复制 `media/natural.py`；Python 运行时固定 `aarch64-apple-darwin`，MLX / MLX-Metal 固定 arm64 wheel |

原生层三件套的真实平台依赖：

| 文件 | 依赖 | 跨平台性 |
| --- | --- | --- |
| `media/voice.mm:4`、`:194-195` | Foundation（`NSJSONSerialization` / `NSString` / `NSData`） | Objective-C runtime 仅 macOS / iOS，需重写为纯 C++ |
| `media/denoise.h:2` | `#include <Accelerate/Accelerate.h>`（vDSP） | macOS 专有，Windows 需 portable FFT 或关掉二次降噪 |
| `media/english.h` | 纯 C++17 | 可直接复用 |
| `media/semantic.swift:3` | `import NaturalLanguage` | macOS 专有框架，Windows 无等价物 |
| `media/natural.py` | `mlx.core` / `mlx_audio` | MLX 仅 Apple Silicon |

## 3. 目标 A：macOS x64（Intel）

技术可行且成本低：

- Electron 有官方 x64 版，`electron-builder --x64` 即可。
- sherpa-onnx 1.10.46 有 `cp311-cp311-macosx_11_0_x86_64.whl`（PyPI 实测存在），ASR / TTS 原生库有 x86_64 版本。
- `media/voice.mm` 只需把 `-arch arm64` 换成 `-arch x86_64`；Foundation 与 Accelerate 在 Intel macOS 同样存在，`media/denoise.h` 无需改动。
- `media/semantic.swift` 换成 `-target x86_64-apple-macosx12.0` 即可，NaturalLanguage 框架同样可用。
- 自然语音在 Intel 上本来就不可用：`plugin/natural-settings.mjs:5-6` 的可用性门是 `darwin && arch === 'arm64' && macOS >= 24`，Intel 上自动回落 MeloTTS —— 降级路径已存在，不是新增工作量。

但产品前提不成立：

- DSH 官方下载页明示「Intel 芯片暂不支持」。2026-12-25 实测 `dsh-latest-macos-x64.dmg` 确实可下载（289,480,824 字节，2026-10-17，早于 arm64 版的 2026-12-23），但官方未声明支持。
- DSH CLI 打包在 `DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh` 内，Intel Mac 上装不到官方 DSH，Companion 会一直停在「请先安装并打开 DeepSeek Harness」。
- macOS 15 是 Intel 的最后一版系统，CI 需要能跑 macOS 15 的 Intel runner。

结论：除非 DSH 恢复 Intel 官方支持，否则不建议投入 —— 能做出空壳，但没有可用产品。

## 4. 目标 B：Windows x64

可直接复用的部分（占多数）：

- Electron + React 渲染层 + Live2D WebGL，跨平台且无原生依赖。
- `plugin/*.mjs` 全部 35 个 Cordis 插件：纯 Node ESM，只用 `node:fs` / `node:path`，无 POSIX 假设（唯一例外是 `plugin/natural-settings.mjs:40` 写死 `PATH: '/usr/bin:/bin'`）。
- `portable/*.mjs` 本机页面与下载器逻辑。
- sherpa-onnx 1.10.46 有 `cp311-cp311-win_amd64.whl`（21,960,150 字节，PyPI 实测），ASR / TTS / 说话人 embedding 的原生库有 Windows 版。
- DSH 官方有 Windows x64 版：`dsh-latest-windows-x64.exe`（312,752,944 字节，2026-12-23 更新），要求 Windows 10 或更高版本。

必须重写或替换的原生层（主要工作量）：

1. `media/voice.mm` → 去掉 Foundation：JSON 解析需换 `nlohmann/json` 或最小解析器，WAV 封装可保留；`media/denoise.h` 的 vDSP 要换 portable FFT（或 Windows 侧降级）。
2. `media/semantic.swift` → NaturalLanguage 无 Windows 等价物。语义检索（历史 / 记忆召回）需要新模型与新运行时（ONNX 句向量 + onnxruntime），这是最重的一块。
3. `media/natural.py` → MLX 无 Windows 版。Windows 上自然语音只能走 MeloTTS（同 Intel Mac 的既有降级），或另换 ONNX TTS（新增资产 + 改 worker）；Python 运行时要从 `aarch64-apple-darwin` 换成 `x86_64-pc-windows-msvc`。

平台适配点（逐条都有代码位置）：

| 位置 | 问题 |
| --- | --- |
| `portable/host.mjs:126` | `symlinkSync` 建插件链接 —— Windows 创建符号链接需管理员或开发者模式，普通用户失败，需改复制文件或转发模块 |
| `integration/desktop.mjs:45`、`:491-492` | Unix domain socket `host-*.sock` + `chmod 0600` —— Node 在 Windows 上把路径映射为命名管道，权限模型与 `unlink` 语义都不成立；建议改 127.0.0.1 TCP 回环 + 现有 token 鉴权，并同步改 `plugin/desktop-client.mjs:32`、`plugin/approval-bridge.mjs:16`、`plugin/speakers.mjs:483` 与旧 socket 清理逻辑（`integration/desktop.mjs:69-74`） |
| `portable/host.mjs:166` | 子进程 env 写死 `PATH: '/usr/bin:/bin:...'` |
| `portable/host.mjs:144` | `p.kill('SIGTERM')` 在 Windows 上语义不同，需确认子进程树一并终止 |
| `portable/natural.mjs:27`、`:59`、`portable/characters.mjs:59`、`portable/resources.mjs:101`、`:146` | `/usr/bin/curl` + `/usr/sbin/scutil --proxy` 读 macOS 系统代理 —— Windows 需 `curl.exe` 与注册表 / 环境变量代理；sha256 校验 + 原子 rename 的不变式必须保留 |
| `desktop/src/main/portable.ts:32-35`、`:222-226` | DSH 路径硬编码 `/Applications/DeepSeek Harness.app` 与 `Contents/Resources/runtime/cli/bin/dsh` —— Windows 安装目录与 CLI 入口都不同，且 `.cmd` 不能直接 spawn |
| `desktop/src/main/management.ts:32` | 同上，`harness` 初值写死 macOS 路径 |
| `desktop/src/main/management.ts:348` | 跳转 `/System/Applications/System Settings.app` —— Windows 需换 `ms-settings:privacy-microphone` |
| `desktop/src/main/permissions.ts:5-13` | `systemPreferences.askForMediaAccess('microphone')` 是 macOS 专有流程，Windows 需按平台分支处理 |
| `desktop/src/main/window-manager.ts:9`、`:302-344`、`desktop/src/renderer/src/components/electron/title-bar.tsx:11` | macOS 红绿灯与窗口按钮，Windows 需自绘最小化 / 关闭 |
| `desktop/src/main/menu-manager.ts:90-105` | 已有 `win32` 分支做托盘图标缩放，可复用 |
| `desktop/src/main/index.ts:15-17`、`:171` | `app.dock` 与 `LSUIElement` 为 macOS 专有，Windows 走托盘 |
| `plugin/natural-settings.mjs:40` | 子进程 `PATH` 写死；`plugin/voice.mjs` 拉起的可执行名、`plugin/natural.mjs:91-92` 的 Python 入口在 Windows 形态不同 |
| `scripts/package-mac` | `lipo` / `codesign` / `ditto` / `plutil` 全是 macOS 工具，需要新的 `scripts/package-win` |
| `.github/workflows/release.yml` | build job 是 macOS runner，Windows 需 `windows-latest`（原生编译需 MSVC 或 clang-cl + `win_amd64` wheel），资产命名与发布步骤要扩成多平台 |

## 5. 平台矩阵

| 维度 | macOS arm64 | macOS x64 | Windows x64 |
| --- | --- | --- | --- |
| DSH 宿主 | 官方支持 | 官方页面明示不支持 Intel | 官方支持 |
| Electron | 支持 | 支持 | 支持 |
| sherpa-onnx 原生库 | 支持 | 支持 `macosx_11_0_x86_64` | 支持 `win_amd64` |
| ASR / TTS worker | 可用 | 需换编译目标 | 需重写为纯 C++ |
| 语义检索 | NaturalLanguage | 可用 | 需换实现 |
| 自然语音（MLX） | 可用 | 不可用（无 x86_64 wheel） | 不可用（无 Windows 版） |
| 桌宠插件通道 | Unix socket | Unix socket | 需换机制 |
| 打包签名 | 本机自签 / 未公证 | 同 | 未签名，触发 SmartScreen |

## 6. 分层架构设想

如果实施，建议只引入一个新结构，平台分支只允许出现在三处：

```
platform/                      平台适配层（纯 JS / TS，可单测）
  harness-paths.mjs            DSH 安装路径与 CLI 入口发现
  fetch-binary.mjs             curl 路径 + 系统代理
  child-env.mjs                子进程 PATH 与终止语义
  channel.mjs                  进程通道（socket / TCP）选择与描述符读写
media/                         原生层（去掉平台专有依赖）
  voice.cpp                    由 voice.mm 迁移（纯 C++17）
  denoise.h                    vDSP → portable FFT（Windows 分支）
  semantic_worker.*            由 semantic.swift 迁移（方案待定）
scripts/                       构建层（按平台分支）
```

原则：`plugin/` 与 `portable/` 的业务逻辑不得出现 `process.platform` 判断（现状 `portable/natural.mjs:26`、`plugin/natural-settings.mjs:5` 两处属于「能力门控」，不是平台分支，保留）。

## 7. 工作项清单

### Phase 0 — 前置验证（spike，不写产品代码）

| 编号 | 内容 | 验收 |
| --- | --- | --- |
| W0.1 | 在 Windows 装 DSH x64，记录安装路径、`dsh` CLI 入口与包装方式、`--profile companion` 是否可用、`%USERPROFILE%/.dsh` 目录结构、`cordis.patch.yml` 是否同构、桌面端插件的连接期望 | 能在 Windows 上跑通 `dsh --profile desktop` 并被 `dsh plugin` 识别（需 Windows 硬件） |
| W0.2 | 判定 `plugin/*.mjs`（纯 Node ESM）在 DSH Windows 进程内是否可直接加载 | 同上 |

Phase 0 是门关：若结论为「Windows 版 DSH 不支持 Cordis 插件 / CLI」，整个 Windows 路线作废。

### Phase 1 — 原生层跨平台化（同时服务 macOS x64 与 Windows）

| 编号 | 位置 | 改造要点 |
| --- | --- | --- |
| W1.1 | `media/voice.mm:4`、`:194-195` | 迁为 `media/voice.cpp`（纯 C++17）：JSON 解析换 `nlohmann/json` 单头（MIT，须补 `licenses/` 与 `THIRD_PARTY.md`）；WAV 封装保留；`access()` → `std::filesystem::exists`；`/dev/fd/N` 词典替换机制无 Windows 等价，改为写临时文件 + 传路径 |
| W1.2 | `media/denoise.h:2` | 引入 pffft 作 Windows 分支；`vDSP_measqv`（RMS）可手写循环；macOS 保留 vDSP 原路径，避免行为漂移 |
| W1.3 | `media/semantic.swift:3` | 三选一：ONNX 中文句向量（推荐）/ 关键词降级 / 非 Apple Silicon 直接关闭该能力 |
| W1.4 | `plugin/natural-settings.mjs:5-6` | 若不补齐自然语音则零改动，Intel 与 Windows 自动走 MeloTTS |
| W1.5 | 新增 `tests/voice-worker.test.mjs` | 当前 `media/voice.mm` 没有协议级单测（`tests/english.test.mjs` 只覆盖 `english.h`），需补 ASR / TTS / speaker 三个 op 的请求-响应回归测试 |

W1.1 的硬约束：macOS arm64 的 voice 输出必须与现状逐字节一致（WAV 头、base64、volumes 数组），否则会改变已发布行为。

### Phase 2 — 平台适配层

| 编号 | 位置 | 改造要点 |
| --- | --- | --- |
| W2.1 | `desktop/src/main/portable.ts:32-35`、`:222-226`；`desktop/src/main/management.ts:32` | 抽出 `platform/harness-paths.mjs`；Windows 的 CLI 入口与启动方式依赖 W0.1 的结果，`.cmd` 不能直接 spawn，需 `cmd.exe /c` 或改用 `.exe` |
| W2.2 | `integration/desktop.mjs:45`、`:491-492` 等 | 通道契约变更：统一改为 127.0.0.1 TCP 回环 + 现有 64 位十六进制 token 鉴权；描述符字段 `socket` → `port`，读侧按优先级回退以兼容旧版本 |
| W2.3 | `portable/host.mjs:126` | 改复制文件或写转发模块；`overlay()` 的内容比对校验要一并改 |
| W2.4 | `portable/natural.mjs:27`、`:59` 等 | 抽出 `platform/fetch-binary.mjs`；代理改为读环境变量或 Windows 注册表；sha256 + 原子 rename 的不变式保留 |
| W2.5 | `portable/host.mjs:166`、`:144` | PATH 按平台拼；Windows 终止语义需复核，避免留下孤儿 DSH 进程 |
| W2.6 | `desktop/src/main/permissions.ts:5-13`；`desktop/src/main/management.ts:348` | 麦克风授权流程按平台分支；系统设置跳转换 `ms-settings:privacy-microphone` |
| W2.7 | `desktop/src/main/window-manager.ts:9`、`:302-344` 等 | macOS 红绿灯 → Windows 自绘按钮；`LSUIElement` → 托盘 |
| W2.8 | `plugin/natural-settings.mjs:40`、`plugin/voice.mjs`、`plugin/natural.mjs:91-92` | 可执行名与 Python 入口按平台 |

### Phase 3 — 构建与打包

| 编号 | 位置 | 改造要点 |
| --- | --- | --- |
| W3.1 | `scripts/prepare-sdk:6-7`、`:21` | 按平台 / 架构选 wheel 与对应 SHA-256；解包 `*.dylib` vs `*.dll` |
| W3.2 | `scripts/build-voice:8-12` | mac 用 `clang++` / `swiftc`，Windows 用 clang-cl 或 MSVC；产物 `voice` / `voice.exe`、`semantic` / `semantic.exe`；`codesign` → 无 |
| W3.3 | `scripts/electron-runtime:5` | Electron 发行包名随平台：`darwin-arm64` / `darwin-x64` / `win32-x64` |
| W3.4 | `scripts/icon:4-11` | 增 `.ico`（256×256）产出；`design/menu-icon.swift` 是 macOS 专属绘制，Windows 图标需另一条产出路径 |
| W3.5 | `desktop/companion-builder.yml:21-29` | 增 `win:` 段（`target: nsis` 或 `portable`、`icon: resources/companion.ico`）；`scripts/package-mac:38-43` 那段「electron-builder 会过滤 node_modules，需手动补 ws / pinyin-pro」抽成平台无关函数 |
| W3.6 | 新增 `scripts/package-win` | 产出 `release/DSH-Companion-<版本>-win-x64.zip` 与同名 `.sha256`，沿用 zip 形态以便 npm 安装器复用同一模式 |
| W3.7 | `scripts/payload:27`、`portable/natural.json:7` | payload 与资源清单按平台分片；Windows 若不补自然语音，`natural.json` 整段在 Windows 跳过 |

### Phase 4 — 分发与文档

| 编号 | 范围 | 要点 |
| --- | --- | --- |
| W4.1 | `.github/workflows/release.yml` | build job 矩阵化；资产名 `DSH-Companion-<版本>-<平台>-<架构>.zip`；Windows job 需 MSVC 或 clang-cl 与 `win_amd64` wheel |
| W4.2 | `npm/lib/install.mjs`、`scripts/homebrew-cask.mjs` | npm 安装器按平台选资产；Homebrew tap 保持 macOS 专用 |
| W4.3 | `docs/zh-CN/` 与 `docs/en/` 的 install / usage / architecture、`README.md` / `README.en.md`、`CHANGELOG.md` | 平台矩阵、要求、功能不对等说明；中英必须同步 |
| W4.4 | `tests/portable-clean.mjs` | 打包后集成测试的临时 HOME 与随机端口逻辑可复用，shell 与路径假设需复核 |

## 8. 关键技术决策建议

| 决策点 | 建议 | 理由 |
| --- | --- | --- |
| 进程通道 | Unix socket → 127.0.0.1 TCP + token | 跨平台一致、无 ACL 语义差异、可复用现有 token 鉴权；需描述符向后兼容 |
| 语音 worker | Objective-C++ → 纯 C++17 + `nlohmann/json` | 一次改造同时解锁 macOS x64 与 Windows；`media/english.h` 已是 portable C++，可作风格模板 |
| 降噪 FFT | 保留 macOS vDSP，Windows 用 pffft | 不动 macOS 既有数值行为 |
| 自然语音（非 Apple Silicon） | 保持 MeloTTS 降级，不补齐 | MLX 无对应平台；补齐意味着新模型资产 + 新推理后端 + 约 1.8 GB 资源链路，属独立立项 |
| 语义检索（非 Apple Silicon） | ONNX 中文句向量 | 保持「语义检索本机完成」的产品红线；关键词降级会让功能明显变弱 |
| 分发形态 | 沿用 zip（不引入 NSIS 安装器） | 与现有 macOS 产物、npm 安装器、tap 三处复用同一 zip 逻辑，改动面最小 |

## 9. 里程碑与关卡

| Phase | 内容 | 关卡（不达标则停） |
| --- | --- | --- |
| 0 | W0.1 / W0.2 spike | Windows DSH 插件机制同构 |
| 1 | W1.1 – W1.5 原生层 | macOS arm64 行为零变化；新增 voice 协议测试全绿 |
| 2 | W2.1 – W2.8 适配层 | macOS 上 `npm run test:app` 仍通过 |
| 3 | W3.1 – W3.7 构建 | macOS arm64 产物的签名流程不变；Windows 产物能启动并连上本机服务 |
| 4 | W4.1 – W4.4 分发 | 三平台资产与校验和齐全，文档中英同步 |

## 10. 验收标准对照

| 工作项 | 本机可验证 | 需目标硬件 |
| --- | --- | --- |
| W1.1 voice 重构 | `npm test`（含新增 voice 协议测试）、macOS arm64 产物音频输出比对 | — |
| W1.2 降噪 FFT | Windows 分支数值单测（构造平稳噪声输入，比对能量抑制比） | Windows 实机听感 |
| W1.3 语义 | 离线集召回率对比脚本 | Windows 实机 |
| W2.2 通道 | 单测：描述符读写、旧格式回退、端口占用 | 双端联调 |
| W2.3 symlink | 单测：profile 准备流程 | Windows 实机（符号链接权限） |
| W3.6 打包 | — | Windows 实机启动、托盘、麦克风 |
| W4.1 发布 | `node scripts/release-notes.mjs` 输出检查 | 真实 Release 资产下载校验 |

## 11. 风险清单

1. DSH Windows 插件机制不同构 → Windows 路线整体作废。Phase 0 专门验证此项，不先写代码。
2. 通道契约变更影响 DSH 侧插件版本：`integration/desktop.mjs` 跑在 DSH 进程内，新旧版本不同机时会连不上，需描述符向后兼容。
3. 语义检索等价性：NaturalLanguage → ONNX 后中文短句召回质量与延迟会变，可能影响「回顾 / 记忆」体验，需先用离线集量化。
4. Windows 未签名 → SmartScreen 拦截，与当前 macOS 未公证同性质，且提示更显眼。
5. sherpa-onnx `win_amd64` 的 onnxruntime DLL 依赖，可能需要 VC++ 运行时或改静态链接，必须在干净环境实测。
6. Electron 透明无边框窗口在 Windows 的合成与缩放表现，Live2D 桌宠是视觉核心，需实机确认。
7. 非 Apple Silicon 的功能不对等（自然语音、语义）是产品层面的长期差异，需在文档与 UI 文案写清。
8. macOS 回归风险：所有跨平台重构以 arm64 行为不变为前提，建议每个 Phase 独立提交，便于二分定位。

## 12. 回滚

- 每个 Phase 独立提交；Phase 1 可单独回滚，保留 `media/voice.mm` 直到新实现通过 arm64 回归。
- 通道协议变更走双写读：描述符同时写 `socket` 与 `port`，读侧优先级回退。
- `~/.dsh/profiles/desktop/cordis.patch.yml` 的 BEGIN / END 标记与原子写策略不变（`portable/host.mjs:41-95`）。
- 不触碰 `~/.dsh/sessions` 与 `~/.dsh/attachments` 的现有数据格式。

## 13. 未决问题

| 编号 | 问题 | 影响 |
| --- | --- | --- |
| Q1 | Windows 是否投入 | 取决于 Phase 0 结论；不投则只剩 macOS x64 一条低价值线 |
| Q2 | 语义检索在非 Apple Silicon 用什么 | 直接决定 Phase 1 的规模与自然语言资产 |
| Q3 | 自然语音在非 Apple Silicon 是否补齐 | 补齐属独立立项级工作量 |
| Q4 | macOS x64 要不要出 | DSH 官方不支持 Intel，建议不做，除非 DSH 恢复支持 |
| Q5 | Windows 分发形态：zip / NSIS 安装包 / 两者 | 决定 W3.6 与 W4.2 的实现量 |

## 14. 文档维护

- 本文只记录方向与依据，不随代码自动更新；实施前请重新核对文中行号与外部事实。
- 若日后实施，本文应改写为实施记录（补实际改动、验证结果与偏差），并同步更新 `CHANGELOG.md` 与用户文档。
- 在此之前，仓库的发布产物仍只有 macOS arm64，Windows 与 macOS x64 的安装方式不存在。
