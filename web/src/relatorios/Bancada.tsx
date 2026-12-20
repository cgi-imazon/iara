// A bancada: criar e revisar o relatório numa tela só.
//
// Versão "Bancada" do simulador das três versões, escolhida pelo Flávio em
// 05/10. À esquerda, o nome e as ocorrências (largura ajustável, o dobro da do
// simulador por padrão); à direita, o papel da secretaria AO VIVO: cada
// ocorrência marcada muda cabeçalho, figuras, assinaturas e o que cada seção
// vai usar, antes de gastar um centavo. Processar redige; exportar está
// sempre ali.
//
// O modelo se escolhe no lado do papel, não na barra lateral: é ali que ele
// aparece, e a lista cresce com quantos modelos a secretaria tiver. Word, PDF
// e foto entram do mesmo jeito: PDF e foto viram Word antes (`converter.ts`).
//
// O rascunho nasce no banco na primeira coisa que a pessoa faz (escolher
// modelo, marcar ocorrência, dar nome) e daí em diante cada mudança é gravada
// na hora. Antes de 07/10 ele só nascia ao processar ou exportar, e fechar a
// janela ou ir ao Mapa perdia tudo sem aviso (Flávio). O botão Salvar força a
// gravação e o indicador diz quando foi a última.

import { mensagemDeErro } from '../erro.ts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import JSZip from 'jszip'
import type { Ocorrencia, Tenant } from '../dados.ts'
import * as servidor from './api.ts'
import { ACEITA, decisoesDe, formatoDe, hojePorExtenso, type Peca, type ResumoOc } from './api.ts'
import type { ApiDaBancada } from './demonstracao.ts'
import { razaoDeFatos, fatosPorSecao, comExtras, dataBR, type Fato, type Leituras, type Pacote, type SecaoDeProsa } from './razao.ts'
import { PapelReal, ARRASTO_FOTO, ARRASTO_TRECHO, type Decisao, type FatoPrevia, type FotoDoRelatorio } from './PapelReal.tsx'
import { planoDoXml, paragrafosDoXml } from './montar.ts'
import { ROTULO, SECOES_DE_PROSA, pendencias, valorDe, type Campo, type ModeloRelatorio, type Relatorio } from './tipos.ts'
import { SeletorIA } from './SeletorIA.tsx'
import { rotuloDoFato } from './fontes.ts'
import { integracaoEscolhida, iaEscolhida, liberarEscolha, type Integracao } from './ia.ts'
import { secoesParaMapear, redistribuir, uniaoDeFatos, mapaDoPlano, fatosDoPlano, TETO_PADRAO_CENTAVOS, MAX_FOTOS_DESCRITAS, type MapaDeSecoes } from './integracao.ts'
import { IA_DO_PAPEL, chamar, garantirMapa, descreverFotos, planejarDocumento, conferirDocumento, remarcar, campoJson, rotuloIA,
  type Ctx, type Gasto, type Execucao, type PlanoGuardado, type Conferencia } from './orquestrar.ts'
import { PainelIntegracao } from './PainelIntegracao.tsx'
import { PapelFixo } from './PapelFixo.tsx'
import { MODELOS, condicaoVale, dadosDoApp, modeloFixoDe, pedidoDeRedacao, resolver, type Modelo as ModeloFixo } from './modelos/index.ts'
import Papel from './modelos/Papel.tsx'
import { slotsDeProsa } from './fixo.ts'
import { meuPerfil, meusTenants } from '../dados.ts'

type Foto = FotoDoRelatorio & { caminho: string; quando: string }
type Passo = { rotulo: string; estado: 'pend' | 'agora' | 'ok' | 'falhou'; nota?: string }
type Periodo = 'todas' | '7' | '30' | 'datas'
type Aba = 'foto' | 'audio' | 'nota' | 'documento'

const VAZIO: Pacote = { ocorrencias: [], constatacoes: [], registros: [], autuados: [] }
const CATEGORIA: Record<string, string> = {
  desmatamento: 'Desmatamento', queimada: 'Queimada', exploracao_madeireira: 'Exploração madeireira',
  mineracao: 'Mineração', ocupacao_irregular: 'Ocupação irregular', outro: 'Outro',
}
// Uma cor só para toda ocorrência, o verde do sistema (Flávio, 08/10: "que
// colorcode é esse?"). Havia seis, sorteadas pelo id: cor que não significa
// nada não se usa. O anel e o ponto ficam no relatorios.css.
const LARGURA_PADRAO = 500 // Flávio, 07/10 (era 820 desde 05/10)
// ⚠ Chave nova quando o padrão muda: senão quem já abriu a bancada continua
// com a largura antiga gravada no navegador e nunca vê o padrão novo.
const CHAVE_LARGURA = 'sumauma.relatorio.bancada.largura.v2'

const ymd = (br: string) => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(br.trim()); return m ? `${m[3]}-${m[2]}-${m[1]}` : null }
const mascaraData = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 8)
  return d.length > 4 ? `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}` : d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d
}
const horaCurta = (iso: string) => new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Belem', hour: '2-digit', minute: '2-digit', hour12: false,
}).format(new Date(iso)).replace(':', 'h')
const usd = (c: number) => (c / 100).toFixed(2).replace('.', ',')
const lerJson = <T,>(c: Campo | undefined, padrao: T): T => { try { return c?.valor_manual ? JSON.parse(c.valor_manual) as T : padrao } catch { return padrao } }
/** Arrastado pela pessoa para a seção: fica onde ela pôs em qualquer sistema. */
const arrastado = (f: Fato) => f.chave.endsWith('_posta_nesta_secao_pelo_fiscal')

function leiturasDe(campos: Campo[]): Leituras {
  const lidos: Leituras['lidos'] = [], transcricoes: Leituras['transcricoes'] = []
  for (const c of campos) for (const k of c.candidatos) {
    if (c.chave === 'transcricao') transcricoes.push({ registro: k.fonte_id ?? null, texto: k.valor })
    else if (k.procedencia === 'leu') lidos.push({ chave: c.chave, valor: k.valor, registro: k.fonte_id ?? null })
  }
  return { lidos, transcricoes }
}

interface Props {
  tenantId: string | null
  tenant: Tenant | null
  modelos: ModeloRelatorio[]
  relatorios: (Relatorio & { ocorrencias: string[] })[]
  ocorrencias: Ocorrencia[]
  resumos: Map<string, ResumoOc>
  aberto: (Relatorio & { ocorrencias: string[] }) | null
  modeloInicial: string | null
  // Relatório novo que já nasce com estas ocorrências marcadas ("Usar num
  // relatório", na tela de Ocorrências). A criação já grava as marcadas.
  ocorrenciasIniciais?: string[]
  aoVoltar: () => void
  aoMudar: () => void
  /** O rascunho novo ganhou id no banco (o endereço passa a apontar para ele). */
  aoCriar?: (id: string) => void
  /** Só o tour da aba passa isto: a Bancada vira o rascunho de demonstração,
   *  e toda ida ao servidor sai daqui em vez de `api.ts` (ver
   *  `demonstracao.ts`). A tela normal nunca passa. */
  demonstracao?: ApiDaBancada
}

export function Bancada(props: Props) {
  const { tenantId, tenant, ocorrencias, resumos, aberto, aoVoltar, aoMudar } = props
  // De onde vêm as idas ao servidor, escolhido UMA vez, ao montar: uma Bancada
  // que nasceu de demonstração morre de demonstração, e a de verdade nunca
  // passa a ler da memória no meio do caminho. Todas as chamadas abaixo
  // passam por aqui, inclusive as das limpezas ao desmontar.
  const [api] = useState<ApiDaBancada>(() => props.demonstracao ?? servidor)
  const demo = !!props.demonstracao
  const [modelos, setModelos] = useState(props.modelos)
  // A lista pode chegar depois de a bancada abrir: junta, sem perder o
  // modelo que acabou de subir aqui.
  useEffect(() => setModelos((l) => [...l.filter((m) => !props.modelos.some((x) => x.id === m.id)), ...props.modelos]), [props.modelos])
  const [atual, setAtual] = useState<string | null>(aberto?.id ?? null)
  const atualRef = useRef(atual)
  const [nome, setNome] = useState(aberto?.nome ?? '')
  const [modelo, setModelo] = useState<ModeloRelatorio | null>(
    props.modelos.find((m) => m.id === (aberto?.modelo_id ?? props.modeloInicial)) ?? null)
  // O modelo fixo da secretaria (`modelos/`, decisão do Flávio de 08/10). É o
  // padrão: sem modelo subido escolhido, o relatório sai no papel dela. Subir
  // modelo próprio continua, como beta. A demonstração do tour fica no
  // caminho genérico.
  // A demonstração do tour também abre no papel fixo, com os campos de
  // exemplo de `demonstracao.ts`.
  // Bancada enxuta (14/10): no modelo fixo, a coluna de ocorrências recolhe e
  // vira um atalho na barra do papel. Relatório que já tem ocorrências abre
  // recolhido; processar também recolhe.
  const [esqRecolhida, setEsqRecolhida] = useState(() => !!aberto?.ocorrencias.length)
  const [arquivoModelo, setArquivoModelo] = useState<ArrayBuffer | null>(null)
  const [escolhendoModelo, setEscolhendoModelo] = useState(false)
  const [escolhidas, setEscolhidas] = useState<Set<string>>(new Set(aberto?.ocorrencias ?? props.ocorrenciasIniciais ?? []))
  const [campos, setCampos] = useState<Campo[]>([])
  const camposRef = useRef(campos)
  // O seletor de IA da faixa do topo é provisório e de bastidor: só para quem
  // vê mais de um município (desde a 0120, só a Moiru). As outras contas usam
  // o padrão de `ia.ts`, mesmo com uma escolha antiga guardada no navegador.
  const [bastidor, setBastidor] = useState(false)
  useEffect(() => {
    liberarEscolha(false)
    if (props.demonstracao) return
    void meusTenants().then((l) => {
      const moiru = l.length > 1
      liberarEscolha(moiru)
      setBastidor(moiru)
      if (moiru) setInteg(integracaoEscolhida())
    })
  }, [props.demonstracao])
  // Quem vê mais de um município (Imazon, Moiru) pode testar o template de
  // outra secretaria com os dados deste relatório (pedido do Flávio, 15/10).
  // A escolha mora no campo `modelo_fixo`; a secretaria nunca vê isso.
  const outroFixo = bastidor ? campos.find((c) => c.chave === 'modelo_fixo')?.valor_manual ?? null : null
  const fixo = useMemo(() => (outroFixo && MODELOS[outroFixo]) || modeloFixoDe(tenant), [tenant, outroFixo])
  const usandoFixo = !!fixo && !modelo
  const recolhida = usandoFixo && esqRecolhida && !props.demonstracao
  const outrosFixos = bastidor ? { atual: Object.keys(MODELOS).find((k) => MODELOS[k] === fixo) ?? null,
    aoTrocar: (k: string) => { setCampos((l) => [...l.filter((c) => c.chave !== 'modelo_fixo'), vazio('modelo_fixo', k)]); if (atualRef.current) void api.salvarCampo(atualRef.current, vazio('modelo_fixo', k)) } } : null
  camposRef.current = campos
  const [pacote, setPacote] = useState<Pacote>(VAZIO)
  const [fotosPorOc, setFotosPorOc] = useState<Map<string, Foto[]>>(new Map())
  const [conteudo, setConteudo] = useState<Map<string, Peca[]>>(new Map())
  const [mosaico, setMosaico] = useState<Map<string, string[]>>(new Map())
  const [aberta, setAberta] = useState<{ id: string; aba: Aba } | null>(null)
  const [foco, setFoco] = useState<string | null>(null)
  const [peek, setPeek] = useState<Peca | null>(null)
  const [periodo, setPeriodo] = useState<Periodo>('todas')
  const [de, setDe] = useState(''), [ate, setAte] = useState('')
  const [passos, setPassos] = useState<Passo[] | null>(null)
  const [custo, setCusto] = useState(0)
  const [simulado, setSimulado] = useState(false)
  const [convertendo, setConvertendo] = useState<string | null>(null)
  const [exportando, setExportando] = useState(false)
  const [refazendo, setRefazendo] = useState<string | null>(null)
  const [aviso, setAviso] = useState(false)
  const avisou = useRef(false)
  const [erro, setErro] = useState<string | null>(null)
  const [recado, setRecado] = useState<string | null>(null)
  const [ajuda, setAjuda] = useState(false)
  const [lacunas, setLacunas] = useState(0)
  // Sistema de integração em teste (faixa do topo). A demonstração usa sempre
  // a regra fixa: ali nenhuma IA é chamada.
  const [integ, setInteg] = useState<Integracao>(() => (props.demonstracao ? 'atual' : integracaoEscolhida()))
  const [largura, setLargura] = useState(() => {
    try { const v = Number(localStorage.getItem(CHAVE_LARGURA)); return v >= 320 ? v : LARGURA_PADRAO } catch { return LARGURA_PADRAO }
  })
  const grade = useRef<HTMLDivElement>(null)
  const tocando = useRef<{ a: HTMLAudioElement; id: string } | null>(null)
  const [somDe, setSomDe] = useState<string | null>(null)

  // -------------------------------------------------------------- gravar --
  const [gravando, setGravando] = useState(0)
  const [salvoEm, setSalvoEm] = useState<Date | null>(aberto ? new Date(aberto.atualizado_em) : null)
  const [erroSalvar, setErroSalvar] = useState<string | null>(null)
  const gravandoRef = useRef(0)
  const gravar = useCallback(async (fn: () => Promise<unknown>) => {
    gravandoRef.current++; setGravando((n) => n + 1)
    try { await fn(); setSalvoEm(new Date()); setErroSalvar(null) }
    catch (e) { setErroSalvar(mensagemDeErro(e)) }
    finally { gravandoRef.current--; setGravando((n) => n - 1) }
  }, [])

  const avisar = useCallback((t: string) => { setRecado(t); window.setTimeout(() => setRecado((r) => (r === t ? null : r)), 5000) }, [])

  // ------------------------------------------------------------- carregar --
  useEffect(() => { if (aberto) void api.campos(aberto.id).then(setCampos) }, [aberto])

  useEffect(() => {
    let vivo = true
    setArquivoModelo(null)
    if (modelo?.formato === 'docx' && modelo.caminho_arquivo) {
      api.baixarModelo(modelo).then((b) => { if (vivo) setArquivoModelo(b) })
        .catch((e) => { if (vivo) setErro(mensagemDeErro(e)) })
    }
    return () => { vivo = false }
  }, [modelo])

  const chaveSel = [...escolhidas].sort().join(',')
  useEffect(() => {
    let vivo = true
    const ids = chaveSel ? chaveSel.split(',') : []
    void api.carregarPacote(ids).then((p) => { if (vivo) setPacote(p) })
    const faltam = ids.filter((id) => !fotosPorOc.has(id))
    if (faltam.length) {
      void api.fotosDasOcorrencias(faltam).then((fs) => {
        if (!vivo) return
        setFotosPorOc((m) => {
          const n = new Map(m)
          for (const id of faltam) n.set(id, fs.filter((f) => f.ocorrencia_id === id) as Foto[])
          return n
        })
      })
    }
    // a ligação do relatório com as ocorrências acompanha a seleção, na hora
    if (atualRef.current) void gravar(() => api.definirOcorrencias(atualRef.current!, ids))
    return () => { vivo = false }
  }, [chaveSel]) // eslint-disable-line react-hooks/exhaustive-deps

  const visiveis = useMemo(() => ocorrencias.filter((o) => {
    const d = o.criado_em_dispositivo.slice(0, 10)
    if (periodo === 'todas') return true
    if (periodo === 'datas') { const a = ymd(de), b = ymd(ate); return (!a || d >= a) && (!b || d <= b) }
    const limite = new Date(Date.now() - Number(periodo) * 86400000).toISOString().slice(0, 10)
    return d >= limite
  }), [ocorrencias, periodo, de, ate])

  useEffect(() => {
    const faltam = visiveis.map((o) => o.id).filter((id) => !mosaico.has(id)).slice(0, 80)
    if (!faltam.length) return
    void api.miniaturas(faltam).then((m) => setMosaico((v) => { const n = new Map(v); for (const id of faltam) n.set(id, m.get(id) ?? []); return n }))
  }, [visiveis]) // eslint-disable-line react-hooks/exhaustive-deps

  const abrirGaveta = async (id: string) => {
    if (aberta?.id === id) { setAberta(null); return }
    setAberta({ id, aba: 'foto' })
    if (!conteudo.has(id)) {
      const pecas = await api.conteudoDaOcorrencia(id)
      setConteudo((m) => new Map(m).set(id, pecas))
      const primeira = (['foto', 'audio', 'nota', 'documento'] as Aba[]).find((t) => pecas.some((p) => p.tipo === t))
      if (primeira) setAberta({ id, aba: primeira })
    }
  }

  // --------------------------------------------------------------- campos --
  const salvar = useCallback(async (c: Campo) => {
    setCampos((l) => l.some((x) => x.chave === c.chave) ? l.map((x) => (x.chave === c.chave ? c : x)) : [...l, c])
    if (atualRef.current) await gravar(() => api.salvarCampo(atualRef.current!, c))
  }, [gravar])
  const vazio = (chave: string, valor_manual: string | null): Campo => ({ chave, candidatos: [], escolhido: null, valor_manual, aprovado: false })
  const campo = (chave: string) => campos.find((c) => c.chave === chave)

  const criando = useRef<Promise<string> | null>(null)
  // o estado mais recente, para o que roda fora do render (sair da tela)
  const agora = useRef({ nome, escolhidas, modelo })
  agora.current = { nome, escolhidas, modelo }
  /** O rascunho no banco, criado na primeira vez que é preciso. */
  const garantirRascunho = async (): Promise<string> => {
    if (atualRef.current) return atualRef.current
    criando.current ??= (async () => {
      if (!tenantId) throw new Error('não achei o seu órgão: entre de novo')
      const { nome, escolhidas, modelo } = agora.current
      const id = await api.criarRelatorio(tenantId, nome.trim() || 'Relatório sem nome', modelo?.id ?? null, modelo?.versao ?? null, [...escolhidas])
      atualRef.current = id; setAtual(id)
      if (!demo) props.aoCriar?.(id)
      await api.salvarCampos(id, camposRef.current)
      aoMudar()
      return id
    })()
    return criando.current
  }

  // O que o aparelho mediu sai SEMPRE da seleção atual; o que a pessoa
  // escreveu por cima fica. Valor medido de ocorrência que saiu da seleção
  // não sobra no papel.
  const medidos = useMemo(() => razaoDeFatos(pacote), [pacote])
  const camposVista = useMemo(() => {
    const salvos = new Map(campos.map((c) => [c.chave, c]))
    const saida: Campo[] = []
    for (const [chave, cands] of Object.entries(medidos)) {
      const s = salvos.get(chave)
      saida.push({ chave, candidatos: cands, valor_manual: s?.valor_manual ?? null, aprovado: s?.aprovado ?? false,
        escolhido: s?.escolhido != null && s.escolhido < cands.length ? s.escolhido : cands.length === 1 ? 0 : null })
      salvos.delete(chave)
    }
    for (const s of salvos.values()) {
      if (s.candidatos.length && s.candidatos.every((k) => k.procedencia === 'mediu') && !s.valor_manual) continue
      saida.push(s)
    }
    return saida
  }, [campos, medidos])

  const leituras = useMemo(() => leiturasDe(camposVista), [camposVista])
  const extras = lerJson<Partial<Record<SecaoDeProsa, string[]>>>(campo('extras'), {})
  const secoesPara = lerJson<Record<string, string>>(campo('secoes_para'), {})
  const edicoes = useMemo(() => lerJson<Record<string, string>>(campo('edicoes'), {}), [campo('edicoes')?.valor_manual]) // eslint-disable-line react-hooks/exhaustive-deps
  const editarFixo = (chave: string, texto: string | null) => {
    if ((edicoes[chave] ?? null) === texto) return
    const n = { ...edicoes }
    if (texto === null) delete n[chave]; else n[chave] = texto
    void salvar(vazio('edicoes', JSON.stringify(n)))
  }
  const base = useMemo(() => comExtras(fatosPorSecao(pacote, leituras), pacote, leituras, extras),
    [pacote, leituras, campo('extras')?.valor_manual]) // eslint-disable-line react-hooks/exhaustive-deps

  // ------------------------------------------------- sistema de integração --
  // O que a IA decidiu, por sistema: o mapa das seções fica no MODELO (híbrido
  // e simples, uma vez por modelo); o plano do documento fica no RELATÓRIO
  // (completa). A regra fixa é o que sobra quando não há nada disso.
  const planoIA = lerJson<PlanoGuardado | null>(campo('plano_ia'), null)
  const planoValido = integ === 'completa' && planoIA && planoIA.modelo_id === modelo?.id ? planoIA : null
  const descricoes = lerJson<Record<string, string>>(campo('descricoes_fotos'), {})
  const conferencia = lerJson<Conferencia | null>(campo('conferencia_ia'), null)
  const historico = lerJson<Execucao[]>(campo('integracao_hist'), [])
  const mapaGuardado = integ === 'hibrido' || integ === 'simples' ? servidor.mapaDoModelo(modelo, integ) : null
  const mapaAtivo: MapaDeSecoes | null = useMemo(() => {
    if (planoValido) return mapaDoPlano(planoValido.plano)
    if (mapaGuardado && Object.keys(mapaGuardado.secoes).length) return mapaGuardado.secoes
    return null
  }, [planoValido?.em, mapaGuardado?.em, integ]) // eslint-disable-line react-hooks/exhaustive-deps
  const porSecao = useMemo((): Record<SecaoDeProsa, Fato[]> => {
    if (planoValido) {
      const r = {} as Record<SecaoDeProsa, Fato[]>
      for (const s of SECOES_DE_PROSA) r[s] = [...fatosDoPlano(planoValido.plano, s, planoValido.fatos), ...(base[s] ?? []).filter(arrastado)]
      return r
    }
    if (integ === 'simples' && mapaAtivo) return redistribuir(base, mapaAtivo)
    return base
  }, [base, planoValido?.em, mapaAtivo, integ]) // eslint-disable-line react-hooks/exhaustive-deps

  const previa = useMemo(() => {
    const r: Record<string, FatoPrevia[]> = {}
    for (const s of SECOES_DE_PROSA) {
      const fs = porSecao[s] ?? []
      const fotos = fs.filter((f) => /foto_das_/.test(f.chave))
      r[s] = [
        ...fs.filter((f) => !/foto_das_/.test(f.chave)).map((f) => ({ t: rotuloDoFato(f), de: f.de, tipo: f.procedencia })),
        ...(fotos.length ? [{ t: `${fotos.length} ${fotos.length > 1 ? 'fotos' : 'foto'} com hora e GPS`, de: 'fotos do aparelho', tipo: 'mediu' as const }] : []),
        ...(extras[s] ?? []).map((id) => pacote.registros.find((g) => g.id === id))
          .filter((g) => g?.tipo === 'audio' && !leituras.transcricoes.some((t) => t.registro === g.id))
          .map((g) => ({ t: `áudio ${horaCurta(g!.capturado_em)}, transcrito ao processar`, de: 'você pôs este áudio aqui', tipo: 'relatado' as const })),
      ]
      const aud = pacote.registros.filter((g) => g.tipo === 'audio' && !leituras.transcricoes.some((t) => t.registro === g.id)).length
      if (s === 'constatacoes' && aud) r[s].push({ t: `${aud} ${aud > 1 ? 'áudios' : 'áudio'}, transcritos ao processar`, de: 'áudios do aparelho', tipo: 'relatado' })
    }
    return r
  }, [porSecao, extras, pacote, leituras])

  const desatualizadas = useMemo(() => new Set(Object.entries(secoesPara)
    .filter(([s, k]) => k !== chaveSel && camposVista.some((c) => c.chave === s && valorDe(c) != null)).map(([s]) => s)),
  [secoesPara, chaveSel, camposVista])

  // -------------------------------------------------------------- figuras --
  const todas = useMemo(() => [...escolhidas].flatMap((id) => fotosPorOc.get(id) ?? [])
    .sort((a, b) => a.quando.localeCompare(b.quando)), [escolhidas, fotosPorOc])
  // Na completa, a escolha e a ordem das fotos são do plano, num campo à
  // parte: voltar à regra fixa devolve as figuras como a pessoa as deixou.
  const chaveFig = planoValido ? 'figuras_completa' : 'figuras'
  const legendaDoPlano = useMemo(() => new Map((planoValido?.plano.fotos ?? []).map((f) => [f.id, f.legenda])), [planoValido?.em]) // eslint-disable-line react-hooks/exhaustive-deps
  const cfgFig = lerJson<string[] | { ordem: string[]; tiradas: string[] } | null>(campo(chaveFig), null)
  const { noPapel, fora, tiradas } = useMemo(() => {
    const porId = new Map(todas.map((f) => [f.id, f]))
    // forma antiga (até 05/10): a lista É o papel, o resto está fora
    const ordem = Array.isArray(cfgFig) ? cfgFig : cfgFig?.ordem ?? []
    const tiradas = new Set(Array.isArray(cfgFig) ? todas.filter((f) => !cfgFig.includes(f.id)).map((f) => f.id) : cfgFig?.tiradas ?? [])
    // O papel põe o ponto final da legenda; a do plano costuma vir com um.
    const comLegenda = (f: Foto): Foto => (legendaDoPlano.has(f.id) ? { ...f, texto: legendaDoPlano.get(f.id)!.replace(/[\s.]+$/, '') } : f)
    const noPapel = [...ordem.filter((id) => porId.has(id) && !tiradas.has(id)).map((id) => porId.get(id)!),
      ...todas.filter((f) => !ordem.includes(f.id) && !tiradas.has(f.id))].map(comLegenda)
    return { noPapel, fora: todas.filter((f) => tiradas.has(f.id)), tiradas }
  }, [todas, cfgFig, legendaDoPlano])

  const salvarFiguras = (ids: string[]) => {
    const antes = [...tiradas].filter((id) => !ids.includes(id) && !todas.some((f) => f.id === id))
    const agora = todas.filter((f) => !ids.includes(f.id)).map((f) => f.id)
    void salvar(vazio(chaveFig, JSON.stringify({ ordem: ids, tiradas: [...new Set([...antes, ...agora])] })))
  }
  const pecaPorId = (id: string) => [...conteudo.values()].flat().find((p) => p.id === id)
  /** Abre de perto o registro de onde saiu um fato citado no texto. */
  const verRegistro = async (id: string) => {
    let p = pecaPorId(id)
    if (!p) {
      const oc = pacote.registros.find((g) => g.id === id)?.ocorrencia_id
      if (!oc) { avisar('Esse registro não está mais nas ocorrências do relatório.'); return }
      const pecas = await api.conteudoDaOcorrencia(oc)
      setConteudo((m) => new Map(m).set(oc, pecas))
      p = pecas.find((x) => x.id === id)
    }
    if (p) setPeek(p)
  }
  const incluir = (ocId: string) => { if (!escolhidas.has(ocId)) setEscolhidas(new Set(escolhidas).add(ocId)) }

  const soltarFoto = (id: string, j: number | null) => {
    const ids = noPapel.map((f) => f.id)
    const de = ids.indexOf(id)
    if (de >= 0 && j != null) { [ids[de], ids[j]] = [ids[j], ids[de]] } // dentro do papel: troca de lugar
    else { if (de >= 0) ids.splice(de, 1); ids.splice(j ?? ids.length, 0, id) }
    const p = pecaPorId(id)
    if (p) incluir(p.ocorrencia_id)
    salvarFiguras(ids)
    if (de < 0) avisar('Foto posta no papel.')
  }

  const soltarTrecho = (regId: string, sec: string) => {
    const p = pecaPorId(regId)
    if (!p) return
    incluir(p.ocorrencia_id)
    const c = camposVista.find((x) => x.chave === sec)
    const v = c ? valorDe(c) : null
    const texto = p.tipo === 'nota' ? p.texto : leituras.transcricoes.find((t) => t.registro === regId)?.texto
    if (v != null && c && texto?.trim()) {
      void salvar({ ...c, valor_manual: `${v}\n\nConforme registrado em campo às ${p.hora}: ${texto.trim()}`, aprovado: false })
      avisar('Trecho acrescentado ao fim da seção, como registrado em campo. Leia antes de aprovar.')
      return
    }
    const lista = extras[sec as SecaoDeProsa] ?? []
    if (!lista.includes(regId)) void salvar(vazio('extras', JSON.stringify({ ...extras, [sec]: [...lista, regId] })))
    avisar(v != null
      ? 'Este áudio ainda não foi transcrito: ele entra nesta seção quando ela for redigida de novo.'
      : `${p.tipo === 'nota' ? 'A nota' : 'O áudio'} das ${p.hora} vai alimentar "${(ROTULO[sec] ?? sec).toLowerCase()}".`)
  }

  // ------------------------------------------------------- equipe e custo --
  const equipe = useMemo(() => {
    const vistos = new Map<string, { nome: string; matricula: string | null }>()
    for (const o of pacote.ocorrencias) if (o.autor) vistos.set(o.autor.nome, { nome: o.autor.nome, matricula: o.autor.matricula })
    return [...vistos.values()]
  }, [pacote])
  const soma = (k: 'docs' | 'audios') => [...escolhidas].reduce((a, id) => a + (resumos.get(id)?.[k] ?? 0), 0)
  // Medido em 05/10: US$ 0,03 a 0,04 por relatório de uma ocorrência sem papel.
  // A completa soma o planejamento (Opus), a conferência e a redação pelo
  // Sonnet, e cada foto ainda sem descrição (Haiku): conta da seção 7c do
  // HTML da integração. Híbrido e simples pagam o mapa só na primeira vez.
  const fotosSemDescricao = Math.min(MAX_FOTOS_DESCRITAS, Math.max(0, [...escolhidas].reduce((a, id) => a + (resumos.get(id)?.fotos ?? 0), 0) - Object.keys(descricoes).length))
  const estimado = !escolhidas.size ? 0
    : integ === 'completa' ? 26 + 0.03 * fotosSemDescricao + 5 * soma('docs') + 0.2 * soma('audios')
      : 3.5 * (1 + 0.4 * (escolhidas.size - 1)) + 5 * soma('docs') + 0.2 * soma('audios') + ((integ === 'hibrido' || integ === 'simples') && !mapaGuardado ? 1.5 : 0)

  // ------------------------------------------------------------- processar --
  /** O XML do modelo, uma vez por processamento. */
  async function xmlDoModelo(): Promise<string | null> {
    if (!arquivoModelo) return null
    const zip = await JSZip.loadAsync(arquivoModelo.slice(0))
    return zip.file('word/document.xml')!.async('string')
  }
  /** As seções de prosa que o modelo tem, com o papel que o mapa der. */
  function secoesDoModelo(xml: string | null, mapa: MapaDeSecoes | null): SecaoDeProsa[] {
    if (!xml) return [...SECOES_DE_PROSA]
    const tem = planoDoXml(xml, mapa).secoes.map((s) => s.chave).filter(Boolean) as string[]
    return tem.length ? SECOES_DE_PROSA.filter((s) => tem.includes(s)) : [...SECOES_DE_PROSA]
  }

  async function processar() {
    if (!modelo || !arquivoModelo || !escolhidas.size || passos) return
    if (!avisou.current) { setAviso(true); return }
    setErro(null); setCusto(0); setSimulado(false)
    const inicio = Date.now()
    const sistema: Integracao = demo ? 'atual' : integ
    const fila: Passo[] = []
    const mostrar = () => setPassos([...fila])
    const gasto: Gasto = { total: 0, chamadas: 0, simulado: false }
    let nota = ''
    try {
      const id = await garantirRascunho()
      const ctx: Ctx = {
        api, relatorioId: id, gasto, teto: sistema === 'completa' ? TETO_PADRAO_CENTAVOS : Infinity,
        fila: {
          add: (rotulo) => { fila.push({ rotulo, estado: 'pend' }); mostrar(); return fila.length - 1 },
          set: (i, estado, n) => { fila[i] = { ...fila[i], estado, nota: n }; mostrar(); setCusto(gasto.total); if (gasto.simulado) setSimulado(true) },
        },
      }
      const ocs = [...escolhidas]
      const pac = await api.carregarPacote(ocs)
      const xml = await xmlDoModelo()
      const pars = xml ? paragrafosDoXml(xml).pars : []
      const i0 = ctx.fila.add('Reunindo ficha, fotos e pontos')
      await api.semearCampos(id, razaoDeFatos(pac))
      ctx.fila.set(i0, 'ok')

      // Papel e áudio já lidos por este relatório não se pagam de novo: processar
      // de novo (por exemplo, depois de incluir uma ocorrência) lê só o que entrou.
      // Igual nos quatro sistemas, com a IA do seletor: o que se compara é a
      // integração, não a leitura.
      const feitas = await api.leiturasFeitas(id)
      const docs = pac.registros.filter((g) => g.tipo === 'documento' && !feitas.has(g.id))
      const audios = pac.registros.filter((g) => g.tipo === 'audio' && !feitas.has(g.id))
      const leitura = { ...ctx, teto: Infinity }
      for (const [k, g] of docs.entries()) await chamar(leitura, `Lendo o papel ${k + 1} de ${docs.length}`, { acao: 'documento', registro_id: g.id })
      for (const [k, g] of audios.entries()) await chamar(leitura, `Transcrevendo o áudio ${k + 1} de ${audios.length}`, { acao: 'audio', registro_id: g.id })
      const l = leiturasDe(await api.campos(id))
      const fatosBase = comExtras(fatosPorSecao(pac, l), pac, l, extras)

      // --------------------------------------- o que cada sistema decide --
      let mapa: MapaDeSecoes | null = null
      let fatos: Record<SecaoDeProsa, Fato[]> = fatosBase
      let orientacao: Partial<Record<SecaoDeProsa, string>> = {}
      let plano: PlanoGuardado | null = null
      let iaRedacao = undefined as typeof IA_DO_PAPEL.redacao | undefined

      if ((sistema === 'hibrido' || sistema === 'simples') && modelo) {
        const m = servidor.mapaDoModelo(modelo, sistema) ?? await garantirMapa(ctx, modelo, sistema, secoesParaMapear(pars))
        if (m.recusado) nota = `mapa recusado: ${m.recusado}`
        mapa = Object.keys(m.secoes).length ? m.secoes : null
        if (sistema === 'simples' && mapa) fatos = redistribuir(fatosBase, mapa)
      }

      if (sistema === 'completa' && modelo) {
        iaRedacao = IA_DO_PAPEL.redacao
        const fotosOc = await api.fotosDasOcorrencias(ocs)
        const ids = fotosOc.map((f) => f.id).slice(0, MAX_FOTOS_DESCRITAS)
        const desc = await descreverFotos(ctx, ids, descricoes)
        const ordem = [...pac.ocorrencias].sort((a, b) => +new Date(a.criado_em_dispositivo) - +new Date(b.criado_em_dispositivo))
        const nDe = (oc: string) => ordem.findIndex((o) => o.id === oc) + 1
        const uniao = uniaoDeFatos(fatosBase, desc)
        const r = await planejarDocumento(ctx, {
          secoes: secoesParaMapear(pars),
          ocorrencias: ordem.map((o, k) => {
            const ficha = pac.constatacoes.find((c) => c.ocorrencia_id === o.id)
            return { n: k + 1, data: dataBR(o.criado_em_dispositivo), categoria: ficha?.tipo_dano ? CATEGORIA[ficha.tipo_dano] ?? ficha.tipo_dano : '', endereco: ficha?.endereco ?? '' }
          }),
          fatos: uniao,
          fotos: fotosOc.map((f) => ({ id: f.id, hora: f.hora, ocorrencia: nDe(f.ocorrencia_id), descricao: desc[f.id] ?? f.texto ?? '' })),
          modeloId: modelo.id, selecao: chaveSel,
        })
        if ('recusa' in r) nota = `plano recusado: ${r.recusa}`
        else {
          plano = r
          mapa = mapaDoPlano(r.plano)
          fatos = { ...fatosBase }
          for (const s of SECOES_DE_PROSA) {
            fatos[s] = [...fatosDoPlano(r.plano, s, r.fatos), ...(fatosBase[s] ?? []).filter(arrastado)]
            const o = r.plano.secoes.find((x) => x.papel === s)?.orientacao
            if (o) orientacao[s] = o
          }
          const fora = fotosOc.map((f) => f.id).filter((x) => !r.plano.fotos.some((f) => f.id === x))
          await api.salvarCampo(id, vazio('figuras_completa', JSON.stringify({ ordem: r.plano.fotos.map((f) => f.id), tiradas: fora })))
        }
        if (!plano) { fatos = fatosBase; orientacao = {} }
      }

      // ------------------------------------------------------- redação --
      const secoes = secoesDoModelo(xml, mapa)
      const redigidas = new Set<string>()
      for (const s of secoes) {
        const corpo: Record<string, unknown> = { acao: 'redigir', secao: s, paragrafos: s === 'constatacoes' ? 3 : 1, fatos: fatos[s] ?? [] }
        if (orientacao[s]) corpo.orientacao = orientacao[s]
        const r = await chamar(ctx, `Redigindo "${ROTULO[s]}"`, corpo, iaRedacao)
        if (r) redigidas.add(s)
      }

      // texto novo substitui o que a pessoa tinha escrito por cima do antigo
      const novos = await api.campos(id)
      const para = { ...secoesPara }
      for (const s of secoes) {
        para[s] = chaveSel
        const c = novos.find((x) => x.chave === s)
        if (c?.valor_manual && redigidas.has(s)) { c.valor_manual = null; c.aprovado = false; await api.salvarCampo(id, c) }
      }

      if (plano && redigidas.size) {
        const textos = [...redigidas].map((s) => {
          const c = novos.find((x) => x.chave === s)
          const k = c?.candidatos.filter((x) => x.marcado).at(-1)
          return { chave: s, titulo: plano!.plano.secoes.find((x) => x.papel === s)?.titulo ?? ROTULO[s], texto_marcado: k?.marcado ? remarcar(k.marcado, k.fatos ?? [], plano!.fatos) : k?.valor ?? '' }
        })
        await conferirDocumento(ctx, textos, plano.fatos)
      }

      const falhas = fila.filter((f) => f.estado === 'falhou')
      const exec: Execucao = { sistema, em: new Date().toISOString(), segundos: Math.round((Date.now() - inicio) / 1000), custo_centavos: gasto.total,
        chamadas: gasto.chamadas, falhas: falhas.length, simulado: gasto.simulado, ia_leitura: rotuloIA(iaEscolhida().modelo), ...(nota ? { nota } : {}) }
      const extrasCampos = [vazio('secoes_para', JSON.stringify(para)), campoJson('integracao_hist', [...historico, exec].slice(-30))]
      for (const c of extrasCampos) await api.salvarCampo(id, c)
      const finais = await api.campos(id)
      setCampos(finais)
      if (falhas.length) setErro(`${falhas.length} ${falhas.length > 1 ? 'passos falharam' : 'passo falhou'}: ${falhas.map((f) => `${f.rotulo} (${f.nota})`).join('; ')}`)
      window.setTimeout(() => setPassos(null), falhas.length ? 0 : 700)
    } catch (e) { setErro(mensagemDeErro(e)); setPassos(null) }
  }

  // ---------------------------------------------- processar: modelo fixo --
  // Lê papéis e áudios como o caminho genérico e redige cada seção de prosa
  // do papel da secretaria com o guia do redator dela (`modelos/prompt.ts`).
  // Texto novo volta a pedir conferência.
  const estimadoFixo = !escolhidas.size || !fixo ? 0
    : 1.2 * slotsDeProsa(fixo).length + 5 * soma('docs') + 0.2 * soma('audios')

  async function appDoFixo(pac: Pacote, l: Leituras) {
    const perfil = await meuPerfil()
    return dadosDoApp(pac, { municipio: fixo!.municipio, hoje: new Date().toISOString(), leituras: l, autor: perfil?.nome ?? null })
  }

  async function processarFixo() {
    if (!fixo || !escolhidas.size || passos) return
    if (!avisou.current) { setAviso(true); return }
    setErro(null); setCusto(0); setSimulado(false)
    const fila: Passo[] = []
    const mostrar = () => setPassos([...fila])
    const gasto: Gasto = { total: 0, chamadas: 0, simulado: false }
    try {
      const id = await garantirRascunho()
      const ctx: Ctx = {
        api, relatorioId: id, gasto, teto: Infinity,
        fila: {
          add: (rotulo) => { fila.push({ rotulo, estado: 'pend' }); mostrar(); return fila.length - 1 },
          set: (i, estado, n) => { fila[i] = { ...fila[i], estado, nota: n }; mostrar(); setCusto(gasto.total); if (gasto.simulado) setSimulado(true) },
        },
      }
      const pac = await api.carregarPacote([...escolhidas])
      const i0 = ctx.fila.add('Reunindo ficha, fotos e pontos')
      ctx.fila.set(i0, 'ok')
      const feitas = await api.leiturasFeitas(id)
      const docs = pac.registros.filter((g) => g.tipo === 'documento' && !feitas.has(g.id))
      const audios = pac.registros.filter((g) => g.tipo === 'audio' && !feitas.has(g.id))
      for (const [k, g] of docs.entries()) await chamar(ctx, `Lendo o papel ${k + 1} de ${docs.length}`, { acao: 'documento', registro_id: g.id })
      for (const [k, g] of audios.entries()) await chamar(ctx, `Transcrevendo o áudio ${k + 1} de ${audios.length}`, { acao: 'audio', registro_id: g.id })
      const l = leiturasDe(await api.campos(id))
      const fatos = comExtras(fatosPorSecao(pac, l), pac, l, extras)
      const app = await appDoFixo(pac, l)
      const r0 = resolver(fixo, { app })
      const redigidas: string[] = []
      for (const s of slotsDeProsa(fixo)) {
        const slot = fixo.slots[s]
        if (slot.condicao && !condicaoVale(slot.condicao, r0)) continue
        if (await chamar(ctx, `Redigindo "${slot.secao ?? slot.rotulo}"`, pedidoDeRedacao(fixo, s, fatos, app))) redigidas.push(s)
      }
      // texto novo substitui a edição e a conferência do antigo
      const novos = await api.campos(id)
      for (const s of redigidas) {
        const c = novos.find((x) => x.chave === s)
        if (c && (c.valor_manual != null || c.aprovado)) await api.salvarCampo(id, { ...c, valor_manual: null, aprovado: false })
      }
      setCampos(await api.campos(id))
      const falhas = fila.filter((f) => f.estado === 'falhou')
      if (falhas.length) setErro(`${falhas.length} ${falhas.length > 1 ? 'passos falharam' : 'passo falhou'}: ${falhas.map((f) => `${f.rotulo} (${f.nota})`).join('; ')}`)
      else {
        setEsqRecolhida(true)
        avisar(`Pronto. Os textos da IA estão em lilás: leia e aprove cada um antes de exportar.${gasto.simulado ? ' (modo simulado)' : ` Custo: US$ ${usd(gasto.total)}.`}`)
      }
      window.setTimeout(() => setPassos(null), falhas.length ? 0 : 700)
    } catch (e) { setErro(mensagemDeErro(e)); setPassos(null) }
  }

  async function refazerFixo(slot: string) {
    if (!fixo) return
    setRefazendo(slot); setErro(null)
    try {
      const id = await garantirRascunho()
      const app = await appDoFixo(pacote, leituras)
      const r = await api.chamarIA({ ...pedidoDeRedacao(fixo, slot, base, app), relatorio_id: id })
      if (r.erro) throw new Error(r.erro)
      setCusto((c) => c + (r.custo_centavos ?? 0))
      const novos = await api.campos(id)
      const c = novos.find((x) => x.chave === slot)
      if (c) await api.salvarCampo(id, { ...c, valor_manual: null, aprovado: false })
      setCampos(await api.campos(id))
      avisar(`Seção refeita pela IA${r.simulado ? ' (modo simulado)' : `. Custo: US$ ${usd(r.custo_centavos ?? 0)}`}. Leia e aprove antes de exportar.`)
    } catch (e) { setErro(mensagemDeErro(e)) }
    setRefazendo(null)
  }

  async function usarFixo() {
    setEscolhendoModelo(false); setErro(null); setModelo(null)
    if (atualRef.current) await api.atualizarRelatorio(atualRef.current, { modelo_id: null, modelo_versao: null })
  }

  async function refazer(sec: string) {
    if (!atualRef.current) return
    setRefazendo(sec); setErro(null)
    try {
      const corpo: Record<string, unknown> = { acao: 'redigir', relatorio_id: atualRef.current, secao: sec, paragrafos: sec === 'constatacoes' ? 3 : 1, fatos: porSecao[sec as SecaoDeProsa] ?? [] }
      const o = planoValido?.plano.secoes.find((x) => x.papel === sec)?.orientacao
      if (o) corpo.orientacao = o
      const r = await api.chamarIA(corpo, planoValido ? IA_DO_PAPEL.redacao : undefined)
      if (r.erro) throw new Error(r.erro)
      setCusto((c) => c + (r.custo_centavos ?? 0))
      const novos = await api.campos(atualRef.current)
      const c = novos.find((x) => x.chave === sec)
      if (c) { c.valor_manual = null; c.aprovado = false; await api.salvarCampo(atualRef.current, c) }
      const cpara = vazio('secoes_para', JSON.stringify({ ...secoesPara, [sec]: chaveSel }))
      await api.salvarCampo(atualRef.current, cpara)
      setCampos([...novos.filter((x) => x.chave !== 'secoes_para'), cpara])
      avisar(`Seção refeita para a seleção atual. Custo: US$ ${usd(r.custo_centavos ?? 0)}.`)
    } catch (e) { setErro(mensagemDeErro(e)) }
    setRefazendo(null)
  }

  /** Apaga o mapa guardado no modelo: o próximo Processar mapeia de novo. */
  async function esquecerMapa() {
    if (!modelo || (integ !== 'hibrido' && integ !== 'simples')) return
    try { await servidor.guardarMapaNoModelo(modelo, integ, null); setModelo({ ...modelo }); avisar('Mapa apagado. O próximo Processar mapeia as seções de novo.') }
    catch (e) { setErro(mensagemDeErro(e)) }
  }

  const p = pendencias(camposVista)
  const decisoes = decisoesDe(camposVista, modelo)
  const decidir = async (chave: string, d: Decisao | null, lembrar: boolean) => {
    await salvar(vazio(`lacuna:${chave}`, d ? JSON.stringify(d) : null))
    if (modelo && (lembrar || !d)) await api.lembrarNoModelo(modelo, chave, d)
  }

  async function exportar() {
    if (!modelo || !arquivoModelo || exportando) return
    setExportando(true); setErro(null)
    try {
      const valores = Object.fromEntries(camposVista.map((c) => [c.chave, valorDe(c)]))
      api.baixar(await api.gerarRelatorio({ modelo, campos: camposVista, valores, fotos: noPapel, equipe, decisoes, numero: valores.numero_relatorio ?? null, edicoes, mapa: mapaAtivo }),
        `${nome.trim() || 'relatorio'}.docx`)
      const id = await garantirRascunho()
      await api.marcarExportado(id, p.total === 0)
      aoMudar()
      const velhas = desatualizadas.size ? ` ${desatualizadas.size} ${desatualizadas.size > 1 ? 'seções foram escritas' : 'seção foi escrita'} para outra seleção de ocorrências e ${desatualizadas.size > 1 ? 'saíram' : 'saiu'} como ${desatualizadas.size > 1 ? 'estavam' : 'estava'}.` : ''
      avisar((p.total ? `Baixado. ${p.total} ${p.total > 1 ? 'pendências saíram' : 'pendência saiu'} como ${p.total > 1 ? 'estão' : 'está'} no papel.` : 'Baixado, sem pendência.') + velhas)
    } catch (e) { setErro(mensagemDeErro(e)) }
    setExportando(false)
  }

  // ---------------------------------------------------------------- modelo --
  async function usarModelo(m: ModeloRelatorio) {
    setEscolhendoModelo(false); setErro(null)
    let final = m
    if (m.formato !== 'docx') {
      if (!tenantId) return
      setConvertendo(`Lendo o papel de "${m.nome}" para virar Word editável...`)
      try {
        const r = await api.converterModelo(tenantId, await api.arquivoDoModelo(m), m.nome, m)
        final = r.modelo
        setModelos((l) => l.map((x) => (x.id === m.id ? final : x)))
        avisar(r.simulado ? 'Modo simulado: o papel abaixo é um esqueleto genérico, não a leitura do seu arquivo.' : `Modelo convertido para Word. Custo da leitura: US$ ${usd(r.custo_centavos)}.`)
        aoMudar()
      } catch (e) { setErro(mensagemDeErro(e)); setConvertendo(null); return }
      setConvertendo(null)
    }
    setModelo(final)
    if (atualRef.current) await api.atualizarRelatorio(atualRef.current, { modelo_id: final.id, modelo_versao: final.versao })
  }

  const origem = (modelo?.estrutura as { origem?: { formato: string; modelo_ia?: string } } | undefined)?.origem
  async function relerModelo() {
    if (!modelo || !tenantId) return
    setErro(null); setConvertendo(`Lendo o papel de "${modelo.nome}" de novo, com a IA escolhida no topo...`)
    try {
      const r = await api.relerModelo(tenantId, modelo)
      setModelos((l) => l.map((x) => (x.id === modelo.id ? r.modelo : x)))
      setModelo(r.modelo)
      const lidoPor = (r.modelo.estrutura as { origem?: { modelo_ia?: string } }).origem?.modelo_ia
      avisar(r.simulado ? 'Modo simulado: esqueleto genérico, não a leitura do arquivo.' : `Lido de novo${lidoPor ? ` por ${lidoPor}` : ''}. Custo: US$ ${usd(r.custo_centavos)}.`)
      aoMudar()
    } catch (e) { setErro(mensagemDeErro(e)) }
    setConvertendo(null)
  }

  async function subirModelo(f: File) {
    if (!tenantId) { setErro('não achei o seu órgão: entre de novo'); return }
    const formato = formatoDe(f)
    if (!formato) { setErro('Este arquivo não é Word, PDF nem foto (JPEG, PNG ou WebP).'); return }
    setErro(null); setEscolhendoModelo(false)
    setConvertendo(formato === 'docx' ? `Guardando "${f.name}"...` : `Lendo o papel de "${f.name}" para virar Word editável. Leva de 20 s a 1 min.`)
    try {
      let m: ModeloRelatorio
      if (formato === 'docx') {
        const { estrutura } = await api.estruturaDoDocx(f)
        m = await api.criarModelo(tenantId, f.name.replace(/\.docx$/i, ''), f, estrutura)
      } else {
        const r = await api.converterModelo(tenantId, f, f.name)
        m = r.modelo
        avisar(r.simulado ? 'Modo simulado: o papel abaixo é um esqueleto genérico, não a leitura do seu arquivo.' : `Lido e convertido para Word. Custo da leitura: US$ ${usd(r.custo_centavos)}.`)
      }
      setModelos((l) => [m, ...l])
      setModelo(m)
      if (atualRef.current) await api.atualizarRelatorio(atualRef.current, { modelo_id: m.id, modelo_versao: m.versao })
      aoMudar()
    } catch (e) { setErro(mensagemDeErro(e)) }
    setConvertendo(null)
  }

  // O rascunho nasce na primeira coisa que a pessoa faz; o nome grava um
  // instante depois de parar de digitar.
  const temAlgo = !!(modelo || escolhidas.size || nome.trim())
  const nomeGravado = useRef(aberto?.nome ?? '')
  useEffect(() => {
    if (!tenantId || !temAlgo) return
    const t = window.setTimeout(() => {
      if (!atualRef.current) { nomeGravado.current = nome.trim(); void gravar(garantirRascunho) }
      else if (nome.trim() && nome.trim() !== nomeGravado.current) {
        nomeGravado.current = nome.trim()
        void gravar(() => api.atualizarRelatorio(atualRef.current!, { nome: nome.trim() })).then(aoMudar)
      }
    }, 700)
    return () => window.clearTimeout(t)
  }, [tenantId, temAlgo, nome]) // eslint-disable-line react-hooks/exhaustive-deps

  // Sair da tela (Mapa, outra aba do app) com nome ainda não gravado: grava
  // na saída. Fechar a janela no meio de uma gravação: o navegador pergunta.
  useEffect(() => {
    const fechar = (e: BeforeUnloadEvent) => { if (gravandoRef.current > 0) { e.preventDefault(); e.returnValue = '' } }
    window.addEventListener('beforeunload', fechar)
    return () => {
      window.removeEventListener('beforeunload', fechar)
      const { nome } = agora.current
      if (atualRef.current && nome.trim() && nome.trim() !== nomeGravado.current) void api.atualizarRelatorio(atualRef.current, { nome: nome.trim() })
    }
  }, [])

  /** O botão Salvar: grava tudo agora, inclusive o parágrafo que está sendo editado. */
  async function salvarAgora() {
    ;(document.activeElement as HTMLElement | null)?.blur?.()
    await gravar(async () => {
      const id = await garantirRascunho()
      const { nome, escolhidas, modelo } = agora.current
      await api.atualizarRelatorio(id, { nome: nome.trim() || 'Relatório sem nome', modelo_id: modelo?.id ?? null, modelo_versao: modelo?.versao ?? null })
      await api.definirOcorrencias(id, [...escolhidas])
      await api.salvarCampos(id, camposRef.current)
    })
    aoMudar()
  }

  // ---------------------------------------------------------------- largura --
  const arrastarBorda = (e: React.PointerEvent) => {
    e.preventDefault()
    const esq = grade.current!.getBoundingClientRect().left
    const total = grade.current!.clientWidth
    let ultimo = largura
    const mover = (ev: PointerEvent) => { ultimo = Math.round(Math.min(Math.max(320, ev.clientX - esq), total - 380)); setLargura(ultimo) }
    const soltar = () => {
      window.removeEventListener('pointermove', mover); window.removeEventListener('pointerup', soltar)
      document.body.classList.remove('rel-redimensionando')
      try { localStorage.setItem(CHAVE_LARGURA, String(ultimo)) } catch { /* sem armazenamento: vale só nesta visita */ }
    }
    document.body.classList.add('rel-redimensionando')
    window.addEventListener('pointermove', mover); window.addEventListener('pointerup', soltar)
  }

  const tocar = (pc: Peca) => {
    if (tocando.current?.id === pc.id) { tocando.current.a.pause(); tocando.current = null; setSomDe(null); return }
    tocando.current?.a.pause()
    if (!pc.url) return
    const a = new Audio(pc.url); void a.play(); a.onended = () => { tocando.current = null; setSomDe(null) }
    tocando.current = { a, id: pc.id }; setSomDe(pc.id)
  }
  useEffect(() => () => tocando.current?.a.pause(), [])

  // ===================================================================== UI =
  const processado = SECOES_DE_PROSA.some((s) => camposVista.some((c) => c.chave === s && valorDe(c) != null))
  const mostrarEscolha = (!modelo && !fixo) || escolhendoModelo
  const estado = !modelo ? '' : !processado
    ? `pré-visualização · ${lacunas} ${lacunas === 1 ? 'lacuna' : 'lacunas'}`
    : [p.textos.length && `${p.textos.length} ${p.textos.length === 1 ? 'texto para ler' : 'textos para ler'}`,
       p.escolhas.length && `${p.escolhas.length} ${p.escolhas.length === 1 ? 'escolha' : 'escolhas'}`,
       desatualizadas.size && `${desatualizadas.size} ${desatualizadas.size === 1 ? 'seção desatualizada' : 'seções desatualizadas'}`,
       `${lacunas} ${lacunas === 1 ? 'lacuna' : 'lacunas'}`].filter(Boolean).join(' · ')

  return (
    <div className="rel-bancada-casca">
    {/* provisório: escolher a IA para testar a leitura (Flávio, 07/10). Só a
        Moiru, e fora da demonstração: ali nenhuma IA é chamada (20/10). */}
    {!demo && bastidor && <SeletorIA aoMudarIntegracao={setInteg} />}
    <div className={`rel-bancada${recolhida ? ' esq-recolhida' : ''}`} ref={grade} style={{ // Recolhida, as duas colunas somem (display: none) e o papel fica com a grade toda.
      gridTemplateColumns: recolhida ? 'minmax(0, 1fr)' : `${largura}px 7px minmax(0, 1fr)` }}>
      {/* ⚠ div e não aside: o estilos.css do app posiciona todo aside como o
          painel flutuante do mapa. */}
      <div className="rb-esq">
        <div className="rb-topo">
          <button className="rel-link" onClick={aoVoltar}>voltar à lista</button>
          <span data-tour-rel="salvo" className={`rb-salvo ${erroSalvar ? 'erro' : ''}`} title={erroSalvar ?? 'O rascunho é gravado sozinho a cada mudança. O botão força a gravação agora.'}>
            {erroSalvar ? 'não salvo: tente de novo' : gravando > 0 ? 'salvando...' : salvoEm ? `salvo às ${horaCurta(salvoEm.toISOString())}` : 'ainda não salvo'}
          </span>
          <button className="rb-salvar" data-tour-rel="salvar" disabled={gravando > 0} onClick={() => void salvarAgora()}>Salvar</button>
          {usandoFixo && !demo && <button className="rb-recolher" onClick={() => setEsqRecolhida(true)} title="Recolher as ocorrências e dar espaço ao papel" aria-label="Recolher as ocorrências">‹</button>}
        </div>
        <h2>{demo ? 'Rascunho de demonstração' : aberto ? 'Relatório' : 'Novo relatório'}</h2>
        <div className="rb-grupo" data-tour-rel="nome">
          <div className="rb-rot">Nome</div>
          <input className="rb-nome" type="text" value={nome} placeholder="Fazenda Santa Terezinha, maio"
            onChange={(e) => setNome(e.target.value)} />
        </div>

        <div className="rb-grupo" data-tour-rel="ocorrencias">
          <div className="rb-rot">Ocorrências
            <button className={`rb-info ${ajuda ? 'on' : ''}`} onClick={() => setAjuda(!ajuda)} aria-expanded={ajuda}
              aria-label="O que fazer com as ocorrências" title="O que fazer com as ocorrências">i</button></div>
          {ajuda && <div className="rb-ajuda">
            <b>Marque as ocorrências que entram neste relatório.</b> O papel à direita muda na hora: cabeçalho,
            figuras, assinaturas e os fatos que cada seção vai usar. Em <i>ver conteúdo</i>, arraste uma foto
            para uma figura do papel, ou uma nota ou um áudio para uma seção. Clique numa peça para ver de perto.
            Passe o mouse num cartão para acender no papel as fotos que vieram dele.
          </div>}
          <div className="rb-periodo">
            {([['todas', 'todas'], ['7', 'últimos 7 dias'], ['30', 'últimos 30 dias'], ['datas', 'escolher datas']] as [Periodo, string][]).map(([k, t]) =>
              <button key={k} className={`rb-chip ${periodo === k ? 'on' : ''}`} onClick={() => setPeriodo(k)}>{t}</button>)}
            {periodo === 'datas' && <>
              <input type="text" value={de} onChange={(e) => setDe(mascaraData(e.target.value))} placeholder="de dd/mm/aaaa" />
              <input type="text" value={ate} onChange={(e) => setAte(mascaraData(e.target.value))} placeholder="até dd/mm/aaaa" />
            </>}
            <span className="rb-conta">{escolhidas.size} de {visiveis.length} no relatório</span>
          </div>
          {visiveis.length === 0 && <div className="rb-nada">Nenhuma ocorrência neste período.</div>}
          <div className="rb-ocs">
            {visiveis.map((o) => <Cartao key={o.id} o={o} r={resumos.get(o.id)} on={escolhidas.has(o.id)}
              fotos={mosaico.get(o.id) ?? []} aberta={aberta?.id === o.id ? aberta : null} pecas={conteudo.get(o.id)}
              noPapel={noPapel} somDe={somDe}
              aoMarcar={() => { const s = new Set(escolhidas); if (s.has(o.id)) s.delete(o.id); else s.add(o.id); setEscolhidas(s) }}
              aoAbrir={() => void abrirGaveta(o.id)} aoAba={(aba) => setAberta({ id: o.id, aba })}
              aoFoco={(on) => setFoco(on ? o.id : null)} aoVer={setPeek} aoTocar={tocar} />)}
          </div>
        </div>
        <div className="rb-nota">A leitura de papel e a transcrição rodam fora do Brasil e entram como proposta.</div>
      </div>

      <div className="rb-borda" onPointerDown={arrastarBorda} title="Arraste para mudar a largura" />

      {/* ------------------------------------------------- direita ---- */}
      <div className="rb-dir">
        {!mostrarEscolha && modelo && <div className="rb-barra">
          <div className="rb-barra-esq">
            <span className="rb-modelo" title={modelo!.nome}>Modelo: <b>{modelo!.nome}</b></span>
            <button className="rel-link" onClick={() => setEscolhendoModelo(true)}>trocar</button>
            {origem && <button className="rel-link" onClick={() => void relerModelo()}
              title={`Veio de ${origem.formato === 'pdf' ? 'PDF' : 'foto'}${origem.modelo_ia ? `, lido por ${origem.modelo_ia}` : ''}. Lê o original de novo com a IA escolhida no topo.`}>ler o papel de novo</button>}
            <span className="rb-estado">{estado}</span>
          </div>
          <div className="rb-barra-meio" data-tour-rel="processar">
            <button className={`rb-processar ${processado ? 'de-novo' : ''}`} disabled={!escolhidas.size || !arquivoModelo || !!passos}
              title={escolhidas.size ? '' : 'Marque ao menos uma ocorrência à esquerda'} onClick={() => void processar()}>
              {!processado ? 'Processar' : desatualizadas.size ? 'Atualizar com a seleção nova' : 'Processar de novo'}
            </button>
            <span className="rb-custo">{escolhidas.size ? <>estimado <b>US$ {usd(estimado)}</b></> : 'marque uma ocorrência'}</span>
          </div>
          <div className="rb-barra-dir">
            <button className="rel-primario" data-tour-rel="exportar" disabled={!arquivoModelo || exportando} onClick={() => void exportar()}>
              {exportando ? 'Gerando...' : 'Exportar .docx'}</button>
          </div>
        </div>}
        {erro && <div className="rel-erro rb-faixa">{erro} <button className="rel-link" onClick={() => setErro(null)}>fechar</button></div>}
        {simulado && <div className="rel-simulado rb-faixa"><b>Modo simulado.</b> Nenhum provedor de IA foi chamado e nada foi cobrado.</div>}
        {custo > 0 && !passos && !usandoFixo && <div className="rb-faixa rel-sub">Custo deste processamento: US$ {(custo / 100).toFixed(4)}</div>}
        {!demo && modelo && !mostrarEscolha && (integ !== 'atual' || historico.length > 0) && <PainelIntegracao integ={integ}
          mapa={mapaGuardado} plano={planoValido} conferencia={planoValido ? conferencia : null} historico={historico}
          teto={TETO_PADRAO_CENTAVOS} aoEsquecerMapa={() => void esquecerMapa()} />}

        {convertendo
          ? <div className="rb-vazio"><div className="rb-gira" /><h3>Preparando o modelo</h3><p>{convertendo}</p></div>
          : mostrarEscolha
            ? <EscolhaDeModelo modelos={modelos} atual={modelo} aoUsar={(m) => void usarModelo(m)} aoSubir={(f) => void subirModelo(f)}
                fixo={fixo ? { modelo: fixo, emUso: usandoFixo } : null} aoUsarFixo={() => void usarFixo()}
                outros={outrosFixos}
                aoCancelar={modelo || fixo ? () => setEscolhendoModelo(false) : null} />
            : usandoFixo
              ? <PapelFixo modelo={fixo!} campos={campos} pacote={pacote} leituras={leituras} fotos={noPapel} tenantId={tenantId} nome={nome}
                  temOcorrencias={escolhidas.size > 0} porSecao={base} demo={demo}
                  ocorrencias={recolhida ? { n: escolhidas.size, aoAbrir: () => setEsqRecolhida(false), aoVoltar,
                    salvo: erroSalvar ? 'não salvo' : gravando > 0 ? 'salvando...' : salvoEm ? `salvo às ${horaCurta(salvoEm.toISOString())}` : '' } : null} processando={!!passos} estimado={estimadoFixo} aoProcessar={() => void processarFixo()}
                  aoRefazer={refazerFixo} refazendo={refazendo} garantirRascunho={garantirRascunho} salvar={salvar}
                  aoTrocarModelo={() => setEscolhendoModelo(true)} outros={outrosFixos} aoVerRegistro={(id) => void verRegistro(id)} avisar={avisar}
                  aoErro={setErro} aoExportado={(completo) => { void garantirRascunho().then((id) => api.marcarExportado(id, completo)).then(aoMudar) }} />
            : modelo!.formato !== 'docx'
              ? <div className="rb-vazio"><h3>{modelo!.nome}</h3><p>Este modelo foi guardado como {modelo!.formato === 'pdf' ? 'PDF' : 'foto'} antes
                  da conversão existir. Ele é lido uma vez e vira Word editável.</p>
                  <button className="rel-primario" onClick={() => void usarModelo(modelo!)}>Ler o papel e converter</button></div>
              : arquivoModelo
                ? <PapelReal arquivo={arquivoModelo} mapa={mapaAtivo} campos={camposVista} fotos={noPapel} fotosFora={fora} equipe={equipe}
                    data={hojePorExtenso()} decisoes={decisoes} aoSalvar={(c) => void salvar(c)} aoDecidir={(c, d, l) => void decidir(c, d, l)}
                    aoOrdenarFotos={salvarFiguras} aoSoltarFoto={soltarFoto} aoSoltarTrecho={soltarTrecho}
                    previa={previa} desatualizadas={desatualizadas} aoRefazer={(s) => void refazer(s)} refazendo={refazendo}
                    foco={foco} aoContar={(n) => setLacunas((x) => (x === n ? x : n))}
                    edicoes={edicoes} aoEditarFixo={editarFixo} aoVerRegistro={(id) => void verRegistro(id)} />
                : <div className="rb-vazio"><div className="rb-gira" /><p>Desenhando o papel da secretaria...</p></div>}

        {passos && <div className="rb-proc"><div className="caixa">
          <h3>Processando</h3>
          <p className="rel-sub">O rascunho já está salvo. Cada passo falha sozinho e pode ser refeito.</p>
          {passos.map((s, i) => <div className={`rel-passo ${s.estado}`} key={i}><i className="ic" /><span>{s.rotulo}</span>
            <span className="q">{s.estado === 'ok' ? 'pronto' : s.estado === 'falhou' ? (s.nota ?? 'falhou') : ''}</span></div>)}
        </div></div>}
      </div>

      {peek && <Peek pc={peek} noPapel={noPapel} oc={ocorrencias.find((o) => o.id === peek.ocorrencia_id)} leituras={leituras}
        aoFechar={() => setPeek(null)} />}
      {aviso && <AvisoDeIA quantas={escolhidas.size} orgao={tenant?.nome ?? 'sua secretaria'} aoFechar={() => setAviso(false)}
        aoSeguir={() => { setAviso(false); avisou.current = true; void (usandoFixo ? processarFixo() : processar()) }} />}
      {recado && <div className="rb-recado">{recado}</div>}
    </div>
    </div>
  )
}

// ------------------------------------------------------------ o cartão --
function Cartao({ o, r, on, fotos, aberta, pecas, noPapel, somDe, aoMarcar, aoAbrir, aoAba, aoFoco, aoVer, aoTocar }: {
  o: Ocorrencia; r: ResumoOc | undefined; on: boolean; fotos: string[]
  aberta: { id: string; aba: Aba } | null; pecas: Peca[] | undefined; noPapel: Foto[]; somDe: string | null
  aoMarcar: () => void; aoAbrir: () => void; aoAba: (a: Aba) => void; aoFoco: (on: boolean) => void
  aoVer: (p: Peca) => void; aoTocar: (p: Peca) => void
}) {
  const titulo = [r?.tipo ? CATEGORIA[r.tipo] ?? r.tipo : null, r?.endereco ?? o.titulo ?? 'Ocorrência'].filter(Boolean).join(' · ')
  const linha = [dataBR(o.criado_em_dispositivo).slice(0, 5), horaCurta(o.criado_em_dispositivo),
    r?.area != null ? `${String(r.area).replace('.', ',')} ha` : null, o.cod_imovel ? `CAR …${o.cod_imovel.slice(-6)}` : null].filter(Boolean).join(' · ')
  const total = r?.fotos ?? 0
  const conta = [r?.fotos && `${r.fotos} ${r.fotos > 1 ? 'fotos' : 'foto'}`, r?.audios && `${r.audios} ${r.audios > 1 ? 'áudios' : 'áudio'}`,
    r?.notas && `${r.notas} ${r.notas > 1 ? 'notas' : 'nota'}`, r?.docs && `${r.docs} ${r.docs > 1 ? 'papéis' : 'papel'}`].filter(Boolean).join(' · ')
  const abas = ([['foto', 'Fotos'], ['audio', 'Áudios'], ['nota', 'Notas'], ['documento', 'Papéis']] as [Aba, string][])
    .map(([k, t]) => [k, t, pecas?.filter((p) => p.tipo === k).length ?? 0] as const).filter((a) => a[2] > 0)
  const daAba = pecas?.filter((p) => p.tipo === aberta?.aba) ?? []
  return (
    <div className={`rb-oc ${on ? 'on' : ''}`} onMouseEnter={() => aoFoco(true)} onMouseLeave={() => aoFoco(false)}>
      <div className="cab" onClick={aoMarcar}>
        <input type="checkbox" checked={on} readOnly tabIndex={-1} />
        <div><b><span className="ponto" />{titulo}</b><div className="s">{linha}</div></div>
      </div>
      {fotos.length > 0 && <div className="mosaico" onClick={aoMarcar}>
        {fotos.map((u, i) => <img key={i} src={u} alt="" />)}{total > 4 && <span className="mais">+{total - 4}</span>}
      </div>}
      {/* aberta, a contagem já está nas abas: repetir era ruído (Flávio, 07/10) */}
      <div className="pe"><span>{aberta ? '' : conta || 'sem registros'}</span><button className="rel-link" onClick={aoAbrir}>{aberta ? 'fechar' : 'ver conteúdo'}</button></div>
      {aberta && <div className="gaveta">
        {!pecas ? <div className="rel-sub">Abrindo...</div> : !abas.length ? <div className="rel-sub">Nada registrado nesta ocorrência.</div> : <>
          <div className="abas">{abas.map(([k, t, n]) => <button key={k} className={k === aberta.aba ? 'on' : ''} onClick={() => aoAba(k)}>{t} {n}</button>)}</div>
          {aberta.aba === 'foto' && <div className="grade">{daAba.map((p) => {
            const j = noPapel.findIndex((f) => f.id === p.id)
            return <div className="t" key={p.id}>
              <img src={p.url ?? ''} alt={p.texto ?? ''} className={on && j < 0 ? 'fora' : ''} draggable title={`${p.hora}${p.texto ? ` · ${p.texto}` : ''}`}
                onDragStart={(e) => { e.dataTransfer.setData(ARRASTO_FOTO, p.id); e.dataTransfer.effectAllowed = 'copyMove' }}
                onClick={() => aoVer(p)} />
              {on && j >= 0 && <span className="fig">Fig. {j + 1}</span>}
            </div>
          })}</div>}
          {aberta.aba === 'audio' && <div className="pilha">{daAba.map((p) =>
            <div key={p.id} className={`rb-audio ${somDe === p.id ? 'tocando' : ''}`} draggable
              onDragStart={(e) => { e.dataTransfer.setData(ARRASTO_TRECHO, p.id); e.dataTransfer.effectAllowed = 'copy' }}>
              <button className="play" onClick={() => aoTocar(p)} aria-label={somDe === p.id ? 'pausar' : 'tocar'} />
              <span className="h">{p.hora}</span><span className="tx" onClick={() => aoVer(p)}>{p.texto ?? 'áudio de campo'}</span>
            </div>)}</div>}
          {aberta.aba === 'nota' && <div className="pilha">{daAba.map((p) =>
            <div key={p.id} className="rb-notinha" draggable onClick={() => aoVer(p)}
              onDragStart={(e) => { e.dataTransfer.setData(ARRASTO_TRECHO, p.id); e.dataTransfer.effectAllowed = 'copy' }}>
              <b>{p.hora}</b> {p.texto}</div>)}</div>}
          {aberta.aba === 'documento' && <div className="grade">{daAba.map((p) =>
            <div className="t" key={p.id}><img src={p.url ?? ''} alt="" onClick={() => aoVer(p)} title={p.hora} />
              <span className="fig">{(p.tipo_documento ?? 'papel').replace(/_/g, ' ')}</span></div>)}</div>}
          <div className="rel-dica">Arraste uma foto para uma figura do papel, ou uma nota ou áudio para uma seção. Clique para ver de perto.</div>
        </>}
      </div>}
    </div>
  )
}

// ------------------------------------------------- escolher o modelo --
// Versão C do simulador de 07/10: subir o papel é o destaque, no meio; os
// modelos que já existem ficam embaixo, numa lista de texto discreta. Sem
// contagem de uso: ela não ajuda a escolher e enchia a tela.
const MOSTRAR = 4

/** A primeira página do template, em miniatura: o papel de verdade, vazio,
 *  com as lacunas do escritório à vista. */
function Miniatura({ modelo }: { modelo: ModeloFixo }) {
  const r = useMemo(() => resolver(modelo, { app: {} }), [modelo])
  return <div className="rb-mini" aria-hidden><Papel modelo={modelo} resolvido={r} escala={0.2} /></div>
}
function EscolhaDeModelo({ modelos, atual, aoUsar, aoSubir, aoCancelar, fixo, aoUsarFixo, outros }: {
  modelos: ModeloRelatorio[]; atual: ModeloRelatorio | null
  aoUsar: (m: ModeloRelatorio) => void; aoSubir: (f: File) => void; aoCancelar: (() => void) | null
  fixo?: { modelo: ModeloFixo; emUso: boolean } | null; aoUsarFixo?: () => void
  outros?: { atual: string | null; aoTrocar: (k: string) => void } | null
}) {
  const [todos, setTodos] = useState(false)
  const [info, setInfo] = useState(false)
  const [sobre, setSobre] = useState(false)
  const arquivo = useRef<HTMLInputElement>(null)
  // Nome repetido aparece uma vez, o mais recente (a lista chega do mais novo
  // para o mais velho). Quatro "RELATORIO_CONSTATACAO_30_2026" iguais só poluíam.
  const unicos = modelos.filter((m, i) => modelos.findIndex((x) => x.nome.trim().toLowerCase() === m.nome.trim().toLowerCase()) === i)
  const lista = todos ? unicos : unicos.slice(0, MOSTRAR)
  const formato = (m: ModeloRelatorio) => {
    const o = (m.estrutura as { origem?: { formato: string } }).origem?.formato ?? m.formato
    return o === 'pdf' ? 'PDF' : o === 'imagem' ? 'foto' : 'Word'
  }
  return (
    <div className="rb-escolha">
      {fixo && <div className="rb-escolha-fixo">
        <Miniatura modelo={fixo.modelo} />
        <div>
          <h3>Template padrão</h3>
          <p>{fixo.modelo.nome}, no formato da secretaria.</p>
          {outros && <div className="rb-outros" title="Só para quem vê mais de um município">
            {Object.entries(MODELOS).map(([k, m]) => <button key={k} className={outros.atual === k ? 'on' : ''}
              onClick={() => outros.aoTrocar(k)}>{m.municipio}</button>)}</div>}
          <button className="rel-primario" onClick={aoUsarFixo}>{fixo.emUso ? 'Continuar' : 'Usar este'}</button>
        </div>
      </div>}
      <div className={`rb-escolha-centro ${fixo ? 'secundario' : ''}`} data-tour-rel="modelo-subir">
        <h3>{fixo ? 'Subir modelo próprio (beta)' : 'Modelo do relatório'}</h3>
        <p>{fixo
          ? 'Em beta: por ora o foco é o modelo da sua secretaria, acima. Serve um relatório anterior já preenchido, em Word, PDF ou foto.'
          : 'Escolha o modelo da secretaria. Ele aparece neste lado, editável, e cada ocorrência que você marcar muda o papel na hora.'}</p>
        <div className={`rb-soltar ${sobre ? 'sobre' : ''}`} role="button" tabIndex={0}
          onClick={() => arquivo.current?.click()} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') arquivo.current?.click() }}
          onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setSobre(true) } }}
          onDragLeave={() => setSobre(false)}
          onDrop={(e) => { e.preventDefault(); setSobre(false); const f = e.dataTransfer.files?.[0]; if (f) aoSubir(f) }}>
          <span className="mais">+</span>
          <b>Solte aqui o papel da secretaria</b>
          <span>ou clique para escolher · Word, PDF ou foto
            <button className={`rb-info ${info ? 'on' : ''}`} aria-expanded={info} aria-label="Que arquivo serve"
              title="Que arquivo serve" onClick={(e) => { e.stopPropagation(); setInfo(!info) }}>i</button></span>
          <input ref={arquivo} type="file" hidden accept={ACEITA} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) aoSubir(f) }} />
        </div>
        {info && <div className="rb-dica-subir">Word, PDF ou foto do papel. Serve um relatório anterior já preenchido: o conteúdo do caso antigo é trocado. PDF e foto são lidos uma vez e viram Word.</div>}
        {aoCancelar && <button className="rel-link" style={{ marginTop: 12 }} onClick={aoCancelar}>manter o modelo atual</button>}
      </div>
      {unicos.length > 0 && <div className="rb-existentes" data-tour-rel="modelo-existentes">
        <div className="rb-ou">ou use um modelo que já existe</div>
        {lista.map((m) => <button key={m.id} className={`rb-modelo-linha ${atual?.id === m.id ? 'on' : ''}`} onClick={() => aoUsar(m)}>
          <span className="n">{m.nome}</span><span className="f">{formato(m)}</span></button>)}
        {unicos.length > MOSTRAR && <button className="rel-link" onClick={() => setTodos(!todos)}>{todos ? 'menos' : `mais ${unicos.length - MOSTRAR}`}</button>}
      </div>}
    </div>
  )
}

// ------------------------------------------------------ olhar de perto --
function Peek({ pc, noPapel, oc, leituras, aoFechar }: {
  pc: Peca; noPapel: Foto[]; oc: Ocorrencia | undefined; leituras: Leituras; aoFechar: () => void
}) {
  const j = noPapel.findIndex((f) => f.id === pc.id)
  const transcrito = leituras.transcricoes.find((t) => t.registro === pc.id)?.texto
  const lidos = leituras.lidos.filter((l) => l.registro === pc.id)
  return (
    <div className="rel-fundo" onClick={aoFechar}>
      <div className="rb-peek" onClick={(e) => e.stopPropagation()}>
        {(pc.tipo === 'foto' || pc.tipo === 'documento') && pc.url && <img src={pc.url} alt={pc.texto ?? ''} />}
        {pc.tipo === 'audio' && pc.url && <audio controls autoPlay src={pc.url} style={{ width: '100%' }} />}
        {pc.tipo === 'nota' && <p className="nota">{pc.texto}</p>}
        {pc.tipo === 'audio' && <p className="nota">{transcrito ?? 'Ainda não transcrito: a transcrição sai ao processar.'}</p>}
        <div className="meta">
          <b>{pc.tipo === 'foto' ? (pc.texto || 'Foto') : pc.tipo === 'audio' ? 'Áudio' : pc.tipo === 'nota' ? 'Nota' : (pc.tipo_documento ?? 'Papel').replace(/_/g, ' ')}</b>
          {' · '}{oc ? dataBR(oc.criado_em_dispositivo) : ''} às {pc.hora}
          {pc.tipo === 'foto' && ` · ${j >= 0 ? `está na Figura ${j + 1}` : 'fora do relatório'}`}
        </div>
        {lidos.length > 0 && <div className="lidos">{lidos.map((l, i) => <span key={i}><i>{ROTULO[l.chave] ?? l.chave}</i> {l.valor}</span>)}</div>}
        <button onClick={aoFechar}>fechar</button>
      </div>
    </div>
  )
}

function AvisoDeIA({ quantas, orgao, aoFechar, aoSeguir }: {
  quantas: number; orgao: string; aoFechar: () => void; aoSeguir: () => void
}) {
  return (
    <div className="rel-fundo" onClick={aoFechar}>
      <div className="rel-dlg" onClick={(e) => e.stopPropagation()}>
        <h3>Antes de processar</h3>
        <p>Para ler a letra de mão dos papéis, transcrever os áudios e redigir as seções, a Iara envia esses
          arquivos e textos a serviços de inteligência artificial de outras empresas, com servidores fora do Brasil.</p>
        <div className="rel-quem">
          Entram os documentos fotografados, os áudios e as notas de <b>{quantas} {quantas === 1 ? 'ocorrência' : 'ocorrências'}</b>.
          A decisão de usar é da <b>{orgao}</b>.
        </div>
        <ul>
          <li><b>Esses serviços erram.</b> Letra de mão, número rasurado e papel torto saem errados com
            frequência, e o erro não vem sinalizado.</li>
          <li><b>Nada vira fato sozinho.</b> Tudo que sair de lá entra como proposta, marcada como lida
            do papel, e só vale depois que você conferir.</li>
          <li><b>O texto de prosa também é gerado</b> e precisa da sua leitura antes de sair no documento.</li>
        </ul>
        <div style={{ display: 'flex', gap: 10 }}>
          <button className="rel-primario" onClick={aoSeguir}>Entendi, processar</button>
          <button onClick={aoFechar}>Cancelar</button>
        </div>
      </div>
    </div>
  )
}
