<p align="center">
  <img src="desktop/resources/companion.png" width="108" alt="DSH Companion">
</p>

# DSH Companion

在 Mac 桌面上和 Live2D 角色打字或说话，在 DeepSeek Harness（DSH）里继续同一段对话。桌宠负责语音、动画和交互，DSH 负责模型、会话和工具。应用通过用户配置加载插件，保留 DSH 官方应用和升级流程。

**3.6.0** · Apple Silicon · macOS 13+ · [更新记录](CHANGELOG.md) · [开发者构建](#开发者构建) · [许可](#许可)

- 在菜单栏、右键菜单或对话框切换 DSH 模型。长任务会显示进度，遇到 DSH 审批时可在桌宠里处理。
- 在本机识别和合成语音，让角色随语音调整口型、字幕和表情。支持语音打断与说话人登记。
- 通过加密文件迁移分身。仓库不含个人记忆、声纹、聊天记录或登录凭据。

## 使用已构建的 App

仓库只保存源码。已有安装包可按下列步骤使用，开发者可直接从源码构建。

1. 在 macOS 13 或更高版本安装 DeepSeek Harness.app。打开一次，登录并配置模型。已测试 DSH 0.3.0-rc.4。
2. 如随包提供了校验文件，在下载目录运行 `shasum -a 256 -c DSH-Companion-3.6.0-arm64.zip.sha256`，确认显示 `OK` 后解压 `DSH-Companion-3.6.0-arm64.zip`，将 DSH Companion.app 放入系统或个人「应用程序」目录，打开应用。开发构建为本机签名，未经过 Apple 公证。
3. 首次启动会准备 Mao 角色和窗口背景，约 4.6 MB。启动后下载语音合成和识别资源，约 330 MB。可先用文字交流。首次登记声纹时另需约 28 MB。使用语音输入需要麦克风权限。
4. 菜单栏单色猫咪图标可切换模型、管理工具权限、查看会话和检查更新。通过「角色资源」下载并切换 Haru。右键桌宠可使用同一入口。点击「检查语音资源更新」可以继续暂停的下载。
5. 打开 DSH 桌面端，可在 DSH Companion 工作区查看同步会话。若首次安装后插件尚未加载，重新打开 DSH 桌面端。桌面端退出后，独立模式可用的模型取决于 DSH 的登录和服务商设置。

## 数据与权限

用户数据在个人目录的 `~/.dsh-companion`。新用户默认逐次确认命令和文件操作。已有用户的明确选择会保留。电脑操作需要 DSH 支持和系统授权。不要将数据目录、DSH 凭据、分身、工作区、录音、日志或会话记录上传到代码仓库。

语音识别、语音合成和声纹处理在本机完成。文本、语音转写、相关记忆和工具结果可能交给所选模型。授权电脑操作时可能包含窗口画面。声纹适合区分称呼，存在误认风险。默认不包含任何个人分身。可在菜单中导入自己的加密分身备份。

插件写入 `~/.dsh/profiles/desktop/cordis.patch.yml` 的标记区间，并在 `~/.dsh-companion/backups` 备份原配置。卸载前先退出桌宠并备份用户数据。需要彻底移除插件时，关闭 DSH，只删除用户配置里从 `# BEGIN local.dsh-companion managed workspace` 到对应 END 行的区间，再移除该配置目录中的 dsh-companion 子目录。请勿覆盖其他设置或删除 DSH 的历史目录。

## 开发者构建

需要 Apple Silicon Mac、Xcode 命令行工具（含 Swift、Clang 和 macOS SDK）、Node.js 22.12 以上与 npm。无需旧 VTuber 工程、Python 环境或私人数据目录。

Live2D Cubism Core 不进 Git。请先阅读 [SDK for Web 官方下载页](https://www.live2d.com/en/sdk/download/web/) 及适用条款，取得 **Cubism SDK for Web 5 R1**。将原始 `CubismSdkForWeb-5-r.1.zip` 放在下载目录，或设置 `CUBISM_SDK_ZIP` 或 `CUBISM_CORE_DIR`。已经接受该版本 SDK 条款的开发者也可以设置 `CUBISM_SDK_ACCEPTED=1` 让构建脚本从官方站点获取。脚本只提取并校验必需的两个文件。

```sh
npm run setup
npm run typecheck
npm run build
npm test
```

构建只生成 `release/` 目录下的 App 压缩包和 SHA-256 校验文件，不会安装到本机或发布。Electron 使用版本锁定的官方运行时。构建脚本从 PyPI 获取已锁定的 sherpa-onnx 原生 SDK，核验 SHA-256 后直接提取 C API 和动态库。可用 `SHERPA_PYPI_MIRROR` 指定 PyPI 文件镜像根地址。

在已安装 DSH 的 Mac 上执行以下检查。测试使用临时用户目录、随机回环端口和合成音频，不读取真实会话或账号。

```sh
npm run test:app
npm run test:desktop
```

## 下载、镜像和版本

- 角色、动作和背景来自 [Live2D 官方示例仓库](https://github.com/Live2D/CubismWebSamples)。[角色清单](portable/characters.json) 锁定提交和每个文件的大小、SHA-256。启动时校验已安装角色，清单换版时准备新版本，通过校验才激活。保留上一版本以便恢复。应用不会自动加载上游任意新提交。
- [语音清单](portable/voice.json) 定义合成及识别模型。每次启动检查本地文件，上次联网检查成功超过 24 小时后再次查询同名资源。新版本须有上游摘要并通过试运行。声纹模型固定版本，避免已登记特征失效。
- 「下载与更新设置」可填写自建 HTTPS 静态镜像，例如 `https://mirror.example.com/dsh`。镜像按 `<镜像根地址>/<上游主机名>/<上游路径>` 存放原始文件，失败后回退到上游。版本查询仍使用 GitHub API。请勿把凭据写入镜像地址。
- 在联网机器运行 `npm run assets:offline` 可准备自用的 `release/DSH-Assets`。离线时将该目录和可选的 `DSH-Voice`（包含 tts、asr 两个目录）放在 App 旁。测试可用 `COMPANION_TEST_ASSETS` 指向 DSH-Assets。公网模型仍需要联网。
- 构建按 `COMPANION_REPOSITORY`、`GITHUB_REPOSITORY`、GitHub origin 的顺序识别仓库。也可在菜单填写 `owner/repo`。「检查应用更新」匿名查询公开仓库的最新正式 Release，支持如 `v3.6.0` 的标签。私有仓库、仅有标签或只有草稿时无法获取更新。应用只打开发布页，由用户决定是否下载、替换。

## 目录

| 路径 | 用途 |
| --- | --- |
| desktop | Electron 主进程、预加载、React 界面、Live2D 渲染 |
| integration、plugin、profile | DSH 插件、会话、工具授权、模型、语音及记忆 |
| portable | 首次启动、资源校验、模型适配与分身导入导出 |
| media | Objective-C++ 语音工作进程和 Swift 语义检索 |
| design、scripts | 应用图标、菜单栏图标、构建和分发检查 |
| tests | 自动化测试和隔离环境验收 |
| licenses | 随项目保存的第三方声明 |

在 Git 工作区运行 `npm run check:source` 可检查拟提交文件的路径和常见敏感内容。该检查不能代替人工审阅或授权核对。

## 许可

DSH Companion 新增代码采用 [MIT 许可证](LICENSE)。桌宠前端包含 Open-LLM-VTuber 的代码，请同时阅读[上游许可及附加条款](desktop/LICENSE)。Live2D SDK、角色素材、语音模型和其他第三方组件各有适用条款，详见[第三方声明](THIRD_PARTY.md)。
