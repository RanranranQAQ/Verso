import { execFileSync } from 'node:child_process'
import { mkdir, cp, readFile, writeFile, mkdtemp, copyFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { bundleChatGPT } from './install-native.mjs'
if (process.platform !== 'darwin') throw Error('需要 macOS 和 Xcode Command Line Tools')
const { version } = JSON.parse(await readFile('dist/manifest.json'))
await mkdir('test-results', { recursive: true })
const tmp = await mkdtemp(resolve('test-results/package-'))
const base = 'Verso-' + version
const root = join(tmp, base)
const app = join(root, '安装 Verso 连接助手.app')
const bin = join(app, 'Contents/MacOS/VersoInstaller')
const res = join(app, 'Contents/Resources')
for (const dir of ['Contents/MacOS', 'Contents/Resources/scripts', 'Contents/Resources/native'])
  await mkdir(join(app, dir), { recursive: true })
await cp('dist', join(root, 'Verso'), { recursive: true })
await copyFile('快速开始.txt', join(root, '快速开始.txt'))
await copyFile('scripts/install-native.mjs', join(res, 'scripts/install-native.mjs'))
for (const file of ['host.mjs', 'instructions.txt', 'network.mjs', 'stream.mjs', 'output.json'])
  await copyFile('native/' + file, join(res, 'native', file))
await bundleChatGPT(join(res, 'native/chatgpt.mjs'))
await copyFile('node_modules/jose/LICENSE.md', join(res, 'jose-LICENSE.md'))
await copyFile('node_modules/eventsource-parser/LICENSE', join(res, 'eventsource-parser-LICENSE'))
await writeFile(
  join(app, 'Contents/Info.plist'),
  `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>VersoInstaller</string>
<key>CFBundleIdentifier</key><string>local.verso.installer</string>
<key>CFBundleName</key><string>安装 Verso 连接助手</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>${version}</string>
<key>LSMinimumSystemVersion</key><string>13.0</string>
</dict></plist>`,
)
const slices = []
for (const arch of ['arm64', 'x86_64']) {
  const output = join(tmp, arch)
  execFileSync('swiftc', [
    '-O',
    '-target',
    arch + '-apple-macosx13.0',
    'scripts/Installer.swift',
    '-o',
    output,
  ])
  slices.push(output)
}
execFileSync('lipo', ['-create', ...slices, '-output', bin])
execFileSync('codesign', ['--force', '--sign', '-', app])
execFileSync('codesign', ['--verify', '--deep', '--strict', app])
const zip = resolve(base + '-mac.zip')
execFileSync('python3', [
  '-c',
  `
import sys
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
folder = Path(sys.argv[1])
with ZipFile(sys.argv[2], 'w', ZIP_DEFLATED) as package:
    for entry in sorted(folder.rglob('*')):
        if entry.is_file():
            package.write(entry, entry.relative_to(folder.parent))
`,
  root,
  zip,
])
console.log(root, zip)
