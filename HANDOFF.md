# 交接记录 / Handoff

供 Codex、WorkBuddy 或其他编码 Agent 在切换时接续同一任务。每次切换前更新本文件；不要放入密钥、证书、个人数据或未公开的本地路径。

Used by Codex, WorkBuddy or another coding agent to resume the same task after a switch. Update this file before handing off. Never store secrets, certificates, personal data or private local paths here.

## 3.10 至 3.11.4 记录（2026-12-31）

- 用户已验收 v3.11.4 的截图识字、系统提醒写入和到期通知、约定跟进、专注计时。已备份 3.11.3 并原位安装本机签名的 arm64 包。操作见[使用指南](docs/zh-CN/usage.md#系统提醒与约定)。
- 跟随焦点模式下用内嵌日历设置时间。模拟服务复现并修复了仅有本地约定时误恢复模型会话的问题。回复气泡引用原问句，历史保留本人答案。专注与跟进气泡可并列显示。
- `npm test` 332 项和 `npm run test:desktop` 63 项通过，类型、源码、签名及 SHA-256 检查通过。详见[验收记录](docs/zh-CN/roadmap.md#evidence)。
- 用户已授权提交并推送到 main，自动发布结果以 GitHub Actions 的 Release 工作流为准。原图发送未开放，待新消息接口支持后再验证插件、CLI 与模型的实际回执。

## 3.9.6 记录（2026-12-30）

- 12 月 31 日跟进合盖后任务终止。本机连接已移到预加载层的 Node.js WebSocket，修订版已备份安装。模拟冻结、离线和唤醒后同一任务完成一次，桌面回归通过。下一步用无副作用的任务实测合盖，若再断开，核对任务状态、服务报错和睡眠时间，区分本机断线与远端中断。不要自动重发。
- 断线后只核对，不重发。已实现本人最近 8 条任务的状态记录、按消息 ID 定位历史、任务面板「待核对」和隐藏桌宠时的菜单栏提示。修复空白对话重连更换会话 ID 导致未确认提交消失的问题。
- 317 项自动测试、类型检查、构建、隔离应用及两轮桌面检查通过。已备份旧版并安装，服务已连接，任务查询能力和原有数据已核对。详见[验收记录](docs/zh-CN/roadmap.md#evidence)。
- 12 月 31 日用户已验收 3.9.6 并授权提交和推送。v3.9.5 遗留的长时常驻及语音释放仍可继续复核。

## 3.9.5 记录（2026-12-30）

- 已在保持可见动画质量的前提下优化绘制、语音识别模型驻留、音频输出及状态轮询。局部画布和静态网格缓存暂缓，测量与原因见[验收记录](docs/zh-CN/roadmap.md#evidence)。
- 已备份并安装，包含 3.9.4。首次安装发现 DSH 插件缺少显示缓存依赖，已修复并补充插件加载测试。通过 311 项自动测试、类型检查、构建、MeloTTS 54 项及 Serena 55 项隔离检查。修复后复测自动测试和隔离服务，确认本机签名、数据、插件加载及连接正常。
- 待用户验收。下一步检查实际锁屏、睡眠唤醒、语音会话结束 10 分钟后的释放与首句响应。已用缩短时限验证识别进程退出与重新预热。未提交、推送或发布，验收通过且明确通知提交后再提交，推送另需授权。

## 3.9.4 记录（2026-12-30）

- 性能与诊断版已按反馈调整动画，重新签名安装到本机，待用户验收。已分别备份 v3.9.3 和 v3.9.4 首版及各自数据。已取消空闲降帧，桌宠可见时始终使用 60 帧/秒上限，隐藏、最小化、锁屏和睡眠时暂停绘制。已完成轻量语音闲置释放、唤醒自检、语音服务独立重启、耗时显示和脱敏导出。未提交、推送或发布。
- 首版通过 Serena 及 MeloTTS 隔离检查。调整动画后重跑 308 项自动测试、类型检查与 52 项 MeloTTS 隔离检查，均通过。安装后已核对签名、应用内容、连接与数据。性能取样和限制见[验收记录](docs/zh-CN/roadmap.md#evidence)。
- 下一步请用户实际睡眠唤醒后试一轮语音对话，检查绘制与连接，在「管理对话服务」核对耗时和导出文件。模拟休眠已通过，实体睡眠和长时间内存趋势仍待确认。验收通过且明确通知提交后再提交，推送另需授权。

## 3.9.3 记录（2026-12-30）

- 已备份旧版与对应数据，在本机安装 v3.9.3 第四版。右键菜单保留六项，状态栏按用途分组，更新了双语文档、截图和动图。状态栏直接打开按键录入窗口，已移除快速聊天菜单，保留双击与快捷键。跟随焦点改为点击角色展开、点击外部收起。支持选屏与位置恢复。角色可部分越界，完全移出才拉回。详见[使用指南](docs/zh-CN/usage.md#快速聊天与多显示器)。
- 302 项自动测试、类型与源码检查、签名构建、48 项隔离检查和安装核对通过，见[验收记录](docs/zh-CN/roadmap.md#evidence)。部分系统快捷键冲突不会自动报错，可手动重新注册。
- 已在本机验证跨应用点击，混合缩放与多屏切换已模拟验证，仍需在实体外屏复核热插拔。用户已授权将 3.9.2 与 3.9.3 一起推到 main，自动发布目标为 v3.9.3。发布结果以 GitHub Actions 的 Release 工作流为准。下一候选为 v3.9.4 性能与诊断。

## 3.9.2 记录（2026-12-30）

- 目标与进度：记忆管理已完成本机部署。本人可筛选、标记、纠正普通事件、隐藏、恢复和删除私人记忆。群聊摘录可独立清理，旧会话不再回填。
- 验证：见[验收记录](docs/zh-CN/roadmap.md#evidence)。旧版和数据已备份，重启后会话由访客切回默认的本人身份，原数据与设置未变。
- 验收反馈已修复并重装。本机旧话题可在「仅限本机」筛选，迁移校验保留。桌宠任务栏仅在本轮有工具调用或授权请求时出现，随回复自动超时，手动隐藏字幕时仍保留。已验证本机列表、筛选与隔离桌面交互，待用户复核这两处。
- 待办：请用户验收真实语音遗忘请求和本人、成员、访客切换。功能提交 00903d0 随 v3.9.3 一起交付。

## 3.9.1 记录（2026-12-30）

本次推送包含 v3.9.0 和 v3.9.1，应用版本为 3.9.1。详见[更新记录](CHANGELOG.md)和[验收记录](docs/zh-CN/roadmap.md#evidence)。推送到 main 后由 [Release 工作流](https://github.com/shadeyang/dsh-companion/actions/workflows/release.yml)自动构建，发布结果以工作流为准。

- 桌宠从气泡打开对话框顶栏，窗口保留右下角面板。历史支持 Markdown。固定签名的本机构建可复用加密声纹缓存，自动构建的临时签名包仍沿用原授权流程。
- 已备份、安装并核对 DSH 连接、配置、历史和声纹档案。289 项自动测试、47 项 Serena 桌面检查、类型与源码检查通过。使用隔离钥匙串项和模拟声纹验证了跨构建识别。
- 后续实测真实模型任务、中断、字幕显隐和历史排版。首次使用语音时可能需要授权，下一次使用相同辅助程序重装后复核提示。下一候选项为 [v3.9.2 记忆管理](docs/zh-CN/roadmap.md#v392)。

## 3.9.0 记录（2026-12-29）

[主动陪伴进化](docs/zh-CN/roadmap.md#v390)已实现本地避让、临时暂停与工作偏好、反馈调节、调用与送达分开限额、问候记录说明，并修复任务中换装导致会话中断的问题。已备份 v3.8.9 并签名安装，重启状态正常。282 项自动测试、两套语音各 44 项隔离桌面检查、类型与源码检查通过，详见[验收记录](docs/zh-CN/roadmap.md#evidence)。定时服务待确认，当前明确提示未创建。随 v3.9.1 一并交付，待实际使用中复核问候和换装。

## 3.8.9 记录（2026-12-29）

[历史会话增强](docs/zh-CN/roadmap.md#v389)已实现增量刷新、分页与跨页搜索、分范围复制和整段 Markdown 导出。DSH 下一轮会重新路由说话人，保留只读入口。「主动问候」筛选已接入近期送达记录，缺少正文时只显示时间。复制改由主进程写入，系统剪贴板读回验证通过。分区点击的临时表情已改为渐退，待机接手时跳过多余的自动眨眼帧。274 项自动测试、42 项隔离桌面检查、类型与源码检查通过，性能与动作实测见[验收记录](docs/zh-CN/roadmap.md#evidence)。已分别备份 v3.8.8 和修复前的 v3.8.9，重新签名安装，服务与配置核对正常。

已按用户要求更新中英文首页和使用指南，使用虚构数据录制[搜索、复制与主动问候演示](docs/images/history-search-3.8.9.gif)。用户已授权提交并推送。推送到 main 后由 [Release 工作流](https://github.com/shadeyang/dsh-companion/actions/workflows/release.yml) 自动构建并发布。下一步核对工作流结果，后续计划见 [v3.9.0](docs/zh-CN/roadmap.md#v390)。

## 3.8.8 记录（2026-12-29）

v3.8.8 增补[回复表演与分区点击](design/live2d-interaction.md)，支持语义动作与表情叠加、每轮不限次数、桌宠和预览分区点击、手工框选、试播与保存。修复首次安装和新外形下载后映射未及时生成的问题。增补版已备份并签名部署，270 项自动测试和 39 项隔离桌面检查、类型与源码检查通过。安装内容、服务与当前外形映射核对正常。隔离测试使用模拟回复与音频。真实模型选词与第三方外形的视觉效果需人工判断。

首轮 v3.8.8 增加 Live2D 待机动作去重、休息唤醒、视线回正和对话阶段姿态反馈，修复末个动作加载失败时的显示问题。外形仍共用人格、记忆与语音设置。已备份旧版并签名安装，服务与配置核对正常。265 项自动测试、37 项隔离桌面检查、类型与源码检查通过。另用本机第三方外形的副本验证缺失资源和实际三分钟休息唤醒，详见[验收记录](docs/zh-CN/roadmap.md#evidence)。

用户已授权提交并发布 v3.8.8。推送到 main 后由 [Release 工作流](https://github.com/shadeyang/dsh-companion/actions/workflows/release.yml) 构建安装包、发布 npm 安装器和更新 Homebrew。下一项为 [v3.8.9 历史会话增强](docs/zh-CN/roadmap.md#v389)。

## 3.8.6 / 3.8.7 记录（2026-12-28）

v3.8.6 已通过用户验收，两个输入框共用发送校验、提交锁与接收回执。v3.8.7 分离停读和任务中断，增加全局朗读偏好、临时静音和按模式确认问候送达，精简桌宠右键菜单并重组状态栏。仅文字长字幕支持自动滚动和手动回看。两轮改动按用户指示合并提交并推送到 main，发布状态以 GitHub Actions 为准。

v3.8.7 已备份并签名部署到本机，服务正常且配置未变。261 项自动测试通过，语音、菜单和字幕的分轮验证及未实测范围见[验收记录](docs/zh-CN/roadmap.md#evidence)。下一项为 [v3.8.8 Live2D 自然表现](docs/zh-CN/roadmap.md#v388)，外形切换不改变人格、记忆或语音偏好。后续每轮仍须先自检、安装和说明验收范围，收到用户验收与明确提交指令后才可提交。

## 3.8.5 记录（2026-12-28）

3.8.5 已在本机签名安装，推送到 `main` 后由 GitHub Actions 自动构建发布。主动问候在收到对应轮次的客户端播放完成事件后计次，取消旧版每日六轮尝试上限。生成错误退避、安静决定、每日一小时窗口、空闲等待和回复节奏见 `plugin/schedule.mjs`。计划跟进和话题选择见 `plugin/initiative.mjs`。成员与访客的公共问候默认关闭。状态栏「语音与主动交流 → 问候记录」显示等待原因及最近六条结果。

通过 248 项自动测试、源码和类型检查、签名与安装包校验、29 项隔离桌面检查。已用虚构材料验证公网模型，部署后实际收到主动问候播放回执。本地签名安装包、备份与个人状态保留本机。

## 3.8.4 记录（2026-12-28）

3.8.4 已在本机签名安装。发布流程由 `main` 上的新版本号触发。修复中文角色名在应用启动和 WebSocket 重连时被还原的问题。旧连接只传 ASCII 名字，遇到其他名字会改用默认角色并覆盖上次选择。新桌宠使用 `?resume=1`，由服务从 `run/active-pet.json` 恢复并与已安装模型核对。角色管理和服务共用原子写入逻辑。旧客户端的显式 `?pet=` 参数仍然可用。

本机通过 240 项测试、类型检查、源码检查、签名打包和隔离桌面测试。验证了中文名角色跨进程重开、服务重启和旧浏览器缓存冲突时的恢复。旧版开发目录已独立归档，后续开发使用本仓库。仓库中的测试只使用演示角色。

## 3.8.3 记录（2026-12-25）
**状态：3.8.3 补齐动作组的三处使用（预览区列出并可播放动作组、缺少 `Idle` 组时的空闲动作回落、动作组作为聊天标签），已提交并推送到 `main`，自动发布 v3.8.3；3.8.2 修复含中文动作组名的角色包导入，已随 3.8.2 发布。**

3.8.0 把角色相关操作合并为一个「角色管理」窗口，并新增本机角色的导入导出。3.8.1 补上遗留的五项缺口：导入语义校验、角色窗口交互、删除恢复入口，以及 `release/` 历史 zip 清理；随后按用户要求把角色窗口的静态缩略图换成窗口内嵌的 Live2D 实时预览，并给私人角色补上删除入口。2026-12-25 又补了三项：对话表情标签改为动态使用当前角色自己支持的表情名、预览区下方列出角色表情并可点选预览、导入兼容中文目录名/与目录名不同的模型文件名/被按 CP437 错解的 ZIP 并忽略无关文件。3.8.2 放宽了动作组名的字符限制，使中文动作组可以导入。3.8.3 把这些动作组真正用起来：预览区表情下方列出动作组并可点选播放；`Idle` 组缺失时自动选择空闲动作组；动作组同时作为聊天标签，按播放进度触发动作且不进入字幕和语音。原先的「固定情绪 → 选一个表情」映射面板已按用户要求移除（`assets/emotion-maps.json` 不再被读取）。版本号已升到 3.8.3（根 `package.json`、`desktop/package.json`、`npm/package.json` 及两个 lock 同步）。

### 3.8.1 / 3.8.2 / 3.8.3 改动范围（已提交并推送）

3.8.0 已于 2026-12-25 提交为 `b8492f8` 并推送，Release `v3.8.0`、npm `@shadeyang/dsh-companion@3.8.0` 与 Homebrew tap 均已发布。3.8.1 的改动已提交并推送（提交见 `git log`，版本号 3.8.1）：

- 新增：`portable/trash.mjs`（删除账本、目录指纹、从系统废纸篓找回）、`tests/trash.test.mjs`、`desktop/src/renderer/src/preview/index.ts`（角色窗口的 Live2D 预览入口）、`desktop/src/renderer/src/utils/model-url.ts`（模型 URL 解析，桌宠与预览共用）、`desktop/vite.preview.config.ts`（预览单独打包）
- 改动：`portable/character-package.mjs`（`validateModelSpec` / `imageSize` / `inferEmotionMap` / `validEmotionMap` / `expressionsOf` / `expressionNameOf`，导入与导出都做语义校验；中文目录名、模型文件名与目录名不同、CP437 文件名还原、跳过不支持文件、自动登记未列出的 `.exp3.json`）、`portable/characters.html`（实时预览区、预览下的表情列表、搜索、排序、批量、回收站；表情映射面板已移除）、`portable/characters.mjs`（`emotionMapFor` 由角色 `model3.json` 的表情名动态生成并保留自带情绪别名，`writeModelDict` / `listCharacters` 共用）、`plugin/expressions.mjs`（聊天提示按当前角色的表情名生成，占位名回落到自带别名）、`plugin/voice.mjs`（标签解析支持任意文字表情名、语速按表情名调整）、`plugin/initiative.mjs`（主动消息的表情标签取同一份）、`desktop/src/main/characters.ts`（去掉缩略图、表情映射保存；批量操作、删除记账、回收站操作、把预览包路径交给页面）、`desktop/src/main/portable.ts`（算出预览包与 Cubism Core 路径）、`desktop/src/renderer/src/preview/index.ts`（新增 `expression(index)` 预览表情、`status().expression` 与缩放/平移 API）、`desktop/src/renderer/WebSDK/src/lappmodel.ts`（新增 `isComplete()`）、`desktop/src/renderer/src/hooks/canvas/use-live2d-model.ts`（改用共用的 URL 解析）、`desktop/package.json`（build 多跑一次预览打包）、`portable/storage.mjs` 与 `desktop/src/main/storage.ts`（清理记账与恢复）、`tests/character-package.test.mjs`（校验/导入兼容/动态表情用例）、`tests/expressions.test.mjs`（动态表情标签用例）、`tests/characters-window.cjs`（预览、画布几何、表情预览与缩放/平移断言）、`plugin/group-memory.mjs`（群聊记忆剥离表情标签的正则同步放宽）、`tests/renderer.cjs`（把端口传给角色窗口用例）、版本号与两份 lock、`CHANGELOG.md`、`HANDOFF.md`、`docs/{zh-CN,en}/{usage,architecture}.md`

`release/` 已清掉 3.7.5 / 3.7.6 / 3.7.8 / 3.8.0 四个 zip（GitHub 上可重新下载，释放 545 MB），保留仅存本地的 12 个版本（3.6.1–3.6.6、3.7.0–3.7.4、3.7.7）。

### 已实现的行为

- **角色管理窗口**。`desktop/src/main/characters.ts` 新开一个窗口，加载 `portable/characters.html`，与「存储管理」「下载与更新设置」同一套模式（页面只发 `companion://` 动作，主进程复核后执行）。入口在状态栏「桌宠与窗口 → 角色管理…」，原来的「角色资源」逐项子菜单已删除，右键菜单的「切换角色」保留。窗口内可下载并切换公共角色、导出角色包、导入角色包、删除角色。
- **角色包格式**。`portable/character-package.mjs` 是纯 Node ESM 的 zip 读写实现（`node:zlib` + 手写 CRC32 与中央目录解析），不引入依赖，也不调用系统 `zip`/`unzip`。导出物是标准 ZIP（已用系统 `unzip -l` / `unzip -t` 交叉验证）。包内为 `<角色名>/…`，并附 `companion.json` 清单（模型元数据 + 每个文件的 size/sha256）。
- **导入校验**。拒绝：`..` 等越界路径、绝对路径、符号链接、加密条目、非 0/8 压缩方式、ZIP64、扩展名不在 `.json/.moc3/.png/.jpg/.jpeg/.webp/.wav` 白名单内、缺少 `<角色名>.model3.json`、缺少被 model3.json 引用的纹理/动作/表情文件、清单哈希不符、数量超过 2000 或解压后超过 256 MB。校验全部通过才写盘，先解到 `assets/.import-<uuid>` 再原子改名。
- **与现有链路的衔接**。导入的角色登记在 `assets/imported-models.json`，`writeModelDict` 在写 `assets/model_dict.json` 时并入并按名去重，`plugin/assets.mjs` 改为每次读取 model_dict 且未知名字回落到 `companion.png` 头像，`plugin/expressions.mjs` 的表情引导改为按需重读 `run/model_dict.json`。导入后主进程同步 `run/model_dict.json`，无需重启服务。
- **名称冲突**。公共角色名被保留：包内目录名与公共角色相同时**自动作为副本导入**（`Mao` → `Mao-2`，同时把 `model3.json` 改名并改写 model_dict 的 url），公共角色本身不受影响；与本机已有的私有或已导入角色同名时先弹确认，旧版本移入废纸篓后再安装。私有名（mianyin/mao_pro/heibaiMaoMao）不再硬性拒绝。
- **删除**。走系统废纸篓（`shell.trashItem`），正在使用的角色与留有 `.previous` 的角色受保护；公共角色删除后可再下载；**私人角色现在也有删除入口**，删除前弹确认框，删除后同样进回收站可恢复。
- **角色根目录**。不能假设模型文件在角色目录根部：公共角色在 `<角色>/`，私人角色在 `<角色>/runtime/`（纹理再嵌一层 `<角色>/runtime/<角色>.<分辨率>/`）。角色根目录由 `model_dict` 的 `url` 推导（`characterRoot`），安装目录取 `live2d-models/` 下的第一层（`characterInstallDir`）。私人角色的导出按 `runtime/` 打包，导出后另一台机器能直接导入。
- **界面**。`portable/characters.html` 的行布局靠 `.row{display:flex}`，**建行元素时必须给 `item.className='row'`**，漏掉会让所有内容竖着堆叠（第一版就是这样被判"太丑"）。窗口截图可用 Electron 的 `capturePage()`（进程内抓取，不需要录屏权限），比 `screencapture` 可靠。

- **导入语义校验（3.8.1）**。除结构与引用完整性外，还核对 `model3.json`：表情与动作数量有上限、`Version` 必须是 3、动作 `Target` 只能是 `Any`/`Part`（导入与导出先由 `normalizeModelSpec` 修正越界值）、纹理从文件头解析宽高（PNG/JPEG/WebP），单边不超过 8192、总像素不超过 8192×8192。导出走同一套校验与修正，坏包导不出去。
- **对话表情标签跟着角色走（2026-12-25 改）**。聊天提示、`presentation` / `Segments` 与桌宠动作直接使用当前角色 `model3.json` 里的表情名：`writeModelDict` 与 `listCharacters` 读取每个已安装角色的 `FileReferences.Expressions`，写进 `model_dict.json` 的 `expressions`，并把这些名字（连同角色自带的 `emotionMap` 别名）并入 `emotionMap`。`plugin/expressions.mjs` 的 `expressionGuide` 为每个表情输出 `[表情名]`；`exp_01`、`F01` 这类占位名回落到角色自带的情绪别名（Mao/Haru/mao_pro 的行为不变）。`plugin/voice.mjs` 的标签正则放宽到 Unicode 表情名（1–64 字），`initiative.mjs` 的「表情标签」取同一份。用户已存的旧 `assets/emotion-maps.json`（固定情绪 → 表情）不再被读取，角色窗口里的「表情映射」面板与 `companion://emotions` 动作一并删除。保存后的角色切换/刷新沿用 `Peer.refreshCharacter()`，模型字典每轮重读。
- **预览区表情列表（2026-12-25 加）**。角色窗口预览区下方列出当前角色支持的表情（来自 `characters.ts` 的 `details()` → `expressionsOf`）；点一下调用 `window.CompanionPreview.expression(index)`（`desktop/src/renderer/src/preview/index.ts`）在该模型上调用 `setExpression` 演出，`status()` 多了 `expression` 字段供测试断言。模型表情还没加载完时页面保留 `pendingExpression`，每 200ms 重试直到生效。
- **预览缩放与平移（2026-12-25 加）**。`preview/index.ts` 导出 `zoomBy` / `zoomAt(factor, clientX, clientY)` / `panBy` / `resetView` / `view()`：滚轮以指针为中心缩放（1×–6×）、拖动平移（超过 4px 阈值后拦截 SDK 的拖拽/点击并在结束时清 `_captured`）、双击复位；标题栏的「−」「＋」「复位」按钮调用同一组接口。缩放直接写模型矩阵，SDK 按缩放后的矩阵渲染，画面保持清晰。
- **角色包导入兼容（2026-12-25 加）**。`characterName` 改为 `validCharacterName`：允许中文等任意文字目录名（长度 ≤ 50，禁 `/ \ : * ? " < > | # %` 与控制字符、不能以 `.` 开头或结尾）。`validatePackage` 不再因无关扩展名拒绝整包，而是跳过不支持的文件；模型定义改为在包内找 `<目录名>.model3.json` 或唯一的 `*.model3.json`，因此目录名与模型文件名可以不同（例：`示例·小猫A/示例模型.model3.json`）；`model.url` 记录实际模型文件名，`exportCharacter` 与 `writeModelDict` / `listCharacters` 都按 `model.url` 找模型文件。ZIP 条目名若所有字符都能映射回 CP437 字节且解码后是合法 UTF-8，就还原成正确的文字（修复中文 Windows 打包工具产生的乱码名）；`__MACOSX/`、`._*`、`.DS_Store` 与目录条目仍被跳过。模型定义里没有列出的 `.exp3.json` 会自动追加到 `FileReferences.Expressions`（Name 取文件主名），`normalizeModelSpec` 会为没有 `Name` 的表情补名。导入时这些修正随 `correctedModelSpec` 一并写回安装副本，导出也会跳过不支持的文件并写回修正后的模型定义。动作组名同样允许任意文字（1–64 字，含中文，如 `01_待机呼吸`）：此前 `groupName` 只放行 ASCII，带中文动作组的「示例·小猫A_12动作版.zip」会报「角色包的动作组名称无效」，已放宽并补测试（2026-12-25 随 3.8.2 发布）。
- **角色窗口动作不再把页面卡住（3.8.1 末）**。页面用 `busy` 标志挡住重复点击，只有主进程的一次列表刷新能把它清掉；以前主进程在若干分支里 `return` 掉了（取消导入对话框、同名确认点「取消」、取消导出/批量导出、点「在访达中显示」），**没有刷新**，页面就一直停在「正在处理…」，任何按钮都点不动，必须重开角色管理。现在：(1) 每个动作都以一次 `refresh()` 收尾，取消也刷新；(2) `install`/`switch` 挪进 try，抛错也会带提示刷新；(3) 下载过程中的提示改走新的 `window.showNotice()`，它只更新提示文字、不清 `busy`，页面在动作真正结束前保持锁定；(4) 原来的 `pending` 标志改成 promise 链，**动作排队而不是被丢弃**；(5) 页面另加 120 秒看门狗，主进程没回应时解锁并提示。
- **角色窗口交互（3.8.1）**。列表按来源分组（**公共角色** / **本机角色**，私人角色与本地导入合为一类），支持按名称搜索、按名称/体积/文件数/来源排序，勾选后可批量删除或批量导出到指定目录。状态行显示「N 个表情」。原先的「表情映射」段落已删除：预览区下方的表情列表承担了它（所有角色都能看/点表情），聊天标签自动来自角色表情。
- **窗口内 Live2D 预览（3.8.1）**。缩略图已去掉，角色窗口右侧改成预览区：选中已安装的角色就在窗口里直接演出它本人的动作，点击模型还会触发动作；没装到本机的角色显示空舞台（画布隐藏 + 提示文字），不是上一个模型。实现要点：(1) `desktop/src/renderer/src/preview/index.ts` 是独立入口，**不引用 `WebSDK/src/main.ts`**（那里有 `require('./lappadapter')`，ESM 下会抛错），改为直接用 `LAppGlManager` / `LAppDelegate` / `LAppLive2DManager`；首次 `show()` 才 `initialize()+run()`，之后换角色**新建模型管理器**（`releaseInstance()` 后 `getInstance()`）而不要用 `changeScene(0)`——切场景会释放仍在加载的模型，SDK 释放不了，`deleteModel(null)` 会抛错且切不过去。同一个 URL 重复 `show()` 直接返回，否则列表每次刷新都会重载模型。(2) 打包用 `desktop/vite.preview.config.ts` 单独跑一次 vite（IIFE，`out/preview/preview.js`），`desktop/package.json` 的 build 变成 `electron-vite build && vite build --config vite.preview.config.ts`；产物进 `app.asar/out/preview/preview.js`，页面用 `file:` URL 加载可行（asar 里的脚本能被 asar 外的 `file://` 页面加载）。(3) Cubism Core 从 `app.asar.unpacked/out/renderer/libs/` 读（已解包），**必须先加载 Core 再加载预览包**，页面按 `location.search` 里的 `core` / `bundle` 参数顺序注入两个 `<script>`。(4) 页面 CSP 放开 `script-src 'unsafe-inline' file:`、`connect-src http://127.0.0.1:*`、`img-src data: http://127.0.0.1:*` —— 端口必须写通配：测试用的服务是随机端口，而 Chromium 会拿**重定向后的** URL 再过一遍 CSP，只写 12493 会让模型取不到。(5) **预览不接桌宠 WebSocket**：模型文件走本机 12493 端口的资源服务（该接口免令牌且返回 `Access-Control-Allow-Origin: null`），因此预览不会占用连接数、不会顶掉正在进行的对话；`tests/characters-window.cjs` 用 `/health` 的 `clients` 断言这一点。(6) SDK 的 canvas id 固定是 `canvas`，页面里那个 `<canvas id="canvas">` 不能改名。**预览每帧按模型自己的画布比例缩放矩阵**（`getCanvasWidth/Height` + `getScaleY()` 反推缩放系数），模型加载完成（`isComplete()`）后记录布局基准，再叠加缩放与平移，所以不同比例的模型都能完整装进画面。(7) 角色窗口宽度从 620 改成 1020、预览栏从 320 改成 420：舞台占 320 时列表只剩 300，状态文字会竖着换行、标签会叠字（`.status` 与 `.tag` 都要 `white-space:nowrap`）。**注意 SDK 在竖版画布下会强制 `setWidth(2.0)`**（模型永远撑满宽度、无法按比例适配），所以预览画布要保持非竖直（正方形或横向），否则自适应缩放会失效。画布用 `fitStage()` 按 `.stage-canvas` 可用空间的 `min(宽, 高)` 设为正方形像素尺寸并派发 `resize`，`ResizeObserver` 监听容器变化，`.stage-canvas` 加 `overflow:hidden`——否则它是 `position:relative` 的定位元素，会盖住后面的表情按钮。
- **角色包模型配置修正（3.8.1）**。之前导出**每个**角色都失败，根因是校验规则本身写错了：**(a) Cubism 3 的 model3.json 表情条目里没有 `Value` 字段**（SDK 只读 `Name` 与 `File`，权重在 `.exp3.json` 里），3.8.1 却要求 `Value` 必须是 0–1 的数字，于是所有真实模型都被判「表情权重越界」。(b) 表情名可以是非 ASCII（mianyin 用的是「帽子」「星星眼」），名字正则只放 ASCII 会误杀。(c) **动作组名为空是合法的**——本机角色的 tapMotions 就是引用空组名（`HitAreaHead → {"": 1}`），不能按非法组名拒掉。(d) 纹理上限从 4096 提到 8192：mianyin 的纹理就是 8192×8192。现在导出与导入都先用 `normalizeModelSpec` 把越界的表情权重、动作速度、淡入淡出钳回区间、未知动作目标归为 `Any`，再把**修正后的**配置写进角色包；本来没问题的模型保持原文件字节不变（`correctedModelSpec` 比较 JSON 后决定是否重写）。
- **动作组作为一等功能（3.8.3）**。`portable/character-package.mjs` 新增 `motionGroupsOf(spec)`，从 `FileReferences.Motions` 取动作组名并按 `groupName` 过滤；`portable/characters.mjs` 的 `describeModel` 把动作组写入 `model_dict.json` 的 `motions`，`desktop/src/main/characters.ts` 的 `details()` 把动作组交给角色窗口。角色窗口预览区的表情列表下方新增动作组列表（`#stage-motions`），点选调用 `window.CompanionPreview.motion(group)`，`desktop/src/renderer/src/preview/index.ts` 检查 `getMotionCount` 与 `_motions` 后调用 `startRandomMotion(group, PriorityForce)` 并记录 `status().motion`；动作未加载完时页面 200ms 重试，页面状态行同时显示表情数与动作组数。`desktop/src/renderer/WebSDK/src/lappmodel.ts` 新增公开的 `idleGroup()` 与 `isComplete()`，`update()` 用 `startRandomMotion(this.idleGroup(), PriorityIdle)`：优先 `Idle` 组，其次匹配 `/idle|待机|待機|待命/i` 的组，再其次第一个非空组。聊天侧 `plugin/expressions.mjs` 新增 `motionTags(model)`，`expressionGuide` 同时列出表情与动作组标签（只提供动作组时也给出提示，最多用一两个动作、不要与表情标签叠在同一位置）；`plugin/voice.mjs` 的 `tags` 返回 `kind: 'expression' | 'motion'`，`presentation` / `Segments` / `replyActions` / `VoiceStream` 把动作写进 `actions.motions` 与 `actions.motion_cues`，字幕与语音合成去掉标签；`plugin/initiative.mjs` 的「表情标签」与 `plugin/group-memory.mjs` 的剥离正则同步覆盖动作组；`desktop/src/renderer/src/hooks/utils/use-audio-task.ts` 与 WebSocket 类型/handler 透传并播放 `motions` / `motion_cues`。
- **回收站（3.8.1）**。新增 `portable/trash.mjs`：删除前记录原路径与目录内容指纹到 `run/trash.json`；窗口底部列出回收站，恢复时在 `~/.Trash` 里按「基名相同或基名 + 时间戳后缀」且指纹一致定位后移回原位。角色与资源共用一套账。指纹不一致（同名不同物）或废纸篓已清空时拒绝恢复并保留记录。

### 本机验收状态

3.8.3 这一轮（2026-12-25 18:15 复验）：239 项测试、类型检查、`check:source`（393 个文件）、`npm run build`（产出 `release/DSH-Companion-3.8.3-arm64.zip`，SHA-256 `ea02777f…`）、`npm run test:desktop`（真实 Electron 窗口 + 真实渲染，含新增动作组用例）全部通过。动作组相关新增用例：`tests/expressions.test.mjs` 的 `motion group tags play motions and stay out of captions`（提示列出 `[01_待机呼吸]`、`presentation` 返回 motions、`Segments` 的 parts 去掉标签且触发 motions、`replyActions` 产出 `motions` 与 `motion_cues`、只有动作组的角色也有提示）；`tests/character-package.test.mjs` 断言含中文动作组的包保留全部动作组且聊天提示列出 `[01_待机呼吸]`；`tests/characters-window.cjs` 断言状态行含 `2 个动作`，并点击 `#stage-motions button` 等待 `status().motion` 等于首个动作组且提示「正在播放动作」。

写这类窗口用例时注意：**不要每 50ms 就 `executeJavaScript` 轮询页面**，那会把渲染进程压得加载不出模型（表现为模型永远 `ready=false`）；隔 250ms 一次即可。页面脚本改完先用 `node --check` 过一遍语法——`portable/characters.html` 没有构建步骤，语法错会让整个列表空掉。
3.8.0 那轮：213 项测试、类型检查、`check:source`、`npm run build`、`npm run test:app`、`npm run test:desktop`（含真实渲染）全部通过。角色窗口另用 Electron 直接加载 `portable/characters.html` 校验：列表、状态标签与动作按钮渲染正确，动作 URL（`companion://switch|export|import|remove|install|reveal`，3.8.1 起另有 `recover|forget|batch-remove|batch-export`）与主进程的正则完全匹配。

3.8.3 已在本机安装，验证了中文动作组能被识别并进入角色预览。

**本机网络限制**：`raw.githubusercontent.com` 与 `cdn.jsdelivr.net` 在本机不可达，公共角色资源在线下载必然失败。`api.github.com` 可达，可用 Git blobs API 取回同一 commit 的文件并按 `scripts/prepare-assets.mjs` 的目录约定（`<DSH-Assets>/<角色名>/<文件>` + 背景文件放根目录）拼出离线包。**离线包已装在 `~/Applications/DSH-Assets`**（应用会在 app 同级目录找它），所以「下载并安装」走本地、35ms 完成，不再依赖网络；`COMPANION_TEST_ASSETS=~/Applications/DSH-Assets npm run test:app` 也用它跑通。这不是代码回归，是环境限制。

### 留给 Codex 的可完善项

3.8.0 那一轮列的五项缺口已在 3.8.1 全部补上（见上面「已实现的行为」）。接下来剩下的是：

1. 新增第三方模型时，用真实模型复查动作组、预览缩放、角色切换及回收站恢复。
2. **表情推断词表偏窄**：`inferEmotionMap` 只认 joy/anger/sadness/surprise/fear/disgust/smirk/neutral 这几组常见英文词与中文词。第三方角色若用别的命名（例如 `f01`、`exp_a`）就推不出情绪别名；聊天标签现在直接来自角色表情名（`exp_01` 这类占位名回落自带别名），如需给占位名补语义可按 Live2D 常见表情命名再扩一版。
3. **回收站只覆盖角色与公共资源**：私人角色、`voice/` 下的声纹模型与分身/记忆不在账内；账本上限 200 条，超出后旧的记录被顶掉。`~/.Trash` 被清空后条目只提示找不到，不会自动清理记录。
4. **批量操作只做了删除与导出**：批量导入、批量下载公共角色还没有。
5. `release/` 里仅存本地的 12 个历史 zip（3.6.1–3.6.6、3.7.0–3.7.4、3.7.7，约 1.63 GB）**不要随手删**：GitHub 上没有对应 Release，删了不可恢复。需要清理时由用户决定。


## 3.7.9 记录（2026-12-23）

3.7.9 新增两种在线安装方式，应用本体仍来自同一个 GitHub Release，都会先校验发布方给出的 SHA-256。

- **Homebrew**。tap 仓 `shadeyang/homebrew-dsh-companion`（公开）。cask 模板只有主仓的 `scripts/homebrew-cask.mjs` 一份。发版后主仓用 **SSH 部署密钥**（Secret `TAP_DEPLOY_KEY`，只对 tap 仓有写权限）直接检出 tap 仓、重新生成 cask 并提交 —— 部署密钥已在 tap 仓注册（id `174229923`，写权限），私钥已加密存为主仓 Secret。tap 仓自身另带每半小时的 cron 兜底，但 **2026-12-23 实测该 cron 一次都没触发过**（工作流 active、文件在默认分支、仓库非 fork，9 个时点 0 次 schedule），GitHub 在新仓库上激活 cron 可能要数小时 —— 所以主仓直推是确定性路径，cron 只是兜底。安装前需要 `brew trust shadeyang/dsh-companion`（Homebrew 7+ 对第三方 tap 的要求）。tap 名会被 Homebrew 规范化，`homebrew-dsh-companion` → `shadeyang/dsh-companion`。
- **npm**。包 `@shadeyang/dsh-companion`，源码在主仓的 `npm/` 目录。安装器不含应用体积，安装时从 Release 下载、校验 sha256、`ditto` 解压后放入 `/Applications`。npm 的 scope 随账号自动获得，**不需要建组织**。**2026-12-24 起走 trusted publishing（OIDC）**：仓库里不存任何 npm 凭据，`NPM_TOKEN` secret 已删除。npm 网页的 Trusted Publisher 登记（GitHub Actions，Organization or user `shadeyang`、Repository `dsh-companion`、Workflow filename `release.yml`、允许 `npm publish`）**只能在浏览器完成** —— npm 对 bypass-2FA 令牌返回 403 "may not perform this action"。已实测：无令牌环境下 `npm publish` 走 OIDC 能通过认证并到达版本校验（不是 ENEEDAUTH 也不是 403），即直接发布权限可用。
- **自动发布**。`release.yml` 新增 `publish-npm` 与 `notify-homebrew` 两个作业。手动运行另有 `npm_only` 开关：npm 包不含应用产物，可在没有 macOS 构建机时复用已存在的 Release 单独发布。

本机已完成 196 项测试、类型检查、`check:source`（381 个文件）、`brew audit --cask`（无输出即为通过），并对 npm 安装器做了真实端到端验证：从官方 registry 安装已发布的包 → `dsh-companion version` 回读 3.7.9 → 下载 v3.7.9 真包 → SHA-256 校验一致 → 解压后 `codesign --verify --deep --strict` 通过 → 版本回读 3.7.9 → 无残留临时目录。tap 的自动更新也做过故障注入：手动把 cask 改成旧校验和，30 秒内被工作流自动改回。README 不再记录版本变更，改由 CHANGELOG.md 承担。

需要注意：本机没有 Developer ID 证书，产物仍是 ad-hoc 临时签名、未公证，首次打开仍会被 Gatekeeper 拦。进官方 `homebrew/cask` 需要先申请 Developer ID 并接上 `notarytool`。

## 3.7.6 记录（2026-12-23）

3.7.6 的第一次发布因 GCC 编译警告失败，`4372b86` 修复后测试通过，macOS arm64 任务排队 15 分钟未分配到构建机。发布流程现默认在 Intel Mac 上交叉编译并检查 arm64，自动模式重跑时改用原生 arm64。发布单独在 Ubuntu 执行，故障恢复见中英文安装说明。

3.7.6 在 `media/english.h` 和 `media/voice.mm` 中为轻量音色 MeloTTS 增加英文读音。常见技术词使用补充读音，缩写保留字母名。复合词尝试按大小写和词典拆分，其他新词根据拼写估读，专名仍可能误读。下载词典保持只读，匿名临时文件在初始化后关闭。Serena 和 Vivian 沿用原处理方式。

- 已备份 3.7.5，完成本机签名、安装及重启，已连接 DSH。3.7.6 的源码、测试与中英文文档随版本号一并提交，推送到 `main` 后由 GitHub Actions 自动构建并发布。
- 176 项测试、类型检查和打包通过。第一次自然音色验收等待回执超时，单独复测成功。隔离环境验证 Serena 连续播报、MeloTTS 中英混读、字幕及回执。两版对照音频只留本机。英文专项测试见 `tests/english.cpp` 和 `tests/english.test.mjs`。

## 3.7.5 记录（2026-12-22）

3.7.5 在本机播报前增加中文多音字判断。`plugin/pronunciation.mjs` 使用离线词典、分词和上下文，在交给合成引擎前用同音同调的单字提示读音。MeloTTS 使用词组和语境规则，Serena 和 Vivian 仅提示部分调节用语。字幕、会话、表情时间和模型输入仍使用原文。词典随应用打包。

- 172 项自动测试、类型检查和打包验收通过。已备份 3.7.4，完成 3.7.5 签名、安装、启动和 DSH 连接检查。用隔离配置按相同文本分别在两版应用中验证 MeloTTS 播报、回执、字幕和完整回复。自然音色验证了 Serena 分块合成与回执。
- 3.7.4 修正单行字幕的滚动范围。仅显示正在播报的句子，一句放不下时才随播放进度平滑左移，下一句重新左对齐。保留 3.7.3 的整组显隐和 3.7.2 的公共资源存储管理。
- 3.7.4 的隔离配置验证了语音合成与回执、角色渲染、单段音频含多句、跨包字幕、长句滚动、整组显隐、打断、下一轮归位和存储界面。加速测试窗口内的时钟，验证等待首句和播报结束两种情况下第 299999 与 300000 毫秒的显示状态、草稿保留和迟到的播报。没有更改系统时间。
- 字幕默认关闭。播放位置由 `spoken-turn.ts` 估算。短句可能在合成时合并，按句显示时保留原文偏移。`caption-track.ts` 映射 Markdown 中的原文位置，`caption-line.tsx` 按实际字宽和字符内进度移动。字幕模式只看 `captionAt`，普通对话仍用 `updatedAt`。字幕模式和手动整组显隐的选择会保留。
- `portable/storage.mjs` 枚举可管理的公共资源。主进程复核选择和使用状态后调用系统废纸篓。语音输入和轻量播报的手动清理状态会保留。两种自然音色共用资源。
- 本轮接手后已补齐 3.7.2–3.7.5 的中英文文档（字幕、存储管理、多音字）。README 增加多音字播报入口；中英文架构文档新增「字幕、存储管理与多音字」小节，说明字幕轨道与溢出滚动、存储清理与 `voice/removed.json`、本地读音提示的实现和边界。首页及使用指南中的 `mao-chat.gif`、`haru-chat.gif`、`caption-3.7.5.gif`、`storage-3.7.5.gif` 均为隔离环境真实 Live2D 渲染或真实界面逐帧录制的交互动图；旧的静态 PNG 截图已移除，`scripts/check-source.mjs` 白名单同步更新。链接检查无断链，`check-source` 通过 358 个文件，172 项测试通过。
- 自动构建与发布：`.github/workflows/ci.yml` 在推送到 `main` 或 PR 时于 `ubuntu-latest` 运行 `check:source` 与 `npm test`；`.github/workflows/release.yml` 在推送到 `main` 时先由 `plan` 作业比较根目录与 `desktop/package.json` 的版本号：若 `v<版本>` 尚无 Release，就运行同一组测试（`ubuntu-latest`）、在 `macos-15` 校验 `Darwin arm64`、执行类型检查与打包，并在本次提交上创建标签、发布 Release（ZIP 与 `.sha256`）；版本已发布时跳过构建。推送 `v*` 标签会重建并覆盖同名 Release 资产；手动运行默认只上传 artifact，勾选 `publish` 才发布。Cubism Core 通过仓库 Variable `CUBISM_SDK_ACCEPTED=1`（已配置）由 `scripts/prepare-core` 从 `cubism.live2d.com` 下载官方 `CubismSdkForWeb-5-r.1.zip` 并校验哈希；`prepare-core` 同时接受官方未修改的 `live2dcubismcore.js`（`2e9b56…`）与旧的本地副本（`2d0b15…`），本机 Core 已换回官方文件并通过类型检查与隔离渲染验证。Core 不放进 GitHub Secret（48 KB 上限，压缩后仍超出）。运行器无本机签名身份，产物为 ad-hoc 签名、未公证。`scripts/release-notes.mjs` 从 `CHANGELOG.md` 生成发布说明并附下载注意事项与校验和。中英文安装指南「直接下载 Release 版本」与「自动构建与发布（维护者）」章节、README 与 `CHANGELOG.md` 已同步。174 项测试、类型检查与 `check-source`（362 个文件）通过。
- 已发布首个 Release：`v3.7.5`（https://github.com/shadeyang/dsh-companion/releases/tag/v3.7.5），由提交 `4d78de5` 推送到 `main` 自动触发（run `51014354031`）。资产 `DSH-Companion-3.7.5-arm64.zip`（137 MB）与 `.sha256`；已下载核对 `shasum -a 256 -c` 通过，解压后 `codesign` 显示 ad-hoc、`codesign --verify --strict --deep` 通过，版本 3.7.5，内置 voice/semantic 与仓库设置正确。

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

功能开发按[版本迭代路线图](docs/zh-CN/roadmap.md)接续。先处理 v3.8.7 的验收反馈，下一项为 v3.8.8 Live2D 自然表现。全局只保留一套人格，Live2D 仅定义外形，换装不改变记忆、会话、语音或陪伴设置。

0. 3.8.4 的发布验收以 GitHub Actions 的 Release 结果为准。核对版本标签、arm64 压缩包和校验文件，并分别检查 npm 与 Homebrew 的版本。
1. **后续发版时同步 npm 与 tap**：版本号与 `CHANGELOG.md` 更新后推送到 `main` 即自动构建并发布；`publish-npm` 会在 Release 之后自动发 npm 包（走 OIDC，仓库无凭据），`Update the Homebrew tap` 会用部署密钥直接推 cask，两者都无需人工操作。若只想补发 npm（例如改了 `npm/` 目录），在 Actions 的 Release 页手动运行并勾选 `npm_only`，不需要 macOS 构建机。若 npm 网页上的 Trusted Publisher 登记被误删，npm 发布会失败；重建入口是包设置页的 Trusted Publisher 区域，填 `shadeyang` / `dsh-companion` / `release.yml`。
2. 发版前同步根目录、`desktop/` 和 `npm/` 的版本号、两个 lock 文件及中英文更新记录。推送到 `main` 即可触发新版本发布。仅在需要重建已发布版本时推送版本标签。
3. 首次自动发布时，`.github/workflows/ci.yml` 在 4d78de5 上的 `test` 作业因 GitHub macOS arm64 运行器容量不足排队 15 分钟后被取消（同提交在 Release 工作流的测试已通过）；已把 CI 与 Release 的测试作业改到 `ubuntu-latest`（提交 `71634d0`，CI 通过；Release `plan` 检测到 v3.7.5 已发布并跳过构建）。若后续 CI 失败，先看是否是依赖或脚本问题，macOS 排队只影响 `build` 作业。
4. 真机长时间复测：在机器持续高负载时确认首句延迟可接受、句中不再出现停顿；如仍有抖动，调整 `speechBuffer()` 的 `estimate * 1.15` 与 6.4 秒上限，并补对应测试。
5. 观察真实访客会话：确认 Read Only 拒绝话术自然、不出现授权卡，且不影响只读查询。
6. 天气目前默认不启用；如需接入，在状态栏城市设置中复用现有配置，不要把聊天记录或精确定位发给天气服务。

## 接续方式

- 从 Codex 接续到 WorkBuddy：用 WarmPass 读取本仓库的 Codex 会话摘要（`warmpass_peek` → `warmpass_pull`），再读本文件确认最新状态。
- 从 WorkBuddy 接续到 Codex：在 Codex 中打开本仓库后，先读本文件，再按「下一步」继续；WarmPass 目前不收录 WorkBuddy 会话，因此以本文件为准。
- 切换前请把「当前状态」和「下一步」改成你离开时的真实进度，并注明更新时间。
