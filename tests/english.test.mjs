import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { VoiceStream } from '../plugin/voice.mjs'

test('Melo pronunciation uses valid English phones and preserves the downloaded dictionary', (t) => {
  const work = mkdtempSync(join(tmpdir(), 'companion-en-'))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  const source = fileURLToPath(new URL('english.cpp', import.meta.url))
  const binary = join(work, 'test-english')
  const file = join(work, 'lexicon.txt')
  const vocabulary = 'hello world computer voice over voiceover assistant desktop'
    .split(' ')
    .map((word) => word + ' hh 7\n')
    .join('')
  writeFileSync(file, vocabulary, { mode: 0o400 })
  execFileSync('c++', ['-std=c++17', '-Wall', '-Wextra', '-Werror', source, '-o', binary])
  assert.match(
    execFileSync(binary, [file], { cwd: work, encoding: 'utf8' }),
    /English frontend passed/,
  )
  assert.equal(readFileSync(file, 'utf8'), vocabulary)
})

test('streaming and fallback keep the English original in captions and out of pronunciation metadata', async () => {
  const original = '请打开 GitHub Desktop。查看 workspace 和 WebSocket，读一下 README。'
  const captions = [],
    spoken = [],
    natural = [],
    packets = []
  const pipe = new VoiceStream({
    model: {},
    signal: new AbortController().signal,
    turn: 'test',
    stats: { synth: 0, errors: 0 },
    onCaption: (p) => captions.push(p.display_text.text),
    natural: {
      stream: async (text) => {
        natural.push(text)
        return false
      },
    },
    media: {
      request: async ({ text }) => {
        spoken.push(text)
        return { audio: 'ok', volumes: [1], slice_length: 20 }
      },
    },
    send: (event, p) => {
      if (event === 'audio') packets.push(p.display_text.text)
    },
  })
  for (const char of original) pipe.feed(char)
  await pipe.finish(original)
  for (const parts of [captions, packets, natural, spoken]) assert.equal(parts.join(''), original)
})
