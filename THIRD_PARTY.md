# 第三方组件

根目录的 [MIT 许可证](LICENSE) 仅适用于 DSH Companion 自行新增的代码。上游代码、依赖、SDK、模型与素材保留各自的版权声明和使用条件。应用内的许可文件位于 `Contents/Resources/companion/licenses/`。

| 组件 | 来源和说明 |
| --- | --- |
| 桌宠前端 | 基于 Open-LLM-VTuber 定制。见 [Open-LLM-VTuber License 1.0](desktop/LICENSE) 中的附加条款。 |
| Live2D Cubism Web Framework、Core 与示例代码 | 见 desktop/src/renderer/WebSDK 各子目录中的声明、LICENSE.md 和 Core/RedistributableFiles.txt。Core 属于单独授权组件。发布前应核对 [SDK 许可](https://www.live2d.com/en/download/cubism-sdk/release-license/)。 |
| Mao、Haru、示例背景 | 模型文件和示例背景不随源码或安装包分发。文档的桌宠截图展示了 Mao 和 Haru（© Live2D Inc.），使用演示对话，角色形象保留各自授权。客户端从 [CubismWebSamples](https://github.com/Live2D/CubismWebSamples) 下载清单锁定的资源。使用和再分发请核对 [示例数据条款](https://www.live2d.com/en/learn/sample/)。 |
| Electron、React、ws、js-yaml 及前端依赖 | 版本见两份 package-lock.json。Electron、ws 和 js-yaml 声明在 licenses 目录。 |
| pinyin-pro | [3.29.5](https://github.com/zh-lx/pinyin-pro)，用于离线判断中文词组读音。构建时附带 MIT 许可原文 `licenses/pinyin-pro.txt`。 |
| sherpa-onnx | [1.10.46](https://pypi.org/project/sherpa-onnx/1.10.46/)，构建时提取 C API、运行库和 LICENSE。 |
| ONNX Runtime、Silero VAD、vad-web | 见 licenses 目录。 |
| 合成、识别、声纹模型 | 来自 [sherpa-onnx 发布资源](https://github.com/k2-fsa/sherpa-onnx/releases)，见 portable/voice.json 和 portable/resources.mjs。模型单独下载，适用各自上游授权。 |
| 自然语音 | [Qwen3-TTS 0.6B MLX 4-bit](https://huggingface.co/mlx-community/Qwen3-TTS-12Hz-0.6B-CustomVoice-4bit)、[Python 独立运行环境](https://github.com/astral-sh/python-build-standalone)、[MLX Audio](https://pypi.org/project/mlx-audio/) 及其依赖由用户的 Mac 在运行时下载，具体来源和摘要见 [资源清单](portable/natural.json)。各组件遵循其上游许可，运行环境保留各包附带的声明。 |
| DeepSeek Harness | 用户自行安装、登录和配置。未包含官方应用或账号。 |

## Cubism Core 与可选素材

与 [官方 Web 示例的做法](https://github.com/Live2D/CubismWebSamples#live2d-cubism-core-for-web)一致，专有 Core 的实现和声明文件不纳入源码仓库。开发者自行获取后在本机构建。打包应用包含运行所需的 Core，实现文件保持原样。公开分发应用前请复核 [Live2D 专有软件协议](https://www.live2d.com/eula/live2d-proprietary-software-license-agreement_en.html)，特别是第 5 节。
