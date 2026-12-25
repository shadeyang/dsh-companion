# 交接记录 / Handoff

供 Codex、WorkBuddy 或其他编码 Agent 在切换时接续同一任务。每次切换前更新本文件；不要放入密钥、证书、个人数据或未公开的本地路径。

Used by Codex, WorkBuddy or another coding agent to resume the same task after a switch. Update this file before handing off. Never store secrets, certificates, personal data or private local paths here.

## 当前任务（2026-12-24）

**状态：功能已完成、已在本机安装并验证；改动全部留在工作区未提交。** 后续由 Codex 继续完善。

3.8.0 把角色相关操作合并为一个「角色管理」窗口，并新增本机角色的导入导出。版本号已升到 3.8.0（根 `package.json`、`desktop/package.json`、`npm/package.json` 及两个 lock 同步）。

### 工作区现状（未提交，不要替用户决定是否提交）

`git status` 有 22 个已改文件 + 4 个新增文件，全部属于本次功能：

- 新增：`desktop/src/main/characters.ts`、`portable/character-package.mjs`、`portable/characters.html`、`tests/character-package.test.mjs`
- 改动：`portable/characters.mjs`（角色列表与 model_dict 写入）、`plugin/assets.mjs`（按需重读 model_dict + 头像回落）、`plugin/expressions.mjs`（表情引导按需重读）、`desktop/src/main/portable.ts`（菜单入口与下载结果回传）、`desktop/src/renderer/src/services/websocket-handler.tsx`（切换后刷新角色列表）、`scripts/payload`（带上 `characters.html`）、版本号与两份 lock、`CHANGELOG.md`、`HANDOFF.md`、`README.md`/`README.en.md`、`docs/{zh-CN,en}/{usage,architecture,install}.md`、`npm/{package.json,README.md}`

用户明确说了**这一轮不提交**；后续提交时按仓库惯例同步中文与英文文档与 CHANGELOG。

### 已实现的行为

- **角色管理窗口**。`desktop/src/main/characters.ts` 新开一个窗口，加载 `portable/characters.html`，与「存储管理」「下载与更新设置」同一套模式（页面只发 `companion://` 动作，主进程复核后执行）。入口在状态栏「桌宠与窗口 → 角色管理…」，原来的「角色资源」逐项子菜单已删除，右键菜单的「切换角色」保留。窗口内可下载并切换公共角色、导出角色包、导入角色包、删除角色。
- **角色包格式**。`portable/character-package.mjs` 是纯 Node ESM 的 zip 读写实现（`node:zlib` + 手写 CRC32 与中央目录解析），不引入依赖，也不调用系统 `zip`/`unzip`。导出物是标准 ZIP（已用系统 `unzip -l` / `unzip -t` 交叉验证）。包内为 `<角色名>/…`，并附 `companion.json` 清单（模型元数据 + 每个文件的 size/sha256）。
- **导入校验**。拒绝：`..` 等越界路径、绝对路径、符号链接、加密条目、非 0/8 压缩方式、ZIP64、扩展名不在 `.json/.moc3/.png/.jpg/.jpeg/.webp/.wav` 白名单内、缺少 `<角色名>.model3.json`、缺少被 model3.json 引用的纹理/动作/表情文件、清单哈希不符、数量超过 2000 或解压后超过 256 MB。校验全部通过才写盘，先解到 `assets/.import-<uuid>` 再原子改名。
- **与现有链路的衔接**。导入的角色登记在 `assets/imported-models.json`，`writeModelDict` 在写 `assets/model_dict.json` 时并入并按名去重，`plugin/assets.mjs` 改为每次读取 model_dict 且未知名字回落到 `companion.png` 头像，`plugin/expressions.mjs` 的表情引导改为按需重读 `run/model_dict.json`。导入后主进程同步 `run/model_dict.json`，无需重启服务。
- **名称冲突**。公共角色名被保留：包内目录名与公共角色相同时**自动作为副本导入**（`Mao` → `Mao-2`，同时把 `model3.json` 改名并改写 model_dict 的 url），公共角色本身不受影响；与本机已有的私有或已导入角色同名时先弹确认，旧版本移入废纸篓后再安装。私有名（mianyin/mao_pro/heibaiMaoMao）不再硬性拒绝。
- **删除**。走系统废纸篓（`shell.trashItem`），正在使用的角色与留有 `.previous` 的角色受保护；公共角色删除后可再下载；**私人角色不提供删除入口**，仍由角色目录自行管理。
- **角色根目录**。不能假设模型文件在角色目录根部：公共角色在 `<角色>/`，私人角色在 `<角色>/runtime/`（纹理再嵌一层 `<角色>/runtime/<角色>.<分辨率>/`）。角色根目录由 `model_dict` 的 `url` 推导（`characterRoot`），安装目录取 `live2d-models/` 下的第一层（`characterInstallDir`）。私人角色的导出按 `runtime/` 打包，导出后另一台机器能直接导入。
- **界面**。`portable/characters.html` 的行布局靠 `.row{display:flex}`，**建行元素时必须给 `item.className='row'`**，漏掉会让所有内容竖着堆叠（第一版就是这样被判"太丑"）。窗口截图可用 Electron 的 `capturePage()`（进程内抓取，不需要录屏权限），比 `screencapture` 可靠。

### 本机验收状态

213 项测试、类型检查、`check:source`（385 个文件）、`npm run build`、`npm run test:app`、`npm run test:desktop`（含真实渲染）全部通过。角色窗口另用 Electron 直接加载 `portable/characters.html` 校验：列表、状态标签与动作按钮渲染正确，动作 URL（`companion://switch|export|import|remove|install|reveal`）与主进程的正则完全匹配。

**已部署**：`~/Applications/DSH Companion.app` = 3.8.0（本机自签证书，未公证），替换掉了原来的 3.7.8；`/health` 返回 `clients:1, errors:0, desktop:connected`。替换流程见「3.7.9 记录」后的升级说明：按 bundle id 优雅退出 → `rm -rf` + `ditto` 原位替换 → `codesign --verify --strict --deep` → `open`。

**本机网络限制**：`raw.githubusercontent.com` 与 `cdn.jsdelivr.net` 在本机不可达，公共角色资源在线下载必然失败。`api.github.com` 可达，可用 Git blobs API 取回同一 commit 的文件并按 `scripts/prepare-assets.mjs` 的目录约定（`<DSH-Assets>/<角色名>/<文件>` + 背景文件放根目录）拼出离线包。**离线包已装在 `~/Applications/DSH-Assets`**（应用会在 app 同级目录找它），所以「下载并安装」走本地、35ms 完成，不再依赖网络；`COMPANION_TEST_ASSETS=~/Applications/DSH-Assets npm run test:app` 也用它跑通。这不是代码回归，是环境限制。

### 留给 Codex 的可完善项

1. **导入包的语义校验偏薄**：目前只校验结构与被引用文件是否齐全，没有校验 `model3.json` 里的动作/表情参数是否越界，也没有对纹理分辨率做限制。第三方来源的包可以在这一层再收紧。
2. **导入的第三方角色没有表情映射**：导出的包带 `emotionMap`，但外部第三方包没有清单时回落成空 `emotionMap`，该角色不会有语义表情。可以考虑按表情文件名做保守推断，或在导入向导里让用户补一次映射。
3. **窗口只做了增删查改的最小交互**：没有做角色预览图、排序、搜索、批量操作；删除也只有单角色。
4. **删除走废纸篓但没有恢复入口**：角色窗口与存储管理窗口都只入废纸篓，没有从废纸篓恢复角色的路径。
5. `release/` 里还留着 3.7.3–3.7.8 的历史 zip（约 2.1 GB），其中 3.7.3/3.7.4/3.7.7 在 GitHub 上没有对应 Release、删了不可恢复，所以本轮没有动；需要清理时由用户决定。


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

0. **先接当前这摊**：3.8.0 的角色管理窗口已实现、已验证、已部署，改动**未提交**留在工作区（清单见「当前任务 → 工作区现状」）。Codex 接续时先读那一节，再按「留给 Codex 的可完善项」继续；**提交与否由用户决定**，不要自行 `git add -A`。
1. **后续发版时同步 npm 与 tap**：版本号与 `CHANGELOG.md` 更新后推送到 `main` 即自动构建并发布；`publish-npm` 会在 Release 之后自动发 npm 包（走 OIDC，仓库无凭据），`Update the Homebrew tap` 会用部署密钥直接推 cask，两者都无需人工操作。若只想补发 npm（例如改了 `npm/` 目录），在 Actions 的 Release 页手动运行并勾选 `npm_only`，不需要 macOS 构建机。若 npm 网页上的 Trusted Publisher 登记被误删，npm 发布会失败；重建入口是包设置页的 Trusted Publisher 区域，填 `shadeyang` / `dsh-companion` / `release.yml`。
2. 后续发版：更新根目录与 `desktop/package.json` 的版本号及 `CHANGELOG.md`，提交并推送到 `main` 即自动构建并发布；只有需要重建已发布版本时才推送 `v<版本>` 标签。当前自动构建为 ad-hoc 签名、未公证；若需公证版本，按安装指南维护者章节在本机用 Developer ID 签名并公证后替换 Release 资产并更新说明。
3. 首次自动发布时，`.github/workflows/ci.yml` 在 4d78de5 上的 `test` 作业因 GitHub macOS arm64 运行器容量不足排队 15 分钟后被取消（同提交在 Release 工作流的测试已通过）；已把 CI 与 Release 的测试作业改到 `ubuntu-latest`（提交 `71634d0`，CI 通过；Release `plan` 检测到 v3.7.5 已发布并跳过构建）。若后续 CI 失败，先看是否是依赖或脚本问题，macOS 排队只影响 `build` 作业。
4. 真机长时间复测：在机器持续高负载时确认首句延迟可接受、句中不再出现停顿；如仍有抖动，调整 `speechBuffer()` 的 `estimate * 1.15` 与 6.4 秒上限，并补对应测试。
5. 观察真实访客会话：确认 Read Only 拒绝话术自然、不出现授权卡，且不影响只读查询。
6. 天气目前默认不启用；如需接入，在状态栏城市设置中复用现有配置，不要把聊天记录或精确定位发给天气服务。

## 接续方式

- 从 Codex 接续到 WorkBuddy：用 WarmPass 读取本仓库的 Codex 会话摘要（`warmpass_peek` → `warmpass_pull`），再读本文件确认最新状态。
- 从 WorkBuddy 接续到 Codex：在 Codex 中打开本仓库后，先读本文件，再按「下一步」继续；WarmPass 目前不收录 WorkBuddy 会话，因此以本文件为准。
- 切换前请把「当前状态」和「下一步」改成你离开时的真实进度，并注明更新时间。
