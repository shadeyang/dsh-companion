#!/usr/bin/env node
import { createRequire } from 'node:module'
import { install, latestVersion, repo } from '../lib/install.mjs'

const require = createRequire(import.meta.url)
const pkg = require('../package.json')
const args = process.argv.slice(2)
const command = args[0] && !args[0].startsWith('-') ? args[0] : 'help'
const flag = (name) => {
  const index = args.indexOf(name)
  return index < 0 ? '' : args[index + 1] || ''
}
const has = (name) => args.includes(name)

const help = [
  'dsh-companion — 安装 DSH Companion（DeepSeek Harness 的 Live2D 桌宠客户端）',
  '',
  '用法 / Usage:',
  '  dsh-companion install [--release <版本>] [--dir <目录>] [--force] [--yes]',
  '  dsh-companion version',
  '  dsh-companion help',
  '',
  '默认从 GitHub Release 下载最新的 arm64 安装包，校验 SHA-256 后放入 /Applications。',
  'Downloads the latest arm64 archive from the GitHub Release, verifies its',
  'SHA-256 checksum and installs it into /Applications.',
].join('\n')

async function confirm(question) {
  if (!process.stdin.isTTY) return false
  process.stdout.write(question + ' [y/N] ')
  const answer = await new Promise((resolve) => {
    process.stdin.once('data', (chunk) => resolve(String(chunk).trim().toLowerCase()))
    process.stdin.once('end', () => resolve(''))
  })
  return answer === 'y' || answer === 'yes'
}

async function main() {
  if (command === 'help' || has('--help') || has('-h')) {
    console.log(help)
    return 0
  }
  if (command === 'version' || has('--version') || has('-v')) {
    console.log(pkg.version)
    return 0
  }
  if (command !== 'install') {
    console.error('未知命令：' + command)
    console.error(help)
    return 2
  }
  const release = flag('--release')
  if (!has('--yes') && !(await confirm('要下载并安装 DSH Companion 吗？约 140 MB。继续？'))) {
    console.log('已取消。稍后可以运行 dsh-companion install 继续。')
    return 0
  }
  const result = await install({
    version: release,
    directory: flag('--dir'),
    force: has('--force'),
  })
  const action = { installed: '安装完成', replaced: '已覆盖旧版本', kept: '已是该版本' }[result.action]
  console.log(action + '：' + result.version + ' → ' + result.folder)
  console.log('')
  console.log('接下来 / Next:')
  console.log('  1. 安装并登录 DeepSeek Harness 桌面端（https://deepseek.com/download/）')
  console.log('  2. 启动 DSH Companion，在菜单栏找到猫咪图标')
  console.log('  3. 首次启动会下载角色与语音资源，请保持联网')
  console.log('')
  console.log('完整说明：https://github.com/' + repo + '/blob/main/docs/zh-CN/install.md')
  return 0
}

main()
  .then((code) => {
    process.exitCode = code
  })
  .catch((error) => {
    // A failed postinstall must not fail `npm i -g`: the package is installed
    // either way and the user can retry the download later.
    if (process.env.npm_lifecycle_event === 'postinstall') {
      console.error('DSH Companion 自动安装未完成：' + (error?.message || error))
      console.error('可稍后手动运行：dsh-companion install')
      process.exitCode = 0
      return
    }
    console.error(error?.message || error)
    process.exitCode = 1
  })
