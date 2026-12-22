# 交接记录 / Handoff

供 Codex、WorkBuddy 或其他编码 Agent 在切换时接续同一任务。每次切换前更新本文件；不要放入密钥、证书、个人数据或未公开的本地路径。

Used by Codex, WorkBuddy or another coding agent to resume the same task after a switch. Update this file before handing off. Never store secrets, certificates, personal data or private local paths here.

## 当前任务

- 版本：3.7.1（第一阶段桌面端体验与权限话术收尾）
- 目标：让 Serena 播报在机器负载变化时依然连贯；Read Only 说话人请求需要授权的操作时，桌宠直接用一句话说明无权限，不弹授权卡、不提示切换权限。
- 已完成：主动问候参考近期对话、时段、心情与可选城市天气；分身支持手动/自动回顾交流习惯与共同学习记录（使用当前 DSH 模型，可能产生费用）。

## 当前状态（2026-12-22）

- 源码、测试、CHANGELOG 与中英文文档均已更新，`package.json` 版本为 3.7.1。
- `npm test`：158 项全部通过。
- 本机已安装并运行 3.7.1；用只读访客请求执行无副作用终端命令时，模型在对话中说明权限限制，DSH 记录没有工具调用或审批事件。
- 关键实现：
  - `plugin/voice.mjs` 的 `speechBuffer()` 按实测 PCM 生成速度计算预留量，首句可稍晚开口以避免句中停顿；Serena 把表情标签附近的短句连成一次合成，表情变化作为音频内的 cue。
  - `plugin/system-tools.mjs` 的 `readOnlyReason` 与 `plugin/access.mjs` 的 `readOnly()` 在进入审批服务前拦截并给出口语化拒绝。
  - `desktop/src/renderer/src/utils/expression-pacer.ts` 保证同一轮表情变化至少间隔 1.8 秒，只保留最新的待展示变化。
- 公开仓库已同步到 3.7.1。

## 下一步 / Next action

1. 真机长时间复测：在机器持续高负载时确认首句延迟可接受、句中不再出现停顿；如仍有抖动，调整 `speechBuffer()` 的 `estimate * 1.15` 与 6.4 秒上限，并补对应测试。
2. 观察真实访客会话：确认 Read Only 拒绝话术自然、不出现授权卡，且不影响只读查询。
3. 天气目前默认不启用；如需接入，在状态栏城市设置中复用现有配置，不要把聊天记录或精确定位发给天气服务。

## 接续方式

- 从 Codex 接续到 WorkBuddy：用 WarmPass 读取本仓库的 Codex 会话摘要（`warmpass_peek` → `warmpass_pull`），再读本文件确认最新状态。
- 从 WorkBuddy 接续到 Codex：在 Codex 中打开本仓库后，先读本文件，再按「下一步」继续；WarmPass 目前不收录 WorkBuddy 会话，因此以本文件为准。
- 切换前请把「当前状态」和「下一步」改成你离开时的真实进度，并注明更新时间。
