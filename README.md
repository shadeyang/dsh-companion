<p align="center">
  <img src="desktop/resources/companion.png" width="86" alt="DSH Companion">
</p>
<h1 align="center">DSH Companion</h1>
<p align="center"><strong>简体中文</strong> · <a href="README.en.md">English</a></p>
<p align="center">在 Mac 桌面上和 Live2D 角色聊天，在 DeepSeek Harness 里接着聊。</p>
<p align="center"><a href="docs/zh-CN/install.md">安装与构建</a> · <a href="docs/zh-CN/usage.md">使用指南</a> · <a href="docs/zh-CN/architecture.md">架构设计</a> · <a href="docs/zh-CN/porting.md">多平台方案</a> · <a href="CHANGELOG.md">更新记录</a></p>

![Mao 与用户讨论周末湖边散步，桌宠与对话框以动图展示。](docs/images/mao-chat.gif)

*桌宠交互动图，由隔离环境中的真实 Live2D 渲染逐帧录制，使用演示对话。Mao © Live2D Inc.，见[示例素材](https://www.live2d.com/en/learn/sample/)。*

DSH Companion 是 [DeepSeek Harness](https://www.deepseek.com/harness/)（DSH）的第三方 macOS 桌面客户端。你可以直接打字、开麦插话，或让角色在桌面一角播报长任务进度。DSH 管理模型、会话与工具，桌宠处理本地语音、动作和交互。官方应用包保持原样。

## 从哪里开始

**适用环境**为 Apple Silicon Mac、macOS 13 或更高版本，以及已配置的 DSH 桌面端。[GitHub Releases](https://github.com/shadeyang/dsh-companion/releases/latest) 提供 arm64 安装包，使用临时签名，未经 Apple 公证。网页上的 **Code → Download ZIP** 只包含源码。

1. 安装 [DeepSeek Harness 桌面端](https://deepseek.com/download/)，登录并在 DSH 中验证一个模型。
2. 选择一种方式安装桌宠。下面两组命令分别适用于 Homebrew 和 npm。

   ```sh
   brew tap shadeyang/homebrew-dsh-companion
   brew trust shadeyang/dsh-companion
   brew install --cask shadeyang/dsh-companion/dsh-companion
   ```

   ```sh
   npm install -g @shadeyang/dsh-companion
   ```

   两种方式都会校验 SHA-256。npm 安装器在无法写入系统应用目录时会改用 `~/Applications`。也可以[直接下载并校验 ZIP](docs/zh-CN/install.md#直接下载-release-版本)，或[从源码构建](docs/zh-CN/install.md#2-从源码构建)。
3. 首次启动会下载 Mao 与背景。看到菜单栏的猫咪图标后，在桌宠里发送「用一句话介绍你自己」。语音资源会在后台继续下载。
4. 在 DSH 桌面端打开 **DSH Companion** 工作区，找到刚才的会话。首次加载插件有问题时，退出并重新打开 DSH。

macOS 15 及以上默认在后台下载约 1.83 GB 的 Qwen3-TTS 资源。状态栏「语音与朗读 → 音色与播放 → 播报音色」可切换 Serena、Vivian 和轻量 MeloTTS。语音合成在本机进行。

**本机签名可选。** 默认构建使用临时签名。经常在同一台 Mac 上编译时，可按[安装说明](docs/zh-CN/install.md)运行一次 `npm run signing:setup`，后续构建会复用本人的代码签名证书。请勿导入其他贡献者的证书。开发构建未经过 Apple 公证。

## 日常使用

| 想做的事 | 从这里开始 |
| --- | --- |
| 打开对话框 | 双击角色直接输入。右键选择「桌宠对话框 → 跟随焦点」后，单击角色展开，点击外部收起。 |
| 设置快捷键 | 点菜单栏猫咪图标 →「全局快捷键…」，点击当前组合再按新键。 |
| 摆放桌宠 | 允许只露出一部分角色。完全移出屏幕时自动拉回。「桌宠与窗口」中可选显示器或恢复布局。 |
| 查询对话历史 | 点菜单栏猫咪图标 →「查询对话历史…」。历史消息按 Markdown 排版。按 ⌘F 跨页搜索，可复制命中轮次或导出整段原文。选择「主动问候」可单独查看近期已送达的问候。|
| 换模型、查看长任务 | 在状态栏或对话框选模型，下一条消息生效。点进度气泡的「查看任务」，展开对话框顶栏查看当前对话的最近 8 条任务。窗口模式下看右下角面板。 |
| [截图提问](docs/zh-CN/usage.md#截图提问) | 框选屏幕、粘贴或拖入图片。本机识字后可删去敏感信息，只发送校对后的文字和问题。 |
| [系统提醒与约定](docs/zh-CN/usage.md#系统提醒与约定) | 说「明天下午三点提醒我取快递」，确认后写入 macOS「提醒事项」。说「明天下午三点再问我练琴怎么样」，到点从桌宠气泡接着聊。 |
| [开始专注](docs/zh-CN/usage.md#开始专注) | 右键桌宠选择时长。计时期间暂停主动问候，到期从气泡继续专注或结束。 |
| 边听边说 | 点击麦克风。语音识别与合成都在本机进行，字幕略早于声音，口型跟随播放。 |
| 单行字幕 | 点击关闭按钮旁的字幕图标，逐句显示。只有当前句放不下时才随播报左移。提问和回复可一起收起，字幕五分钟无变化后自动隐藏。 |
| 中英文播报 | 按上下文区分「重新调」和「重新调用」。轻量音色可按词读 GitHub、workspace 等英文，API 等缩写仍逐字母读。见[英文播报](docs/zh-CN/usage.md#英文播报)。 |
| 管理空间 | 菜单栏「资源与更新 → 存储管理…」查看可清理资源、复核所选项目或恢复语音输入。 |
| 切换角色 | 从「桌宠与窗口 → 角色管理…」下载或导入角色，点击「切换」。桌宠会记住选择，重启后继续使用。 |
| 设置点击反馈 | 在角色管理中选中已安装的外形，勾选「显示区域」后点击预览。用[「区域与动作」](docs/zh-CN/usage.md#设置点击反馈和聊天动作)框选部位、试播并保存。 |
| 管理私人记忆 | 本人可在「分身与记忆 → 查看和管理记忆…」筛选、标记、纠正普通事件、隐藏或恢复记忆。 |
| 区分说话人 | 在「语音与朗读 → 语音输入与声纹 → 声纹与称呼…」登记，文字输入可选本人、指定对象或自动跟随语音。 |
| 接着大家的话题聊 | 在菜单栏启用「群聊记忆 · 包括访客」。可共享经过筛选的历史发言、回复与事件，未识别的访客也能参与。 |
| 切换 DSH 权限 | 在菜单栏「DSH 权限」查看会话权限，分别设置本人、已登记成员和访客的默认档位。 |
| 主动问候 | 在「主动问候」开启问候。全屏或任务执行中会暂缓问候。对桌宠说「今天不要打扰我」可暂停到次日零点，说「恢复问候」可提前恢复。 |
| 查看成长 | 在「分身与记忆 → 查看和管理记忆…」检查习惯、情绪与学习记录。可手动或自动回顾。 |
| 迁移分身 | 在「分身与记忆」导入自己的加密备份。默认安装不含私人分身。 |

## 录入全局快捷键

![把快速聊天改为 ⌃⇧J，遇到重复组合后换键，再单独启用。](docs/images/shortcuts-3.9.3.gif)

三项快捷键默认关闭。图中 ⌥⌘P 已分配给显示或隐藏桌宠，改按 ⌃⇧J 后自动保存。打开「快速聊天」开关即可使用。详见[按键录入与冲突处理](docs/zh-CN/usage.md#录入全局快捷键)。

## 预览和切换角色

![角色管理窗口中，左侧 Mao 标有使用中，右侧 Haru 正在预览 TapBody 动作。](docs/images/character-manager-3.8.4.png)

左侧的「使用中」标出当前桌宠。图中可以预览 Haru 的表情和动作，桌面上仍然是 Mao。点击 Haru 旁的「切换」后，Haru 会立刻出现在桌面上，重启后也会保留。详见[角色管理与导入说明](docs/zh-CN/usage.md#角色管理)。Haru © Live2D Inc.

## 查询对话历史

![搜索「湖边」，跳到第二个匹配并复制命中轮次，随后切换到「主动问候」查看新送达的消息。](docs/images/history-search-3.9.3.gif)

*演示使用虚构对话。搜索「湖边」后，点「复制命中轮次」只会复制所选会话的第一轮和第三轮。清空搜索，选择「未归档」→「主动问候」，即可看到新问候自动出现。详见[对话历史使用指南](docs/zh-CN/usage.md#状态栏与对话历史)。*

[使用指南](docs/zh-CN/usage.md)包含键盘操作、授权、记忆、常见故障和另一张角色动图。[架构设计](docs/zh-CN/architecture.md)解释一次请求如何经过 DSH、字幕与多音字如何在本机处理，以及桌面端退出后模型列表为何会改变。

后续开发计划、功能边界和验收清单见[版本迭代路线图](docs/zh-CN/roadmap.md)。

## 数据与授权

新安装默认关闭群聊记忆和自动回顾。主动问候及回顾会使用所选模型，可能产生费用。Read Only 遇到需要授权的操作会直接说明限制，不弹审批框。Workspace Write 默认逐次确认命令和文件操作。可在桌宠授权卡选择「当前会话允许」，为同一说话人放行本会话后续同类、同权限操作。在状态栏「工具授权」中可随时撤销。本人和已登记成员默认使用 Workspace Write，访客使用 Read Only。**任何身份选择 Full Access 后，桌宠会自动批准该身份的受支持操作，包括命令、文件和电脑控制。** 访客也适用。声纹可能误认，升级前请检查已保存的档位。文本、语音转写、相关记忆、工具结果和获准访问的屏幕内容可能交给所选模型。请勿在 Issue 中上传数据目录、原始日志、分身、凭据或未脱敏的截图。

## 许可

本项目新增代码采用 [MIT](LICENSE)。前端包含 [Open-LLM-VTuber](desktop/LICENSE) 的代码，保留上游附加条款。Live2D SDK、示例角色、截图中的角色形象、语音模型及其他依赖分别适用各自条款，见[第三方声明](THIRD_PARTY.md)。
