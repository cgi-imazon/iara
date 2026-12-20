// Teste ponta a ponta da aba Relatórios, no navegador, pelo caminho que a
// secretaria faz na bancada: entrar, subir o modelo dela (Word, PDF ou foto),
// marcar a ocorrência e ver o papel mudar, processar, aprovar os textos,
// decidir as lacunas e exportar.
//
// Uso (ambiente local de pé, ver COMO-RODAR-O-RELATORIO-LOCAL.md, seção 7):
//   node web/e2e/relatorio-ponta-a-ponta.mjs <modelo> <texto da ocorrência> [pasta de saída]
// <modelo> é um arquivo, ou "modelo:<começo do nome>" para usar um da lista.
// Ex.: node web/e2e/relatorio-ponta-a-ponta.mjs ~/RELATORIO.docx "PA 256"
// PROCESSAR=0 para só a pré-visualização (não chama IA nenhuma com .docx).
// Várias ocorrências: textos separados por "|" ("CodSAD 248903|Tracaja").
// INTEGRACAO=atual|hibrido|simples|completa escolhe o sistema de integração em
// teste (faixa do topo); o painel dele e a rodada vão para a saída.
//
// ⚠ Com IA_MODO=real nas funções locais, CUSTA: cerca de US$ 0,04 por rodada
// com Word; PDF e foto pagam também a leitura do papel (US$ 0,05 a 0,40).
// ⚠ O Chrome sem janela precisa de WebGL por software: a tela inicial é o
// mapa, e sem WebGL o aplicativo inteiro cai antes do menu.
// ⚠ Fala com o que estiver em http://127.0.0.1:5173. Conferir antes que o
// web/.env.local aponta para o banco LOCAL, e não para produção.

import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const [modeloArq, textoDaOcorrencia, saidaArg] = process.argv.slice(2)
if (!modeloArq || !textoDaOcorrencia) { console.error('uso: node relatorio-ponta-a-ponta.mjs <modelo.docx> <texto da ocorrência> [saída]'); process.exit(2) }
const SAIDA = resolve(saidaArg ?? join(tmpdir(), `sumauma-e2e-${Date.now()}`))
mkdirSync(join(SAIDA, 'baixados'), { recursive: true })
const URL_WEB = process.env.URL_WEB ?? 'http://127.0.0.1:5173/'

const chrome = spawn('google-chrome', ['--headless=new', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox',
  '--remote-debugging-port=9333', `--user-data-dir=${join(SAIDA, 'perfil')}`, '--window-size=1440,1000', 'about:blank'], { stdio: 'ignore' })
const espera = (ms) => new Promise((r) => setTimeout(r, ms))
let alvo
for (let i = 0; i < 40 && !alvo; i++) { await espera(250); try { alvo = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((t) => t.type === 'page') } catch { /* ainda subindo */ } }
const ws = new WebSocket(alvo.webSocketDebuggerUrl)
await new Promise((r) => { ws.onopen = r })
let n = 0
const pend = new Map(), log = []
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data)
  if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id) }
  if (m.method === 'Runtime.exceptionThrown') log.push('EXCEÇÃO ' + m.params.exceptionDetails.exception?.description?.slice(0, 300))
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) log.push(m.params.type + ' ' + m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 300))
}
const cdp = (method, params = {}) => new Promise((r) => { const id = ++n; pend.set(id, r); ws.send(JSON.stringify({ id, method, params })) })
const js = async (expr) => {
  const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
  if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400))
  return r.result?.result?.value
}
const ate = async (expr, ms = 30000, o = '') => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expr)) return; await espera(400) } throw new Error('tempo esgotado: ' + (o || expr)) }
// O React controla o campo: valor novo pelo setter nativo e evento de input.
const digitar = (sel, v) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); const p = e.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(p, 'value').set.call(e, ${JSON.stringify(v)}); e.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
const clicar = (texto, sel = 'button') => js(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => x.textContent.trim().startsWith(${JSON.stringify(texto)})); if (!b) return false; b.click(); return true })()`)
const foto = async (nome) => { const r = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(SAIDA, `${nome}.png`), Buffer.from(r.result.data, 'base64')) }
const passo = (t) => console.log('·', t)

let ok = false
try {
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('DOM.enable')
  // sem janela o Chrome não dá foco a ninguém, e editar no papel depende de foco
  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true })
  await cdp('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: join(SAIDA, 'baixados') })
  // IA_MODELO=claude-haiku-4-5 (e IA_ESFORCO=low...) escolhe a IA do seletor de teste
  // Os dois tours de primeiro acesso (site novo e aba Relatórios) já vistos:
  // o convite fica na frente do menu e da bancada.
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('sumauma.tour.visto', '1'); localStorage.setItem('sumauma.tour.relatorios', '1') } catch {}` })
  if (process.env.INTEGRACAO) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('sumauma.relatorio.integracao', ${JSON.stringify(process.env.INTEGRACAO)}) } catch {}` })
  if (process.env.IA_MODELO) await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `try { localStorage.setItem('sumauma.relatorio.ia', ${JSON.stringify(JSON.stringify({ modelo: process.env.IA_MODELO, esforco: process.env.IA_ESFORCO ?? null }))}) } catch {}` })
  await cdp('Page.navigate', { url: URL_WEB })
  await ate(`!!document.querySelector('#email')`, 30000, 'tela de login')
  await digitar('#email', process.env.EMAIL ?? 'local@iara.teste'); await digitar('#senha', process.env.SENHA ?? 'Local1234'); await clicar('Entrar'); passo('login')
  // desde o redesenho o item do menu leva o chip "NOVO" junto do nome
  await ate(`[...document.querySelectorAll('button,a')].some((b) => b.textContent.trim().startsWith('Relatórios'))`, 30000, 'menu')
  await clicar('Relatórios', 'button,a'); await ate(`!!document.querySelector('.rel-wrap')`)
  if (!await clicar('Novo relatório')) await clicar('Criar novo relatório'); await ate(`!!document.querySelector('.rb-escolha input[type=file]')`)
  await foto('1-vazio')
  const t00 = Date.now()
  if (modeloArq.startsWith('modelo:')) {
    // um modelo que já existe na lista, pelo começo do nome: não paga leitura
    await ate(`!!document.querySelector('.rb-modelo-linha')`, 15000, 'lista de modelos')
    await js(`[...document.querySelectorAll('.rb-existentes .rel-link')].find((b) => b.textContent.startsWith('mais'))?.click()`)
    await espera(300)
    if (!await clicar(modeloArq.slice(7), '.rb-modelo-linha')) throw new Error(`nenhum modelo começa com "${modeloArq.slice(7)}"`)
    passo('modelo escolhido da lista')
  } else {
    const doc = await cdp('DOM.getDocument')
    const no = await cdp('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector: '.rb-escolha input[type=file]' })
    await cdp('DOM.setFileInputFiles', { nodeId: no.result.nodeId, files: [resolve(modeloArq)] }); passo('modelo subido')
  }
  await ate(`!!document.querySelector('.rel-real section.docx') || !!document.querySelector('.rb-faixa.rel-erro')`, 240000, 'papel desenhado')
  const erroModelo = await js(`document.querySelector('.rb-faixa.rel-erro')?.textContent`)
  if (erroModelo) throw new Error('modelo: ' + erroModelo)
  passo(`papel desenhado em ${((Date.now() - t00) / 1000).toFixed(0)} s` + (await js(`document.querySelector('.rb-recado')?.textContent ?? ''`) ? ' · ' + await js(`document.querySelector('.rb-recado')?.textContent`) : ''))
  await espera(1500); await foto('2-modelo')
  if (process.env.RELER === '1') {
    if (!await clicar('ler o papel de novo', 'button')) throw new Error('modelo sem original para reler')
    const t1 = Date.now()
    await ate(`!document.querySelector('.rb-gira') && !!document.querySelector('.rel-real section.docx')`, 300000, 'releitura')
    await espera(800)
    passo(`relido em ${((Date.now() - t1) / 1000).toFixed(0)} s · ` + (await js(`document.querySelector('.rb-recado')?.textContent ?? document.querySelector('.rb-faixa.rel-erro')?.textContent ?? ''`)))
    await foto('2b-relido')
  }
  // edição direta: o primeiro texto fixo editável recebe texto novo e é salvo ao sair
  const edicao = await js(`(async () => {
    const el = document.querySelector('.rel-real [data-ed]'); if (!el) return 'nenhum texto fixo editável'
    el.focus(); el.textContent = 'EDITADO NO TESTE'; el.blur()
    await new Promise((r) => setTimeout(r, 900))
    const de = document.querySelector('.rel-real [data-ed="' + el.dataset.ed + '"]')
    return el.dataset.ed + ' · ' + (de.classList.contains('rel-editado') ? 'salvo' : 'NÃO salvo') + ' · ' + de.textContent
  })()`)
  passo('editar texto fixo: ' + edicao)
  await digitar('input.rb-nome', `Teste ponta a ponta ${new Date().toISOString().slice(0, 16)}`)
  for (const texto of textoDaOcorrencia.split('|')) {
    const marcou = await js(`(() => { const c = [...document.querySelectorAll('.rb-oc')].find((x) => x.textContent.includes(${JSON.stringify(texto)})); if (!c) return false; c.querySelector('.cab').click(); return true })()`)
    if (!marcou) throw new Error(`nenhuma ocorrência com "${texto}" na lista`)
    await espera(800)
  }
  await ate(`document.querySelectorAll('.rel-real .rel-fato').length > 0 && document.querySelectorAll('.rel-real img.rel-foto').length > 0`, 30000, 'pré-visualização')
  await espera(1500)
  console.log(JSON.stringify(await js(`({ estado: document.querySelector('.rb-estado')?.textContent, fatos: document.querySelectorAll('.rel-real .rel-fato').length,
    figuras: document.querySelectorAll('.rel-real img.rel-foto').length, assinaturas: document.querySelectorAll('.rel-real .rel-assina').length,
    custo: document.querySelector('.rb-custo')?.textContent })`), null, 1))
  await foto('3-previa')
  await js(`(() => { document.querySelector('.rel-real .rel-ver-original')?.click(); const p = document.querySelector('.rel-real .rel-previa'); if (p) { p.scrollIntoView({ block: 'start' }); document.querySelector('.rb-dir').scrollBy(0, -170) } })()`)
  await espera(700); await foto('3b-secao')
  await js(`[...document.querySelectorAll('.rb-oc')].find((x) => x.textContent.includes(${JSON.stringify(textoDaOcorrencia.split('|')[0])})).querySelector('.pe .rel-link').click()`)
  await ate(`!!document.querySelector('.rb-oc .gaveta .abas')`, 15000, 'gaveta'); await espera(1200); await foto('4-gaveta')
  // arrastar: a última foto da gaveta solta sobre a 1ª figura troca as duas de lugar
  const arrasto = await js(`(async () => {
    const fotos = [...document.querySelectorAll('.rb-oc .gaveta .grade img')]
    const origem = fotos.at(-1), fig = document.querySelector('.rel-real .rel-fig')
    const antes = document.querySelector('.rel-real img.rel-foto').src.split('?')[0]
    const dt = new DataTransfer()
    origem.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }))
    fig.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }))
    fig.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }))
    await new Promise((r) => setTimeout(r, 800))
    const depois = document.querySelector('.rel-real img.rel-foto').src.split('?')[0]
    return { trocou: antes !== depois, primeira: depois === origem.src.split('?')[0], selo: fotos.at(-1).nextElementSibling?.textContent }
  })()`)
  passo('arrastar foto para a figura 1: ' + JSON.stringify(arrasto))
  if (process.env.PROCESSAR === '0') { ok = true; throw new Error('PROCESSAR=0: parei na pré-visualização') }
  await clicar('Processar', 'button.rb-processar'); await ate(`[...document.querySelectorAll('button')].some((b) => b.textContent.includes('Entendi, processar'))`)
  await clicar('Entendi, processar'); passo('processando...')
  const t0 = Date.now()
  // registra cada passo novo enquanto processa: a fila da completa é longa
  const vistos = new Set()
  await ate(`(() => { const ps = [...document.querySelectorAll('.rb-proc .rel-passo')].map((p) => p.className.split(' ').pop() + ' ' + p.textContent); if (ps.length) window.__passos = ps; return !document.querySelector('.rb-proc') && !!document.querySelector('.rel-real .rel-etq') })()`, 900000, 'revisão')
    .finally(async () => { for (const p of (await js('window.__passos ?? []'))) if (!vistos.has(p)) { vistos.add(p); passo('  ' + p) } })
  const fontes = await js(`(() => { const f = document.querySelector('.rel-real .rel-fonte'); if (!f) return 'nenhuma frase com fonte'; f.click(); return document.querySelectorAll('.rel-real .rel-fonte').length + ' marcas de fonte; a 1a abre: ' + [...document.querySelectorAll('.rel-balao .rel-fonte-item .v')].map((x) => x.textContent).join(' | ').slice(0, 200) })()`)
  passo('fontes: ' + fontes)
  await espera(500); await foto('5a-fonte'); await js(`document.body.click()`)
  const falhas = await js(`document.querySelector('.rb-faixa.rel-erro')?.textContent ?? ''`)
  // sem GROQ_API_KEY a transcrição falha com nome, e o resto do processamento segue
  // mapa recusado pelo código cai na regra fixa e o resto segue: é resultado
  // do teste de integração, não pane
  const pane = falhas.replace(/^\d+ passos? falh\w+: /, '').split('; ').filter((f) => f && !/GROQ_API_KEY|recusou o mapa/.test(f))
  if (pane.length) throw new Error('passo falhou: ' + falhas)
  if (falhas) passo('passos com aviso, o resto seguiu: ' + falhas)
  passo(`redigido em ${((Date.now() - t0) / 1000).toFixed(0)} s`)
  await espera(2000)
  console.log(JSON.stringify(await js(`({ estado: document.querySelector('.rb-estado')?.textContent,
    custo: [...document.querySelectorAll('.rel-sub')].map((x) => x.textContent).find((t) => t.includes('Custo')),
    figuras: document.querySelectorAll('.rel-real img.rel-foto').length, textos: document.querySelectorAll('.rel-real .rel-etq').length })`), null, 1))
  await foto('5-redigido')
  const painel = await js(`document.querySelector('.pi-caixa')?.innerText ?? ''`)
  if (painel) { writeFileSync(join(SAIDA, 'painel-integracao.txt'), painel); passo('painel da integração:\n' + painel) }
  for (let i = 0; i < 6; i++) {
    if (!await js(`(() => { const e = [...document.querySelectorAll('.rel-real .rel-etq')].find((x) => x.textContent === 'ler e aprovar'); if (!e) return false; e.click(); return true })()`)) break
    await espera(300); await clicar('Aprovar texto'); await espera(500)
  }
  for (let i = 0; i < 8; i++) {
    if (!await js(`(() => { const e = document.querySelector('.rel-real .rel-bloco-lac, .rel-real .rel-fig-lac'); if (!e) return false; e.click(); return true })()`)) break
    await espera(300); await clicar('Tirar'); await espera(600)
  }
  passo('depois de aprovar e decidir: ' + await js(`document.querySelector('.rb-estado')?.textContent`))
  await foto('6-revisado')
  await clicar('Exportar .docx'); await espera(7000)
  passo('recado: ' + await js(`document.querySelector('.rb-recado')?.textContent ?? ''`))
  passo(`baixado em ${join(SAIDA, 'baixados')}`)
  ok = true
} catch (e) { if (ok) console.log('·', e.message); else { console.log('FALHOU:', e.message); await foto('erro') } }
console.log('console:', log.length ? '\n  ' + log.slice(0, 15).join('\n  ') : 'limpo')
ws.close(); chrome.kill()
process.exit(ok && !log.some((l) => l.startsWith('EXCEÇÃO')) ? 0 : 1)
