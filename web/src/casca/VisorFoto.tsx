import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Carregador } from './cargaOcorrencia'
import { dataHoraBelem, grausMinutosSegundos, nomeParaBaixar, type ItemDoVisor } from './linhaDoTempo'
import { ehPontoNulo, pontoDe } from '../ponto'
import './visor.css'

// Visor de fotos e páginas da ficha de ocorrência (08/10/2026, pedido do
// Flávio). Até aqui a miniatura abria o arquivo numa aba nova: a ficha sumia,
// e para ver a foto seguinte era preciso voltar, achar a miniatura e abrir
// outra aba. O visor mostra a foto sobre a própria tela, anda pelas fotos da
// ocorrência com as setas e diz embaixo o que se sabe do registro. A aba nova
// continua a um clique, no "abrir o arquivo original".
//
// Vai num portal no <body>, e não dentro da ficha: a coluna da direita rola e
// corta o que passa dela, e o visor precisa cobrir a barra lateral e o mapa.

type EstadoDoArquivo = 'sem-arquivo' | 'pedindo' | 'sem-link' | 'carregando' | 'pronta' | 'erro'

const SETA_ESQ = <path d="m15 5-7 7 7 7" />
const SETA_DIR = <path d="m9 5 7 7-7 7" />
const XIS = <path d="M6 6l12 12M18 6 6 18" />

function Traco({ d }: { d: React.ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {d}
    </svg>
  )
}

function lonlatDe(item: ItemDoVisor): [number, number] | null {
  return pontoDe(item.registro.geom)
}

// O link de download é o próprio link assinado com `download=` no fim: é o
// que o createSignedUrl do supabase-js acrescenta quando recebe a opção, e o
// Storage responde com Content-Disposition de anexo. O atributo `download` do
// <a> sozinho não basta, porque o navegador o ignora em link de outra origem.
function linkParaBaixar(url: string, nome: string) {
  return `${url}${url.includes('?') ? '&' : '?'}download=${encodeURIComponent(nome)}`
}

export function VisorFoto({
  itens,
  inicial,
  carregador,
  aoFechar,
}: {
  itens: ItemDoVisor[]
  inicial: number
  carregador: Carregador
  aoFechar: () => void
}) {
  const [i, setI] = useState(() => Math.min(Math.max(inicial, 0), itens.length - 1))
  // Link assinado por caminho: ausente enquanto pede, nulo se o servidor não
  // deu. O carregador já guarda as promessas; aqui é só o que a tela mostra.
  const [urls, setUrls] = useState<Partial<Record<string, string | null>>>({})
  // O que a <img> disse de cada arquivo. Por caminho, e não um estado único
  // que zera a cada troca: voltar a uma foto já vista não pisca "carregando".
  const [imagens, setImagens] = useState<Partial<Record<string, 'pronta' | 'erro'>>>({})
  const raiz = useRef<HTMLDivElement>(null)
  const fecharBtn = useRef<HTMLButtonElement>(null)
  // Quem tinha o foco ao abrir: a miniatura clicada. É para onde o foco volta
  // se a miniatura da foto em que o visor parou não for achada.
  const abridor = useRef<Element | null>(document.activeElement)
  const idTitulo = useId()

  const item = itens[i]
  const caminho = item?.registro.caminho_armazenamento ?? null
  const ehPagina = item?.documento != null

  // Pede o link da foto da vez e das duas vizinhas, e pré-carrega as vizinhas:
  // a seta mostra a próxima na hora, em vez de "carregando" a cada passo.
  useEffect(() => {
    let vivo = true
    for (const j of [i, i + 1, i - 1]) {
      const c = itens[j]?.registro.caminho_armazenamento
      if (!c) continue
      carregador
        .url(c, j === i)
        .then((u) => {
          if (!vivo) return
          setUrls((antes) => (c in antes ? antes : { ...antes, [c]: u }))
          if (u && j !== i) new Image().src = u
        })
        .catch(() => vivo && setUrls((antes) => ({ ...antes, [c]: null })))
    }
    return () => {
      vivo = false
    }
  }, [i, itens, carregador])

  function fechar() {
    // O foco volta à miniatura da foto em que o visor PAROU, e não à que o
    // abriu: quem andou até a quinta foto e fechou está olhando para ela.
    const id = itens[i]?.registro.id
    const alvo =
      (id && document.querySelector<HTMLElement>(`[data-visor="${CSS.escape(id)}"]`)) ||
      (abridor.current instanceof HTMLElement ? abridor.current : null)
    aoFechar()
    alvo?.focus()
  }

  function andar(passo: number) {
    setI((atual) => Math.min(Math.max(atual + passo, 0), itens.length - 1))
  }

  // Foco no fechar ao abrir: Enter e Esc já fazem o óbvio, e o leitor de tela
  // anuncia o diálogo pelo título.
  useEffect(() => {
    fecharBtn.current?.focus()
  }, [])

  // Teclado na CAPTURA da janela, antes de qualquer outro: a ficha também fecha
  // com Esc (FichaOcorrencia) e o tour anda com as setas. Sem parar aqui, o
  // Esc do visor fechava a ficha inteira junto.
  const fecharRef = useRef(fechar)
  const andarRef = useRef(andar)
  fecharRef.current = fechar
  andarRef.current = andar
  useEffect(() => {
    function aoTeclar(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        fecharRef.current()
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        e.stopPropagation()
        andarRef.current(e.key === 'ArrowLeft' ? -1 : 1)
      } else if (e.key === 'Tab') {
        // Foco preso: o Tab dá a volta dentro do visor, porque o que está
        // atrás do fundo escuro não se vê e não deve ser alcançado.
        const caixa = raiz.current
        if (!caixa) return
        const focaveis = Array.from(
          caixa.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'),
        )
        if (focaveis.length === 0) return
        const primeiro = focaveis[0]
        const ultimo = focaveis[focaveis.length - 1]
        const ativo = document.activeElement
        if (!caixa.contains(ativo)) {
          e.preventDefault()
          primeiro.focus()
        } else if (e.shiftKey && ativo === primeiro) {
          e.preventDefault()
          ultimo.focus()
        } else if (!e.shiftKey && ativo === ultimo) {
          e.preventDefault()
          primeiro.focus()
        }
      }
    }
    window.addEventListener('keydown', aoTeclar, true)
    return () => window.removeEventListener('keydown', aoTeclar, true)
  }, [])

  if (!item) return null

  const url = caminho ? urls[caminho] : undefined
  const estado: EstadoDoArquivo = !caminho
    ? 'sem-arquivo'
    : url === undefined
      ? 'pedindo'
      : url === null
        ? 'sem-link'
        : (imagens[caminho] ?? 'carregando')

  const r = item.registro
  const tipo = ehPagina ? `${item.documento}, página ${item.pagina}` : 'Foto'
  const coord = lonlatDe(item)
  const nome = nomeParaBaixar(item, i + 1)
  const contagem = `${i + 1} de ${itens.length}`
  const palavra = ehPagina ? 'página' : 'foto'

  return createPortal(
    <div
      ref={raiz}
      className="visor-foto"
      role="dialog"
      aria-modal="true"
      aria-labelledby={idTitulo}
      // Clique fora da foto fecha: no fundo, no palco em volta da imagem e na
      // faixa do topo. Botões, legenda e a própria foto não fecham.
      onClick={(e) => {
        if ((e.target as HTMLElement).dataset.fora !== undefined) fechar()
      }}
      data-fora=""
    >
      <div className="visor-topo" data-fora="">
        <span id={idTitulo} className="visor-titulo" aria-live="polite">
          {ehPagina ? 'Página' : 'Foto'} <span className="visor-mono">{contagem}</span>
        </span>
        <button ref={fecharBtn} type="button" className="visor-btn visor-fechar" onClick={fechar} aria-label="Fechar o visor (Esc)" title="Fechar (Esc)">
          <Traco d={XIS} />
        </button>
      </div>

      <button
        type="button"
        className="visor-btn visor-seta ant"
        onClick={() => andar(-1)}
        disabled={i === 0}
        aria-label={`${palavra === 'foto' ? 'Foto' : 'Página'} anterior`}
        title="Anterior (seta para a esquerda)"
      >
        <Traco d={SETA_ESQ} />
      </button>

      <div className={`visor-palco${ehPagina ? ' pagina' : ''}`} data-fora="">
        {url && estado !== 'erro' && caminho && (
          <img
            key={caminho}
            src={url}
            alt={r.texto ? `${tipo}: ${r.texto}` : tipo}
            className={estado === 'pronta' ? 'pronta' : undefined}
            onLoad={() => setImagens((antes) => ({ ...antes, [caminho]: 'pronta' }))}
            onError={() => setImagens((antes) => ({ ...antes, [caminho]: 'erro' }))}
          />
        )}
        {(estado === 'pedindo' || estado === 'carregando') && (
          <p className="visor-estado" role="status" data-fora="">
            <span className="visor-giro" aria-hidden="true" />
            carregando a {palavra}...
          </p>
        )}
        {(estado === 'erro' || estado === 'sem-link' || estado === 'sem-arquivo') && (
          <div className="visor-estado erro" role="alert">
            <b>
              {estado === 'sem-arquivo'
                ? 'O arquivo ainda não chegou ao servidor.'
                : estado === 'sem-link'
                  ? 'O servidor não entregou este arquivo.'
                  : 'O navegador não conseguiu mostrar este arquivo.'}
            </b>
            <span>
              {estado === 'sem-arquivo'
                ? 'O registro existe, mas o aparelho ainda não terminou de enviar a imagem.'
                : estado === 'sem-link'
                  ? 'Ele pode ter sido removido do armazenamento. Tente de novo mais tarde.'
                  : 'O link pode ter vencido (vale uma hora) ou o formato não abre no navegador. Abrir o arquivo original costuma resolver.'}
            </span>
          </div>
        )}
      </div>

      <button
        type="button"
        className="visor-btn visor-seta prox"
        onClick={() => andar(1)}
        disabled={i === itens.length - 1}
        aria-label={palavra === 'foto' ? 'Próxima foto' : 'Próxima página'}
        title="Próxima (seta para a direita)"
      >
        <Traco d={SETA_DIR} />
      </button>

      <div className="visor-legenda">
        <div className="visor-fatos">
          <b className="visor-tipo">{tipo}</b>
          {/* A descrição que o fiscal escreveu no visor do aparelho: é
              metadado, e gravado e invisível é indistinguível de perdido. */}
          {r.texto && <span className="visor-texto">{r.texto}</span>}
          <span className="visor-meta">
            <span className="visor-mono" title="Hora do aparelho do fiscal, no fuso de Belém">
              {dataHoraBelem(r.capturado_em)}
            </span>
            {coord && <span className="visor-mono">{grausMinutosSegundos(coord[1], coord[0])}</span>}
            {r.precisao_m != null && <span>precisão {Math.round(Number(r.precisao_m))} m</span>}
            {!coord && <span>{ehPontoNulo(r.geom) ? 'coordenada inválida (0,0)' : 'sem coordenada'}</span>}
          </span>
        </div>
        {url && (
          <span className="visor-links">
            <a href={url} target="_blank" rel="noopener noreferrer">
              abrir o arquivo original
            </a>
            <a href={linkParaBaixar(url, nome)} download={nome}>
              baixar
            </a>
          </span>
        )}
      </div>
    </div>,
    document.body,
  )
}
