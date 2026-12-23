<p align="center">
  <img src="desktop/resources/companion.png" width="86" alt="DSH Companion">
</p>
<h1 align="center">DSH Companion</h1>
<p align="center"><strong>简体中文</strong> · <a href="README.en.md">English</a></p>
<p align="center">在 Mac 桌面上和 Live2D 角色聊天，在 DeepSeek Harness 里接着聊。</p>
<p align="center"><a href="docs/zh-CN/install.md">安装与构建</a> · <a href="docs/zh-CN/usage.md">使用指南</a> · <a href="docs/zh-CN/architecture.md">架构设计</a> · <a href="CHANGELOG.md">更新记录</a></p>

![Mao 与用户讨论周末湖边散步，桌宠与对话框以动图展示。](docs/images/mao-chat.gif)

*桌宠交互动图，由隔离环境中的真实 Live2D 渲染逐帧录制，使用演示对话。Mao © Live2D Inc.，见[示例素材](https://www.live2d.com/en/learn/sample/)。*

DSH Companion 是 [DeepSeek Harness](https://www.deepseek.com/harness/)（DSH）的第三方 macOS 桌面客户端。你可以直接打字、开麦插话，或让角色在桌面一角播报长任务进度。DSH 管理模型、会话与工具，桌宠处理本地语音、动作和交互。官方应用包保持原样。

## 从哪里开始

**适用环境**为 Apple Silicon Mac、macOS 13 或更高版本。3.7.8 已在 DSH 0.3.0-rc.4 上验证。Releases 页面提供由 GitHub Actions 自动构建并发布的 arm64 安装包（ad-hoc 临时签名，未经 Apple 公证）；推送新版本号到 `main` 会自动构建并发布。GitHub 的 **Code → Download ZIP** 只包含源码，不能直接运行。

1. 安装 [DeepSeek Harness 桌面端](https://deepseek.com/download/)，登录并在 DSH 中验证一个模型。
2. 如果 Releases 已有正式版本，可以在线安装，也可以直接下载：

   ```sh
   brew tap shadeyang/homebrew-dsh-companion
   brew trust shadeyang/dsh-companion
   brew install --cask shadeyang/dsh-companion/dsh-companion
   ```

   ```sh
   npm install -g @shadeyang/dsh-companion
   ```

   两种方式都会校验发布方的 SHA-256 后再放入 `/Applications`。直接下载请先阅读[直接下载 Release 版本](docs/zh-CN/install.md#直接下载-release-版本)中的签名状态、校验和替换说明；没有正式版本时按[安装指南](docs/zh-CN/install.md)准备 Cubism SDK for Web 5 R1 和构建环境，生成应用。
3. 首次启动会下载 Mao 与背景。看到菜单栏的猫咪图标后，在桌宠里发送「用一句话介绍你自己」。语音资源会在后台继续下载。
4. 在 DSH 桌面端打开 **DSH Companion** 工作区，找到刚才的会话。首次加载插件有问题时，退出并重新打开 DSH。

macOS 15 及以上默认在后台下载约 1.83 GB 的 Qwen3-TTS 资源。状态栏「语音与主动交流 → 播报音色」可切换 Serena、Vivian 和轻量 MeloTTS。语音合成在本机进行。

**本机签名可选。** 默认构建使用临时签名。经常在同一台 Mac 上编译时，可按[安装说明](docs/zh-CN/install.md)运行一次 `npm run signing:setup`，后续构建会复用本人的代码签名证书。请勿导入其他贡献者的证书。开发构建未经过 Apple 公证。

## 3.7.9 新功能

新增两种在线安装方式，应用本体仍来自同一个 GitHub Release，都会先校验发布方给出的 SHA-256：

- **Homebrew**：`brew tap shadeyang/homebrew-dsh-companion`、`brew trust shadeyang/dsh-companion` 后运行 `brew install --cask shadeyang/dsh-companion/dsh-companion`。cask 由仓库内的 `scripts/homebrew-cask.mjs` 从已发布附件生成，与 Release 的版本号和 SHA-256 始终一致，tap 每半小时自动同步。
- **npm**：`npm install -g @shadeyang/dsh-companion`。安装器自身不含应用体积，只在安装时下载并校验安装包。

版本号更新并推送到 `main` 后，GitHub Actions 在发布 GitHub Release 的同时发布 npm 包并通知 tap 同步。详见[在线安装](docs/zh-CN/install.md#在线安装)与[更新记录](CHANGELOG.md)。

## 3.7.8 新功能

从菜单栏猫咪图标打开 **查询对话历史…**，无需切换桌宠模式。左侧每个会话只占一项，右侧按时间展示提问和回复。按 ⌘F 查找一句话，或按说话人、日期、输入方式和模型筛选。点 ‹ 或 › 跳转到匹配轮次，前后的对话仍然可见。

![历史窗口按会话归组，显示文字指定、声纹识别和自动跟随最近语音三种来源。](docs/images/history-3.7.8.png)

*图中为演示对话。右下角可以拖动调整字号，默认 13px，范围 10–20px。查看[搜索示例和身份说明](docs/zh-CN/usage.md#状态栏与对话历史)。*

本版还调整了状态栏菜单和提示气泡的层级。角色可以随同一段回答的语气变化切换表情。退出 DSH 桌面端后，独立服务可以继续读取本机仍保存的历史附件。详见[更新记录](CHANGELOG.md)。

## 日常使用

| 想做的事 | 从这里开始 |
| --- | --- |
| 换模型、查看长任务 | 在对话框选模型，下一条消息生效。工具进度和待审批操作会在桌宠侧提示。 |
| 边听边说 | 点击麦克风。语音识别与合成都在本机进行，字幕略早于声音，口型跟随播放。 |
| 单行字幕 | 点击关闭按钮旁的字幕图标，逐句显示。只有当前句放不下时才随播报左移。提问和回复可一起收起，字幕五分钟无变化后自动隐藏。 |
| 中英文播报 | 按上下文区分「重新调」和「重新调用」。轻量音色可按词读 GitHub、workspace 等英文，API 等缩写仍逐字母读。见[英文播报](docs/zh-CN/usage.md#英文播报)。 |
| 管理空间 | 菜单栏「资源与更新 → 存储管理…」查看可清理资源、复核所选项目或恢复语音输入。 |
| 切换角色 | 在「桌宠与窗口 → 角色资源」中下载 Haru。可单独调整角色大小、位置和对话框位置。 |
| 区分说话人 | 在「语音与主动交流 → 声纹与称呼…」登记，文字输入可选本人、指定对象或自动跟随语音。 |
| 接着大家的话题聊 | 在菜单栏启用「群聊记忆 · 包括访客」。可共享经过筛选的历史发言、回复与事件，未识别的访客也能参与。 |
| 切换 DSH 权限 | 在菜单栏「DSH 权限」查看会话权限，分别设置本人、已登记成员和访客的默认档位。 |
| 主动问候 | 在「语音与主动交流」开启问候。桌宠用所选模型接续近期话题，可选天气，默认不查询。 |
| 查看成长 | 在「分身与记忆 → 查看和管理记忆…」检查习惯、情绪与学习记录。可手动或自动回顾。 |
| 迁移分身 | 在「分身与记忆」导入自己的加密备份。默认安装不含私人分身。 |

[使用指南](docs/zh-CN/usage.md)包含键盘操作、授权、记忆、常见故障和另一张角色动图。[架构设计](docs/zh-CN/architecture.md)解释一次请求如何经过 DSH、字幕与多音字如何在本机处理，以及桌面端退出后模型列表为何会改变。

## 数据与授权

新安装默认关闭群聊记忆和自动回顾。主动问候及回顾会使用所选模型，可能产生费用。Read Only 遇到需要授权的操作会直接说明限制，不弹审批框。Workspace Write 默认逐次确认命令和文件操作。可在桌宠授权卡选择「当前会话允许」，为同一说话人放行本会话后续同类、同权限操作。在状态栏「工具授权」中可随时撤销。本人和已登记成员默认使用 Workspace Write，访客使用 Read Only。**任何身份选择 Full Access 后，桌宠会自动批准该身份的受支持操作，包括命令、文件和电脑控制。** 访客也适用。声纹可能误认，升级前请检查已保存的档位。文本、语音转写、相关记忆、工具结果和获准访问的屏幕内容可能交给所选模型。请勿在 Issue 中上传数据目录、原始日志、分身、凭据或未脱敏的截图。

## 许可

本项目新增代码采用 [MIT](LICENSE)。前端包含 [Open-LLM-VTuber](desktop/LICENSE) 的代码，保留上游附加条款。Live2D SDK、示例角色、截图中的角色形象、语音模型及其他依赖分别适用各自条款，见[第三方声明](THIRD_PARTY.md)。
