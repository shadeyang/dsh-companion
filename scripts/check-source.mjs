// Check the paths selected for version control, never user profiles or build directories.
import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync } from 'node:fs'
const paths = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
  { encoding: 'utf8' },
)
  .split('\0')
  .filter(Boolean)
const screenshots = new Set([
  'docs/images/downloads.png',
  'docs/images/mao-chat.gif',
  'docs/images/haru-chat.gif',
  'docs/images/caption-3.7.5.gif',
  'docs/images/storage-3.7.5.gif',
  'docs/images/history-greetings-3.9.3.png',
  'docs/images/history-search-3.9.3.png',
  'docs/images/history-search-3.9.3.gif',
  'docs/images/menu-bar-3.9.3.png',
  'docs/images/pet-menu-3.9.3.png',
  'docs/images/shortcuts-3.9.3.png',
  'docs/images/shortcuts-3.9.3.gif',
  'docs/images/memory-3.9.3.gif',
  'docs/images/character-manager-3.8.4.png',
])
const failures = []
for (const path of paths) {
  if (
    !/^(?:desktop|scripts|plugin|portable|profile|media|design|licenses|integration|tests|npm)\//.test(
      path,
    ) &&
      !/^docs\/(?:zh-CN|en)\/(?:install|usage|architecture|porting)\.md$/.test(path) &&
      !/^\.github\/workflows\/[\w.-]+\.ya?ml$/.test(path) &&
      !screenshots.has(path) &&
    ![
      'README.md',
      'README.en.md',
      'docs/zh-CN/roadmap.md',
      'CHANGELOG.md',
      'HANDOFF.md',
      'LICENSE',
      'THIRD_PARTY.md',
      'package.json',
      'package-lock.json',
      '.gitignore',
    ].includes(path)
  )
    failures.push(path)
  else if (
    /(^|\/)(?:run|backups|out|dist|verification|release|node_modules|\.env[^/]*|\.dsh[^/]*|\.credentials[^/]*|credentials\.json|speakers\.(?:json|cache[^/]*)|seed\.json|live2dcubismcore\.[^/]*)($|\/)|\.(?:onnx|dylib|moc3|zip|dshsoul|pem|p12|key|p8|pfx|der|cer|cert|crt|csr|keychain|keychain-db|wav|pcm|mp3|mp4|log|bin|tsbuildinfo|map)$/i.test(
      path,
    )
  )
    failures.push(path)
  else if (!lstatSync(path).isFile()) failures.push(path)
  else if (path.endsWith('.png')) {
    if (
      ![
        ...screenshots,
        'design/companion.png',
        'desktop/resources/companion.png',
        'desktop/resources/tray-icon.png',
        'desktop/resources/tray-icon@2x.png',
      ].includes(path)
    )
      failures.push(path)
  } else if (
    !/\.gif$/i.test(path) &&
    /\/Users\/[\w.-]+\/|-----BEGIN (?:[A-Z ]*PRIVATE KEY|CERTIFICATE)-----|(?:gh[pousr]_|github_pat_|sk-)[\w-]{24,}|\x00/.test(
      readFileSync(path, 'utf8'),
    )
  )
    failures.push(path)
}
if (failures.length) throw Error('请检查待提交文件 ' + failures.join(', '))
console.log(
  'Source checks passed for ' +
    paths.length +
    ' files. Review licenses and changes before publishing.',
)
