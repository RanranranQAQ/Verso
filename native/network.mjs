import { execFileSync } from 'node:child_process'

// On macOS a GUI app may have no proxy environment even when a local system
// proxy is enabled. Never persist a proxy, guess a port, or override explicit settings.
export function localHttpsProxy(output) {
  const read = (key) => output.match(new RegExp('^\\s*' + key + '\\s*:\\s*(\\S+)\\s*$', 'm'))?.[1]
  const host = read('HTTPSProxy')
  const port = Number(read('HTTPSPort'))
  if (
    read('HTTPSEnable') !== '1' ||
    read('ProxyAutoConfigEnable') === '1' ||
    !['127.0.0.1', 'localhost', '::1'].includes(host) ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  )
    return
  return 'http://' + (host === '::1' ? '[::1]' : host) + ':' + port
}

export function networkEnvironment() {
  const env = process.env
  if (
    process.platform !== 'darwin' ||
    env.HTTPS_PROXY ||
    env.https_proxy ||
    env.all_proxy ||
    env.ALL_PROXY
  )
    return env
  try {
    const url = localHttpsProxy(
      execFileSync('/usr/sbin/scutil', ['--proxy'], {
        encoding: 'utf8',
        timeout: 1000,
        stdio: ['ignore', 'pipe', 'ignore'],
      }),
    )
    if (url) return { ...env, https_proxy: url }
  } catch {
    /* Use the unmodified environment if system settings are unavailable. */
  }
  return env
}
