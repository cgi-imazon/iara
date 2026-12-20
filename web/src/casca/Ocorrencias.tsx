import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { nomeDaClasse } from './camadas'
import {
  classesDeAlerta,
  listarPerfis,
  meuPerfil,
  ocorrencias,
  ocorrenciasJuntadas,
  sugestoesDeJuncao,
  type Diligencia,
  type Juntada,
  type ParSugerido,
  type Perfil,
  type Tenant,
} from '../dados'
import { supabase } from '../supabase'
import { baixarPacoteDeOcorrencias } from '../evidencias'
import { registrarEvento } from '../telemetria'
import type { OcorrenciaAbertaInfo } from '../App'
import type { PedidoVerNoMapa } from './enquadre'
import { criarCarregador, type Carregador } from './cargaOcorrencia'
import { FichaOcorrencia } from './FichaOcorrencia'
import { AvisoJuncao, CompararJuntar, FaixaSugestoes } from './Juntar'
import { agruparSugestoes } from './juncao'
import { ContagemPorTipo, Icone, IC_BAIXAR, IC_BUSCA } from './IconesOcorrencia'
import { categoriaLegivel, diaBelem, horaBelem, resumir, type Resumo } from './linhaDoTempo'
import type { Camada, Rota } from './rota'
import { PilulaAutor } from './PilulaAutor'
import './ocorrencias.css'

// Ocorrências da versão B do redesenho (08/10/2026): lista e ficha lado a
// lado, como no simulador aprovado (modelo.html, PARTES bSit, bOcs e bDet). A
// tela antiga era uma tabela que mandava para o mapa a cada clique; a
// coordenadora lia uma ocorrência, voltava, achava a próxima. Aqui a lista
// fica parada à esquerda e a ficha troca à direita.
//
// O critério de aceite continua o mesmo da tela anterior: "a coordenadora
// encontra uma ocorrência da semana e baixa as fotos em menos de 1 minuto".
// Por isso a tela abre na última semana e o pacote de evidências mora na
// própria lista.
//
// Lê o que a tela antiga já lia (diligencias_do_tenant, classes_de_alerta,
// perfil), mais os registros de cada linha visível para a miniatura e a
// contagem por tipo (cargaOcorrencia.ts) e os vínculos de relatório_ocorrencia
// para o chip "Em relatório". Nenhuma função nova no banco. Tudo passa pela
// RLS da sessão: nada de ocorrência vai para o localStorage, que é por
// navegador e sobreviveria à troca de município. O que se guarda lá é só a
// preferência de interface (qual chip estava ligado).

type Situacao = 'ativas' | 'decisao' | 'relatorio' | 'arquivadas'
type Preset = '7' | '30' | '90' | '365' | 'tudo'
type Periodo = { tipo: Preset | 'personalizado'; desde: string; ate: string }

const PRESETS: { id: Preset; rotulo: string; curto: string }[] = [
  { id: '7', rotulo: 'Últimos 7 dias', curto: '7 dias' },
  { id: '30', rotulo: 'Últimos 30 dias', curto: '30 dias' },
  { id: '90', rotulo: 'Últimos 90 dias', curto: '90 dias' },
  { id: '365', rotulo: 'Últimos 12 meses', curto: '12 meses' },
  { id: 'tudo', rotulo: 'Todo o período', curto: 'todo o período' },
]

const DIA = 24 * 3600 * 1000
const SEMANA = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado']
const CHAVE_PREFERENCIA = 'sumauma.ocorrencias.preferencia'

// "Hoje" é o de Belém, não o do relógio UTC (diaBelem, em linhaDoTempo.ts). A
// tela antiga usava toISOString, e das 21h à meia-noite no Pará o "até" virava
// o dia seguinte.

// Aritmética de calendário em cima de AAAA-MM-DD, ancorada ao meio-dia UTC
// para não escorregar um dia com fuso nenhum.
function somarDias(dia: string, n: number) {
  return new Date(Date.parse(`${dia}T12:00:00Z`) + n * DIA).toISOString().slice(0, 10)
}

function diasEntre(de: string, ate: string) {
  return Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / DIA)
}

// Data na tela é sempre dd/mm. O ano só entra quando não é o corrente, que é
// quando ele muda a leitura.
function ddmm(dia: string) {
  const [a, m, d] = dia.split('-')
  return a === diaBelem(Date.now()).slice(0, 4) ? `${d}/${m}` : `${d}/${m}/${a}`
}

function ddmmaaaa(dia: string) {
  const [a, m, d] = dia.split('-')
  return `${d}/${m}/${a}`
}

function periodoDoPreset(tipo: Preset): Periodo {
  if (tipo === 'tudo') return { tipo, desde: '', ate: '' }
  const hoje = diaBelem(Date.now())
  // "Últimos 7 dias" conta hoje: de seis dias atrás até hoje, inclusive.
  return { tipo, desde: somarDias(hoje, -(Number(tipo) - 1)), ate: hoje }
}

// Cabeçalho de cada grupo da lista, no dia de Belém: Hoje, Ontem, o nome do
// dia na semana corrente e, dali para trás, a data. Só o nome do dia, como
// no simulador: dentro da semana ele não se repete, e a data cabe na linha.
function rotuloDoDia(dia: string) {
  const atras = diasEntre(dia, diaBelem(Date.now()))
  if (atras === 0) return 'Hoje'
  if (atras === 1) return 'Ontem'
  if (atras > 1 && atras < 7) return SEMANA[new Date(`${dia}T12:00:00Z`).getUTCDay()]
  return ddmm(dia)
}

// Classe do DETER pelo nome oficial (classe_legivel, 0012), não pelo código.
function nomeDoDeter(classe: string) {
  return nomeDaClasse(classe).toLowerCase()
}

function lerPreferencia(): { situacao: Situacao; periodo: Preset } {
  const padrao = { situacao: 'ativas' as Situacao, periodo: '7' as Preset }
  try {
    const bruto = JSON.parse(localStorage.getItem(CHAVE_PREFERENCIA) ?? 'null')
    return {
      // 'decisao' saiu dos chips em 08/10: quem tinha guardado volta para Ativas.
      situacao: ['ativas', 'arquivadas'].includes(bruto?.situacao) ? bruto.situacao : padrao.situacao,
      periodo: PRESETS.some((p) => p.id === bruto?.periodo) ? bruto.periodo : padrao.periodo,
    }
  } catch {
    return padrao
  }
}

// O período no endereço: o preset pelo id (7, 30, 90, 365, tudo) ou o
// intervalo escolhido à mão, AAAA-MM-DD..AAAA-MM-DD (uma ponta pode faltar).
function periodoDoTexto(texto: string | undefined): Periodo | null {
  if (!texto) return null
  if (PRESETS.some((p) => p.id === texto)) return periodoDoPreset(texto as Preset)
  const [desde = '', ate = ''] = texto.split('..')
  return { tipo: 'personalizado', desde, ate }
}

function textoDoPeriodo(p: Periodo): string {
  return p.tipo === 'personalizado' ? `${p.desde}..${p.ate}` : p.tipo
}

function gravarPreferencia(situacao: Situacao, periodo: Periodo) {
  try {
    // Período escolhido à mão não se guarda: datas soltas de outra visita
    // abririam a tela num recorte que ninguém lembra de ter feito. "Em
    // relatório" também não: o chip depende de uma tabela que pode não
    // existir no banco da próxima visita.
    const anterior = lerPreferencia()
    localStorage.setItem(
      CHAVE_PREFERENCIA,
      JSON.stringify({
        situacao: situacao === 'relatorio' ? anterior.situacao : situacao,
        periodo: periodo.tipo === 'personalizado' ? anterior.periodo : periodo.tipo,
      }),
    )
  } catch {
    // navegador sem storage: a tela só não lembra da escolha
  }
}

// Chip que abre um painel com as opções. O Esc fecha o painel e para ali: a
// ficha à direita também escuta Esc (para fechar), e um Esc só não pode fazer
// as duas coisas.
function Menu({
  rotulo,
  ligado,
  titulo,
  children,
}: {
  rotulo: React.ReactNode
  ligado: boolean
  titulo: string
  children: (fechar: () => void) => React.ReactNode
}) {
  const [aberto, setAberto] = useState(false)
  const caixa = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!aberto) return
    function fora(e: MouseEvent) {
      if (!caixa.current?.contains(e.target as Node)) setAberto(false)
    }
    document.addEventListener('mousedown', fora)
    return () => document.removeEventListener('mousedown', fora)
  }, [aberto])

  return (
    <div
      className="oc-b-menu"
      ref={caixa}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && aberto) {
          e.stopPropagation()
          setAberto(false)
        }
      }}
    >
      <button
        type="button"
        className={ligado ? 'oc-b-chip on' : 'oc-b-chip'}
        aria-haspopup="dialog"
        aria-expanded={aberto}
        onClick={() => setAberto((v) => !v)}
      >
        {rotulo}
        <span className="seta" aria-hidden="true">
          ▾
        </span>
      </button>
      {aberto && (
        <div className="oc-b-pop" role="dialog" aria-label={titulo}>
          {children(() => setAberto(false))}
        </div>
      )}
    </div>
  )
}

// Campo de data dentro do painel de período. O input nativo continua lá (é o
// calendário do sistema, com teclado e leitor de tela), mas transparente por
// cima de uma caixa que escreve dd/mm/aaaa: a tela antiga mostrava a data no
// formato do navegador, e em máquina configurada em inglês saía 10/08 para
// 8 de outubro.
function CampoData({
  rotulo,
  valor,
  minimo,
  maximo,
  aoMudar,
}: {
  rotulo: string
  valor: string
  minimo?: string
  maximo?: string
  aoMudar: (v: string) => void
}) {
  return (
    <div className="oc-b-data">
      <span className="oc-b-rot">{rotulo}</span>
      <div className="caixa">
        <span className={valor ? 'txt' : 'txt vazio'}>{valor ? ddmmaaaa(valor) : 'sem limite'}</span>
        <input
          type="date"
          aria-label={`${rotulo}: ${valor ? ddmmaaaa(valor) : 'sem limite'}`}
          value={valor}
          min={minimo || undefined}
          max={maximo || undefined}
          onChange={(e) => aoMudar(e.target.value)}
          onClick={(e) => {
            // Abre o calendário com um clique em qualquer ponto da caixa, e
            // não só no ícone (que aqui está escondido).
            try {
              e.currentTarget.showPicker?.()
            } catch {
              // navegador sem showPicker: o foco no campo já permite digitar
            }
          }}
        />
      </div>
      {valor && (
        <button type="button" className="oc-b-link fraco" onClick={() => aoMudar('')}>
          tirar
        </button>
      )}
    </div>
  )
}

// Linha da lista no desenho do simulador (PARTE bOcs): miniatura quadrada,
// categoria, quem e quando, contagem por tipo e a pílula à direita.
//
// A caixa de marcar a ocorrência para o pacote em lote fica SEMPRE à vista,
// numa coluna estreita antes da miniatura (Flávio, 08/10: escondida sobre a
// miniatura, ninguém achava). Clicar na caixa marca; clicar no resto da linha
// abre a ficha.
function LinhaOcorrencia({
  d,
  selecionada,
  marcada,
  resumo,
  emRelatorio,
  carregador,
  observar,
  aoAbrir,
  aoMarcar,
  juncao,
}: {
  d: Diligencia
  selecionada: boolean
  marcada: boolean
  resumo: Resumo | undefined
  emRelatorio: boolean
  // 'juntada' quando esta foi juntada a outra; número quando recebeu outras
  juncao: 'juntada' | number | null
  carregador: Carregador
  observar: (el: HTMLDivElement | null) => void
  aoAbrir: () => void
  aoMarcar: () => void
}) {
  const [capa, setCapa] = useState<string | null>(null)
  const [quebrou, setQuebrou] = useState(false)
  const caminho = resumo?.capa?.tipo === 'foto' ? resumo.capa.caminho : null
  useEffect(() => {
    let vivo = true
    if (caminho) carregador.url(caminho).then((u) => vivo && setCapa(u)).catch(() => {})
    return () => {
      vivo = false
    }
  }, [caminho, carregador])

  // Sem foto, quadrado embutido vazio; só papel, o desenho de uma página.
  // Foto cujo arquivo não abre (ainda no aparelho, ou o link falhou) cai no
  // quadrado vazio em vez de mostrar o ícone de imagem quebrada.
  const miniatura =
    capa && !quebrou ? (
      <img src={capa} alt="" loading="lazy" onError={() => setQuebrou(true)} />
    ) : resumo?.capa?.tipo === 'documento' ? (
      <span className="papel" />
    ) : null

  return (
    <div
      className={['oc-b-linha', selecionada ? 'sel' : '', marcada ? 'marcada' : ''].filter(Boolean).join(' ')}
      data-oc={d.ocorrencia_id}
      ref={observar}
    >
      <label className="marca" title="Marcar para baixar as evidências">
        <input
          type="checkbox"
          aria-label={`Marcar a ocorrência ${d.categoria ? categoriaLegivel(d.categoria) : 'sem categoria'} das ${horaBelem(d.criado_em)} para baixar as evidências`}
          checked={marcada}
          onChange={aoMarcar}
        />
      </label>
      <div className="capa" onClick={aoAbrir}>
        {miniatura}
      </div>
      <button type="button" className="abrir" aria-current={selecionada ? 'true' : undefined} onClick={aoAbrir}>
        <span className={d.categoria ? 't' : 't sem'}>{d.categoria ? categoriaLegivel(d.categoria) : 'Sem categoria'}</span>
        {/* Quem abriu, numa pílula, antes da hora (versão C, 03/12). Fica DENTRO
            da linha de baixo: a grade da linha tem áreas fixas (t, m, r, fim). */}
        <span className="m">
          <PilulaAutor nome={d.autor} autorId={d.autor_id} /> {horaBelem(d.criado_em)}
          {d.alerta_id != null && ` · alerta ${d.alerta_id}`}
        </span>
        {resumo ? (
          <ContagemPorTipo resumo={resumo} />
        ) : d.registros === 0 ? (
          <span className="oc-b-regs nenhum">nenhum registro</span>
        ) : (
          // Enquanto a linha não carregou os próprios registros, o total que
          // a lista já trouxe: mostra o que há, sem esperar.
          <span className="oc-b-regs contando">
            {d.registros} registro{d.registros === 1 ? '' : 's'}
          </span>
        )}
        <span className="fim">
          {juncao === 'juntada' ? (
            <span className="oc-b-pilula cinza">juntada</span>
          ) : typeof juncao === 'number' ? (
            <span className="oc-b-pilula ok">recebeu {juncao}</span>
          ) : null}
          {d.arquivada_em ? (
            <span className="oc-b-pilula cinza">arquivada</span>
          ) : emRelatorio ? (
            <span className="oc-b-pilula azul">relatório</span>
          ) : null}
        </span>
      </button>
    </div>
  )
}

export function Ocorrencias({
  aoAbrir,
  aoAbrirOcorrencia,
  aoVerNoMapa,
  tenant,
  rota,
  navegar,
  trocar,
  fechar,
}: {
  aoAbrir: (alertaId: number) => void
  aoAbrirOcorrencia: (o: OcorrenciaAbertaInfo) => void
  aoVerNoMapa?: (pedido: PedidoVerNoMapa) => void
  tenant: Tenant | null
  // O endereço (casca/rota.ts) diz a ficha aberta, a camada sobre ela e os
  // filtros. Abrir é passo (navegar); filtro e escolha automática trocam no
  // lugar (trocar); o X e o Esc desfazem o passo (fechar).
  rota: Rota
  navegar: (r: Rota) => void
  trocar: (r: Rota) => void
  fechar: (r: Rota) => void
}) {
  const preferencia = useMemo(lerPreferencia, [])
  // A rota mais recente, para os callbacks estáveis e para dois filtros
  // mudados no mesmo clique ("limpar") não se atropelarem.
  const rotaRef = useRef(rota)
  rotaRef.current = rota
  // Filtro mexido pela pessoa: a ficha passa a acompanhar o recorte. Ficha
  // vinda do endereço (link, F5, Voltar) fica aberta mesmo fora dele.
  const seguirRecorte = useRef(false)
  const [itens, setItens] = useState<Diligencia[]>([])
  const [fiscais, setFiscais] = useState<Perfil[]>([])
  const [classes, setClasses] = useState<{ classe: string; alertas: number }[]>([])
  // Abre em "Ativas" e não em "Esperando decisão": pendência é ocorrência sem
  // evidência ou sem categoria, e uma ocorrência bem feita não é pendência.
  // Abrir nas pendências deixava a tela vazia logo depois de um registro
  // completo, e parecia que nada tinha chegado (25/08).
  // O endereço manda quando traz o filtro; sem ele, vale o lembrado.
  const situacao = (rota.filtros.situacao as Situacao | undefined) ?? preferencia.situacao
  const textoPeriodo = rota.filtros.periodo
  const periodo = useMemo(
    () => periodoDoTexto(textoPeriodo) ?? periodoDoPreset(preferencia.periodo),
    [textoPeriodo, preferencia],
  )
  const autor = rota.filtros.fiscal ?? ''
  const classe = rota.filtros.tipo ?? ''
  const [busca, setBuscaCru] = useState('')
  const setBusca = (v: string) => {
    seguirRecorte.current = true
    setBuscaCru(v)
  }

  // Filtro no endereço, com replace (não é passo): F5 e link mantêm o recorte.
  function mudarFiltros(m: { situacao?: Situacao; periodo?: Periodo; autor?: string; classe?: string }) {
    const r = rotaRef.current
    const atualPeriodo = periodoDoTexto(r.filtros.periodo) ?? periodoDoPreset(preferencia.periodo)
    const nova = {
      situacao: m.situacao ?? ((r.filtros.situacao as Situacao | undefined) ?? preferencia.situacao),
      periodo: m.periodo ?? atualPeriodo,
      autor: m.autor ?? r.filtros.fiscal ?? '',
      classe: m.classe ?? r.filtros.tipo ?? '',
    }
    const filtros: Record<string, string> = { situacao: nova.situacao, periodo: textoDoPeriodo(nova.periodo) }
    if (nova.autor) filtros.fiscal = nova.autor
    if (nova.classe) filtros.tipo = nova.classe
    if (JSON.stringify(filtros) === JSON.stringify(r.filtros)) return
    gravarPreferencia(nova.situacao, nova.periodo)
    seguirRecorte.current = true
    const proxima: Rota = { ...r, camada: null, filtros }
    rotaRef.current = proxima
    trocar(proxima)
  }
  const setSituacao = (v: Situacao) => mudarFiltros({ situacao: v })
  const setPeriodo = (v: Periodo | ((p: Periodo) => Periodo)) =>
    mudarFiltros({ periodo: typeof v === 'function' ? v(periodo) : v })
  const setAutor = (v: string) => mudarFiltros({ autor: v })
  const setClasse = (v: string) => mudarFiltros({ classe: v })
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState<string | null>(null)
  const [tentativa, setTentativa] = useState(0)
  const selecionadaId = rota.ocorrencia
  // Ocorrência do endereço que não está na lista (outro período, outro
  // filtro): buscada à parte, pela mesma RPC e pela mesma RLS.
  const [avulsa, setAvulsa] = useState<Diligencia | null>(null)
  // A primeira carga escolhe uma ocorrência para a ficha não abrir em branco.
  // Depois disso, quem fechou a ficha com Esc quer a ficha fechada.
  const escolherSozinho = useRef(true)
  // Seleção por OCORRÊNCIA (08/10): a ocorrência é a entidade central, e a
  // sem alerta também precisa sair no pacote. Só na memória da tela.
  const [selecao, setSelecao] = useState<Set<string>>(new Set())
  // Toda linha que já passou pela lista, pelo id: a marcação sobrevive à
  // troca de período, e o pacote ainda precisa do dia e da categoria dela.
  const conhecidas = useRef(new Map<string, Diligencia>())
  const [baixando, setBaixando] = useState(false)
  const [avisoPacote, setAvisoPacote] = useState<string | null>(null)
  // Registros de cada linha, com fila e cache da vida do componente.
  const carregador = useMemo(() => criarCarregador(4), [])
  const [resumos, setResumos] = useState<Record<string, Resumo>>({})
  // Ocorrências que entraram em algum relatório. `null` quando não dá para
  // saber: a tabela relatorio_ocorrencia existe no banco local e ainda não
  // em produção. Sem ela o chip "Em relatório" simplesmente não aparece.
  const [emRelatorio, setEmRelatorio] = useState<Set<string> | null>(null)
  // Juntar (0127): só a coordenação junta, e só ela recebe sugestão.
  const [coordeno, setCoordeno] = useState(false)
  const [juntadas, setJuntadas] = useState<Map<string, Juntada>>(new Map())
  const [mostrarJuntadas, setMostrarJuntadas] = useState(false)
  // A escolha automática da ficha espera saber quais são juntadas: sem isso
  // ela abria uma juntada (vazia, logo "esperando decisão") que a lista esconde.
  const [juntadasProntas, setJuntadasProntas] = useState(false)
  const [pares, setPares] = useState<ParSugerido[]>([])
  const [comparando, setComparando] = useState<string[] | null>(null)
  // Sobe a cada junção ou desfazer: a ficha aberta remonta e recarrega.
  const [geracao, setGeracao] = useState(0)

  useEffect(() => {
    listarPerfis().then(setFiscais).catch(() => setFiscais([]))
    meuPerfil().then((p) => setCoordeno(p?.papel === 'coordenador' && p.ativo))
    classesDeAlerta().then(setClasses)
    let vivo = true
    // A RLS recorta pelo relatório do tenant da sessão. O supabase-js não
    // lança em erro de consulta (devolve `error`), mas o try cobre o caso de
    // rede ou de cliente que lance.
    ;(async () => {
      try {
        const { data, error } = await supabase.from('relatorio_ocorrencia').select('ocorrencia_id')
        if (!vivo || error || !data) return
        setEmRelatorio(new Set((data as { ocorrencia_id: string }[]).map((l) => l.ocorrencia_id)))
      } catch {
        // tabela ausente ou sem permissão: o chip fica de fora
      }
    })()
    return () => {
      vivo = false
    }
  }, [])

  const guardarResumo = useCallback((id: string, carga: Parameters<typeof resumir>) => {
    const r = resumir(...carga)
    setResumos((atual) => (atual[id] ? atual : { ...atual, [id]: r }))
  }, [])

  // Uma linha pede os próprios registros só quando entra na tela (com folga
  // de 300 px, para a rolagem não mostrar quadrado vazio). Pedida uma vez,
  // não pede de novo: o carregador guarda o resultado.
  const lista = useRef<HTMLDivElement>(null)
  const observador = useRef<IntersectionObserver | null>(null)
  const pedidos = useRef(new Set<string>())
  useEffect(() => () => observador.current?.disconnect(), [])
  const observar = useCallback(
    (el: HTMLDivElement | null) => {
      if (!el) return
      if (!observador.current) {
        observador.current = new IntersectionObserver(
          (entradas) => {
            for (const entrada of entradas) {
              if (!entrada.isIntersecting) continue
              const alvo = entrada.target as HTMLElement
              observador.current?.unobserve(alvo)
              const id = alvo.dataset.oc
              if (!id || pedidos.current.has(id)) continue
              pedidos.current.add(id)
              carregador
                .carga(id)
                .then((c) => guardarResumo(id, [c.registros, c.constatacoes]))
                .catch(() => pedidos.current.delete(id))
            }
          },
          { root: lista.current, rootMargin: '300px 0px' },
        )
      }
      observador.current.observe(el)
    },
    [carregador, guardarResumo],
  )

  // UMA consulta traz ativas e arquivadas, pendentes ou não, e os chips
  // recortam aqui: é o que permite mostrar a contagem de cada chip sem três
  // chamadas. "Esperando decisão" é exatamente o motivo_pendencia não nulo,
  // a mesma regra que p_so_pendentes aplica no banco (migração 0073).
  useEffect(() => {
    let ativo = true
    setCarregando(true)
    setErro(null)
    ocorrencias({
      desde: periodo.desde,
      ate: periodo.ate,
      autor,
      classe,
      soPendentes: false,
      incluirArquivadas: true,
    })
      .then((r) => {
        if (!ativo) return
        // A RPC junta a constatação com left join: ocorrência com mais de uma
        // viria repetida, e a lista mostraria a mesma linha duas vezes.
        const vistas = new Set<string>()
        for (const d of r) conhecidas.current.set(d.ocorrencia_id, d)
        setItens(r.filter((d) => !vistas.has(d.ocorrencia_id) && vistas.add(d.ocorrencia_id)))
        setCarregando(false)
      })
      .catch((e) => ativo && (setErro(String((e as Error).message ?? e)), setCarregando(false)))
    return () => {
      ativo = false
    }
  }, [periodo.desde, periodo.ate, autor, classe, tentativa])

  useEffect(() => {
    let vivo = true
    ocorrenciasJuntadas().then((j) => {
      if (!vivo) return
      setJuntadas(new Map(j.map((x) => [x.id, x])))
      setJuntadasProntas(true)
    })
    if (coordeno) sugestoesDeJuncao().then((p) => vivo && setPares(p))
    return () => {
      vivo = false
    }
  }, [coordeno, tentativa])

  const contagem = useMemo(
    () => ({
      // a juntada não conta: ela está dentro da principal
      ativas: itens.filter((d) => !d.arquivada_em && !juntadas.has(d.ocorrencia_id)).length,
      decisao: itens.filter(
        (d) => !d.arquivada_em && d.motivo_pendencia != null && !juntadas.has(d.ocorrencia_id),
      ).length,
      relatorio: emRelatorio ? itens.filter((d) => emRelatorio.has(d.ocorrencia_id)).length : 0,
      arquivadas: itens.filter((d) => d.arquivada_em).length,
    }),
    [itens, emRelatorio, juntadas],
  )

  // Busca na própria lista, sem ir ao banco: categoria, título, fiscal,
  // número do alerta, tipo do alerta e CAR. A nota do fiscal não entra porque
  // a lista não a traz.
  const visiveis = useMemo(() => {
    const termo = busca.trim().toLowerCase()
    return itens.filter((d) => {
      if (!mostrarJuntadas && juntadas.has(d.ocorrencia_id)) return false
      if (situacao === 'ativas' && d.arquivada_em) return false
      if (situacao === 'decisao' && (d.arquivada_em || d.motivo_pendencia == null)) return false
      // Em relatório vale arquivada ou não: o relatório já levou o caso.
      if (situacao === 'relatorio' && !emRelatorio?.has(d.ocorrencia_id)) return false
      if (situacao === 'arquivadas' && !d.arquivada_em) return false
      if (!termo) return true
      return [d.categoria, d.titulo, d.autor, d.cod_imovel, d.classe_alerta && nomeDoDeter(d.classe_alerta), d.alerta_id]
        .filter((v) => v != null)
        .some((v) => String(v).toLowerCase().includes(termo))
    })
  }, [itens, situacao, busca, emRelatorio, juntadas, mostrarJuntadas])

  const porId = useCallback((id: string) => conhecidas.current.get(id), [])
  const recebeu = useMemo(() => {
    const n = new Map<string, number>()
    for (const j of juntadas.values()) n.set(j.incorporada_a, (n.get(j.incorporada_a) ?? 0) + 1)
    return n
  }, [juntadas])
  const juntadasNaLista = useMemo(
    () => itens.filter((d) => juntadas.has(d.ocorrencia_id)).length,
    [itens, juntadas],
  )
  const gruposSugeridos = useMemo(
    () => agruparSugestoes(pares, new Set(visiveis.map((d) => d.ocorrencia_id))),
    [pares, visiveis],
  )

  function renovar(ids: string[]) {
    carregador.esquecer(ids)
    for (const id of ids) pedidos.current.delete(id)
    setResumos((atual) => {
      const novo = { ...atual }
      for (const id of ids) delete novo[id]
      return novo
    })
    setGeracao((g) => g + 1)
    setTentativa((n) => n + 1)
  }

  function juntou(principal: string) {
    renovar(comparando ?? [principal])
    setComparando(null)
    setSelecao(new Set())
    registrarEvento('ocorrencias_juntadas', {})
    navegar({ ...rotaRef.current, ocorrencia: principal, camada: null })
  }

  const grupos = useMemo(() => {
    const saida: { dia: string; itens: Diligencia[] }[] = []
    for (const d of visiveis) {
      const dia = diaBelem(d.criado_em)
      const ultimo = saida[saida.length - 1]
      if (ultimo && ultimo.dia === dia) ultimo.itens.push(d)
      else saida.push({ dia, itens: [d] })
    }
    return saida
  }, [visiveis])

  // A ficha acompanha o recorte: se a ocorrência aberta saiu da lista (outro
  // chip, outro período), a ficha passa para a primeira que espera decisão,
  // ou para a primeira da lista.
  // A escolha automática troca o endereço no lugar: não é passo.
  // A ficha que veio do endereço fica, mesmo fora do recorte.
  useEffect(() => {
    if (carregando || !juntadasProntas) return
    const primeira = escolherSozinho.current
    const seguir = seguirRecorte.current
    escolherSozinho.current = false
    seguirRecorte.current = false
    if (selecionadaId != null) {
      if (visiveis.some((d) => d.ocorrencia_id === selecionadaId)) return
      if (!seguir) return
    } else if (!primeira) return
    const proxima = visiveis.find((d) => d.motivo_pendencia != null && !d.arquivada_em) ?? visiveis[0]
    const r = rotaRef.current
    if ((proxima?.ocorrencia_id ?? null) !== r.ocorrencia) trocar({ ...r, ocorrencia: proxima?.ocorrencia_id ?? null, camada: null })
  }, [visiveis, carregando, juntadasProntas, selecionadaId, trocar])

  // Ficha do endereço fora da lista: busca todas do município (a RPC não tem
  // filtro por id) e acha a dela. Só com o tenant resolvido, senão a RLS
  // devolve nada. Não achou (não existe, ou é de outro município): a ficha
  // sai do endereço e a tela fica sem ficha, sem erro.
  useEffect(() => {
    if (carregando || !tenant || !selecionadaId) return
    if (itens.some((d) => d.ocorrencia_id === selecionadaId)) return
    if (avulsa?.ocorrencia_id === selecionadaId) return
    let vivo = true
    const id = selecionadaId
    ocorrencias({ soPendentes: false, incluirArquivadas: true })
      .then((todas) => {
        if (!vivo) return
        const d = todas.find((x) => x.ocorrencia_id === id)
        if (d) {
          conhecidas.current.set(id, d)
          setAvulsa(d)
        } else if (rotaRef.current.ocorrencia === id) {
          trocar({ ...rotaRef.current, ocorrencia: null, camada: null })
        }
      })
      .catch(() => {})
    return () => {
      vivo = false
    }
  }, [carregando, tenant, selecionadaId, itens, avulsa, trocar])

  const selecionada =
    visiveis.find((d) => d.ocorrencia_id === selecionadaId) ??
    itens.find((d) => d.ocorrencia_id === selecionadaId) ??
    (avulsa && avulsa.ocorrencia_id === selecionadaId ? avulsa : null)

  // A ficha pede os registros com urgência; quando chegam, a linha dela ganha
  // a contagem e a miniatura junto, sem esperar a vez na fila da rolagem.
  useEffect(() => {
    if (!selecionadaId) return
    const id = selecionadaId
    pedidos.current.add(id)
    carregador
      .carga(id, true)
      .then((c) => guardarResumo(id, [c.registros, c.constatacoes]))
      .catch(() => pedidos.current.delete(id))
  }, [selecionadaId, carregador, guardarResumo, geracao])

  // Estável, porque a ficha registra o Esc com ela e refaria o registro a
  // cada render.
  const fecharFicha = useCallback(
    () => fechar({ ...rotaRef.current, ocorrencia: null, camada: null }),
    [fechar],
  )
  // Foto no visor ou mapa ampliado: passo novo, para o Voltar fechar.
  const mudarCamada = useCallback(
    (c: Camada | null) => {
      const r = rotaRef.current
      if (c) navegar({ ...r, camada: c })
      else fechar({ ...r, camada: null })
    },
    [navegar, fechar],
  )
  const descartarCamada = useCallback(() => trocar({ ...rotaRef.current, camada: null }), [trocar])

  function abrir(d: Diligencia) {
    if (d.ocorrencia_id === selecionadaId) return
    // Mesmo evento da tela antiga ao abrir a ficha a partir da lista: o que
    // mudou é que ela abre aqui, e não no mapa.
    registrarEvento('ficha_ocorrencia_aberta', { origem_clique: 'lista' })
    navegar({ ...rotaRef.current, ocorrencia: d.ocorrencia_id, camada: null })
  }

  const todosMarcados = visiveis.length > 0 && visiveis.every((d) => selecao.has(d.ocorrencia_id))

  function alternar(ocorrenciaId: string) {
    setSelecao((s) => {
      const nova = new Set(s)
      if (nova.has(ocorrenciaId)) nova.delete(ocorrenciaId)
      else nova.add(ocorrenciaId)
      return nova
    })
  }

  function marcarVisiveis() {
    setSelecao((s) => {
      const nova = new Set(s)
      if (todosMarcados) visiveis.forEach((d) => nova.delete(d.ocorrencia_id))
      else visiveis.forEach((d) => nova.add(d.ocorrencia_id))
      return nova
    })
  }

  async function baixarSelecionados() {
    setBaixando(true)
    setAvisoPacote(null)
    try {
      // Seleção feita com outro filtro ativo continua valendo: o pacote é das
      // ocorrências marcadas, estejam ou não visíveis agora. A linha da lista
      // traz o que dá nome à pasta (dia, categoria e alerta).
      const marcadas = [...selecao].map((id) => conhecidas.current.get(id) ?? { ocorrencia_id: id })
      const r = await baixarPacoteDeOcorrencias(marcadas, tenant?.nome ?? 'municipio')
      registrarEvento('export_zip', { ocorrencias: r.ocorrencias, arquivos: r.arquivos, lote: true })
      setAvisoPacote(
        `${r.ocorrencias} ocorrência(s) no pacote, ${r.arquivos} arquivo(s)` +
          (r.semArquivo > 0 ? `, ${r.semArquivo} registro(s) sem arquivo só no manifesto` : '') +
          (r.faltaram > 0 ? `. ATENÇÃO: ${r.faltaram} arquivo(s) não puderam ser baixados` : '') +
          (r.semRegistro.length > 0
            ? `. ${r.semRegistro.length} marcada(s) sem registro de campo ficaram fora do pacote`
            : '') +
          '.',
      )
      setSelecao(new Set())
    } catch (e) {
      setAvisoPacote(`Não foi possível montar o pacote: ${String((e as Error).message ?? e)}`)
    }
    setBaixando(false)
  }

  const fiscalEscolhido = fiscais.find((f) => f.id === autor)
  const rotuloPeriodo =
    periodo.tipo === 'personalizado'
      ? periodo.desde && periodo.ate
        ? `${ddmm(periodo.desde)} a ${ddmm(periodo.ate)}`
        : periodo.desde
          ? `desde ${ddmm(periodo.desde)}`
          : periodo.ate
            ? `até ${ddmm(periodo.ate)}`
            : 'todo o período'
      : (PRESETS.find((p) => p.id === periodo.tipo)?.curto ?? '')
  const recortado = autor !== '' || classe !== '' || busca.trim() !== '' || situacao !== 'ativas'

  // A frase do recorte, dita na tela: quantas, de quando. Sem ela "3
  // ocorrências" não diz se é a semana ou o ano.
  const frasePeriodo =
    periodo.desde && periodo.ate
      ? `entre ${ddmm(periodo.desde)} e ${ddmm(periodo.ate)}`
      : periodo.desde
        ? `desde ${ddmm(periodo.desde)}`
        : periodo.ate
          ? `até ${ddmm(periodo.ate)}`
          : 'em todo o período'

  function vazio() {
    // Lista vazia sempre diz o passo seguinte. O pior é a página em branco:
    // ela é lida como "nada aconteceu", e quase sempre é só o recorte.
    if (itens.length === 0) {
      return (
        <div className="oc-b-vazio" role="status">
          <b>Nenhuma ocorrência {frasePeriodo}.</b>
          <span>
            {autor || classe
              ? 'Com o fiscal e o tipo de alerta escolhidos. Tente tirar um dos dois ou ampliar o período.'
              : 'Nenhum fiscal enviou ocorrência criada neste período. Amplie o período para ver as anteriores.'}
          </span>
          <div className="acoes">
            {(periodo.tipo === '7' || periodo.tipo === 'personalizado') && (
              <button type="button" className="oc-b-btn" onClick={() => setPeriodo(periodoDoPreset('30'))}>
                Ampliar para 30 dias
              </button>
            )}
            {periodo.tipo !== 'tudo' && (
              <button type="button" className="oc-b-btn" onClick={() => setPeriodo(periodoDoPreset('tudo'))}>
                Ver todo o período
              </button>
            )}
            {autor && (
              <button type="button" className="oc-b-btn" onClick={() => setAutor('')}>
                Todos os fiscais
              </button>
            )}
            {classe && (
              <button type="button" className="oc-b-btn" onClick={() => setClasse('')}>
                Todos os tipos de alerta
              </button>
            )}
          </div>
        </div>
      )
    }
    if (busca.trim()) {
      return (
        <div className="oc-b-vazio" role="status">
          <b>Nada com "{busca.trim()}" neste recorte.</b>
          <span>A busca olha categoria, fiscal, número do alerta, tipo do alerta e CAR.</span>
          <div className="acoes">
            <button type="button" className="oc-b-btn" onClick={() => setBusca('')}>
              Limpar a busca
            </button>
          </div>
        </div>
      )
    }
    if (situacao === 'decisao') {
      return (
        <div className="oc-b-vazio bom" role="status">
          <b>Nada esperando decisão {frasePeriodo}.</b>
          <span>Toda ocorrência do período tem registro e categoria.</span>
          <div className="acoes">
            <button type="button" className="oc-b-btn" onClick={() => setSituacao('ativas')}>
              Ver as {contagem.ativas} ativas
            </button>
          </div>
        </div>
      )
    }
    if (situacao === 'relatorio') {
      return (
        <div className="oc-b-vazio" role="status">
          <b>Nenhuma ocorrência {frasePeriodo} entrou em relatório.</b>
          <span>A ocorrência entra num relatório pela Bancada, na aba Relatórios.</span>
          <div className="acoes">
            <button type="button" className="oc-b-btn" onClick={() => setSituacao('ativas')}>
              Ver as ativas
            </button>
          </div>
        </div>
      )
    }
    if (situacao === 'arquivadas') {
      return (
        <div className="oc-b-vazio" role="status">
          <b>Nenhuma ocorrência arquivada {frasePeriodo}.</b>
          <span>Arquivar é gesto do aplicativo: tira da lista de trabalho sem apagar.</span>
          <div className="acoes">
            <button type="button" className="oc-b-btn" onClick={() => setSituacao('ativas')}>
              Ver as ativas
            </button>
          </div>
        </div>
      )
    }
    return (
      <div className="oc-b-vazio" role="status">
        <b>Todas as ocorrências {frasePeriodo} estão arquivadas.</b>
        <div className="acoes">
          <button type="button" className="oc-b-btn" onClick={() => setSituacao('arquivadas')}>
            Ver as {contagem.arquivadas} arquivadas
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="oc-b">
      <div className="oc-b-esq">
        <div className="oc-b-topo">
          <h2>Ocorrências</h2>
          <label className="oc-b-busca">
            <Icone d={IC_BUSCA} />
            <input
              type="search"
              placeholder="Categoria, fiscal, alerta ou CAR"
              aria-label="Buscar na lista de ocorrências"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              onKeyDown={(e) => {
                // Esc na busca limpa a busca e para aqui: sem isso o mesmo
                // Esc fecharia a ficha aberta à direita.
                if (e.key === 'Escape' && busca) {
                  e.stopPropagation()
                  setBusca('')
                }
              }}
            />
          </label>
          <div className="oc-b-chips" role="group" aria-label="Situação">
            {(
              [
                ['ativas', 'Ativas', contagem.ativas],
                // "Esperando decisão" saiu em 08/10 (Flávio): falta de categoria
                // ou de evidência é coisa pequena, e a tela não deve cobrar a
                // SEMMA por isso.
                ...(emRelatorio ? ([['relatorio', 'Em relatório', contagem.relatorio]] as const) : []),
                ['arquivadas', 'Arquivadas', contagem.arquivadas],
              ] as const
            ).map(([id, rotulo, n]) => (
              <button
                key={id}
                type="button"
                className={situacao === id ? 'oc-b-chip on' : 'oc-b-chip'}
                aria-pressed={situacao === id}
                onClick={() => setSituacao(id)}
              >
                {rotulo}
                <span className="n">{carregando ? '·' : n}</span>
              </button>
            ))}
          </div>
          <div className="oc-b-chips">
            <Menu
              titulo="Período"
              ligado={periodo.tipo !== '7'}
              rotulo={rotuloPeriodo.charAt(0).toUpperCase() + rotuloPeriodo.slice(1)}
            >
              {(fechar) => (
                <>
                  <span className="oc-b-rot">Criada no aparelho</span>
                  <ul className="oc-b-opcoes">
                    {PRESETS.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          className={periodo.tipo === p.id ? 'on' : ''}
                          onClick={() => {
                            setPeriodo(periodoDoPreset(p.id))
                            fechar()
                          }}
                        >
                          {p.rotulo}
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className="oc-b-datas">
                    <span className="oc-b-rot">Ou escolha as datas</span>
                    <CampoData
                      rotulo="De"
                      valor={periodo.desde}
                      maximo={periodo.ate}
                      aoMudar={(v) => setPeriodo((p) => ({ tipo: 'personalizado', desde: v, ate: p.ate }))}
                    />
                    <CampoData
                      rotulo="Até"
                      valor={periodo.ate}
                      minimo={periodo.desde}
                      aoMudar={(v) => setPeriodo((p) => ({ tipo: 'personalizado', desde: p.desde, ate: v }))}
                    />
                  </div>
                </>
              )}
            </Menu>
            <Menu titulo="Fiscal" ligado={autor !== ''} rotulo={fiscalEscolhido ? fiscalEscolhido.nome : 'Fiscal'}>
              {(fechar) => (
                <ul className="oc-b-opcoes">
                  <li>
                    <button
                      type="button"
                      className={autor === '' ? 'on' : ''}
                      onClick={() => {
                        setAutor('')
                        fechar()
                      }}
                    >
                      Todos os fiscais
                    </button>
                  </li>
                  {fiscais.map((f) => (
                    <li key={f.id}>
                      <button
                        type="button"
                        className={autor === f.id ? 'on' : ''}
                        onClick={() => {
                          setAutor(f.id)
                          fechar()
                        }}
                      >
                        {f.nome}
                        {!f.ativo && <span className="nota">desativado</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Menu>
            <Menu
              titulo="Tipo do alerta"
              ligado={classe !== ''}
              rotulo={classe ? categoriaLegivel(classe) : 'Tipo do alerta'}
            >
              {(fechar) => (
                <>
                  <ul className="oc-b-opcoes">
                    <li>
                      <button
                        type="button"
                        className={classe === '' ? 'on' : ''}
                        onClick={() => {
                          setClasse('')
                          fechar()
                        }}
                      >
                        Todos os tipos
                      </button>
                    </li>
                    {classes.map((c) => (
                      <li key={c.classe}>
                        <button
                          type="button"
                          className={classe === c.classe ? 'on' : ''}
                          onClick={() => {
                            setClasse(c.classe)
                            fechar()
                          }}
                        >
                          {categoriaLegivel(c.classe)}
                        </button>
                      </li>
                    ))}
                  </ul>
                  {/* A nota que a tela antiga tinha no rodapé, agora junto do
                      filtro que ela explica. */}
                  <p className="oc-b-nota">
                    É a classe que o DETER detectou, não o dano que o fiscal constatou em campo. Os
                    dois podem divergir. Ocorrência aberta sem alerta some com este filtro ligado.
                  </p>
                </>
              )}
            </Menu>
            {recortado && (
              <button
                type="button"
                className="oc-b-link fraco"
                onClick={() => {
                  setBusca('')
                  mudarFiltros({ autor: '', classe: '', situacao: 'ativas' })
                }}
              >
                limpar
              </button>
            )}
          </div>
          {!carregando && !erro && itens.length > 0 && (
            <div className="oc-b-recorte">
              <span>
                {visiveis.length} de {itens.length} ocorrência(s) {frasePeriodo}
              </span>
              {juntadasNaLista > 0 && (
                <button type="button" className="oc-b-link fraco" onClick={() => setMostrarJuntadas((m) => !m)}>
                  {mostrarJuntadas ? 'esconder as juntadas' : `mostrar as ${juntadasNaLista} juntadas`}
                </button>
              )}
              {visiveis.length > 0 && (
                <button type="button" className="oc-b-link" onClick={marcarVisiveis}>
                  {todosMarcados ? 'desmarcar todas' : `marcar as ${visiveis.length} ocorrências da lista`}
                </button>
              )}
            </div>
          )}
        </div>

        <div className="oc-b-lista" ref={lista}>
          {erro && (
            <div className="oc-b-vazio erro" role="alert">
              <b>Não foi possível carregar as ocorrências.</b>
              <span>{erro}</span>
              <div className="acoes">
                <button type="button" className="oc-b-btn" onClick={() => setTentativa((n) => n + 1)}>
                  Tentar de novo
                </button>
              </div>
            </div>
          )}
          {carregando && !erro && <p className="oc-b-carregando">buscando...</p>}
          {!carregando && !erro && coordeno && (
            <FaixaSugestoes grupos={gruposSugeridos} porId={porId} aoComparar={setComparando} />
          )}
          {!carregando && !erro && visiveis.length === 0 && vazio()}
          {!carregando &&
            !erro &&
            grupos.map((g) => (
              <section key={g.dia} aria-label={rotuloDoDia(g.dia)}>
                <h3 className="oc-b-dia">{rotuloDoDia(g.dia)}</h3>
                {g.itens.map((d) => (
                  <LinhaOcorrencia
                    key={d.ocorrencia_id}
                    d={d}
                    selecionada={d.ocorrencia_id === selecionadaId}
                    marcada={selecao.has(d.ocorrencia_id)}
                    resumo={resumos[d.ocorrencia_id]}
                    emRelatorio={!!emRelatorio?.has(d.ocorrencia_id)}
                    carregador={carregador}
                    observar={observar}
                    aoAbrir={() => abrir(d)}
                    aoMarcar={() => alternar(d.ocorrencia_id)}
                    juncao={
                      juntadas.has(d.ocorrencia_id) ? 'juntada' : (recebeu.get(d.ocorrencia_id) ?? null)
                    }
                  />
                ))}
              </section>
            ))}
        </div>

        {/* O pacote das ocorrências marcadas mora no pé da lista, à vista
            enquanto houver marcação. Uma pasta por ocorrência no zip, com ou
            sem alerta. */}
        {(selecao.size > 0 || avisoPacote) && (
          <div className="oc-b-pe">
            {selecao.size > 0 && (
              <div className="linha">
                <span>
                  <b>{selecao.size}</b> ocorrência(s) marcada(s)
                </span>
                <button type="button" className="oc-b-link fraco" onClick={() => setSelecao(new Set())}>
                  limpar
                </button>
                {/* Os botões andam juntos: na coluna estreita o grupo desce
                    inteiro para a linha de baixo, em vez de vazar a coluna. */}
                <div className="acoes">
                  {coordeno && selecao.size >= 2 && (
                    <button type="button" className="oc-b-btn" onClick={() => setComparando([...selecao])}>
                      Comparar e juntar
                    </button>
                  )}
                  <button
                    type="button"
                    className="oc-b-btn pri"
                    disabled={baixando}
                    onClick={baixarSelecionados}
                  >
                    <Icone d={IC_BAIXAR} />
                    {baixando ? 'montando o pacote...' : 'Baixar evidências'}
                  </button>
                </div>
              </div>
            )}
            {avisoPacote && (
              <p className="aviso" role="status">
                {avisoPacote}{' '}
                <button type="button" className="oc-b-link fraco" onClick={() => setAvisoPacote(null)}>
                  fechar
                </button>
              </p>
            )}
          </div>
        )}
      </div>

      <div className="oc-b-dir">
        {selecionada ? (
          // A key troca o componente inteiro a cada ocorrência: estado da
          // ficha anterior (aviso do pacote, mini-mapa) não vaza para a nova.
          <>
          <AvisoJuncao
            key={`j-${selecionada.ocorrencia_id}`}
            d={selecionada}
            juntadas={juntadas}
            porId={porId}
            coordeno={coordeno}
            aoAbrir={(id) => navegar({ ...rotaRef.current, ocorrencia: id, camada: null })}
            aoDesfeito={() =>
              renovar([
                selecionada.ocorrencia_id,
                ...[...juntadas.values()]
                  .filter((j) => j.incorporada_a === selecionada.ocorrencia_id)
                  .map((j) => j.id),
              ])
            }
          />
          <FichaOcorrencia
            key={`${selecionada.ocorrencia_id}:${geracao}`}
            d={selecionada}
            carregador={carregador}
            tenant={tenant}
            emRelatorio={!!emRelatorio?.has(selecionada.ocorrencia_id)}
            aoFechar={fecharFicha}
            aoAbrir={aoAbrir}
            aoAbrirOcorrencia={aoAbrirOcorrencia}
            aoVerNoMapa={aoVerNoMapa}
            camada={rota.camada}
            aoCamada={mudarCamada}
            aoDescartarCamada={descartarCamada}
          />
          </>
        ) : (
          <div className="oc-b-escolha">
            {!carregando && visiveis.length > 0 ? (
              <>
                <b>Escolha uma ocorrência à esquerda.</b>
                <span>A ficha abre aqui, com os registros e o pacote de evidências.</span>
              </>
            ) : !carregando ? (
              <>
                <b>Nenhuma ficha para mostrar.</b>
                <span>Ajuste o recorte à esquerda.</span>
              </>
            ) : null}
          </div>
        )}
      </div>
      {comparando && (
        <CompararJuntar
          ids={comparando}
          porId={porId}
          emRelatorio={emRelatorio}
          aoFechar={() => setComparando(null)}
          aoJuntou={juntou}
        />
      )}
    </div>
  )
}
