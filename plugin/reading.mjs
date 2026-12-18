// Speech-only normalization for the local Mandarin voice. Keep captions and DSH history untouched.
const han = '零一二三四五六七八九'
const digits = (s) => s.replace(/\d/g, (d) => han[Number(d)])

function integer(raw) {
  if (/^0\d/.test(raw) || raw.length > 16) return digits(raw)
  let result = '',
    zero = false
  const groups = raw.match(/\d{1,4}(?=(?:\d{4})*$)/g)
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i]
    let part = ''
    for (let j = 0; j < group.length; j++) {
      const n = Number(group[j])
      if (n === 0) {
        zero = true
        continue
      }
      if (zero && (result || part)) part += '零'
      zero = false
      part += han[n] + ['', '十', '百', '千'][group.length - j - 1]
    }
    if (part) result += part + ['', '万', '亿', '万亿'][groups.length - i - 1]
  }
  return result.replace(/^一十/, '十') || '零'
}
function decimal(s) {
  const [a, b] = s.replaceAll(',', '').split('.')
  return integer(a) + (b ? '点' + digits(b) : '')
}
const count = (n) => integer(String(Number(n)))
const year = (n) => digits(n) + '年'
const units = {
  '°C': '摄氏度',
  '°F': '华氏度',
  '℃': '摄氏度',
  '℉': '华氏度',
  '°': '度',
  'km/h': '千米每小时',
  'm/s': '米每秒',
  km: '千米',
  cm: '厘米',
  mm: '毫米',
  m: '米',
  'm²': '平方米',
  '㎡': '平方米',
  'm³': '立方米',
  kg: '千克',
  mg: '毫克',
  g: '克',
  mL: '毫升',
  ml: '毫升',
  L: '升',
  ms: '毫秒',
  s: '秒',
  min: '分钟',
  h: '小时',
  GHz: '吉赫兹',
  MHz: '兆赫兹',
  kHz: '千赫兹',
  Hz: '赫兹',
  TB: '太字节',
  GB: '吉字节',
  MB: '兆字节',
  KB: '千字节',
  B: '字节',
  'GB/s': '吉字节每秒',
  'MB/s': '兆字节每秒',
  Mbps: '兆比特每秒',
  Gbps: '吉比特每秒',
  mAh: '毫安时',
  kWh: '千瓦时',
  kW: '千瓦',
  W: '瓦',
  V: '伏',
  dB: '分贝',
}
const unitPattern = Object.keys(units)
  .sort((a, b) => b.length - a.length)
  .join('|')
const amount = String.raw`(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)`
const quantity = new RegExp(
  '([+−-]?)([¥￥$€£]?)(' + amount + ')(?:[ \\t]*(%|‰|' + unitPattern + ')(?![a-zA-Z]))?',
  'g',
)
const money = { '¥': '元', '￥': '元', $: '美元', '€': '欧元', '£': '英镑' }

function numbers(text) {
  return (
    text
      // Dates before decimal points, ranges and negative signs. Do not treat durations as dates.
      .replace(
        /(?<!\d)(\d{4})[./-](0?[1-9]|1[0-2])[./-](0?[1-9]|[12]\d|3[01])(?!\d)/g,
        (_, y, m, d) => year(y) + count(m) + '月' + count(d) + '日',
      )
      .replace(
        /(?<!\d)((?:19|20)\d{2})[-/](0?[1-9]|1[0-2])(?![\d/-])/g,
        (_, y, m) => year(y) + count(m) + '月',
      )
      .replace(
        /(?<!\d)(?<!\d,)(\d{4})[ \t]*(年?)[ \t]*[-~～—–至到][ \t]*(\d{4})[ \t]*年/g,
        (_, a, suffix, b) => digits(a) + suffix + '至' + year(b),
      )
      .replace(/(?<!\d)(?<!\d,)(\d{4})[ \t]*年/g, (all, y, at, s) => {
        const duration =
          /(?:持续|长达|历时|经过|共计|已有|过去|耗时|未来|距今|大约|约|超过)\s*$/.test(
            s.slice(Math.max(0, at - 6), at),
          )
        return duration ? integer(y) + '年' : year(y)
      })
      .replace(
        /((?:年份|年度|公元)(?:是|为|在|[：:])?[ \t]*)(\d{4})(?!\d)/g,
        (_, label, y) => label + digits(y),
      )
      .replace(
        /(?<!\d)(0?[1-9]|1[0-2])\s*月\s*(0?[1-9]|[12]\d|3[01])\s*([日号])/g,
        (_, m, d, suffix) => count(m) + '月' + count(d) + suffix,
      )
      .replace(/(?<=\d)[ \t]*[-~～—–][ \t]*(?=\d{1,2}[:：]\d{2})/g, '至')
      .replace(/(?<=[日月])[ \t]*[-~～—–][ \t]*(?=[零一二三四五六七八九十])/g, '至')
      .replace(
        /(?<![\d:])([01]?\d|2[0-3])[:：]([0-5]\d)(?:[:：]([0-5]\d))?(?!\d)/g,
        (_, h, m, s) =>
          count(h) +
          '点' +
          (m === '00' && !s
            ? '整'
            : integer(m === '00' ? '0' : m) + '分' + (s ? count(s) + '秒' : '')),
      )
      .replace(
        /(?:版本[ \t]*)?(?<![a-zA-Z])v(\d+(?:\.\d+)+)(?!\d)/gi,
        (_, v) => '版本' + v.split('.').map(integer).join('点'),
      )
      .replace(/\d+(?:\.\d+){2,}/g, (v) => v.split('.').map(integer).join('点'))
      .replace(
        /(?<!\d)(\d+(?:\.\d+)?)[ \t]*[-—~～至到][ \t]*(?=\d+(?:\.\d+)?([%‰]))/g,
        (_, n, unit) => (unit === '‰' ? '千分之' : '百分之') + decimal(n) + '至',
      )
      .replace(/(\d)\s*[-−]\s*(?=\d+(?:\.\d+)?\s*=)/g, '$1减')
      .replace(/(\d)\s*\/\s*(?=\d+(?:\.\d+)?\s*=)/g, '$1除以')
      .replace(
        /(?<![\d/])(\d{1,3})\/([1-9]\d{0,2})(?![\d/])/g,
        (_, a, b) => integer(b) + '分之' + integer(a),
      )
      .replace(/([¥￥$€£])\s+(?=\d)/g, '$1')
      .replace(/±/g, '正负')
      .replace(
        /(编号|尾号|邮编|验证码|端口|工号|订单号|电话)([：:为是 \t]*)(\d+)/g,
        (_, k, sep, n) => k + sep + digits(n),
      )
      .replace(/(\d(?:[%‰℃℉]|°[CF])?)[ \t]*[~～—–-][ \t]*(?=[+−-]?\d)/g, '$1至')
      .replace(
        /(\d)\s*([+*×÷=])\s*(?=\d)/g,
        (_, left, op) =>
          left + { '+': '加', '*': '乘以', '×': '乘以', '÷': '除以', '=': '等于' }[op],
      )
      .replace(quantity, (all, sign, currency, n, unit, at, s) => {
        const prefix = sign === '+' ? '正' : sign ? '负' : ''
        const value = decimal(n)
        if (unit === '%' || unit === '‰')
          return prefix + (unit === '%' ? '百分之' : '千分之') + value
        if (currency)
          return (
            prefix +
            value +
            (/^(?:元|美元|欧元|英镑)/.test(s.slice(at + all.length)) ? '' : money[currency]) +
            (units[unit] || '')
          )
        if (unit) return prefix + value + units[unit]
        // Leave simple short counts to the model's built-in number rules.
        if (!sign && /^[1-9]\d{0,2}$/.test(n)) return n
        if (!sign && /^\d{11,}$/.test(n)) return digits(n)
        return prefix + value
      })
  )
}

function readableMarkdown(text) {
  return text
    .replace(/\x60{3}([^\n\x60]*)\n?([\s\S]*?)(?:\x60{3}|$)/g, (_, lang, body) => {
      // A plain text fence is often a notification, transcript or data table.
      if (!body) return lang
      if (
        /^(?:js|ts|jsx|tsx|javascript|typescript|python|py|go|rust|cpp|java|bash|sh|zsh|sql|css|html)$/i.test(
          lang.trim(),
        ) &&
        body.length > 280
      )
        return '长代码见字幕。'
      return (/^[\w.+#-]*$/.test(lang.trim()) ? '' : lang + '，') + body
    })
    .replace(/!?\[([^\]\n]+)\]\((?:[^()\n]|\([^()\n]*\))*\)/g, '$1')
    .replace(
      /https?:\/\/[^\s，。！？、；：）】》”’<>?\u3400-\u9fff]+(?:\?[^\s，。！？、；：）】》”’<>]*)?/gi,
      (raw) => {
        // Never speak query strings or tokens. Keep Chinese text after a bare URL.
        try {
          return '链接，' + new URL(raw).hostname.replace(/^www\./, '').replaceAll('.', '点') + '，'
        } catch {
          return '链接见字幕，'
        }
      },
    )
    .replace(/^[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*(?:\|[ \t]*:?-{3,}:?[ \t]*)*\|?[ \t]*$/gm, '')
    .replace(/^[ \t]*(?:#{1,6}|>|[-+*])[ \t]+/gm, '')
    .replace(/^[ \t]*(\d{1,3})\.[ \t]+/gm, (_, n) => integer(n) + '，')
    .replace(/^[ \t]*\|[ \t]*|[ \t]*\|[ \t]*$/gm, '')
    .replace(/[ \t]*\|[ \t]*/g, '，')
    .replace(/(\d)\s*\*\s*(?=\d)/g, '$1乘以')
    .replace(/\*\*|__|~~|\x60+|\*/g, '')
    .replace(/_/g, ' ')
    .trim()
    .replace(/[\r\n]+/g, '，')
}

export function spokenText(text) {
  const normalized = readableMarkdown(text)
    .replace(/〇/g, '零')
    .replace(/[０-９％＋－．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/>=|≥/g, '大于等于')
    .replace(/<=|≤/g, '小于等于')
    .replace(/>(?=\s*[+\-]?\d)/g, '大于')
    .replace(/<(?=\s*[+\-]?\d)/g, '小于')
  return numbers(normalized)
    .replace(/\bDeepSeek\b/gi, 'Deep Seek')
    .replace(/\bMiniMax\b/gi, 'Mini Max')
    .replace(/\bOpenClaw\b/gi, 'Open Claw')
    .replace(/\b(?:AI|API|ASR|IP)\b/g, (s) => [...s].join(' '))
    .replace(/[:：；;]+/g, '，')
    .replace(/[ \t]+/g, ' ')
    .replace(/([日年月])\s+(?=[一二三四五六七八九十零])/g, '$1')
    .replace(/，+/g, '，')
    .replace(/，(?=[。！？])/g, '')
    .trim()
}
