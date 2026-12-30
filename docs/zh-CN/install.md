[首页](../../README.md) › **安装与构建** · [使用指南](usage.md) · [架构设计](architecture.md) · [English](../en/install.md)

# 在 Mac 上安装 DSH Companion

先完成第 1 步，确保 DSH 能正常对话。若 [Releases](https://github.com/shadeyang/dsh-companion/releases) 页面已有正式版本，可用 [Homebrew](#homebrew) 或 [npm](#npm) 在线安装，也可按[直接下载 Release 版本](#直接下载-release-版本)手动下载；没有正式版本时从源码构建。GitHub 自动生成的源码压缩包不包含 `.app`。

## 1. 先验证 DeepSeek Harness

- 在「关于本机」确认使用 Apple 芯片，系统为 macOS 13 或更高版本。当前构建脚本只支持 `arm64`。
- 从 [DeepSeek 官方下载页](https://deepseek.com/download/)获取 **DeepSeek Harness** 桌面端。将 `DeepSeek Harness.app` 放在 `/Applications` 或 `~/Applications`，保留原文件名。
- 打开 DSH，完成登录或服务商配置，发送一条消息并确认能得到回复。首次启动会生成桌宠加载插件所需的桌面配置。本文对应 Companion 3.8.4，已测试 DSH 0.4.0-rc.1。

## 在线安装

两种方式取的是同一个 GitHub Release 里的应用本体，都会先校验发布方给出的 SHA-256，再放入 `/Applications`；该目录不可写时改用 `~/Applications`。**DeepSeek Harness 桌面端不包含在内**，需要先完成第 1 步。

### Homebrew

```sh
brew tap shadeyang/homebrew-dsh-companion
brew trust shadeyang/dsh-companion
brew install --cask shadeyang/dsh-companion/dsh-companion
```

`brew trust` 是 Homebrew 7 及以上对第三方 tap 的要求；更早的版本没有这一步，直接安装即可。信任只针对这一个 tap，不会放开其他来源。

tap 里的 cask 由应用仓库的 `scripts/homebrew-cask.mjs` 从已发布附件生成，版本号与 SHA-256 始终与 Release 一致。应用仓库发布新版本后，tap 会在半小时内自动同步。

更新与卸载：

```sh
brew update && brew upgrade --cask dsh-companion
brew uninstall --cask dsh-companion          # 保留角色、记忆与对话记录
brew uninstall --cask --zap dsh-companion     # 同时删除 ~/.dsh-companion 中的数据
```

### npm

```sh
npm install -g @shadeyang/dsh-companion
```

安装器自身不含应用体积。安装完成后 `postinstall` 会下载最新的 arm64 安装包并安装；网络受限或自动安装失败时，可稍后手动执行：

```sh
dsh-companion install
dsh-companion install --release 3.8.4   # 安装指定版本
```

**签名与公证状态与直接下载一致。** 两种方式拿到的都是 ad-hoc 临时签名、未经 Developer ID 签名和 Apple 公证的构建，首次打开可能被 macOS 拦截。确认来源可靠且校验和一致后，在「系统设置 → 隐私与安全性」选择「仍要打开」。不要关闭 Gatekeeper 或系统完整性保护。Homebrew 会在安装时校验 SHA-256，npm 安装器也会校验发布方给出的同一个值。

## 直接下载 Release 版本

仓库的 [Releases](https://github.com/shadeyang/dsh-companion/releases) 页面发布由 GitHub Actions 自动构建的安装包：推送到 `main` 且版本号尚无对应 Release 时会自动构建并发布，也可以推送 `v*` 标签重新构建。每个正式版本包含 `DSH-Companion-<版本>-arm64.zip` 和同名 `.sha256`。它只适用于 **Apple Silicon（arm64）**、macOS 13 或更高版本，并且需要先完成第 1 步。不要下载 GitHub 自动生成的 **Source code** 压缩包，它只有源码，不含 `.app`。

**签名与公证状态。** 自动构建使用 ad-hoc 临时签名，没有 Developer ID 签名，也没有经过 Apple 公证。未公证的 App 从浏览器下载后首次打开会被 macOS 拦截，提示无法验证开发者或无法检查是否包含恶意软件。请先确认来源可靠且校验和一致，再按以下方式处理：

1. 打开「系统设置 → 隐私与安全性」，在底部被拦截的提示处点击「仍要打开」，再在确认对话框中允许。旧版 macOS 也可在访达中右键 `DSH Companion.app` 并选择「打开」。
2. 如果不信任这个构建，不要运行它，也不要为了运行它关闭 Gatekeeper 或系统完整性保护。可以改用第 2 步从源码自行构建。发布说明会标注该版本是否经过 Developer ID 签名与 Apple 公证；只有公证构建首次打开时无需以上步骤。

**更新不会自动安装。** 菜单栏「下载与更新设置…」只查询最新正式 Release 并打开对应页面，替换版本仍需手动下载。查询只认已发布、非预发布、标签格式为 `v<主>.<次>.<修订>` 且版本高于当前的 Release。

**下载、校验和替换。**

1. 从同一个 Release 页面同时下载 ZIP 和 `.sha256` 文件；发布说明正文也列有 SHA-256。
2. 在 ZIP 所在目录运行 `shasum -a 256 -c DSH-Companion-<版本>-arm64.zip.sha256`，确认显示 `OK` 后再解压。
3. 先退出正在运行的 DSH Companion（菜单栏猫咪图标 → 退出），用访达解压，把 `DSH Companion.app` 拖到「应用程序」并确认替换旧版。对话、记忆和设置保存在 `~/.dsh-companion`，替换 App 不会删除它们；升级前建议按[升级、回退和卸载](#升级回退和卸载)备份。
4. 每次自动构建的临时签名不同，替换版本后 macOS 可能再次询问是否允许访问 `DSH Companion Safe Storage`，也可能重新请求麦克风权限。确认是自己下载并校验过的构建后再允许；不要删除声纹加密密钥。

**首次启动仍需要联网。** Release 只包含应用本体，不包含角色、背景、语音模型，也不包含 DeepSeek Harness。首次启动的下载量和离线准备方式见[第 4 步](#4-首次启动)与[下载、镜像与离线准备](#下载镜像与离线准备)；公网模型仍需要连接所选服务商。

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

### 可选的本地自签名

普通构建使用临时签名，不写入钥匙串信任设置。在同一台 Mac 反复开发时，可在完成依赖安装后运行以下命令。先核对[签名脚本](../../scripts/local-signing.mjs)，仅在自己的开发机上启用。

```sh
npm run signing:setup
npm run build
codesign --verify --deep --strict "run/build.noindex/mac-arm64/DSH Companion.app"
codesign -d -r- "run/build.noindex/mac-arm64/DSH Companion.app"
```

- 首次设置会生成一张约十年有效的自签名证书 `DSH Companion Local Code Signing`。脚本将私钥以不可导出的方式导入当前登录钥匙串，删除临时文件，向当前用户申请仅用于代码签名的信任。macOS 可能要求确认信任或允许系统签名工具使用私钥。只在本人发起设置或构建时确认。这项信任适用于该证书签署的代码，请保护好开发账户。
- 后续构建会核对钥匙串与 `~/Library/Application Support/DSH Companion/Signing/local-signing.cer` 中的公开证书。主程序、辅助进程、框架和语音组件由内向外签名。最后一条命令应显示应用标识与固定证书的要求。证书失效、配置不完整或签名不匹配会中止构建。信任请求中断时可重新运行设置命令，复用已生成的证书。
- 更换签名身份后，系统可能再次询问是否允许访问 `DSH Companion Safe Storage`。如确认来自自己的构建，可在系统对话框选择「始终允许」。[Electron 钥匙串访问](https://www.electronjs.org/docs/latest/api/safe-storage)仍由 macOS 控制。自签名不能保证所有版本都免提示。不要删除声纹加密密钥。
- 固定本机签名的版本首次识别时需读取原声纹，可能提示授权。随后用独立的钥匙串密钥（`DSH Companion Voice Cache`）加密识别缓存，后续重装可复用。编辑或删除声纹会清除缓存。辅助程序、签名或声纹档案变化时，可能需要重新授权。若要手动清除缓存，请退出应用后删除 `~/.dsh-companion/speakers.cache`，保留原档案及钥匙串密钥。
- 需要撤销时，在「钥匙串访问」的「登录」钥匙串中找到上述证书，将「信任」中的代码签名恢复为系统默认值。保留私钥和公开证书可供重新启用。换电脑时重新生成本机身份。不要提交证书、私钥、钥匙串或本机配置。
- [自签名](https://support.apple.com/zh-cn/guide/keychain-access/kyca8916/mac)仅适用于本地开发。公开发布预编译 App 时，应使用自己的 Developer ID Application 证书并进行 Apple 公证。请勿要求下载者信任个人证书或关闭系统保护。

## 3. 校验和安装

在 **ZIP 所在目录**运行以下命令。若收到的是他人提供的构建，请先核实来源，校验文件也应来自可信渠道。

```sh
shasum -a 256 -c DSH-Companion-3.8.4-arm64.zip.sha256
```

确认显示 `OK`。用访达解压，把 `DSH Companion.app` 拖到系统或个人「应用程序」目录，再双击启动。开发构建可能使用临时签名或本机自签名，未经 Apple 公证。遇到系统拦截时，请核实来源或自行构建，保留系统安全设置。从 Release 下载的构建另见[直接下载 Release 版本](#直接下载-release-版本)。运行 App 无需单独安装 Node.js、编译器或 SDK。

## 4. 首次启动

| 阶段 | 获取的内容 | 预计流量 |
| --- | --- | --- |
| 首次启动 | 默认角色 Mao 与背景 | 约 4.6 MB |
| 启动后 | 本机语音合成与识别 | 约 330 MB |
| macOS 15 及以上默认启用 | Qwen3-TTS 自然语音和独立运行环境 | 约 1.83 GB，建议另留 3 GB 可用空间 |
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

## 自动构建与发布（维护者）

- 推送到 `main` 或创建 Pull Request 时，`.github/workflows/ci.yml` 在 `ubuntu-latest` 运行器安装依赖、执行 `npm run check:source` 与 `npm test`。
- 推送到 `main` 时，`.github/workflows/release.yml` 检查根目录和 `desktop/package.json` 的版本及更新记录。只有 GitHub 明确返回该版本不存在，才会自动构建和发布。已有版本会跳过，查询失败会停止。推送与版本匹配的 `v*` 标签可以重建并替换附件。手动运行默认只保存构建产物，勾选 `publish` 才会发布。
- 测试在 Ubuntu 运行。自动打包首先用 `macos-15-intel` 交叉编译，检查 Electron、辅助进程和语音组件的 arm64 架构及应用签名。**成品仍仅支持 Apple Silicon**。打包完成后由单独的 Ubuntu 任务校验 SHA-256 并发布。
- 如果构建机排队超时，在 Actions 的 Release 运行页选择 **Re-run failed jobs**。自动模式在重跑时改用 `macos-26` 原生 arm64。手动运行可用 `runner` 固定构建机。若只有 `publish` 失败，在构建产物仍可下载时仅重跑失败任务即可，无需重新打包。
- Cubism Core 不进入仓库。接受 [Live2D SDK 条款](https://www.live2d.com/en/sdk/download/web/)后，在仓库 Settings → Secrets and variables → Actions → Variables 新建 `CUBISM_SDK_ACCEPTED`，值设为 `1`。构建会从 `cubism.live2d.com` 下载官方 `CubismSdkForWeb-5-r.1.zip` 并校验 Core 文件哈希；未配置时流程会明确报错。Core 不放进 GitHub Secret：Secret 单个上限 48 KB，压缩后的 Core 仍超出这一限制。
- 运行器没有本机签名身份，`scripts/package-mac` 使用 ad-hoc 临时签名，产物未公证，Release 说明与安装指南均按此说明。需要发布 Developer ID 签名并公证的构建时，请在本机按 Apple 流程签名、公证后手动上传替换 Release 资产，并更新说明。
- 发版步骤：更新根目录与 `desktop/package.json` 的版本号及 `CHANGELOG.md`，提交并推送到 `main`，等待 Release 工作流完成即可；需要重建已发布版本时再推送 `v<版本>` 标签。Release 说明由 `scripts/release-notes.mjs` 从 `CHANGELOG.md` 对应版本条目生成，并附下载注意事项与 SHA-256。
- Release 发布后，工作流同时发布 npm 包 `@shadeyang/dsh-companion`（源码在仓库的 `npm/` 目录）。它不含应用体积，只在安装时从 Release 下载并校验 SHA-256。npm 的 scope 随账号自动获得，**不需要另建组织**。
- npm 发布走 **trusted publishing（OIDC）**：在 npmjs.com 的包设置页找到 **Trusted Publisher**，选 GitHub Actions，填 Organization or user = `shadeyang`、Repository = `dsh-companion`、Workflow filename = `release.yml`（只填文件名），并允许 `npm publish`（只给 staged publish 的话每次发版都要人工审核）。CI 随后用 GitHub 的 OIDC 身份发布，**仓库里不保存任何 npm 凭据**。这一登记只能在网页上完成 —— npm 不允许带 *bypass 2FA* 的令牌做账号或包设置修改。工作流固定使用 Node 24，并在发布前校验 npm 版本（trusted publishing 需要 npm ≥ 11.5.1）。发布带 `--provenance`，npm 页面会显示对应的构建记录。
  - 想再收紧一步，可在同一个设置页把 **Publishing access** 设为 "Require two-factor authentication and disallow tokens"，彻底关闭令牌路径。
  - 另一条退路是 **staged publishing**：CI 发布暂存版本，维护者用 2FA 逐个批准。适合不方便配 trusted publisher 的情况，但每次发版都要人工点一次。
  - 注意 npm 已宣布 **2027-02-28** 起终止 bypass-2FA 令牌的直接发布权并自动过期该类令牌 —— 只靠令牌发布的方案到那天就会失效，trusted publishing 没有这个期限。
- npm 包不含应用产物，因此可以在**没有 macOS 构建机**时单独发布：在 Actions 的 Release 页手动运行，勾选 `npm_only`。该模式复用已存在的 Release，跳过打包与 Release 资产覆盖，只发布 npm 包并触发 tap 同步；Release 不存在时会直接报错。
- Homebrew cask 放在独立仓库 `shadeyang/homebrew-dsh-companion`，cask 模板只有主仓的 `scripts/homebrew-cask.mjs` 一份。发版后主仓用 **SSH 部署密钥**（仓库 Secret `TAP_DEPLOY_KEY`，只对 tap 仓有写权限）直接检出 tap 仓、重新生成 cask 并提交，密钥的作用范围仅限那一个仓库。tap 仓自身另带每半小时的定时任务作为兜底，但 GitHub 在新仓库上可能数小时才激活 cron，因此不要只依赖定时任务。缺少部署密钥时 cask 会停在上一版，直到下一次发版或定时任务真正触发。

## 升级、回退和卸载

1. 更新前，在「分身与记忆」中导出已有分身。选择「退出桌宠并停止服务」，退出 DSH，单独备份旧 App、`~/.dsh-companion` 和 DSH 用户配置。需要保留会话时也备份 `~/.dsh/sessions`。这些目录含敏感信息。
2. 将新 App 替换到同一位置后启动。需要回退时停止两端，恢复前一版 App 与对应的数据备份。若 DSH 配置已有其他变更，逐项比对，避免整体覆盖。
3. 彻底卸载时，停止两端并移走 Companion。在 `~/.dsh/profiles/desktop/cordis.patch.yml` 中只移除 `# BEGIN local.dsh-companion managed workspace` 至 `# END local.dsh-companion managed workspace` 的完整区段，然后移走同级 `dsh-companion/` 目录。若标记不完整，先和 `~/.dsh-companion/backups/` 中的备份比对。
4. 重新打开 DSH 并验证原有会话。确认备份后再决定是否清理桌宠数据目录。请保留 DSH 的其他插件、凭据和会话。

下一步可阅读[使用指南](usage.md)，或查看[启动和会话架构](architecture.md)。
