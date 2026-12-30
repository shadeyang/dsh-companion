import { lstatSync } from 'node:fs'

// Only cache display data and output preferences, never voiceprints or permission decisions.
export function cachedDisplayValue(read) {
  let last
  return (path) => {
    const info = lstatSync(path, { bigint: true, throwIfNoEntry: false })
    if (!info?.isFile()) {
      last = undefined
      return read(path)
    }
    const key = [path, info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join('/')
    if (last?.key !== key) last = { key, value: read(path) }
    return last.value
  }
}
