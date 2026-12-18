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
const failures = []
for (const path of paths) {
  if (
    !/^(?:desktop|scripts|plugin|portable|profile|media|design|licenses|integration|tests)\//.test(
      path,
    ) &&
    ![
      'README.md',
      'CHANGELOG.md',
      'LICENSE',
      'THIRD_PARTY.md',
      'package.json',
      'package-lock.json',
      '.gitignore',
    ].includes(path)
  )
    failures.push(path)
  else if (
    /(^|\/)(?:run|backups|out|dist|verification|release|node_modules|\.env[^/]*|\.dsh[^/]*|\.credentials[^/]*|credentials\.json|speakers\.json|seed\.json|live2dcubismcore\.[^/]*)($|\/)|\.(?:onnx|dylib|moc3|zip|dshsoul|pem|p12|key|wav|pcm|mp3|mp4|log|bin|tsbuildinfo|map)$/i.test(
      path,
    )
  )
    failures.push(path)
  else if (!lstatSync(path).isFile()) failures.push(path)
  else if (path.endsWith('.png')) {
    if (
      ![
        'design/companion.png',
        'desktop/resources/companion.png',
        'desktop/resources/tray-icon.png',
        'desktop/resources/tray-icon@2x.png',
      ].includes(path)
    )
      failures.push(path)
  } else if (
    /\/Users\/[\w.-]+\/|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:gh[pousr]_|github_pat_|sk-)[\w-]{24,}|\x00/.test(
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
