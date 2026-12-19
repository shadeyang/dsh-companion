[首页](../../README.md) › **安装与构建** · [使用指南](usage.md) · [架构设计](architecture.md) · [English](../en/install.md)

# 在 Mac 上安装 DSH Companion

先完成第 1 步，确保 DSH 能正常对话。已有可信的 `DSH-Companion-3.6.3-arm64.zip` 可跳过第 2 步。GitHub 自动生成的源码压缩包不包含 `.app`。

## 1. 先验证 DeepSeek Harness

- 在「关于本机」确认使用 Apple 芯片，系统为 macOS 13 或更高版本。当前构建脚本只支持 `arm64`。
- 从 [DeepSeek 官方下载页](https://deepseek.com/download/)获取 **DeepSeek Harness** 桌面端。将 `DeepSeek Harness.app` 放在 `/Applications` 或 `~/Applications`，保留原文件名。
- 打开 DSH，完成登录或服务商配置，发送一条消息并确认能得到回复。首次启动会生成桌宠加载插件所需的桌面配置。本文对应 Companion 3.6.3，已测试 DSH 0.3.0-rc.4。

## 2. 从源码构建

构建机需要 Git、Xcode 命令行工具（含 Swift、Clang 与 macOS SDK）、[Node.js](https://nodejs.org/) 22.12 或更新版本和 npm。打开终端，先检查工具。

```sh
uname -m
xcode-select -p
xcrun swiftc --version
node --version
npm --version
```

若缺少 Apple 命令行工具，运行 `xcode-select --install` 并完成系统安装。若 Apple 芯片上的终端显示 `x86_64`，请在原生 arm64 终端重新执行。

**获取 Cubism Core。** 请阅读 [Live2D SDK for Web 下载页](https://www.live2d.com/en/sdk/download/web/)的条款，取得 **Cubism SDK for Web 5 R1**。将原始 `CubismSdkForWeb-5-r.1.zip` 放在 `~/Downloads/` 即可。也可任选一种来源，在同一终端设置后再构建。

| 来源 | 配置 |
| --- | --- |
| 其他目录里的 SDK 压缩包 | `export CUBISM_SDK_ZIP="/path/to/CubismSdkForWeb-5-r.1.zip"` |
| 已解压的 Core 目录 | `export CUBISM_CORE_DIR="/path/to/Core"`，其中应有 `live2dcubismcore.js` 和 `live2dcubismcore.d.ts` |
| 已阅读并接受该版本条款，允许脚本从官方获取 | `export CUBISM_SDK_ACCEPTED=1` |

```sh
git clone https://github.com/shadeyang/dsh-companion.git
cd dsh-companion
npm run setup
npm run typecheck
npm run build
npm test
```

`setup` 根据根目录和 `desktop/` 中的锁文件安装依赖。构建脚本校验 Core、准备 Electron、从 PyPI 获取指定版本的 sherpa-onnx 原生库，再编译语音和检索工具、打包并检查签名。首次运行需要网络。无需安装 Python，也无需下载原 VTuber 工程。成功后可在 `release/` 找到 arm64 ZIP 和同名的 `.sha256` 文件。构建不会替换已安装的应用。

## 3. 校验和安装

在 **ZIP 所在目录**运行以下命令。若收到的是他人提供的构建，请先核实来源，校验文件也应来自可信渠道。

```sh
shasum -a 256 -c DSH-Companion-3.6.3-arm64.zip.sha256
```

确认显示 `OK`。用访达解压，把 `DSH Companion.app` 拖到系统或个人「应用程序」目录，再双击启动。当前开发构建使用本机签名，未经 Apple 公证。遇到系统拦截时，请核实来源或自行构建，保留系统安全设置。运行 App 无需单独安装 Node.js、编译器或 SDK。

## 4. 首次启动

| 阶段 | 获取的内容 | 预计流量 |
| --- | --- | --- |
| 首次启动 | 默认角色 Mao 与背景 | 约 4.6 MB |
| 启动后 | 本机语音合成与识别 | 约 330 MB |
| 首次登记声纹 | 说话人识别模型 | 约 28 MB |
| 切换到 Haru | 另一套角色与动作 | 按需下载 |

在菜单栏找到猫咪图标。桌宠模式下 Dock 没有常驻图标。先发送一条文字消息，再打开 DSH 的 **DSH Companion** 工作区核对会话。首次运行若未出现工作区，退出并重新打开 DSH。语音资源就绪后再打开麦克风测试。点击「检查语音资源更新」可以重试未完成的下载。

首次安装后，从菜单栏打开「DSH 权限」。未发送消息时可先检查「下轮」，发送后再查看「当前」或「上次」。如果一直显示「等待 DSH」，先从「管理对话服务」确认服务已启动，重新打开 DSH 后选「刷新 DSH 权限」。群聊记忆需要手动启用。详情见[使用指南](usage.md)。

## 下载、镜像与离线准备

<img src="../images/downloads.png" width="458" alt="下载与更新设置，包含 GitHub 发布仓库和可选的资源镜像">

在「下载与更新设置…」中，**GitHub 发布仓库**填写 `shadeyang/dsh-companion`。默认从构建设置读取。应用查询最新正式 Release，只打开相应页面供手动下载。没有正式 Release 时会提示暂时无法检查更新，文字聊天与角色下载可继续使用。

**公共资源镜像**可留空。自建镜像须使用可信的 HTTPS 根地址，按 `<根地址>/<上游主机名>/<上游路径>` 放置原文件。禁止在地址中放账号、密码或查询参数。资源下载失败会尝试上游，版本查询仍需 GitHub API。

- 在联网的源码目录执行 `npm run assets:offline`，将生成的 `release/DSH-Assets` 文件夹与 App 并排放置。可选的 `DSH-Voice` 目录应包含与清单匹配的 `tts/` 和 `asr/`。这只解决资源准备，公网模型仍需要连接服务商。
- 构建时，`SHERPA_PYPI_MIRROR` 指定 PyPI 文件镜像根地址。`COMPANION_REPOSITORY`、`GITHUB_REPOSITORY` 和 GitHub `origin` 依次决定默认发布仓库。不要把访问令牌写入这些值。

## 测试与排错

已安装 DSH 并构建完成后，在源码根目录运行下列命令。后两项在临时用户目录和随机本机端口验证服务、角色、渲染及模拟麦克风。已有离线角色时可设置 `COMPANION_TEST_ASSETS` 指向 `DSH-Assets`。

```sh
npm run check:source
npm run test:app
npm run test:desktop
```

| 症状 | 处理 |
| --- | --- |
| 找不到 DSH 或桌面配置 | 检查应用名称、位置与首次登录。单独安装命令行程序无法提供所需的桌面配置。 |
| Core 校验失败 | 确认是 **5 R1** 原始文件，清除指向其他版本目录的环境变量。保留脚本的哈希校验。 |
| 资源未就绪 | 检查网络、磁盘空间和镜像设置。从菜单重试相应资源，具体操作见[使用指南](usage.md)。 |
| 服务启动失败 | 打开「管理对话服务 → 查看服务日志」，检查是否已有实例占用本机端口 12493。不要公开完整日志。 |

## 升级、回退和卸载

1. 更新前，在「分身与记忆」中导出已有分身。选择「退出桌宠并停止服务」，退出 DSH，单独备份旧 App、`~/.dsh-companion` 和 DSH 用户配置。需要保留会话时也备份 `~/.dsh/sessions`。这些目录含敏感信息。
2. 将新 App 替换到同一位置后启动。需要回退时停止两端，恢复前一版 App 与对应的数据备份。若 DSH 配置已有其他变更，逐项比对，避免整体覆盖。
3. 彻底卸载时，停止两端并移走 Companion。在 `~/.dsh/profiles/desktop/cordis.patch.yml` 中只移除 `# BEGIN local.dsh-companion managed workspace` 至 `# END local.dsh-companion managed workspace` 的完整区段，然后移走同级 `dsh-companion/` 目录。若标记不完整，先和 `~/.dsh-companion/backups/` 中的备份比对。
4. 重新打开 DSH 并验证原有会话。确认备份后再决定是否清理桌宠数据目录。请保留 DSH 的其他插件、凭据和会话。

下一步可阅读[使用指南](usage.md)，或查看[启动和会话架构](architecture.md)。
