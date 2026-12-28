# @shadeyang/dsh-companion

DSH Companion 的安装器 —— [DeepSeek Harness](https://www.deepseek.com/harness/) 的第三方 macOS Live2D 桌宠客户端。

这个包**不包含应用本体**。它从 GitHub Release 下载已发布的 arm64 安装包，校验发布方给出的 SHA-256，优先安装到 `/Applications`。该目录不可写时，安装到 `~/Applications`。

## 安装

```sh
npm install -g @shadeyang/dsh-companion
```

`postinstall` 会自动下载并安装（约 140 MB）。若网络受限或自动安装失败，可稍后手动执行：

```sh
dsh-companion install
```

## 命令

```sh
dsh-companion install                    # 安装最新版本
dsh-companion install --release 3.8.4    # 安装指定版本
dsh-companion install --dir ~/Applications
dsh-companion install --force            # 已是该版本时也重新安装
dsh-companion version                    # 打印安装器版本
```

## 环境变量

| 变量 | 作用 |
| --- | --- |
| `GITHUB_TOKEN` / `GH_TOKEN` | 查询 Release 与下载附件时带上令牌，避免匿名 API 速率限制 |

## 系统要求

- macOS 13 或更高版本
- Apple Silicon（arm64）
- 已安装并登录 [DeepSeek Harness 桌面端](https://deepseek.com/download/)（本安装器不包含 DSH）

## 签名状态

自动构建使用 ad-hoc 临时签名，**未经 Developer ID 签名和 Apple 公证**。首次打开可能被 macOS 拦截：确认来源可靠且校验和一致后，在「系统设置 → 隐私与安全性」选择「仍要打开」。请勿关闭 Gatekeeper 或系统完整性保护。

## 相关链接

- 项目主页：https://github.com/shadeyang/dsh-companion
- 安装说明（中文）：https://github.com/shadeyang/dsh-companion/blob/main/docs/zh-CN/install.md
- 安装说明（English）：https://github.com/shadeyang/dsh-companion/blob/main/docs/en/install.md
- Homebrew cask：`brew tap shadeyang/homebrew-dsh-companion && brew trust shadeyang/dsh-companion && brew install --cask shadeyang/dsh-companion/dsh-companion`

## 许可

MIT，见仓库根目录 `LICENSE`。
