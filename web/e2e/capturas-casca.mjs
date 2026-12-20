// Capturas das telas da web nova (redesenho B, 08/10/2026) contra o ambiente
// LOCAL: web em http://127.0.0.1:5173 apontando para o banco local, com a
// semente de alertas (supabase/semear-local-alertas.sh). Não chama IA.
//
// Uso: node web/e2e/capturas-casca.mjs [pasta de saída]
// ⚠ Conferir antes que o web/.env.local aponta para o banco LOCAL.
// ⚠ O Chrome sem janela precisa de WebGL por software (flags abaixo).
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
const SAIDA = process.argv[2] ?? join(tmpdir(), `sumauma-capturas-${Date.now()}`)
mkdirSync(SAIDA, { recursive: true })
const chrome = spawn('google-chrome', ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox',
  '--remote-debugging-port=9334', `--user-data-dir=${join(SAIDA, 'perfil')}`, '--window-size=1500,960', 'about:blank'], { stdio: 'ignore' })
const espera = (ms) => new Promise((r) => setTimeout(r, ms))
let alvo
for (let i = 0; i < 40 && !alvo; i++) { await espera(250); try { alvo = (await (await fetch('http://127.0.0.1:9334/json')).json()).find((t) => t.type === 'page') } catch {} }
const ws = new WebSocket(alvo.webSocketDebuggerUrl)
await new Promise((r) => { ws.onopen = r })
let n = 0; const pend = new Map(), log = []
ws.onmessage = (ev) => { const m = JSON.parse(ev.data)
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id) }
  if (m.method === 'Runtime.exceptionThrown') log.push('EXCEÇÃO ' + m.params.exceptionDetails.exception?.description?.slice(0, 300))
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') log.push('erro ' + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300)) }
const cdp = (method, params = {}) => new Promise((r) => { const id = ++n; pend.set(id, r); ws.send(JSON.stringify({ id, method, params })) })
const js = async (e) => (await cdp('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true })).result?.result?.value
const ate = async (e, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(e)) return true; await espera(300) } return false }
const clicar = (t, sel = 'button') => js(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => x.textContent.trim().startsWith(${JSON.stringify(t)})); if (!b) return false; b.click(); return true })()`)
const foto = async (nome) => { const r = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(SAIDA, `${nome}.png`), Buffer.from(r.result.data, 'base64')); console.log('foto', nome) }
const digitar = (sel, v) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, ${JSON.stringify(v)}); e.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
try {
  await cdp('Runtime.enable'); await cdp('Page.enable')
  await cdp('Page.navigate', { url: 'http://127.0.0.1:5173/' })
  await ate(`!!document.querySelector('form input') || !!document.querySelector('.b-lado')`)
  if (await js(`!!document.querySelector('form input')`)) {
    await digitar('form input:not([type=password])', 'local@iara.teste'); await digitar('input[type=password]', 'Local1234')
    await js(`document.querySelector('form')?.requestSubmit()`)
  }
  await ate(`!!document.querySelector('.b-lado')`)
  await ate(`!!document.querySelector('.b-manchete') && !document.querySelector('.b-carregando')`)
  // Navegador limpo: o convite do tour de primeiro acesso aparece. Fotografa
  // o convite e dois passos, e pula (o pulo grava o visto).
  if (await ate(`[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'Começar o tour')`, 5000)) {
    await foto('00a-convite'); await clicar('Começar o tour'); await espera(1500); await foto('00b-tour-passo1')
    await clicar('Próximo'); await espera(1500); await foto('00c-tour-passo2')
    await clicar('pular'); await espera(1200); await foto('00d-para-rever')
  }
  await espera(3000); await foto('01-inicio')
  await clicar('Mapa', '.b-nav button'); await espera(6000); await foto('02-mapa')
  await js(`document.querySelector('.ml-it')?.click()`); await espera(5000); await foto('03-mapa-ficha')
  await clicar('Imóveis', '.m-camada'); await clicar('Embargos', '.m-camada'); await espera(5000); await foto('04-mapa-camadas')
  await js(`document.querySelector('.b-recolher')?.click()`); await espera(1500); await foto('05-lado-recolhido')
  await js(`document.querySelector('.b-recolher')?.click()`); await espera(800)
  await clicar('Ocorrências', '.b-nav button'); await espera(4000); await foto('06-ocorrencias')
  await clicar('Relatórios', '.b-nav button'); await espera(3000); await foto('07-relatorios')
  await clicar('Ajustes', '.b-nav button'); await espera(3000); await foto('08-ajustes')
} finally {
  console.log(log.length ? log.join('\n') : 'sem erro no console')
  ws.close(); chrome.kill()
}
