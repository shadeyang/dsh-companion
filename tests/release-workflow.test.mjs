import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import yaml from '../desktop/node_modules/yaml/index.js'

const workflow = yaml.parse(readFileSync('.github/workflows/release.yml', 'utf8'))
const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const tag = 'v' + version

// Exercise the real shell steps against a fake GitHub endpoint and CLI.
function run(t, job, name, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'companion-release-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'curl'), '#!/bin/sh\nprintf "%s" "$HTTP_STATUS"\n', { mode: 0o700 })
  writeFileSync(join(dir, 'gh'), '#!/bin/sh\necho "$@" >> "$CALLS"\n', { mode: 0o700 })
  const step = workflow.jobs[job].steps.find((s) => s.name === name)
  const file = join(dir, 'result')
  writeFileSync(file, '')
  const result = spawnSync('bash', ['-e', '-c', step.run], {
    encoding: 'utf8',
    env: {
      PATH: dir + ':' + process.env.PATH,
      HOME: dir,
      RUNNER_TEMP: dir,
      GITHUB_API_URL: 'https://example.invalid',
      GITHUB_REPOSITORY: 'example/repo',
      GITHUB_REF_TYPE: 'branch',
      GITHUB_EVENT_NAME: 'push',
      GITHUB_SHA: 'abc',
      GITHUB_STEP_SUMMARY: join(dir, 'summary'),
      GITHUB_OUTPUT: file,
      CALLS: file,
      VERSION: version,
      TAG: tag,
      GH_TOKEN: 'fixture',
      HTTP_STATUS: '404',
      ...env,
    },
  })
  return { ...result, output: readFileSync(file, 'utf8') }
}
const plan = (t, env) => run(t, 'plan', 'Decide whether to build and publish', env)
const publish = (t, env) => run(t, 'publish', 'Publish GitHub Release', env)

test('release plan skips existing versions and keeps manual builds private by default', (t) => {
  assert.match(plan(t).output, /build=true\npublish=true/)
  assert.match(plan(t, { HTTP_STATUS: '200' }).output, /build=false\npublish=false/)
  assert.match(
    plan(t, { GITHUB_EVENT_NAME: 'workflow_dispatch', DISPATCH_PUBLISH: 'false' }).output,
    /build=true\npublish=false/,
  )
  assert.equal(plan(t, { GITHUB_REF_TYPE: 'tag', GITHUB_REF_NAME: 'v0.0.0' }).status, 1)
})

test('the npm-only run reuses an existing release and needs no build', (t) => {
  const result = plan(t, {
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    DISPATCH_PUBLISH: 'false',
    DISPATCH_NPM_ONLY: 'true',
    HTTP_STATUS: '200',
  })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.output, /build=false\npublish=false\nnpm_only=true/)
})

test('the npm-only run refuses to publish when the release is missing', (t) => {
  const result = plan(t, {
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    DISPATCH_PUBLISH: 'false',
    DISPATCH_NPM_ONLY: 'true',
    HTTP_STATUS: '404',
  })
  assert.equal(result.status, 1)
  assert.equal(result.output, '')
})

test('release API failures cannot trigger publication or replacement', (t) => {
  for (const HTTP_STATUS of ['403', '429', '503']) {
    for (const fn of [plan, publish]) {
      const result = fn(t, { HTTP_STATUS })
      assert.equal(result.status, 1, result.stderr)
      assert.equal(result.output, '')
    }
  }
})

test('the npm publish keeps the prerequisites for trusted publishing', (t) => {
  const job = workflow.jobs['publish-npm']
  assert.equal(job.permissions['id-token'], 'write')
  const setup = job.steps.find((s) => s.uses?.startsWith('actions/setup-node'))
  assert.ok(Number(setup.with['node-version']) >= 24, 'Node 24 ships npm 11.5.1 or later')
  assert.ok(job.steps.some((s) => s.name === 'Check the npm client'))
})

test('the npm client check rejects versions without trusted publishing support', (t) => {
  const step = workflow.jobs['publish-npm'].steps.find((s) => s.name === 'Check the npm client')
  const check = (reported) => {
    const dir = mkdtempSync(join(tmpdir(), 'companion-npm-client-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    writeFileSync(join(dir, 'npm'), `#!/bin/sh\necho ${reported}\n`, { mode: 0o700 })
    return spawnSync('bash', ['-e', '-c', step.run], {
      encoding: 'utf8',
      env: { PATH: dir + ':' + process.env.PATH, HOME: dir },
    })
  }
  assert.equal(check('11.5.1').status, 0)
  assert.equal(check('12.0.0').status, 0)
  assert.equal(check('11.5.0').status, 1)
  assert.equal(check('10.9.9').status, 1)
})

test('a release appearing during packaging is preserved on main', (t) => {
  const existing = publish(t, { HTTP_STATUS: '200' })
  assert.equal(existing.status, 0, existing.stderr)
  assert.equal(existing.output, '')
  const created = publish(t)
  assert.equal(created.status, 0, created.stderr)
  assert.ok(created.output.includes('release create ' + tag + ' '))
  assert.match(created.output, /--target abc/)
  const rebuild = publish(t, { GITHUB_REF_TYPE: 'tag', HTTP_STATUS: '200' })
  assert.match(rebuild.output, /release upload .*--clobber/)
})
