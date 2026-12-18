import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { repositoryName } from '../portable/channel.mjs'
let remote = process.env.COMPANION_REPOSITORY || process.env.GITHUB_REPOSITORY
if (!remote) {
  try {
    const url = execFileSync('git', ['remote', 'get-url', 'origin'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    remote = url
      .match(
        /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([^/]+\/[^/]+?)\/?$/i,
      )?.[1]
      ?.replace(/\.git$/, '')
  } catch {}
}
if (remote && !repositoryName(remote)) throw Error('COMPANION_REPOSITORY should be owner/repo')
writeFileSync(process.argv[2], JSON.stringify({ repository: remote || '' }))
