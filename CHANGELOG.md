# 更新记录

## 3.11.4 · 2026-12-31

- 在桌宠对话框内选日期、填写时分。跟随焦点模式下，创建约定和改期时操作日历不会再让对话框隐藏。
- 修复新会话里先建约定、再从到期气泡回复时可能出现的服务错误。重新查看历史时保留本人输入的答案。
- 右键「开始专注」依次提供 5 分钟、15 分钟、30 分钟、1 小时和自定义时长。自定义时长在独立弹窗中设置，到期后可从休息气泡继续或结束专注。

## 3.11.3 · 2026-12-31

- 本人选择个人列表并确认后，可将一次性提醒和到期闹钟写入 macOS「提醒事项」。回读核对成功后显示已添加。到期通知由系统调度，受通知设置和专注模式影响。
- 约定到期时只显示气泡，可选「回复」「改天」「结束」「忽略」。点「回复」后，约定问句单独显示在输入框上方。输入框留给本人填写答案，避免误发原问句。

## 3.11.2 · 2026-12-31

- 在悬浮框和窗口中粘贴、拖入一张静态 PNG 或 JPEG，或主动框选截图。使用 macOS Vision 本机识字，校对后只发送问题和保留的文字。原图发送尚未开放。
- 本人明确要求「再问我」后，可确认、改期或取消应用内约定。到点仅在应用运行且本人可见时展示问句。系统提醒写入从 3.11.3 起提供。
- 右键开始专注，支持自选时长、暂停和继续。锁屏或睡眠时暂停，需手动继续。专注期间暂缓主动问候，保留任务和授权提示。

## 3.9.6 · 2026-12-30

- 任务面板新增「待核对」。断线重连后仅查询状态，不会自动重发请求。能确认对应轮次时可直接打开历史记录，收到回复仍需核实实际操作结果。
- 本人最近 8 条任务可跨重启核对，随对应历史清理。成员与访客的任务只保留在当前会话内。
- 隐藏桌宠时，菜单栏猫咪会提示待处理的授权和新出现的待核对任务。查看待核对项后清除提示，保留任务状态。
- 桌宠与本机服务的连接独立于浏览器网络会话。唤醒后优先沿用可用的连接，避免浏览器清理连接时中断正在执行的任务。休眠期间远端请求仍可能断开或超时。

## 3.9.5 · 2026-12-30

- 桌宠可见时保持原生分辨率和最高 60 帧/秒。减少每帧重复提交、内存分配和位置轮询，隐藏时暂停主动问候心跳。
- 开启语音会话时预载识别模型。最后一个会话关闭且识别队列清空后，闲置 10 分钟释放模型。音频输出空闲 1 分钟后暂停，下次播放自动恢复。
- 减少重复读取说话人显示信息与语音偏好，连接稳定且空闲时将状态栏自检间隔从 3 秒延长至 12 秒。唤醒和手动自检仍立即执行。

## 3.9.4 · 2026-12-30

- 桌宠可见时，待机、休息与交互使用相同帧率，最高 60 帧/秒。隐藏、最小化、锁屏和睡眠时暂停 Live2D 绘制，解锁且桌宠可见时立即恢复。
- 轻量语音与自然语音均在连续闲置 10 分钟后释放模型。下一轮需要朗读时重新加载，首句可能稍晚开始。
- 系统唤醒时检查桌宠连接。状态栏「管理对话服务」支持手动自检、单独重启语音合成或识别，并显示最近一次语音生成耗时和首句起播延迟。
- 可在本机导出最近 60 次状态变化的脱敏诊断日志，仅记录版本、相对时间、服务状态、计数和耗时。

## 3.9.3 · 2026-12-30

本次发布包含 3.9.2 的私人记忆管理、群聊摘录清理和桌宠任务栏改进。

- 桌宠右键菜单保留麦克风、停止朗读、中断任务、历史、对话框和隐藏桌宠。状态栏按用途分组，顶部可换模型，「桌宠与窗口」可换角色，「语音与朗读」与「主动问候」分开显示。显示和隐藏桌宠只列出当前可用的操作。
- 双击桌宠即可输入消息。移除状态栏和右键菜单中重复的「快速聊天」入口，保留快捷键。角色预览仍可双击复位。
- 桌宠对话框新增「跟随焦点」。单击角色显示，点击外部收起，移动鼠标或用键盘切换窗口不影响显隐。角色可停在屏幕边缘，只在完全移出时自动拉回。
- 从状态栏直接打开全局快捷键设置，查看和启用各项快捷键。点击当前组合并按下新组合即可保存，支持恢复默认和冲突重试。
- 支持选屏、按显示器记住位置、拖到边缘吸附和恢复默认布局。断开显示器后，桌宠和对话框回到主屏。修复竖屏下角色缩放被覆盖的问题。

### English

This release includes the private memory controls, group memory cleanup and task bar changes from 3.9.2.

- The pet’s context menu keeps six actions for the microphone, speech, task interruption, history, chat visibility and hiding the pet. Switch models in the menu bar and find characters under 桌宠与窗口. Speech and greetings have separate menus. The menu shows either Show or Hide based on the current window state.
- Double-click the pet or use the quick chat shortcut to start typing. The duplicate quick chat menu items have been removed. Double-clicking a preview still resets it.
- Follow focus opens chat on a pet click and closes it on an outside click. Moving the pointer or switching windows with the keyboard leaves chat unchanged. Pets can stay partly offscreen and return automatically if moved completely out of view.
- Open global shortcut settings from the menu bar to view and enable individual shortcuts. Click a combination and press the new keys to save. Restore defaults or retry unavailable shortcuts in the same window.
- Choose a display, remember positions per display, snap to edges or reset the layout. Disconnecting the chosen display brings the pet and chat back to the primary screen. Portrait displays now preserve character zoom.

## 3.9.2 · 2026-12-30

- 本人可以按类型、重要标记和可见状态筛选分身记忆。更换角色外形沿用同一份记忆，导出会保留可见条目的重要标记。
- 支持纠正普通事件、隐藏、恢复和删除。说「忘掉关于折纸的记忆」会打开搜索结果，核对并确认后才会更改本机分身。原对话保留。
- 「分身与记忆 → 清理群聊记忆…」可单独清空共享摘录并停止旧会话回填。清理后共享开关保持原样，开启时仍可记录新内容。
- 成员与访客会话无法打开私人记忆、人格编辑和分身迁移窗口。切换身份或断开连接时会关闭已打开的管理窗口。
- 修复旧话题导致记忆管理窗口打不开的问题。与导出格式不兼容的话题可按「仅限本机」筛选。
- 桌宠对话框仅在本轮有工具调用或授权请求时显示任务栏，结果跟随回复自动隐藏。手动隐藏字幕不影响任务栏。

### English

- Owners can filter memories by type, star and visibility. Switching characters preserves memories. Exports keep stars on visible entries.
- Correct ordinary events, hide, restore or delete memories. A request to forget something opens a local search for review and confirmation. Original conversations stay intact.
- Clear group excerpts separately under 分身与记忆 → 清理群聊记忆…. Older sessions stop backfilling. If sharing remains enabled, new messages can still be recorded.
- Private memory, persona editing and migration windows are available only to the owner. They close when the active speaker changes or the connection drops.
- Older topics no longer block the memory manager. Filter by 仅限本机 to find topics incompatible with the export format.
- The pet’s task bar appears for tool calls or approval requests and disappears with the reply. Hiding captions manually keeps the task bar visible.

## 3.9.1 · 2026-12-30

- 桌宠模式下，点击气泡的「查看任务」打开对话框，顶部可展开当前对话最近 8 条任务。查看任务时保持原有的字幕显隐设置。角色右键菜单已移除「任务面板」，窗口模式仍使用右下角面板。
- 对话历史支持 Markdown 排版和搜索高亮，复制和导出保留原文。
- 工具报错会保留，收到回复后仍可核对。没有阶段信息时显示「执行中」，不估算百分比。
- 分别提示取消请求、中断、失败、连接断开和结果未知。长时间没有进展时可核对对话历史，也可单独中断任务。
- 从 3.8.9 升级还会获得 3.9.0 的主动问候改进，支持忙时避让、暂停和每日调用限额。任务或播报期间换装会等本轮结束，原会话继续保留。
- 使用固定签名从源码构建时，重装后可复用加密声纹缓存。首次读取原档案可能需要授权。GitHub 自动构建的安装包使用临时签名，更新后仍可能出现钥匙串提示。

## 3.9.0 · 2026-12-29

- 主动问候会避开全屏、持续操作和任务执行。「今天不要打扰我」暂停到次日零点，「恢复问候」提前结束暂停，「以后工作时少打扰」保留为本人偏好。
- 可根据回复、忽略和提前停止朗读的情况暂时放慢节奏、缩短问候。问候选题会避开最近四次聊过的主题。
- 每日模型调用和实际送达分别限额，默认 6 次调用、3 次送达。问候记录显示两项用量、暂停期限和重试条件。
- 对「下午三点提醒我」等明确的定时请求，当前会说明未创建提醒。
- 任务或播报期间选择其他外形，会在本轮结束后切换，继续使用原会话。

## 3.8.9 · 2026-12-29

- 打开「查询对话历史…」后，新消息保存时自动更新，保留当前筛选、选中会话和阅读位置。仍可手动刷新。
- 会话列表和正文分别分页。搜索覆盖当前归档范围内的所有会话，可直接跳到其他页的匹配轮次。
- 支持复制单条输入、单条回复、本轮、当前会话的命中轮次或整段会话，也可将整段会话导出为 Markdown 文件。
- 修复历史窗口复制失败。选择「未归档」→「主动问候」可查看近期已送达的问候。缺少正文时只显示送达时间。
- 修复桌宠和角色预览中点击部位后偶发的姿势跳变。临时表情逐渐淡出，动作结束后直接衔接待机。

## 3.8.8 · 2026-12-29

- 聊天按短语组合表情与动作，每轮不限次数。朗读时跟随语音进度，仅文字模式按分段依次播放。
- 桌宠和角色预览支持分区点击。在「角色管理…」中勾选「显示区域」即可尝试。打开「区域与动作」可框选部位、试播并保存点击反馈与聊天动作。
- 桌宠有多个可用待机动作时会避开上一次动作。三分钟没有互动后逐渐低头休息，靠近桌宠或开始输入即可唤醒。视线平滑跟随鼠标，停留或移开后回正。
- 输入、倾听、思考、执行、朗读和完成时增加轻微姿态变化。反馈由本地事件驱动，优先播放回复指定的动作。切换外形仍共用人格、记忆和语音设置。
- 修复首次安装或下载新外形后动作映射未及时生效，以及最后一个动作文件加载失败时外形可能无法显示的问题。缺少待机组时沿用可用动作，没有动作时保留基础姿态。

### English

- Chat pairs expressions and gestures with phrases, with no per-reply limit. Gestures follow audio playback or appear in sequence in text-only mode.
- Click body regions on the pet or enable 显示区域 in the character preview. Open 区域与动作 to draw regions, try motions and save bindings for clicks and chat gestures.
- Pets with multiple idle motions avoid immediate repeats. After three minutes without interaction, the pet gradually lowers its head to rest. Move over the pet or start typing to wake it. Its gaze settles back to center when the pointer stops or leaves.
- Subtle poses follow typing, listening, thinking, tool use, playback and completion. These local cues yield to explicit reply motions. Switching appearances preserves personality, memory and voice settings.
- Fixed missing motion mappings on first install and after character downloads. Fixed a loading stall when the last motion file fails. Models without an idle group use available motions or keep their base pose.

## 3.8.7 · 2026-12-28

- 从 v3.8.5 升级也会获得 v3.8.6 的发送保护。未确认时保留草稿，请先核对会话再重试。
- 长回复可单独停止本轮朗读，文字与工具任务继续。需要取消任务时使用“中断任务”，已执行的操作不会撤销。
- 桌宠右键“朗读设置”仅保留停止本轮朗读、仅文字和临时静音。状态栏“语音与主动交流”保留这三项，并按音色与播放、语音输入与声纹、主动问候分组。临时静音重启后仍有效，到期恢复原设置。
- 修复仅文字模式下单行字幕停在开头的问题。长回复自动滚动，可用滚轮或触控板回看。
- 语音问候播完、仅文字问候实际显示后才计为送达，每轮只计一次。

### English

- Upgrading from v3.8.5 also includes the v3.8.6 message safeguards. Unconfirmed sends retain the draft. Check the conversation before retrying.
- Stop reading the current reply while text and tools continue. Interrupt task requests cancellation and cannot undo completed actions.
- Right-click the pet to stop reading, switch to text only or mute temporarily. The menu bar also groups playback, voice input and greeting settings. The mute survives restarts and expires automatically.
- Fixed single-line captions getting stuck in text-only mode. Long replies scroll automatically, with mouse wheel and trackpad support for reviewing earlier text.
- Greetings count once after playback finishes or a text-only reply is displayed.

## 3.8.6 · 2026-12-28

- 悬浮输入框和聊天窗口统一检查连接、模型和消息长度。等待本机服务确认时，连续回车或点击只提交一次，期间新写的内容会保留。
- 未发送或未收到确认时保留草稿，不自动重发。若提示任务可能已执行，请先核对会话。
- 隐藏暂不支持的摄像头、屏幕共享、图片参数和连接地址设置。

### English

- Both text inputs validate the connection, model and message length. Repeated submissions are ignored while awaiting local confirmation. New edits stay in the draft.
- Failed or unconfirmed sends keep the draft without automatic retries. Check the conversation before resending an unconfirmed message.
- Hid unsupported camera, screen sharing, image and connection settings.

## 3.8.5 · 2026-12-28

- 主动交流可选择保持安静，参考近期感受、明确的计划和回复节奏。说「我在忙」可暂停两小时，「我忙完了」可恢复。
- 定时问候增加一小时补发窗口。播报完成后才计次，失败会延迟重试。可调整每日上限和间隔，在「语音与主动交流 → 问候记录」查看结果。成员和访客的公共问候需单独开启。

### English

- The pet can stay quiet, follow up on a recent plan and adapt to earlier feelings and reply timing. Say 我在忙 to pause for two hours or 我忙完了 to resume.
- Daily greetings have a one-hour window. Confirmed playback counts toward the adjustable limit. Failures retry with increasing delays. Check 语音与主动交流 → 问候记录 for results. Generic greetings for other speakers are opt-in.

## 3.8.4 · 2026-12-28

- 修复重启应用或服务重连后，中文名及含空格、间隔号的角色被还原为默认角色的问题。桌宠和角色管理共用本机的角色选择记录。上次使用的角色已移除或记录损坏时，自动选择可用角色。
- 如果旧版已经重置了你的选择，请在「桌宠与窗口 → 角色管理…」里再点一次「切换」。单击角色名只会预览。

### English

- The pet and character manager now share one local selection. Restarting the app or reconnecting restores the last selected character, including names with Chinese characters, spaces or middle dots. A missing character or unreadable selection falls back to an installed model.
- If an earlier version reset your selection, open 桌宠与窗口 → 角色管理… and click 切换 (Switch) once more. Clicking a name only previews the character.

## 3.8.3 · 2026-12-25

动作组不再只是导入时被保留：预览区可以播放它们，聊天标签可以使用它们，缺少 `Idle` 组时也会自动选择空闲动作。

- **预览区列出动作组**。角色窗口预览区在表情列表下方新增动作组列表，点选某个动作组就会在当前模型上播放（`window.CompanionPreview.motion(group)`，`status().motion` 返回正在播放的组名）；模型动作还没加载完时会重试。角色状态行同时显示表情数与动作组数。
- **缺少 `Idle` 组时的空闲动作**。此前桌宠空闲时只会循环名为 `Idle` 的动作组，名称是中文或其他写法的模型（如 `01_待机呼吸`）会没有空闲动作；现在若没有 `Idle` 组，会按顺序选取名称含 idle / 待机 / 待機 / 待命 的动作组，没有匹配时使用第一个非空动作组。
- **动作组也作为聊天标签**。聊天提示除了角色表情名，还会列出角色的动作组标签（例如 `[01_待机呼吸]`）。动作标签表示一整段连续表演，解析后会作为 `actions.motions` 或按播放进度触发的 `actions.motion_cues` 发给桌宠播放，字幕、语音合成与群聊记忆都会去掉标签文本；提示同时要求一次回复最多使用一两个动作，不要每句插入动作，也不要与表情标签叠在同一位置。只提供动作组、没有表情列表的角色同样会得到动作标签提示。

### English

Motion groups are no longer only preserved on import: the preview can play them, chat tags can trigger them, and a character without an `Idle` group now gets an idle motion automatically.

- **Motion groups in the preview.** Under the expression list, the character preview lists the motion groups of the character; clicking one plays it on the current model (`window.CompanionPreview.motion(group)`, with `status().motion` reporting the playing group) and retries until the model motions finish loading. The character status line shows both the expression count and the motion group count.
- **Idle motion without an `Idle` group.** The pet used to loop only a motion group named `Idle` when idle, so models with Chinese or differently named groups (such as `01_待机呼吸`) had no idle motion. Without an `Idle` group it now picks a group whose name contains idle, 待机, 待機 or 待命, and otherwise falls back to the first non-empty motion group.
- **Motion groups as chat tags.** The chat prompt now lists the character's motion groups alongside its expression names (for example `[01_待机呼吸]`). A motion tag marks one continuous performance and is sent to the pet as `actions.motions` or as `actions.motion_cues` triggered by playback progress; captions, speech synthesis and group memory drop the tag text. The prompt asks for at most one or two motions per reply, not one in every sentence, and not stacked at the same position as an expression tag. A character with motion groups but no expression list still receives motion tag guidance.

## 3.8.2 · 2026-12-25

修复导入带中文动作组名的角色包时被误拒的问题。

- **中文动作组名可以导入**。角色包的 `model3.json` 里动作组名此前只允许英文字母、数字和下划线，像 `01_待机呼吸`、`02_挥手打招呼` 这样的中文动作组会被判「角色包的动作组名称无效」而拒绝整包；现在动作组名和表情名一样支持任意文字（1–64 字），导入与导出都会保留这些动作组。

### English

Fixes packages whose motion groups use non-ASCII names being rejected on import.

- **Motion group names may use any script.** Motion group names in a package's `model3.json` used to be limited to ASCII letters, digits and underscores, so Chinese groups such as `01_待机呼吸` or `02_挥手打招呼` failed with an invalid motion group name error and blocked the whole package. Motion group names now accept any script (1–64 characters) like expression names, and import and export keep those groups intact.

## 3.8.1 · 2026-12-25

本次发布补齐角色管理的交互与校验，并把删除的资源做成可恢复。

- **导入校验与模型配置修正**。角色包导入前会核对目录结构、模型文件与纹理尺寸：缺失或不合规的结构、非 Cubism 3 模型、纹理超过 8192×8192 时直接拒绝；越界的表情权重、动作速度、淡入淡出与动作目标会先修正到可用范围并写回。导出同样先修正，不会产出坏包。
- **角色包兼容性**。导入时支持中文等非 ASCII 的角色目录名，也支持模型文件名与目录名不同的包（例如目录「示例·小猫A」里的「示例模型.model3.json」）；文件名被按 CP437 错解的 ZIP 会自动还原，压缩包里的说明文本、网址快捷方式等无关文件会被忽略，没有写进 model3.json 的 `.exp3.json` 会自动登记为角色表情。
- **窗口内实时预览**。角色窗口右侧是 Live2D 预览区：选中已安装的角色就会在窗口里直接演出它本人的动作，点击模型还会触发动作，缩略图不再出现。预览区占满右侧整栏，预览按每个模型自己的比例缩放填满画面，不会切掉身体；没装到本机的角色显示空舞台而不是上一个模型。预览只读取本机模型文件，不接入桌宠会话，不会顶掉正在进行的对话。
- **角色窗口**。列表按来源分组（公共角色、本机角色，私人角色与本地导入归为一类），可按名称搜索，按名称、体积、文件数或来源排序；勾选多个角色后可批量删除，或批量导出到指定目录。正在使用的角色会标出「使用中」，切换后标记跟着切换后的角色走。
- **对话表情标签跟着角色走**。聊天提示与桌宠动作直接使用当前角色自己的表情名（例如「黑白猫咪」的 love、shy、cry、stars，或「mianyin」的「帽子」「星星眼」），不再是固定的八种情绪；表情名是 exp_01 这类占位名的模型沿用角色自带的情绪别名。
- **导出时修正模型配置**。真实模型的表情权重、动作速度与目标常常超出规范，之前导出会直接失败。现在导出与导入都会把这些值修正到可用范围，并把修正后的模型配置写进角色包；本来没问题的模型保持原样。
- **私人角色也能删除**。私人角色与公共角色一样提供删除入口，删除前会再次确认；删除后进入系统废纸篓，仍可在回收站恢复。
- **回收站**。删除的角色与资源仍在系统废纸篓里，同时在窗口底部记一笔，可以直接恢复。清空废纸篓后条目会留在列表里，但恢复会提示找不到。
- **导入后窗口不再失去响应**。在导入对话框里取消、或者在同名确认里选择「取消」，窗口之前会一直停在「正在处理…」，任何按钮都点不动，必须重开角色管理才能继续。现在每个动作都会得到回应：取消只是回到列表，进行中的操作也会接着排队，不会被丢掉。
- **预览区可点选表情**。预览区下方列出当前角色支持的表情，点一下就在预览里演出该表情；预览画布按剩余空间缩放并保持在表情列表上方，不会遮住按钮。预览支持滚轮以指针为中心缩放、拖动平移，标题栏的「−」「＋」「复位」按钮或双击模型可复位到完整画面，方便放大查看具体表情与动作。聊天提示里的标签与预览列表来自同一份角色表情清单。

### English

This release completes the character window and tightens package validation, and makes removed items recoverable.

- **Import checks and model correction.** A character package is checked for layout, model files and texture sizes before it is installed: missing or invalid structure, a non-Cubism 3 model, or a texture larger than 8192×8192 is rejected; an expression weight, motion speed or fade, or motion target outside its range is brought into a usable range first and written back. Export does the same, so a broken package cannot be produced.
- **Package compatibility.** Imports accept non-ASCII character folder names and packages whose model file is not named after its folder, such as 示例模型.model3.json inside 示例·小猫A; ZIP names that were decoded as CP437 are repaired, unrelated files such as readme text or website shortcuts are left out, and `.exp3.json` files that model3.json does not list are registered as expressions of the character.
- **Live preview in the window.** The character window now carries a Live2D stage on the right: picking an installed character performs it in the window, and clicking the model triggers a motion. The still thumbnails are gone. The stage fills the whole right column and each model is scaled to fill it by its own proportions, so nothing is cut off, and a character that is not installed shows an empty stage instead of the previous model. The preview only reads the model files on this device and never joins the pet session, so it cannot take over a running conversation.
- **Character window.** The list is grouped by source — public characters and local characters, with private and imported characters under one heading — and can be searched by name or sorted by name, size, file count or source; tick several characters to delete or export them in one go, with the export going to a folder you pick. The character in use is marked as such, and the mark follows the character that was switched to.
- **Chat tags follow the character.** The chat prompt and the pet use the current character's own expression names (for example love, shy, cry or stars for 黑白猫咪, or 帽子 and 星星眼 for mianyin) instead of a fixed set of eight emotions; models whose expression names are placeholders such as exp_01 keep the emotion aliases they ship with.
- **Exports carry a corrected model configuration.** Real models often carry expression weights, motion speeds or targets outside the accepted range, and exporting them used to fail outright. Export and import now bring those values into a usable range and write the corrected configuration into the package; a model that was already fine keeps its own file.
- **Private characters can be removed.** A private character offers the same removal entry as a public one, asks for confirmation first, and ends up in the system trash where it can still be restored.
- **Recycle bin.** A removed character or resource stays in the system Trash and is recorded at the bottom of the window, where it can be restored. After the Trash is emptied the entry remains in the list, but restoring reports that the item is gone.
- **The window stays usable after an import.** Cancelling the file dialog, or choosing 取消 in the name-conflict prompt, used to leave the window stuck on 正在处理… with every button dead until the character manager was reopened. Every action is now answered: cancelling simply returns to the list, and an action that arrives while another one runs waits its turn instead of being dropped.
- **Expressions in the preview.** The stage lists the expressions the selected character supports; clicking one performs it in the preview. The preview canvas scales to the remaining space and stays above the expression list, so the model never covers the buttons. The preview zooms around the pointer with the wheel and pans when dragged; the −, + and 复位 buttons beside the title or a double-click on the model return to the fitted view, so a specific expression or motion can be inspected up close. The tags in the chat prompt and the list under the preview come from the same expression set of the character.

## 3.8.0 · 2026-12-24

本次发布把角色相关操作合并为一个「角色管理」窗口，并支持本机角色的导入与导出。

- **角色管理窗口**。状态栏「桌宠与窗口 → 角色管理…」打开一个窗口，列出公共角色与本机导入的角色。公共角色可下载并切换，已安装的角色可导出或删除。原来分散在「角色资源」里的下载与切换入口已并入该窗口，右键菜单的「切换角色」保持不变。
- **私人角色**。本机已有的私人角色与公共角色一起列出，可切换与导出；私人角色不提供删除入口，仍由角色目录自行管理。
- **角色导出**。把一个角色的完整资源（模型、纹理、动作、表情与物理设置）打包成角色包，保存到本机任意位置。导出的角色包带有清单，可原样导入另一台机器。
- **角色导入**。导入角色包前会校验目录结构、模型定义与全部被引用的纹理动作文件，拒绝越界路径、可执行文件与不完整的包。校验通过后安装到本机并加入可选角色列表，重启后依然保留。包内目录名与公共角色相同时自动作为副本导入（如 Mao-2），公共角色本身不受影响；与本机已有角色同名时会先确认，并把旧版本移入废纸篓。
- **角色删除**。删除的角色移入系统废纸篓，公共角色可以重新下载；正在使用的角色与留有旧版本的角色受保护。
- 导出的角色包是标准 ZIP，可用系统解压工具打开；导入的角色同样可以再次导出。

### English

This release merges the character actions into one 角色管理 window and adds local character import and export.

- **Character window.** Open 桌宠与窗口 → 角色管理… in the menu bar to see public and imported characters in one list. Public characters can be downloaded and switched, installed characters can be exported or removed. The download and switch entries that used to live under 角色资源 now live in this window; 切换角色 in the context menu is unchanged.
- **Private characters.** Characters already installed on this device are listed next to the public ones and can be switched and exported. Private characters offer no removal entry and stay managed through the character directory itself.
- **Export.** A character is packaged with its complete resources — model, textures, motions, expressions and physics — and saved anywhere on this device. The package carries a manifest and can be imported on another machine unchanged.
- **Import.** A package is checked for its layout, model definition and every referenced texture and motion before anything is installed. Unsafe paths, executables and incomplete packages are rejected. An accepted character joins the selectable list and stays after a restart. A package whose folder name matches a public character is imported as a copy (for example Mao-2) and leaves the public character alone; a package that matches a character already on this device asks first and moves the older copy to the trash.
- **Removal.** Removed characters go to the system trash and public characters can be downloaded again. The active character and characters with a kept previous version stay protected.
- Exported packages are standard ZIP archives, and an imported character can be exported again.

## 3.7.9 · 2026-12-23

本次发布新增两种在线安装方式，应用本体仍来自同一个 GitHub Release。

- **Homebrew**。新增 `shadeyang/homebrew-dsh-companion` tap，运行 `brew tap shadeyang/homebrew-dsh-companion`、`brew trust shadeyang/dsh-companion`、`brew install --cask shadeyang/dsh-companion/dsh-companion` 即可安装。cask 由应用仓库的 `scripts/homebrew-cask.mjs` 从已发布附件生成，版本号与 SHA-256 始终与 Release 一致；tap 仓库每半小时自动同步一次。
- **npm**。新增 `@shadeyang/dsh-companion` 安装器。`npm install -g @shadeyang/dsh-companion` 会从 GitHub Release 下载 arm64 安装包、校验发布方的 SHA-256 后放入 `/Applications`。安装器自身不含应用体积。
- **自动发布**。版本号更新并推送到 `main` 后，GitHub Actions 在发布 GitHub Release 的同时发布 npm 包，并通知 Homebrew tap 同步；npm 缺少令牌时只跳过 npm 发布，不影响 Release。
- 安装说明的中英文文档补充了这两种在线安装方式与签名状态说明。

### English

This release adds two online install paths. The application payload still comes from the same GitHub Release.

- **Homebrew.** A new tap, `shadeyang/homebrew-dsh-companion`, installs the app with `brew tap shadeyang/homebrew-dsh-companion`, `brew trust shadeyang/dsh-companion` and `brew install --cask shadeyang/dsh-companion/dsh-companion`. The cask is generated from the published release assets by `scripts/homebrew-cask.mjs`, so its version and SHA-256 always match the Release. The tap syncs itself every half hour.
- **npm.** A new installer, `@shadeyang/dsh-companion`, downloads the arm64 archive from the GitHub Release, verifies the published SHA-256 and places it in `/Applications`. The installer package carries no application payload.
- **Automated publishing.** After the version is bumped and pushed to `main`, GitHub Actions publishes the npm package alongside the GitHub Release and notifies the Homebrew tap. A missing npm token only skips the npm publish; the Release is unaffected.
- The Chinese and English installation guides describe both online install paths and their signing status.

## 3.7.8 · 2026-12-23

本次发布包含 3.7.7 的改动。从 3.7.6 可以直接升级。

- **查询对话历史**。在菜单栏打开「查询对话历史…」。按会话查看完整对话，按日期、输入方式、角色、模型和归档状态筛选。用 ⌘F 搜索，再用 ‹ › 定位匹配轮次。支持复制单轮或整个会话。
- **说话人和字号**。新记录保留当时的角色、名字、称呼和识别方式，包括声纹匹配、指定身份、自动跟随及访客回退。旧记录不推测身份。拖动右下角滑块调整字号，默认 13px，可选 10–20px，重启后保留。
- **桌宠交互**。状态栏菜单按用途分组。表情可以随同一轮回复中的语气转折而变化。提示气泡位于桌宠上方、对话框下方。
- **独立模式**。修复退出 DSH 桌面端后，继续含图片或文件的会话时找不到已有附件的问题。独立服务仍保留自己的工作目录和权限策略。

### English

This release includes the 3.7.7 changes. You can upgrade directly from 3.7.6.

- **Conversation history.** Open 查询对话历史… from the menu bar. Browse complete sessions, filter by date, input method, speaker role, model and archive status, then use ⌘F and ‹ › to find matching turns. Copy one exchange or the entire session.
- **Speakers and text size.** New turns preserve the speaker’s role, name, form of address and selection method. Older identities remain unknown. Drag the slider from 10 to 20px. The default is 13px and your choice persists across restarts.
- **Desktop interaction.** Menu items are grouped by task. Expressions can change within a single reply. Notifications appear above the pet and below the chat panel.
- **Standalone mode.** Conversations can resolve existing image and file references after the DSH desktop app quits. Companion retains its own working directory and permission settings.

## 3.7.6 · 2026-12-23

- 轻量音色 MeloTTS 增加 GitHub、workspace、WebSocket、README 等英文词的整词读音。遇到词典外的复合词，会尝试按大小写和已知词拆分，再根据拼写估读。API、CPU 等缩写保留逐字母读法。
- 发音处理只在本机的轻量语音引擎中生效。原有词典、字幕、聊天记录和自然音色的输入保持不变。

### English

- MeloTTS reads terms such as GitHub, workspace, WebSocket and README as words. For unknown compounds, it tries case boundaries and dictionary words before estimating the pronunciation from spelling. Initialisms such as API and CPU keep their letter names.
- The change runs locally inside the lightweight speech worker. It leaves the downloaded vocabulary, captions, conversation history and natural voice input unchanged.

## 3.7.5 · 2026-12-22

- 播报前在本机根据上下文区分「重新调」与「重新调用」。轻量音色还会结合分词和离线词典处理常见多音字。字幕和历史保留原文。
- 流式分段尽量保留多音字前后的词语，避免把「调」和「用」拆到不同的合成请求中。
- 中英文文档补齐单行字幕、存储管理和多音字说明，并补充架构文档中的实现说明。首页与使用指南的桌宠、字幕和存储管理画面均为隔离环境真实渲染或真实界面录制的交互动图。
- 新增 GitHub Actions：推送到 `main` 运行测试；版本号更新并推送到 `main`，或推送 `v*` 标签时，在 macOS arm64 运行器上自动构建并发布 Release。安装指南补充直接下载 Release 版本的签名与公证状态、拦截处理、校验、替换与首次启动注意事项。

### English

- Added local pronunciation hints for Mandarin speech. MeloTTS also uses word segmentation and an offline phrase dictionary. Captions and history keep the original text.
- Streaming speech preserves nearby context at length-based splits, including the distinction between 重新调 and 重新调用.
- Completed the Chinese and English guides for captions, storage management and pronunciation, including implementation notes in the architecture guide. The companion, caption and storage demos in the README and guides are real interaction captures from the isolated renderer or UI.
- Added GitHub Actions: pushes to `main` run tests; pushing a new version to `main` or a `v*` tag builds and publishes a release on an arm64 macOS runner. The installation guides now cover release signing and notarization status, Gatekeeper handling, checksum verification, replacement and first-run notes.

## 3.7.4 · 2026-12-22

- 单行字幕逐句替换。能放下的句子保持左对齐，超出宽度的句子随播报平滑左移。语音连续合成时也会按句切换。
- 字幕五分钟没有变化时，提问和回复一起隐藏。草稿和待播文字不会延长计时。新消息或迟到的语音回复可恢复显示。

### English

- Captions show one sentence at a time, including when several sentences share one audio clip. Only an overflowing sentence scrolls left with playback.
- The question and reply hide together after five minutes without a caption update. Draft edits and queued text leave the timer unchanged. New input or delayed playback restores both rows.

## 3.7.3 · 2026-12-22

- 字幕改为左对齐。长句随语音播放向左滚动，跨语音片段连续显示。
- 字幕模式新增眼睛按钮，统一显示和隐藏本轮提问与回复。再次展开时跟随当前进度，重启后保留选择。

### English

- Left-aligned captions scroll with playback and continue across audio segments.
- The eye button shows or hides the question and reply together. Reopening follows current playback and the choice persists across restarts.

## 3.7.2 · 2026-12-22

- 对话框增加单行字幕开关。按实际播报进度和容器宽度换页，默认关闭，重启后保留选择。
- 新增「存储管理…」。可复核并移走闲置公共资源，单独恢复语音输入和轻量播报。保留正在使用的资源、个人数据和备份。

### English

- Optional single-line captions follow audio progress and available width. The setting persists across restarts.
- Storage management shows sizes and lets you review and move selected public resources to Trash. Restore speech recognition or lightweight speech independently. Active resources, personal data and backups are protected.

## 3.7.1 · 2026-12-22

- Serena 连读带有表情标签的短句，按语音生成速度缓冲，平滑音量。同轮表情变化至少间隔 1.8 秒。
- 只读说话人请求需要授权的操作时，桌宠直接说明权限限制，跳过授权弹框。
- 主动问候结合近期对话、时段、心情和可选城市天气。分身支持手动或自动回顾，展示交流习惯与共同学习记录。问候和回顾使用当前 DSH 模型，可能产生费用。

### English

- Serena keeps related clauses together, smooths gain and adapts buffering to generation speed. In-turn expression changes stay at least 1.8 seconds apart.
- Read Only declines actions requiring approval in conversation without opening a permission card.
- Greetings use recent conversation, time, mood and optional city weather. Manual or scheduled reviews track conversation habits and shared learning. Both features use the selected DSH model and may incur charges.

## 3.6.6 · 2026-12-21

- 钥匙串等待超时或声纹服务异常时，只显示气泡，不以访客发起对话。支持追加日常语音和短句，补录时在本机生成带模拟底噪的短句特征。增加转写降噪与桌宠相关名称纠正。
- macOS 15 及以上支持本地 Qwen3-TTS 流式播报。可在「播报音色」选择 Serena、Vivian、MeloTTS。音色选择会保留。自然语音资源独立下载并校验。

### English

- Keychain delays and voice service failures no longer create guest turns. Enrollment can retain multiple sets of conversational and short samples. New short samples include simulated-noise references. Added ASR noise suppression and contextual name corrections.
- Stream local Qwen3-TTS on macOS 15 and newer. Choose Serena, Vivian or MeloTTS in the menu bar. Speech preferences persist. The app verifies and installs the model separately.

## 3.6.5 · 2026-12-20

- 新增可选的本机固定签名流程。运行一次 `npm run signing:setup`，后续构建会验证并复用当前用户的代码签名证书。默认构建仍可使用临时签名。
- 补充首次信任、钥匙串提示、撤销和公开分发说明。证书、私钥和个人配置均不随源码发布。开发构建未经 Apple 公证。

### English

- Optional local signing pins a per-user code signing certificate after `npm run signing:setup`. Unconfigured builds keep ad hoc signing.
- Documented trust prompts, Keychain access, revocation and public distribution. The repository excludes signing identities and local configuration. Development builds are not notarized.

## 3.6.4 · 2026-12-19

- 桌宠授权卡新增「当前会话允许」。同一说话人后续使用同一工具、同一权限时可免重复确认，包括不同的终端命令。状态栏可撤销。
- 请求说明保持可见。命令、脚本、参数和底部提示默认收起。成员与访客的请求会标明身份及操作类型，并在可用时附上模型说明。

### English

- Approve subsequent calls to the same tool at the same level for one speaker and session, including different commands. Revoke temporary grants from the menu bar.
- Request reasons stay visible. Expand the card to inspect code, arguments and handling notes. Member and visitor requests identify the role and action, with a model summary when available.

## 3.6.3 · 2026-12-19

- 太短、嘈杂或无法确认的语音只在桌宠气泡提示。保留原播报、字幕、说话人和正在进行的任务。
- 语音识别与合成分开运行。全双工插话等本机识别通过后生效，停止按钮仍可立即打断。
- 关闭麦克风、切换会话或发送文字时取消待识别的片段，避免迟到的结果抢占对话。

### English

- Short, noisy or unconfirmed input shows a brief bubble. Playback, captions, speaker selection and active tasks continue.
- Speech recognition and synthesis run separately. Full-duplex interruption waits for local validation. The stop button remains immediate.
- Turning off the microphone, changing sessions or sending text cancels pending recognition.

## 3.6.2 · 2026-12-19

- **升级前请核对权限。** 所有设为 Full Access 的身份均自动批准桌宠支持的操作，包括访客。修复 DSH 在此档位立即拒绝额外审批的问题。全新安装的访客仍为 Read Only。
- 开启群聊记忆后，历史与实时对话可共享筛选后的发言、回复和具体事件。旧索引保留。操作、审批和敏感信息按规则过滤。
- 改进短句和日常语音的声纹匹配。可以在已有声纹上补录日常说话，查看测试结果和未识别原因。

### English

- **Review saved presets before upgrading.** Every role assigned Full Access automatically approves supported operations, including visitors. This fixes immediate rejections of redundant prompts. Visitors on fresh installs still use Read Only.
- Opt-in group memory now covers filtered messages, replies and events from historical and live turns. The prior index remains available for rollback.
- Cross-check speaker templates for short and conversational speech. Add everyday samples to existing profiles and inspect test results and reasons for uncertain matches.

## 3.6.1 · 2026-12-19

- 桌宠右键菜单只保留常用交互。权限、语音资源、服务和退出等操作统一放在菜单栏。
- 从 DSH 读取可用权限及当前会话的实际档位。本人、已登记成员和访客可分别设置默认值。执行中的任务保持原权限。
- 新增可选群聊记忆，跨说话人共享筛选后的日常对话。旧会话只提取话题。工具结果和自动批准保持隔离。
- 未登记或未识别的语音按访客处理。新安装的访客默认 Read Only，群聊记忆默认关闭。

### English

- Right-click the character for frequent actions. Manage permissions, speech resources, services and quitting from the menu bar.
- Inspect DSH permission presets and the live session. Choose separate defaults for the owner, enrolled members and visitors. Running tasks keep their original permissions.
- Opt in to group memory for selected everyday remarks across speakers. Older sessions contribute topic labels only. Tool output and approval preferences stay separate.
- Unenrolled or unidentified voices use the visitor role. New installations start visitors at Read Only and keep group memory off.

## 3.6.0 · 2026-12-18

### 安装与迁移

- 在 Apple Silicon Mac 上使用已配置的 DeepSeek Harness 和 DSH Companion 即可启动，无需保留原 VTuber 工程。
- 首次启动按需下载角色、背景与语音资源，显示进度。语音资源准备期间可先用文字对话。支持自建 HTTPS 镜像与离线资源目录。
- 应用常驻菜单栏。通过「导出分身」和「导入分身」迁移自己的加密备份。请单独保管备份及密码。

### 会话与语音

- 桌宠使用固定的 DSH Companion 工作区，支持在 DSH 桌面端查看历史和继续会话。可从桌宠切换可用模型、查看工具执行进度和处理审批。
- 本机完成语音识别、合成和声纹处理。支持分段朗读、语音打断、表情切换和口型同步。
- 新用户默认在命令与文件操作前确认。已有用户的明确选择会保留。语音转写、相关记忆和工具结果可能发送给所选模型。

### 使用条件

- 需要 macOS 13 或更高版本和已登录的 DeepSeek Harness，已测试 DSH 0.3.0-rc.4。
- 当前构建使用本机签名，未经过 Apple 公证。首次在线准备默认角色和背景约需 4.6 MB，语音模型约需 330 MB，登记声纹时另需约 28 MB。
- 开发者需自行取得 Cubism SDK for Web 5 R1。新增代码采用 MIT 许可证，上游代码和素材仍适用各自条款。
