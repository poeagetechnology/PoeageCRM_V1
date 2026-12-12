// A small Chrome DevTools Protocol driver for an installed Edge or Chrome, so the
// browser test needs no extra dependency.
import { ChildProcess, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const CANDIDATES = [
  process.env.E2E_BROWSER,
  `${process.env['ProgramFiles(x86)']}\\Microsoft\\Edge\\Application\\msedge.exe`,
  `${process.env.ProgramFiles}\\Microsoft\\Edge\\Application\\msedge.exe`,
  `${process.env.ProgramFiles}\\Google\\Chrome\\Application\\chrome.exe`,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
]

// Installed in every page. "root" is the open dialog, if any, otherwise the page.
const HELPERS = `
window.__norm = (s) => (s || '').replace(/\\s+/g, ' ').trim();
window.__dialog = () => [...document.querySelectorAll('div.fixed.inset-0.z-50')].filter((e) => e.querySelector('h2')).pop() || null;
window.__button = (root, text) => [...root.querySelectorAll('button, a, [role=tab]')].find((e) => !e.disabled && __norm(e.innerText) === text);
window.__field = (root, label) => {
  for (const l of root.querySelectorAll('label, span.label')) {
    const own = __norm((l.querySelector('span') || l).textContent).toLowerCase();
    if (!own.startsWith(label.toLowerCase())) continue;
    const box = l.tagName === 'LABEL' && l.querySelector('input, select, textarea') ? l : l.parentElement;
    const control = box.querySelector('input, select, textarea');
    if (control) return control;
  }
  return root.querySelector('[aria-label="' + label + '"]');
};
window.__set = (el, value) => {
  const type = el.tagName === 'SELECT' ? HTMLSelectElement : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement;
  Object.getOwnPropertyDescriptor(type.prototype, 'value').set.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
`

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const q = (value: string) => JSON.stringify(value)
/** An in-page expression for the part of the page to act in. */
const rootOf = (within?: string) => within ?? '(__dialog() || document.body)'

export class Browser {
  /** API calls made by the page, as "METHOD path status". */
  readonly requests: string[] = []
  readonly pageErrors: string[] = []
  private nextId = 0
  private readonly pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>()
  private readonly methods = new Map<string, string>()

  private constructor(private readonly process_: ChildProcess, private readonly socket: WebSocket) {
    socket.onmessage = (event: { data: unknown }) => this.receive(JSON.parse(String(event.data)))
  }

  static async launch(): Promise<Browser> {
    const executable = CANDIDATES.find((c): c is string => Boolean(c) && existsSync(c!))
    if (!executable) throw new Error('No Edge or Chrome found. Set E2E_BROWSER to its full path.')
    const profile = mkdtempSync(path.join(tmpdir(), 'poeage-browser-'))
    const child = spawn(executable, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0',
      `--user-data-dir=${profile}`, '--window-size=1440,1000',
      // The page cannot reach anything beyond this machine, including live Firebase.
      '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost , EXCLUDE 127.0.0.1',
      'about:blank',
    ], { stdio: 'ignore' })
    const portFile = path.join(profile, 'DevToolsActivePort')
    let page: { type: string; webSocketDebuggerUrl: string } | undefined
    for (let i = 0; i < 120 && !page; i++) {
      await sleep(250)
      if (!existsSync(portFile)) continue
      // Windows refuses the read while the browser is still writing the file.
      let port = ''
      try {
        port = readFileSync(portFile, 'utf8').split('\n')[0]
      } catch {
        continue
      }
      const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json() as Promise<any[]>, () => [])
      page = targets.find((t) => t.type === 'page')
    }
    if (!page) {
      child.kill()
      throw new Error('The browser did not start.')
    }
    const socket = new WebSocket(page.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => {
      socket.onopen = resolve
      socket.onerror = reject
    })
    const browser = new Browser(child, socket)
    for (const domain of ['Page', 'Runtime', 'Network']) await browser.send(`${domain}.enable`)
    await browser.send('Page.addScriptToEvaluateOnNewDocument', { source: HELPERS })
    return browser
  }

  private receive(message: any) {
    if (message.id) {
      const waiting = this.pending.get(message.id)
      this.pending.delete(message.id)
      if (message.error) waiting?.reject(new Error(message.error.message))
      else waiting?.resolve(message.result)
      return
    }
    const p = message.params
    if (message.method === 'Runtime.exceptionThrown') {
      this.pageErrors.push(String(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text).slice(0, 300))
    }
    if (message.method === 'Network.requestWillBeSent') this.methods.set(p.requestId, p.request.method)
    if (message.method === 'Network.responseReceived' && p.response.url.includes('/api/v1/')) {
      const method = this.methods.get(p.requestId)
      if (method !== 'OPTIONS') this.requests.push(`${method} ${p.response.url.replace(/.*\/api\/v1/, '')} ${p.response.status}`)
    }
    if (message.method === 'Page.javascriptDialogOpening') void this.send('Page.handleJavaScriptDialog', { accept: true, promptText: 'e2e' })
  }

  private send(method: string, params: object = {}): Promise<any> {
    const id = ++this.nextId
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.socket.send(JSON.stringify({ id, method, params }))
    })
  }

  async run<T = any>(expression: string): Promise<T> {
    const result = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
    }
    return result.result.value as T
  }

  async until(expression: string, what: string, timeout = 30_000) {
    const end = Date.now() + timeout
    while (Date.now() < end) {
      // The page may be navigating; try again until the deadline.
      if (await this.run(`Boolean(${expression})`).catch(() => false)) return
      await sleep(200)
    }
    const text = await this.run<string>('location.pathname + " :: " + document.body.innerText').catch(() => '(page unavailable)')
    throw new Error(`Timed out waiting for ${what}. Page: ${text.replace(/\n+/g, ' | ').slice(0, 900)}`)
  }

  see(text: string, within = 'document.body') {
    return this.until(`${within} && ${within}.innerText.toLowerCase().includes(${q(text.toLowerCase())})`, `text "${text}"`)
  }

  async goto(url: string) {
    await this.send('Page.navigate', { url })
    await this.until(`location.href.startsWith(${q(url)}) && document.readyState === 'complete'`, `page ${url}`, 90_000)
  }

  /** Client-side navigation inside the already loaded app. */
  async open(route: string) {
    await this.run(`history.pushState({}, '', ${q(route)}); dispatchEvent(new PopStateEvent('popstate'))`)
    await this.until(`location.pathname === ${q(route)}`, `route ${route}`)
  }

  async click(text: string, within?: string) {
    const find = `(${rootOf(within)}) && __button(${rootOf(within)}, ${q(text)})`
    await this.until(find, `button "${text}"`)
    await this.run(`(${find}).click()`)
  }

  async fill(label: string, value: string, within?: string) {
    const find = `(${rootOf(within)}) && __field(${rootOf(within)}, ${q(label)})`
    // A select is ready only once the wanted option has loaded.
    await this.until(`(() => { const el = ${find}; return el && (el.tagName !== 'SELECT' || [...el.options].some((o) => o.value === ${q(value)})) })()`, `field "${label}"`)
    await this.run(`__set(${find}, ${q(value)})`)
  }

  value(label: string, within?: string) {
    return this.run<string>(`__field(${rootOf(within)}, ${q(label)}).value`)
  }

  dialogClosed() {
    return this.until('!__dialog()', 'the dialog to close')
  }

  async screenshot(file: string) {
    const { data } = await this.send('Page.captureScreenshot', { format: 'png' })
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, Buffer.from(data, 'base64'))
  }

  async close() {
    await this.send('Browser.close').catch(() => undefined)
    this.socket.close()
    this.process_.kill()
  }
}
