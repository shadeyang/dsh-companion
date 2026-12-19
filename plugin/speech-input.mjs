// Input is mono 16 kHz PCM. Never infer speech duration from the length of
// the buffer: VAD includes both a pre-roll and a trailing silence interval.
export const shortHint = '语音太短，请再说一次'
export const unclearHint = '声音太杂，没听清'

export function checkClip(samples) {
  if (samples.length < 4000) return shortHint
  let voiced = 0,
    run = 0,
    longest = 0,
    usable = 0
  for (let i = 0; i + 320 <= samples.length; i += 320) {
    let sum = 0,
      power = 0,
      changes = 0,
      clipped = 0,
      center = 0,
      neighbors = 0,
      cross = 0
    for (let j = i; j < i + 320; j++) {
      const x = samples[j]
      if (!Number.isFinite(x)) return unclearHint
      sum += x
      power += x * x
      if (j > i && Math.sign(samples[j - 1]) !== Math.sign(x)) changes++
      // A pure tone has x[n-1] + x[n+1] proportional to x[n]. Using
      // samples four positions apart also detects lower pitched beeps.
      if (j >= i + 8) {
        const mid = samples[j - 4]
        const sides = x + samples[j - 8]
        center += mid * mid
        neighbors += sides * sides
        cross += mid * sides
      }
      if (Math.abs(x) >= 0.99) clipped++
    }
    if (power / 320 - (sum / 320) ** 2 < 0.000009) {
      run = 0
      continue
    }
    voiced++
    // A few fricatives are normal. Reject clips dominated by hiss or overload.
    const residual = neighbors - (cross * cross) / Math.max(center, 1e-12)
    if (changes > 125 || clipped > 48 || residual < 0.0001 * power) {
      run = 0
      continue
    }
    usable++
    longest = Math.max(longest, ++run)
  }
  if (!voiced) return unclearHint
  if (voiced < 12) return shortHint
  if (usable < 8 || longest < 4 || usable < voiced * 0.5) return unclearHint
}

export function transcription(raw) {
  if (typeof raw !== 'string') return ''
  const text = raw.replace(/<\|[^<>|]{1,64}\|>/g, '').trim()
  if (!text || text.length > 4096) return ''
  if (
    /^[\[【(（](?:噪音|噪声|杂音|音乐声?|掌声|笑声|背景音乐|听不清|noise|silence|inaudible|applause|laughter|music)[\]】)）][。.]*$/i.test(
      text,
    )
  )
    return ''
  const words = text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
  if (!words || /^(?:[嗯唔呃啊额哦噢哎呀诶欸咳哈嘶嘘]+|u+h+|u+m+|h+m+|a+h+)$/.test(words)) return ''
  if (/^(.{1,6})\1{3,}$/u.test(words)) return ''
  return text
}

export function uncertainVoice(match) {
  if (match.id !== 'unknown') return
  if (match.reason === 'ambiguous') return '声纹难以区分，请一次一人说话'
  if (match.voiced < 16000) return '短句未确认，请再多说几个字'
}
