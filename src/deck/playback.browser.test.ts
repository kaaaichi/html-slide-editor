import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { expect, it } from 'vitest'
import { preparePlayback } from './playback'

const run = promisify(execFile)
const chrome = [
  process.env.CHROME_BIN,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((path): path is string => !!path && existsSync(path))

function attribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

it.skipIf(!chrome)('isolates playback code from the parent, local storage and fetch in Chrome', async () => {
  let probeHits = 0
  let page = ''
  const server = createServer((request, response) => {
    if (request.url?.startsWith('/probe')) probeHits += 1
    response.setHeader('Content-Type', 'text/html; charset=utf-8')
    response.end(request.url === '/' ? page : 'probe')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Browser test server unavailable')
  const profile = mkdtempSync(join(tmpdir(), 'playback-browser-'))
  try {
    const source = `<!doctype html><html><head><style>section{width:1280px;height:720px}</style></head><body><main data-slide-deck><section data-slide="one"><h1 data-editable="title">Hello</h1></section></main><script>
      let parentAccess = 'denied'
      let localAccess = 'denied'
      try { parentAccess = parent.document.body.dataset.secret ?? 'missing' } catch {}
      try { localAccess = localStorage.getItem('secret') ?? 'missing' } catch {}
      fetch('http://127.0.0.1:${address.port}/probe').catch(() => {})
      parent.postMessage({ parentAccess, localAccess }, '*')
    </script></body></html>`
    const playback = preparePlayback(source)
    page = `<!doctype html><html><body data-secret="parent-only"><output id="result"></output><script>
      localStorage.setItem('secret', 'parent-only')
      addEventListener('message', (event) => {
        document.getElementById('result').textContent = JSON.stringify(event.data)
      })
    </script><iframe sandbox="allow-scripts" referrerpolicy="no-referrer" srcdoc="${attribute(playback.slides[0].document)}"></iframe></body></html>`
    const { stdout } = await run(chrome!, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      `--user-data-dir=${profile}`, '--virtual-time-budget=3000', '--dump-dom',
      `http://127.0.0.1:${address.port}/`,
    ], { timeout: 20000, maxBuffer: 5 * 1024 * 1024 })
    const result = new DOMParser().parseFromString(stdout, 'text/html').querySelector('#result')?.textContent
    expect(JSON.parse(result ?? '')).toEqual({ parentAccess: 'denied', localAccess: 'denied' })
    expect(probeHits).toBe(0)
  } finally {
    server.close()
    rmSync(profile, { recursive: true, force: true })
  }
}, 30000)
