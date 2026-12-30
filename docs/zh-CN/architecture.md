[首页](../../README.md) › [安装与构建](install.md) · [使用指南](usage.md) · **架构设计** · [English](../en/architecture.md)

# DSH Companion 的运行架构

桌宠是交互入口。DSH 负责模型调用、会话和工具执行。即使 DSH 桌面窗口已关闭，Companion 仍会用官方安装包内的 CLI 启动独立 DSH 进程。桌面插件可用时，独立进程把会话操作交给它处理。

## 组件边界

```mermaid
flowchart TB
  UI["React · Live2D · 对话框"] <-->|IPC| Main["Electron 主进程<br/>菜单、资源与确认"]
  Main -->|启动和停止| Bridge["DSH CLI · companion 配置<br/>本机对话服务"]
  UI <-->|WebSocket| Bridge
  Bridge <-->|本机进程| Media["语音识别、合成与声纹"]
  Bridge -->|桌面端可用| Desktop["DSH 桌面插件<br/>固定工作区"]
  Bridge -->|桌面端离线| Local["独立 DSH Agent"]
  Desktop --> Session["DSH 会话和模型服务"]
  Local --> Session
  Session --> Provider["所选模型服务商"]
  Session --> Tools["DSH 工具和电脑操作"]
  Tools -. 审批请求 .-> Main
```

| 模块 | 职责与入口 |
| --- | --- |
| 桌面宿主 | [启动与资源](../../desktop/src/main/portable.ts)、[菜单](../../desktop/src/main/menu-manager.ts)、[审批窗口](../../desktop/src/main/tool-approval.ts)。主进程管理窗口、系统权限与子进程。 |
| 渲染层 | [预加载接口](../../desktop/src/preload/index.ts)提供受限的主进程调用。[消息处理](../../desktop/src/renderer/src/services/websocket-handler.tsx)驱动 Live2D、字幕与音频队列。 |
| 服务与路由 | [宿主](../../portable/host.mjs)组装配置。[插件入口](../../plugin/index.mjs)启动回环服务。[Peer](../../plugin/peer.mjs)管理连接、说话人、轮次和打断。 |
| DSH 集成 | [桌面插件](../../integration/desktop.mjs)负责工作区与会话接入。[会话路由](../../plugin/agent.mjs)选择桌面或独立执行。[工具策略](../../plugin/system-tools.mjs)限制可用操作。 |
| 本机处理 | [语音工作进程](../../media/voice.mm)运行 sherpa-onnx。[语义检索](../../media/semantic.swift)使用 macOS Natural Language。[分身模块](../../plugin/soul.mjs)选择相关记忆与偏好。 |

## 启动与升级

1. Electron 在两个「应用程序」目录查找 DSH 和其中的 CLI，检查桌面用户配置。启动器准备默认角色并校验资源。
2. [配置安装器](../../portable/host.mjs)在 `~/.dsh/profiles/desktop/dsh-companion/<版本摘要>/` 写入插件模块。在 `cordis.patch.yml` 的 BEGIN/END 标记内登记插件，变更前保留备份。标记不完整时停止写入。
3. 以 `~/.dsh-companion/run/work` 为固定工作目录启动 `dsh --profile companion`。服务使用独立配置目录，并接入 DSH 的凭据和会话存储。桌宠不会改写官方 App 包。DSH 升级后仍应验证 CLI 路径、插件接口和会话兼容性。
4. 渲染层连接本机服务。语音模型独立准备，先支持文本交互。退出桌宠并停止服务时，主进程回收其启动的子进程。

## 一轮消息如何返回

```mermaid
sequenceDiagram
  participant UI as 桌宠
  participant P as 本机插件
  participant D as DSH
  participant V as 本地语音
  UI->>P: 输入文字或语音
  opt 文字输入通过校验并进入队列
    P-->>UI: 按提交 ID 确认接收，任务尚未完成
  end
  opt 语音输入
    P->>V: 识别语音与可选声纹
    V-->>P: 转写和说话人结果
    break 声音太短或识别不清
      P-->>UI: 仅显示提示气泡，保留原任务与播报
    end
  end
  P-->>UI: 回显本轮输入
  P->>D: 会话 ID、模型、角色和用户请求
  loop 模型生成和工具调用
    D-->>P: 可见文字、工具进度或审批状态
    P-->>UI: 字幕片段与进度气泡
    opt 有可朗读的片段
      P->>V: 规范化文本并分段合成
      V-->>P: 音频
      P-->>UI: 音频与表情时间点
      UI-->>P: 播放消费确认
    end
  end
  D-->>P: 本轮完成
  P-->>UI: 结束信号，等播放队列排空
```

- [语音片段检测](../../desktop/src/renderer/src/utils/speech-segment.ts)累计有效人声，排除回声和前后静音。约 250 毫秒是第一道时长门槛，连续性和置信度也需要达标。[本机输入检查](../../plugin/speech-input.mjs)再过滤嘶声、削波、持续单音、无效转写和难以区分的声纹。语音识别与合成使用独立进程。只有通过检查才会提交新一轮并打断旧播报。关闭麦克风、切换会话或发送文字会取消仍在识别的输入。
- [桌面连接](../../plugin/desktop-client.mjs)通过本机 Unix 套接字发出请求，检查工作区与连接信息，用逐行 JSON 返回文字增量和状态。仅在桌面端不存在或连接建立前确认其离线时，才转交独立 Agent。已提交的请求发生断连时不会自动重发，避免同一工具执行两次。
- [会话执行](../../plugin/turn.mjs)将可见回答送入[语音流](../../plugin/voice.mjs)，推理与内部事件留在 DSH。[播放进度](../../desktop/src/renderer/src/utils/spoken-turn.ts)按流与片段编号更新，允许字幕预读最多三个可读字符。[音频管理](../../desktop/src/renderer/src/utils/audio-manager.ts)按实际播放更新口型，打断后停止旧音频。
- [自然语音进程](../../plugin/natural.mjs)只通过本机管道接收文本，使用[离线 MLX 推理](../../media/natural.py)。播放器按同一个音频时钟调度每句的连续音频块，打断时停止全部预排音频。每句仅回执一次。模型与运行环境由[资源管理器](../../portable/natural.mjs)校验、试运行后启用。
- [超时策略](../../plugin/turn-timeout.mjs)按有效事件刷新。模型无进展 3 分钟、工具或审批无进展 6 分钟会终止该轮，整轮上限 30 分钟。工具自身的审批期限可能更短。进度气泡与连接保活不会重置这些期限。

## 桌面端与独立模式

| 行为 | DSH 桌面端已连接 | 桌面端离线 |
| --- | --- | --- |
| 模型发现 | 从桌面插件获取服务商和模型 | 由独立配置加载可用模型，[适配器](../../portable/providers.mjs)只采纳支持的服务商字段，不复制内联密钥或自定义请求头 |
| 会话 | 在固定工作区关联、创建与恢复 DSH 会话 | 通过同一 DSH 存储创建或恢复会话，轮次结束后释放句柄 |
| 工具 | 依赖 DSH 已提供的工具与应用授权 | 受独立运行时能力限制，依赖桌面端的电脑操作可能不可用 |

DSH 保存会话上下文。`run/history/` 是桌宠历史面板使用的本地视图。当前面板内容自动清空不会删除历史。切换说话人时按会话归属选择上下文，声纹匹配和文字身份均不构成系统身份认证。

桌面端未运行时，Companion 继续使用已安装的 DSH CLI。独立配置的 `attachment-local` 使用 `~/.dsh` 作为附件根目录，与桌面端共享 `attachments/v1` 中的对象和相关图片缓存。独立服务的 `DSH_HOME` 仍为 `~/.dsh-companion/run/dsh`。迁移带图片或文件的会话时应同时备份 `~/.dsh/sessions` 与 `~/.dsh/attachments`。若附件已被删除，需恢复对应附件或新建会话。此设置不会启用仅限桌面端的工具或服务商。

## 本机对话历史

1. [会话插件](../../plugin/peer.mjs)在收到输入时记录已解析的身份。保存到 [本机历史](../../plugin/agent.mjs) 的说话人信息只含角色、识别方式、名字和称呼。历史窗口无需读取声纹向量。
2. [历史读取模块](../../portable/conversations.mjs)按归档状态读取 `run/history/`。旧记录如果缺少模型信息，可以从同一 DSH 会话的本地事件中补充时间和模型。无法确认的身份保持未知。无法读取的文件会跳过并计数。
3. [历史窗口](../../desktop/src/main/history.ts)通过[主进程接口](../../portable/history-panel.mjs)维护所选归档范围的内存索引。收到 `history-saved` 后只重读对应会话。[历史页面](../../portable/history.html)通过[预加载脚本](../../portable/history-preload.cjs)分页请求摘要和正文，按完整会话 ID 定位。搜索覆盖尚未显示的记录。字号保存在桌宠的浏览器配置中。查询不调用模型，也不改变 DSH 当前会话或群聊记忆。
4. 主动问候走推送流程。历史窗口打开期间监听 `run/proactive-state.json`，在未归档范围内按送达时间合并 `recent` 和 `log` 中的送达记录。复制时主进程校验会话版本，按所选范围提取内容并写入系统剪贴板。

## 主动交流和成长

[调度器](../../plugin/schedule.mjs)在本人空闲且客户端在线时触发[选题](../../plugin/initiative.mjs)。它结合时间、活动状态、过滤后的近期片段、当时的情绪、稳定偏好和可选天气，每轮最多生成两次。生成失败按 5、15、30、60、120 分钟退避，跨重启生效。按轮次处理客户端回执。语音问候等待播放完成，仅文字问候等待实际展示，每轮最多增加一次当日计数。本人近期十条保存在本机用于去重。成员与访客需显式开启，只用公共话题，独立在内存去重。十分钟内同一会话可接续最新问候。生成期间会重新检查输入、身份、模型、记忆版本和安静时段。

[后台请求](../../plugin/auxiliary.mjs)使用当前 DSH 模型。桌面插件通过已认证的本地连接接收请求，独立模式直接调用同一方法。问候和回顾均不创建代理会话、不给模型工具。模型不可用时跳过。天气仅在手动选择城市后查询，缓存二十分钟。

[回顾](../../plugin/reflection.mjs)从筛选后的本人事件中提取原文片段。普通聊天和符合条件的公开知识问答可留下待核实笔记，工具原始输出和审批过程不进入笔记。首次升级可补查固定工作区未归档的本人历史，导入标记会阻止旧历史回填。[成长规则](../../plugin/learning.mjs)只接受预设习惯和有效证据，按不同会话计数，最多同时生效三项。隐藏证据后重新计算。自动回顾成功后至少间隔两小时，失败后至少间隔半小时。

[语音管线](../../plugin/voice.mjs)将同一句里的表情标记转换为播放位置。Serena 按语意合成，逐渐调整音量。合成较慢时在第一段播放前累积音频，减少中途停顿。客户端按实际播放进度更新表情，同轮至少间隔 1.8 秒，连续到达的候选只保留最新一项。

[权限策略](../../plugin/system-tools.mjs)优先读取当前 DSH 会话档位。Read Only 在请求审批前拒绝需授权的工具，保留系统概览和原本无须确认的受支持读取。审批桥与桌宠确认框也会检查只读档位。其他档位仍按下述规则处理。

## 字幕、存储管理与多音字

- **单行字幕**。[播放进度](../../desktop/src/renderer/src/utils/spoken-turn.ts)在播放时维护 `captionAt` 与当前句进度；[字幕轨道](../../desktop/src/renderer/src/utils/caption-track.ts)把音频片段偏移映射回 Markdown 原文位置，[字幕行](../../desktop/src/renderer/src/components/electron/caption-line.tsx)按实际字宽判断是否溢出，只有超出可用宽度的当前句才随播放左移。一段音频包含多句时也按句切换。没有逐句播放进度时，字幕行按文字宽度自动滚动，分段追加时保留位置。手动回看会暂停自动滚动，到达末尾后继续跟随新内容。字幕开关和整组显隐保存在本地偏好中；本轮提问出现、字幕更新或滚动后五分钟没有变化时，只隐藏提问和回复，不清空输入框、草稿、麦克风或历史。
- **存储管理**。[资源模块](../../portable/storage.mjs)只枚举可重新下载的公共资源，并按 `manifest` 核对文件集合与占用。主进程在打开窗口、复核选择和移入废纸篓前重新检查资源状态与使用中标记；清理通过系统废纸篓完成，不直接删除文件。移入废纸篓的路径与目录指纹记在 `run/trash.json`，窗口底部的回收站据此从系统废纸篓找回。`voice/removed.json` 记录用户已移除的语音输入与轻量播报，常规启动和更新不会自动恢复，直到在存储管理中重新下载。个人角色、对话、人格、记忆、声纹档案、授权与回滚备份不在清理范围内。
- **多音字提示**。[读音模块](../../plugin/pronunciation.mjs)在合成前根据上下文生成只影响发音的本地提示；MeloTTS 还使用分词和离线词典，Serena 和 Vivian 仅对少量明确用语提示读音。流式分段会尽量保留多音字前后的词，避免同一个词被拆进两次合成请求。字幕、历史和模型输入仍使用原文，整个过程不联网。
- **英文播报**由 [MeloTTS 本地进程](../../media/voice.mm)处理。[英文读音模块](../../media/english.h)优先匹配技术词、缩写和现有词典，再尝试复合词拆分和拼写估读。加载时通过匿名临时文件给词典补充音素和重音映射，加载完成即关闭。下载的资源保持原样。临时文件不可用时回退到原词典。发音转换在分段后进行，字幕、历史和表情时间仍使用原文。

## 角色管理与重启恢复

### 预览与选择

[角色窗口](../../desktop/src/main/characters.ts)负责校验并依次执行下载、导入、导出、切换与删除请求。每次操作完成或取消后刷新列表。[预览入口](../../desktop/src/renderer/src/preview/index.ts)独立打包为 `out/preview/preview.js`，加载 Cubism Core 后从本机资源服务读取模型。预览按画布比例适配模型，支持缩放、拖动和复位。预览不建立聊天连接，也不写入角色选择。

| 事件 | 处理 |
| --- | --- |
| 角色管理中点击「切换」 | [主进程](../../desktop/src/main/portable.ts)先保存角色名，再通知渲染窗口切换。 |
| 状态栏切换角色 | [会话服务](../../plugin/peer.mjs)按已安装角色清单核对文件名，切换后写入相同的选择记录。 |
| 启动或重连 | [渲染客户端](../../desktop/src/renderer/src/services/websocket-service.tsx)通过 `/client-ws?resume=1` 请求恢复。[服务入口](../../plugin/index.mjs)保留流式播放，并兼容旧客户端显式传入的 `?pet=`。 |
| 恢复失败 | 服务先匹配已安装角色的完整名称。记录缺失、损坏或角色不可用时，优先使用已安装的 `mianyin`，否则使用第一个可用模型。 |

[角色记录模块](../../plugin/expressions.mjs)使用独立临时文件和原子重命名更新 `run/active-pet.json`。角色名无需经过 URL 的字符限制，旧浏览器缓存也不会覆盖选择。查看[使用指南中的窗口示例](usage.md#角色管理)。

### 表情与动作组

[角色清单](../../portable/characters.mjs)从 `model3.json` 读取表情和动作组，生成 `model_dict.json`。聊天优先使用角色的表情名，占位名可沿用情绪别名。只有动作组的角色也能使用动作标签。[语音模块](../../plugin/voice.mjs)生成 `actions.motions` 和按播放进度触发的 `actions.motion_cues`。字幕、朗读与群聊记忆会去掉标签。空闲动作优先取 `Idle`，然后匹配待机相关名称，最后取第一个非空组。

### 导入与校验

[角色包模块](../../portable/character-package.mjs)用纯 Node 的 zip 读写实现打包与校验：导入前检查目录结构、模型定义、被引用的纹理与动作文件、扩展名白名单和体积上限，并核对模型参数（表情权重、动作速度与淡入淡出、动作目标）与纹理分辨率是否越界。导入接受中文等非 ASCII 目录名和模型文件名与目录名不同的包，动作组名与表情名一样接受任意文字（1–64 字），还原被按 CP437 错解的 ZIP 文件名，跳过说明文本等不支持的文件；模型定义里没有列出的 `.exp3.json` 自动登记为表情。导出与导入都会先用 `normalizeModelSpec` 把越界参数修正到可用范围（表情权重与动作速度钳到区间、动作目标归为 `Any`），再把修正后的配置写进角色包；本来没问题的模型保持原文件不变。没有表情清单的第三方角色按表情名保守推断情绪别名。导入的角色登记在 `assets/imported-models.json` 并并入 `assets/model_dict.json`，因此重启后仍可选中。

## 会话权限与群聊记忆

[菜单栏](../../desktop/src/main/management.ts)约每三秒读取一次需要令牌的 `/health`。服务优先查询桌面插件，桌面端离线时使用独立运行时。[权限模块](../../plugin/access.mjs)将 DSH `permissionPresets.names` 与支持的三个档位取交集。只有匹配当前会话和工作区的活动 Agent 才能提供「当前」值。没有活动 Agent 时，界面区分上次已核实的值与下轮默认值。

[说话人映射](../../plugin/speakers.mjs)将会话归到本人、已登记成员或访客。每轮提交前，插件核对工作区、会话和空闲状态，必要时调用 `set`，再用 `current` 核实结果。档位不可用或读回不一致时，该轮停止。Full Access 同时要求当前角色的默认设置与 DSH 实际档位均为该值。此时插件沿用 DSH 的工具决定，不另造审批请求。桌宠发起的电脑操作会自动回答 DSH 对应用与键鼠的会话级请求。原有拒绝和系统权限保持有效。

[会话授权](../../desktop/src/main/tool-approval.ts)只保存在桌宠主进程的内存中。普通工具的 DSH 接口仅接受单次批准。[审批桥](../../plugin/approval-bridge.mjs)核对当前桌宠轮次、工具调用与审批事件。首次选择「当前会话允许」后，只有对应的 `approval/decided` 返回 `allowed-once` 才会记住授权。后续请求仍逐条写入 DSH 审批记录。作用范围包括工作目录、会话、说话人、权限档位、请求的权限、工具和审批来源。无法完整展示的 DSH 请求交回桌面端。应用与键鼠的原生授权单独处理。

[群聊记忆](../../plugin/group-memory.mjs)由[会话事件](../../plugin/soul.mjs)驱动。轮次必须只有一条用户纯文本、有可见回复且正常结束。排除工具、审批、混合输入和敏感内容。桌面插件在共享开启时启动，会对固定工作区内未归档的 Companion 会话进行一次[历史回填](../../plugin/moments.mjs)。成功后记录计数，保留旧版索引以支持回滚。历史和实时消息都可以保存最长 150 个字符的发言及单独筛选的回复。隐藏的分身条目按原消息标识排除。

本机保留最近 240 条共享记录。每轮选最近 6 条和最多 5 条与问题相关的旧记录，按时间顺序提供给模型。群聊上下文包含说话人称呼，与私人分身记忆分开检索。内容筛选有局限，不能保证移除全部隐私信息。[回归测试](../../tests/group-access.test.mjs)覆盖角色切换、菜单刷新、延迟生效、群聊筛选和重启后的偏好。

[声纹识别](../../plugin/speakers.mjs)先比较主声纹和候选差距，再用短句、登记样本和用户主动补录的日常语音交叉核对临界匹配。旧档案可继续使用。新登记会在本机加密保存三段独立特征和平均特征。普通对话不会自动修改声纹。

## 数据路径与信任边界

以下相对路径以 `~/.dsh-companion/` 为根。

| 位置 | 用途 |
| --- | --- |
| `run/work/`、`run/history/` | 固定工作区与桌宠侧会话视图 |
| `run/dsh/profiles/companion/` | 独立 DSH 配置及到应用内插件的链接 |
| `run/chat-model.json`、`run/tool-approval.json`、`run/computer-approval.json` | 模型和两组独立的授权偏好 |
| `run/access.json`、`run/speaker-sessions/` | 三类身份的权限默认值、共享开关及会话与成员的对应关系 |
| `run/group-memory-v2/`、`run/group-index.v2.json` | 群聊发言、回复、事件类型和历史扫描计数。独立于分身导出。 |
| `run/nuannuan/`、`speakers.json` | 可选分身、记忆与说话人登记信息。声纹特征加密保存。 |
| `assets/`、`voice/`、`downloads.json` | 角色、语音资源、已移除语音资源标记 `voice/removed.json`、镜像与发布仓库设置 |
| `backups/`、`run/server.log` | 配置和分身备份、服务诊断日志，均应保密 |

- **连接与审批**。服务默认绑定 `127.0.0.1:12493`，WebSocket 会校验本机令牌。[审批桥](../../plugin/approval-bridge.mjs)使用单独的套接字和密钥把决策交给主进程。普通工具与[电脑操作](../../plugin/computer-consent.mjs)分别检查授权。固定工作目录不限制已获准命令能够访问的全部路径。
- **记忆与语音**。分身启用时，[本地检索](../../plugin/semantic.mjs)使用简体中文词向量和可用的句向量辅助排序。适用的片段、称呼、转写和工具结果可能发往模型。[导出](../../portable/identity.mjs)使用 scrypt 派生密钥和 AES-256-GCM 保护备份。导出加密不代表所有运行数据都已加密。
- **资源与版本**。[角色清单](../../portable/characters.json)锁定上游提交、大小和哈希。[语音资源](../../portable/resources.mjs)校验并试运行模型后再替换。声纹模型锁定版本。[应用更新](../../portable/channel.mjs)单独查询 GitHub 正式发布。

## 修改后的验证

在已构建的源码目录运行 `npm test` 检查协议、授权、分身、语音、多音字提示、字幕轨道和存储清理。`npm run test:app` 检查隔离服务、资源与重启。`npm run test:desktop` 还会加载 Mao、Haru、语音活动检测、单行字幕排版和存储管理复核。模拟麦克风测试不覆盖真实输入设备、服务商登录或 macOS 授权。最后按照[使用指南](usage.md)核对实际会话和语音。
