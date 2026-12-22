# 交接记录 / Handoff

供 Codex、WorkBuddy 或其他编码 Agent 在切换时接续同一任务。每次切换前更新本文件；不要放入密钥、证书、个人数据或未公开的本地路径。

Used by Codex, WorkBuddy or another coding agent to resume the same task after a switch. Update this file before handing off. Never store secrets, certificates, personal data or private local paths here.

## 当前任务（2026-12-22）

3.7.5 在本机播报前增加中文多音字判断。`plugin/pronunciation.mjs` 使用离线词典、分词和上下文，在交给合成引擎前用同音同调的单字提示读音。MeloTTS 使用词组和语境规则，Serena 和 Vivian 仅提示部分调节用语。字幕、会话、表情时间和模型输入仍使用原文。词典随应用打包。

- 172 项自动测试、类型检查和打包验收通过。已备份 3.7.4，完成 3.7.5 签名、安装、启动和 DSH 连接检查。用隔离配置按相同文本分别在两版应用中验证 MeloTTS 播报、回执、字幕和完整回复。自然音色验证了 Serena 分块合成与回执。3.7.2 至 3.7.5 仍只在本机。
- 3.7.4 修正单行字幕的滚动范围。仅显示正在播报的句子，一句放不下时才随播放进度平滑左移，下一句重新左对齐。保留 3.7.3 的整组显隐和 3.7.2 的公共资源存储管理。
- 3.7.4 的隔离配置验证了语音合成与回执、角色渲染、单段音频含多句、跨包字幕、长句滚动、整组显隐、打断、下一轮归位和存储界面。加速测试窗口内的时钟，验证等待首句和播报结束两种情况下第 299999 与 300000 毫秒的显示状态、草稿保留和迟到的播报。没有更改系统时间。
- 字幕默认关闭。播放位置由 `spoken-turn.ts` 估算。短句可能在合成时合并，按句显示时保留原文偏移。`caption-track.ts` 映射 Markdown 中的原文位置，`caption-line.tsx` 按实际字宽和字符内进度移动。字幕模式只看 `captionAt`，普通对话仍用 `updatedAt`。字幕模式和手动整组显隐的选择会保留。
- `portable/storage.mjs` 枚举可管理的公共资源。主进程复核选择和使用状态后调用系统废纸篓。语音输入和轻量播报的手动清理状态会保留。两种自然音色共用资源。
- 本轮接手后已补齐 3.7.2–3.7.5 的中英文文档（字幕、存储管理、多音字）。README 增加多音字播报入口；中英文架构文档新增「字幕、存储管理与多音字」小节，说明字幕轨道与溢出滚动、存储清理与 `voice/removed.json`、本地读音提示的实现和边界。首页及使用指南中的 `mao-chat.gif`、`haru-chat.gif`、`caption-3.7.5.gif`、`storage-3.7.5.gif` 均为隔离环境真实 Live2D 渲染或真实界面逐帧录制的交互动图；旧的静态 PNG 截图已移除，`scripts/check-source.mjs` 白名单同步更新。链接检查无断链，`check-source` 通过 358 个文件，172 项测试通过。
- 新增 GitHub Actions：`.github/workflows/ci.yml` 在推送到 `main` 或 PR 时于 `macos-15`（arm64）运行 `check:source` 与 `npm test`；`.github/workflows/release.yml` 在推送 `v*` 标签或手动运行时测试、校验标签与两处 `package.json` 版本一致、执行类型检查与打包，并上传 ZIP 与 `.sha256`，标签触发会创建或更新同名 Release。工作流需要仓库 Secret `CUBISM_SDK_ZIP_BASE64`（`CubismSdkForWeb-5-r.1.zip` 的 base64）或已接受 Live2D 条款后的 Variable `CUBISM_SDK_ACCEPTED=1`。运行器无本机签名身份，产物为 ad-hoc 签名、未公证。`scripts/release-notes.mjs` 从 `CHANGELOG.md` 生成发布说明并附下载注意事项与校验和。中英文安装指南新增「直接下载 Release 版本」与「自动构建与发布（维护者）」章节；README 更新说明。本轮测试 174 项通过（新增 2 项发布说明测试），`check-source` 通过 362 个文件。

## 前一版本

- 版本：3.7.1（第一阶段桌面端体验与权限话术收尾）
- 目标：让 Serena 播报在机器负载变化时依然连贯；Read Only 说话人请求需要授权的操作时，桌宠直接用一句话说明无权限，不弹授权卡、不提示切换权限。
- 已完成：主动问候参考近期对话、时段、心情与可选城市天气；分身支持手动/自动回顾交流习惯与共同学习记录（使用当前 DSH 模型，可能产生费用）。

## 3.7.1 验证记录

- 源码、测试、CHANGELOG 与中英文文档均已更新，`package.json` 版本为 3.7.1。
- `npm test`：158 项全部通过。
- 本机已安装并运行 3.7.1；用只读访客请求执行无副作用终端命令时，模型在对话中说明权限限制，DSH 记录没有工具调用或审批事件。
- 关键实现：
  - `plugin/voice.mjs` 的 `speechBuffer()` 按实测 PCM 生成速度计算预留量，首句可稍晚开口以避免句中停顿；Serena 把表情标签附近的短句连成一次合成，表情变化作为音频内的 cue。
  - `plugin/system-tools.mjs` 的 `readOnlyReason` 与 `plugin/access.mjs` 的 `readOnly()` 在进入审批服务前拦截并给出口语化拒绝。
  - `desktop/src/renderer/src/utils/expression-pacer.ts` 保证同一轮表情变化至少间隔 1.8 秒，只保留最新的待展示变化。
- 公开仓库已同步到 3.7.1。

## 下一步 / Next action

1. 3.7.2–3.7.5 的源码、文档和交互动图已提交并推送（commit `4fdf60a`）；真实 Live2D 交互动图替换为 `0820c71`；字幕与存储管理功能动图及文档补充为 `497a608`；GitHub Actions 工作流与 Release 下载说明为 `bb4cb0d`。`node scripts/check-source.mjs` 与 174 项测试均通过。
2. 尚未发布任何 GitHub Release。需要先配置 `CUBISM_SDK_ZIP_BASE64` 或 `CUBISM_SDK_ACCEPTED=1`，再推送 `v3.7.5` 标签触发首次构建；发布后核对 Release 资产、SHA-256 与发布说明。当前自动构建为 ad-hoc 签名、未公证；若需公证版本，按安装指南维护者章节在本机用 Developer ID 签名并公证后替换资产。
3. 真机长时间复测：在机器持续高负载时确认首句延迟可接受、句中不再出现停顿；如仍有抖动，调整 `speechBuffer()` 的 `estimate * 1.15` 与 6.4 秒上限，并补对应测试。
4. 观察真实访客会话：确认 Read Only 拒绝话术自然、不出现授权卡，且不影响只读查询。
5. 天气目前默认不启用；如需接入，在状态栏城市设置中复用现有配置，不要把聊天记录或精确定位发给天气服务。

## 接续方式

- 从 Codex 接续到 WorkBuddy：用 WarmPass 读取本仓库的 Codex 会话摘要（`warmpass_peek` → `warmpass_pull`），再读本文件确认最新状态。
- 从 WorkBuddy 接续到 Codex：在 Codex 中打开本仓库后，先读本文件，再按「下一步」继续；WarmPass 目前不收录 WorkBuddy 会话，因此以本文件为准。
- 切换前请把「当前状态」和「下一步」改成你离开时的真实进度，并注明更新时间。
