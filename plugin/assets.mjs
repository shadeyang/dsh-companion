import { createReadStream, readFileSync, realpathSync, readdirSync, statSync } from 'node:fs'
import { join, sep, extname } from 'node:path'

const types = {
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.moc3': 'application/octet-stream',
  '.wav': 'audio/wav',
}
const avatars = {
  Mao: 'companion.png',
  Haru: 'companion.png',
  mianyin: 'mianyin.png',
  heibaiMaoMao: 'ico_heibaiMaoMao.png',
  mao_pro: 'mao.png',
}

export function assets(root) {
  const models = JSON.parse(readFileSync(join(root, 'model_dict.json')))
  const available = () =>
    models.filter(
      (m) =>
        Object.hasOwn(avatars, m.name) &&
        statSync(join(root, m.url), { throwIfNoEntry: false })?.isFile(),
    )
  const backgrounds = () =>
    readdirSync(join(root, 'backgrounds'))
      .filter((x) => /\.(png|jpe?g|webp)$/i.test(x))
      .map((name) => ({ name, url: '/bg/' + name }))
  const characters = () =>
    available().map((model) => ({
      name: model.name,
      filename: model.name + '.yaml',
      model,
      speaker: { name: model.name, avatar: avatars[model.name] },
    }))
  const folders = new Map([
    ['bg', 'backgrounds'],
    ['avatars', 'avatars'],
    ['live2d-models', 'live2d-models'],
  ])
  function serve(req, res) {
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
      const [, prefix, ...parts] = path.split('/')
      const folder = folders.get(prefix)
      if (
        !folder ||
        !parts.length ||
        parts.some((x) => !x || x.startsWith('.') || x.includes('\\'))
      )
        return false
      const base = realpathSync(join(root, folder))
      const target = realpathSync(join(base, ...parts))
      const mime = types[extname(target).toLowerCase()]
      if (!target.startsWith(base + sep) || !mime || !statSync(target).isFile()) return false
      res.writeHead(200, {
        'Content-Type': mime,
        'Access-Control-Allow-Origin': 'null',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=600',
      })
      createReadStream(target)
        .on('error', () => res.destroy())
        .pipe(res)
      return true
    } catch {
      return false
    }
  }
  return {
    get characters() {
      return characters()
    },
    get backgrounds() {
      return backgrounds()
    },
    serve,
  }
}
