// Prévia dos modelos fixos, fora do aplicativo: `npm run dev` e abrir
// http://localhost:5173/previa-modelos.html?modelo=exemplo&dados=preenchido
// Mostra o papel vazio ou preenchido com as ocorrências fictícias
// (`ficticio.ts`) e baixa o .docx do mesmo jeito. Não fala com o banco nem
// com IA. É também o que as capturas da página de comparação fotografam.
//
// ⚠ Só existe no `npm run dev`: o `vite build` só empacota o index.html.

import { StrictMode, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import Papel from './Papel.tsx'
import { MODELOS, type Modelo } from './index.ts'
import { recursos } from './recursos.ts'
import { resolver, type Entrada, type FotoEntrada } from './resolver.ts'
import { dadosDoApp } from './dados.ts'
import { gerarDocx } from './gerar-docx.ts'
import { contextoFicticio, fotosFicticias, pacoteFicticio, prosaFicticia } from './ficticio.ts'
import { ENTRADAS_DA_PREVIA, VARIANTES_DA_PREVIA } from './municipios/index.ts'
import foto1 from './ficticio/foto-1.jpg'
import foto2 from './ficticio/foto-2.jpg'
import foto3 from './ficticio/foto-3.jpg'
import foto4 from './ficticio/foto-4.jpg'

const URLS: Record<string, string> = { 'foto-1.jpg': foto1, 'foto-2.jpg': foto2, 'foto-3.jpg': foto3, 'foto-4.jpg': foto4 }
const TODOS: Record<string, Modelo> = { ...MODELOS, recursos, ...VARIANTES_DA_PREVIA }

/** Os dados fictícios de cada modelo. Município novo que precise de dados
 *  próprios os registra em `municipios/index.ts` (ENTRADAS_DA_PREVIA); sem
 *  isso, valem os genéricos de `ficticio.ts`. */
export function entradaFicticia(fotos: FotoEntrada[], modelo?: string): Entrada {
  const propria = modelo ? ENTRADAS_DA_PREVIA[modelo] : undefined
  if (propria) return propria(fotos)
  return {
    app: dadosDoApp(pacoteFicticio, contextoFicticio),
    prosa: prosaFicticia,
    fotos: { fotos },
    // Sem nada "escrito na revisão": o que sobra amarelo é o que o escritório digita.
  }
}

/** A legenda da visão de origem: as mesmas cores do `papel.css`. */
const LEGENDA: { rotulo: string; dica: string; st: CSSProperties }[] = [
  { rotulo: 'aplicativo', dica: 'dado que o aplicativo coletou na ocorrência', st: { background: '#e2edfb', boxShadow: 'inset 0 -1px #2f6db5' } },
  { rotulo: 'IA', dica: 'texto redigido pela IA a partir dos fatos', st: { background: '#efe6fa', boxShadow: 'inset 0 -1px #8b68c4' } },
  { rotulo: 'padrão do modelo', dica: 'texto padrão da secretaria, editável', st: { outline: '1px dashed #8f8a80', outlineOffset: -1 } },
  { rotulo: 'escrito na revisão', dica: 'o que alguém escreveu ou escolheu no slot', st: { background: '#e1f2dd', boxShadow: 'inset 0 -1px #4e8d48' } },
  { rotulo: '[falta] do app', dica: 'o aplicativo traria, mas este caso não tem o dado', st: { background: '#e6effb', outline: '1px dashed #2f6db5', outlineOffset: -1, color: '#1d4f8c' } },
  { rotulo: '[falta] da IA', dica: 'a IA redige quando houver ocorrências', st: { background: '#f1e9fb', outline: '1px dashed #8b68c4', outlineOffset: -1, color: '#5b3a8e' } },
  { rotulo: 'calculado ou figura do escritório', dica: 'total somado das linhas, mapa ou análise que o escritório anexou', st: { background: '#fff6cf', boxShadow: 'inset 0 -1px #9a7b1f' } },
  { rotulo: '[a preencher] escritório', dica: 'o escritório digita', st: { background: '#fff27a', outline: '1px dashed #9a7b1f', outlineOffset: -1 } },
]

function Legenda() {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 10px', justifyContent: 'center', alignItems: 'center', fontSize: 12, color: '#233c31' }}>
      <span>Origem:</span>
      {LEGENDA.map((l) => <span key={l.rotulo} title={l.dica} style={{ color: '#000', ...l.st, padding: '0 4px', borderRadius: 1 }}>{l.rotulo}</span>)}
      <span style={{ color: '#5d6b63' }}>(passe o mouse num dado para ver de onde veio; o .docx sai sem cor)</span>
    </div>
  )
}

async function bytes(url: string) { return new Uint8Array(await (await fetch(url)).arrayBuffer()) }

function Previa() {
  const q = new URLSearchParams(location.search)
  const id = q.get('modelo') ?? 'exemplo'
  const m = TODOS[id]
  const [dados, setDados] = useState(q.get('dados') ?? 'preenchido')
  const [origem, setOrigem] = useState(q.get('origem') === '1')
  const [clicado, setClicado] = useState<string | null>(null)
  // O estado vai para o endereço: o link copiado abre a mesma visão.
  useEffect(() => {
    const u = new URL(location.href)
    u.searchParams.set('dados', dados)
    if (origem) u.searchParams.set('origem', '1'); else u.searchParams.delete('origem')
    history.replaceState(null, '', u)
  }, [dados, origem])
  const fotos = useMemo(() => fotosFicticias((n) => URLS[n]), [])
  const r = useMemo(() => m ? resolver(m, dados === 'vazio' ? { app: {} } : entradaFicticia(fotos, id)) : null, [m, dados, fotos, id])
  if (!m || !r) return <p>Modelo desconhecido: {id}. Há: {Object.keys(TODOS).join(', ')}.</p>

  const baixar = async () => {
    const e = entradaFicticia(await Promise.all(fotos.map(async (f) => ({ ...f, bytes: await bytes(f.src) }))), id)
    // Figura (o mapa) também precisa dos bytes para entrar no .docx.
    for (const [k, f] of Object.entries(e.figuras ?? {})) if (!f.bytes) e.figuras![k] = { ...f, bytes: await bytes(f.src) }
    const comBytes = dados === 'vazio' ? r : resolver(m, e)
    const docx = await gerarDocx(m, comBytes, { carregar: (src) => bytes(`/${src}`) })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([docx as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }))
    a.download = `${m.id}-${dados}.docx`
    a.click()
  }

  return (
    <div style={{ background: '#eceeea', minHeight: '100vh', padding: '16px 0', fontFamily: 'Mulish, system-ui, sans-serif' }}>
      {q.get('captura') !== '1' && (
        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', alignItems: 'center', marginBottom: origem ? 6 : 16, fontSize: 14 }}>
          <strong>{m.municipio}: {m.nome}</strong>
          <select value={dados} onChange={(e) => setDados(e.target.value)}><option value="vazio">vazio</option><option value="preenchido">preenchido (fictício)</option></select>
          <select value={origem ? '1' : '0'} onChange={(e) => setOrigem(e.target.value === '1')} title="Pinta cada dado com a cor de onde veio. Só na tela.">
            <option value="0">papel limpo</option><option value="1">mostrar origem dos dados</option>
          </select>
          <a href="#" onClick={(e) => { e.preventDefault(); void baixar() }}>baixar .docx</a>
          {clicado && <span>lacuna clicada: {clicado}</span>}
        </div>
      )}
      {origem && (
        <div style={{ position: 'sticky', top: 0, zIndex: 10, background: '#eceeea', padding: '6px 16px 8px', marginBottom: 10 }}><Legenda /></div>
      )}
      <Papel modelo={m} resolvido={r} mostrarOrigem={origem} aoClicarSlot={setClicado} />
    </div>
  )
}

// Quando o Vite recarrega este módulo (outro arquivo do modelo mudou), a raiz
// é a mesma: criar outra em cima dela é erro do React.
const raiz: Root = import.meta.hot?.data.raiz ?? createRoot(document.getElementById('raiz')!)
if (import.meta.hot) import.meta.hot.data.raiz = raiz
raiz.render(<StrictMode><Previa /></StrictMode>)
