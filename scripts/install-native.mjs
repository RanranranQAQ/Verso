import { mkdir, writeFile, readFile, copyFile, realpath, rename, unlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'

export const hostName = 'local.chengyi.astra'
const project = resolve(import.meta.dirname, '..')
export async function extensionId(path) {
  const hex = createHash('sha256')
    .update(await realpath(path))
    .digest('hex')
    .slice(0, 32)
  return hex.replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 16)))
}
export async function bundleChatGPT(outfile) {
  const { build } = await import('esbuild')
  await build({
    entryPoints: [join(project, 'native/chatgpt.mjs')],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    legalComments: 'inline',
  })
}
// Replace program files individually. The same directory holds live session
// data and its lock, which must not be copied, cleaned or replaced on upgrade.
async function replaceFile(path, prepare) {
  const tmp = path + '.install-' + randomUUID()
  try {
    await prepare(tmp)
    await rename(tmp, path)
  } catch (error) {
    await unlink(tmp).catch(() => {})
    throw error
  }
}

export async function install({ chromeRoot, installRoot, id }) {
  if (!/^[a-p]{32}$/.test(id)) throw Error('扩展 ID 无效')
  if (/\s/.test(process.execPath)) throw Error('请使用安装路径不含空格的 Node.js')
  const origin = 'chrome-extension://' + id + '/'
  const dir = join(installRoot, id)
  const target = join(dir, 'host.mjs')
  const hosts = join(chromeRoot, 'NativeMessagingHosts')
  await mkdir(dir, { recursive: true, mode: 0o700 })
  await mkdir(hosts, { recursive: true, mode: 0o700 })
  const src = join(project, 'native')
  await replaceFile(join(dir, 'chatgpt.mjs'), async (tmp) => {
    if (
      process.env.VERSO_PACKAGED === '1' &&
      import.meta.dirname.endsWith('/Contents/Resources/scripts')
    )
      await copyFile(join(src, 'chatgpt.mjs'), tmp)
    else await bundleChatGPT(tmp)
  })
  for (const file of ['instructions.txt', 'output.json', 'network.mjs', 'stream.mjs'])
    await replaceFile(join(dir, file), (tmp) => copyFile(join(src, file), tmp))
  await replaceFile(join(dir, 'config.json'), (tmp) =>
    writeFile(tmp, JSON.stringify({ origin }), { mode: 0o600 }),
  )
  const host = '#!' + process.execPath + '\n' + (await readFile(join(src, 'host.mjs'), 'utf8'))
  await replaceFile(target, (tmp) => writeFile(tmp, host, { mode: 0o700 }))
  const manifest = {
    name: hostName,
    description: 'Verso for ChatGPT',
    path: target,
    type: 'stdio',
    allowed_origins: [origin],
  }
  await replaceFile(join(hosts, hostName + '.json'), (tmp) =>
    writeFile(tmp, JSON.stringify(manifest, null, 2) + '\n', { mode: 0o600 }),
  )
  return manifest
}
if (import.meta.main) {
  if (!['darwin', 'linux'].includes(process.platform)) throw Error('仅支持 macOS 和 Linux')
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 22 || (major === 22 && minor < 18)) throw Error('请先安装 Node.js 24')
  const mac = process.platform === 'darwin'
  const data = join(homedir(), mac ? 'Library/Application Support' : '.local/share')
  const chromeRoot = mac
    ? join(data, 'Google/Chrome')
    : join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'google-chrome')
  const id =
    process.argv[2] === '--folder'
      ? await extensionId(process.argv[3])
      : process.argv[2] || (await extensionId(join(project, 'dist')))
  const host = await install({
    chromeRoot,
    installRoot: join(data, 'Chengyi'),
    id,
  })
  console.log('已安装', host.name, host.allowed_origins[0])
}
