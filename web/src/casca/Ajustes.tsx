import { useCallback, useEffect, useRef, useState } from 'react'
import {
  adminUsuarios,
  atualizacoes,
  detalhesDaEquipe,
  enviarBase,
  listarBases,
  listarPerfis,
  meuPerfil,
  trocarMinhaSenha,
  type BaseEnviada,
  type DetalheDaPessoa,
  type FonteAtualizacao,
  type Perfil,
  type Tenant,
} from '../dados'
import { problemaDaSenha } from '../regraSenha'
import './ajustes.css'

// Ajustes da versão B do redesenho (aprovada em 08/10/2026 no modelo.html).
// Substitui a tela de tabela crua: subnavegação à esquerda, uma seção por vez
// à direita, cada uma com título e uma linha dizendo para que serve.
//
// Só usa o que a tela antiga já usava (perfil, Edge Function admin-usuarios,
// bucket 'bases') mais fonte_atualizacao, que o Início já lê. Nada novo no
// banco. As ações de usuário continuam passando pela Edge Function, que
// confere no servidor se quem chama é coordenação; aqui a tela só esconde o
// que o servidor negaria de qualquer jeito.
//
// ⚠ O estilos.css pinta todo `button` de verde, todo `label` como grid e todo
// `input` com fundo bege. Tudo aqui vive sob .aj-b, que neutraliza os globais.

type Secao = 'senha' | 'bases' | 'fontes' | 'municipio'

const SECOES: { id: Secao; titulo: string; explica: string }[] = [
  {
    id: 'senha',
    titulo: 'Mudar senha',
    explica: 'A senha com que você entra na web e no aplicativo. Vale para os dois.',
  },
  {
    id: 'bases',
    titulo: 'Bases da secretaria',
    explica: 'Arquivos próprios do município. Entram no cruzamento depois de conferidos, no próximo ciclo de dados; nada vira camada sozinho.',
  },
  {
    id: 'fontes',
    titulo: 'Fontes de dados',
    explica: 'De onde vêm os dados do mapa e quando cada base foi lida pela última vez.',
  },
  {
    id: 'municipio',
    titulo: 'Município',
    explica: 'O órgão desta sessão. É ele que recorta o que o mapa e as listas mostram.',
  },
]

const FONTE: Record<string, string> = {
  deter: 'Alertas DETER (INPE)',
  sicar: 'Imóveis do CAR',
  ibama_embargos: 'Embargos IBAMA',
  ibama_embargo_areas: 'Áreas embargadas IBAMA',
  pamgia_autos: 'Autos de infração',
  sinaflor: 'Autorizações SINAFLOR',
  estradas: 'Vias da malha',
  ibge_limite: 'Limite municipal (IBGE)',
}

// O mesmo `accept` da tela antiga. Ele só vale para o seletor de arquivos: o
// arrastar passa por cima dele, então a área de soltar confere a extensão à mão.
const EXTENSOES = ['.zip', '.kml', '.kmz', '.geojson', '.json', '.shp', '.dbf', '.shx', '.prj']

const DIA = 24 * 3600 * 1000

function iniciais(nome: string) {
  const p = nome.trim().split(/\s+/)
  return ((p[0]?.[0] ?? '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase()
}

// Instante (timestamptz) em dd/mm/aaaa no fuso de Belém, a hora oficial do
// sistema em qualquer tela.
function dataBelem(iso: string) {
  return new Date(iso).toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'America/Belem',
  })
}

function horaBelem(iso: string) {
  return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Belem' })
}

// Data pura (AAAA-MM-DD) sem passar por fuso: `new Date` num 'AAAA-MM-DD'
// assume UTC e volta um dia no Brasil.
function dataPura(data: string) {
  const [a, m, d] = data.slice(0, 10).split('-')
  return `${d}/${m}/${a}`
}

function tamanho(bytes: number) {
  const mb = bytes / 1024 / 1024
  // Abaixo de 0,1 MB a tela antiga mostrava "0.0 MB", que parece arquivo vazio.
  if (mb < 0.1) return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString('pt-BR')} KB`
  return `${mb.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`
}

// O storage guarda "AAAA-MM-DD-nome-limpo.ext" (enviarBase). A data já aparece
// ao lado, então o prefixo sai do nome mostrado; o nome inteiro fica no title.
function nomeMostrado(chave: string) {
  return chave.replace(/^\d{4}-\d{2}-\d{2}-/, '')
}

function extensao(nome: string) {
  const i = nome.lastIndexOf('.')
  return i > 0 ? nome.slice(i + 1).toLowerCase() : 'arq'
}

type Aviso = { secao: Secao; tom: 'ok' | 'erro'; texto: string }

export function Ajustes({ tenant }: { tenant: Tenant | null }) {
  const [secao, setSecao] = useState<Secao>('senha')
  const [eu, setEu] = useState<(Perfil & { tenant_id: string }) | null>(null)
  const [bases, setBases] = useState<BaseEnviada[] | null>(null)
  const [fontes, setFontes] = useState<FonteAtualizacao[] | null>(null)
  const [aviso, setAviso] = useState<Aviso | null>(null)
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => {
    meuPerfil().then((p) => {
      setEu(p)
      if (p) listarBases(p.tenant_id).then(setBases)
      else setBases([])
    })
    atualizacoes().then(setFontes)
  }, [])

  const coordeno = eu?.papel === 'coordenador'
  const atual = SECOES.find((s) => s.id === secao) ?? SECOES[0]

  // Um shapefile chega em quatro arquivos (.shp, .dbf, .shx, .prj); por isso a
  // área aceita vários de uma vez e envia um por um, dizendo o que falhou.
  async function enviar(arquivos: File[]) {
    if (!arquivos.length || !eu) return
    const fora = arquivos.filter((a) => !EXTENSOES.some((x) => a.name.toLowerCase().endsWith(x)))
    const validos = arquivos.filter((a) => !fora.includes(a))
    setAviso(null)
    if (!validos.length) {
      setAviso({
        secao: 'bases',
        tom: 'erro',
        texto: `${fora.map((a) => a.name).join(', ')}: formato não aceito. Envie shapefile (de preferência em .zip), KML, KMZ ou GeoJSON.`,
      })
      return
    }
    setOcupado(true)
    const falhas: string[] = []
    const recebidos: string[] = []
    for (const arquivo of validos) {
      const erro = await enviarBase(eu.tenant_id, arquivo)
      if (erro) falhas.push(`${arquivo.name}: ${erro}`)
      else recebidos.push(arquivo.name)
    }
    setOcupado(false)
    const partes: string[] = []
    if (recebidos.length)
      partes.push(
        `${recebidos.join(', ')} ${recebidos.length === 1 ? 'recebido' : 'recebidos'}. O arquivo entra no cruzamento no próximo ciclo de dados.`,
      )
    if (falhas.length) partes.push(`Envio falhou: ${falhas.join('; ')}`)
    if (fora.length) partes.push(`Ignorado por formato: ${fora.map((a) => a.name).join(', ')}.`)
    setAviso({ secao: 'bases', tom: falhas.length || fora.length ? 'erro' : 'ok', texto: partes.join(' ') })
    if (recebidos.length) listarBases(eu.tenant_id).then(setBases)
  }

  return (
    <div className="aj-b">
      <nav className="aj-sub" aria-label="Seções de Ajustes">
        <h2>Ajustes</h2>
        {tenant && <p className="aj-orgao">{tenant.nome}</p>}
        {SECOES.map((s) => (
          <button
            key={s.id}
            className={secao === s.id ? 'on' : ''}
            aria-current={secao === s.id ? 'page' : undefined}
            onClick={() => setSecao(s.id)}
          >
            {s.titulo}
          </button>
        ))}
      </nav>

      <section className="aj-cont" aria-labelledby="aj-titulo">
        <h3 id="aj-titulo">{atual.titulo}</h3>
        <p className="aj-explica">{atual.explica}</p>

        {aviso && aviso.secao === secao && (
          <p className={`aj-aviso ${aviso.tom}`} role={aviso.tom === 'erro' ? 'alert' : 'status'}>
            {aviso.texto}
          </p>
        )}

        {secao === 'senha' && <MinhaSenha />}
        {secao === 'bases' && <Bases bases={bases} coordeno={coordeno} ocupado={ocupado} enviar={enviar} />}
        {secao === 'fontes' && <Fontes fontes={fontes} />}
        {secao === 'municipio' && <Municipio tenant={tenant} />}
      </section>
    </div>
  )
}

// Equipe: tela própria, no menu lateral logo acima de Ajustes (Flávio,
// 03/12/2026; antes era a primeira seção de Ajustes e ninguém achava). Todos
// veem a lista; só a coordenação tem as ações ("Gerenciar equipe"), que passam
// pela Edge Function: esconder aqui é só não oferecer o que o servidor negaria.
export function GerenciarEquipe({ tenant }: { tenant: Tenant | null }) {
  const [eu, setEu] = useState<(Perfil & { tenant_id: string }) | null>(null)
  const [usuarios, setUsuarios] = useState<Perfil[] | null>(null)
  const [detalhes, setDetalhes] = useState<Map<string, DetalheDaPessoa>>(new Map())
  const [aviso, setAviso] = useState<{ tom: 'erro' | 'ok'; texto: string } | null>(null)
  const [senhaGerada, setSenhaGerada] = useState<{ quem: string; senha: string; ate?: string } | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [novoNome, setNovoNome] = useState('')
  const [novoEmail, setNovoEmail] = useState('')
  const [novoPapel, setNovoPapel] = useState<'fiscal' | 'coordenador'>('fiscal')

  const recarregar = useCallback(() => {
    listarPerfis().then(setUsuarios)
    meuPerfil().then((p) => {
      setEu(p)
      // E-mail, uso do app e "dá para remover" vêm da função, que só responde à coordenação.
      if (p?.papel === 'coordenador') detalhesDaEquipe().then((l) => setDetalhes(new Map(l.map((d) => [d.id, d]))))
    })
  }, [])
  useEffect(recarregar, [recarregar])

  const coordeno = eu?.papel === 'coordenador'

  async function agir(corpo: Record<string, unknown>, quem?: string): Promise<boolean> {
    setOcupado(true)
    setAviso(null)
    setSenhaGerada(null)
    const r = await adminUsuarios(corpo)
    setOcupado(false)
    if (r.erro) {
      setAviso({ tom: 'erro', texto: r.erro.charAt(0).toUpperCase() + r.erro.slice(1) + '.' })
      return false
    }
    if (r.senha && quem) setSenhaGerada({ quem, senha: r.senha, ate: r.ate })
    if (corpo.acao === 'remover' && quem) setAviso({ tom: 'ok', texto: `${quem} foi removido da equipe.` })
    recarregar()
    return true
  }

  async function criar(evento: React.FormEvent) {
    evento.preventDefault()
    const deu = await agir({ acao: 'criar', nome: novoNome, email: novoEmail, papel: novoPapel }, novoEmail)
    // Erro mantém o formulário preenchido: apagar obrigaria a digitar de novo.
    if (deu) {
      setNovoNome('')
      setNovoEmail('')
    }
  }

  return (
    <div className="aj-b aj-uma">
      <section className="aj-cont" aria-labelledby="eq-titulo">
        <h3 id="eq-titulo">{coordeno ? 'Gerenciar equipe' : 'Equipe'}</h3>
        <p className="aj-explica">
          {tenant ? `${tenant.nome}. ` : ''}
          {coordeno
            ? 'Quem entra no aplicativo e na web. Passe o mouse numa pessoa para gerar senha nova, desativar ou remover.'
            : 'Quem entra no aplicativo e na web. Criar acesso, gerar senha e desativar contas é com a coordenação.'}
        </p>
        {aviso && (
          <p className={`aj-aviso ${aviso.tom}`} role={aviso.tom === 'erro' ? 'alert' : 'status'}>
            {aviso.texto}
          </p>
        )}
        {eu && (
          <Equipe
            usuarios={usuarios}
            detalhes={detalhes}
            eu={eu}
            coordeno={coordeno}
            ocupado={ocupado}
            senhaGerada={senhaGerada}
            agir={agir}
            novoNome={novoNome}
            novoEmail={novoEmail}
            novoPapel={novoPapel}
            setNovoNome={setNovoNome}
            setNovoEmail={setNovoEmail}
            setNovoPapel={setNovoPapel}
            criar={criar}
          />
        )}
      </section>
    </div>
  )
}

// ------------------------------------------------------------------ equipe

function Equipe(p: {
  usuarios: Perfil[] | null
  detalhes: Map<string, DetalheDaPessoa>
  eu: (Perfil & { tenant_id: string }) | null
  coordeno: boolean
  ocupado: boolean
  senhaGerada: { quem: string; senha: string; ate?: string } | null
  agir: (corpo: Record<string, unknown>, quem?: string) => Promise<boolean>
  novoNome: string
  novoEmail: string
  novoPapel: 'fiscal' | 'coordenador'
  setNovoNome: (v: string) => void
  setNovoEmail: (v: string) => void
  setNovoPapel: (v: 'fiscal' | 'coordenador') => void
  criar: (e: React.FormEvent) => void
}) {
  const { usuarios, detalhes, eu, coordeno, ocupado, agir } = p
  const colunas = useColunasDaEquipe()
  return (
    <>
      {p.senhaGerada && (
        <div className="aj-senha" role="alert">
          <span className="aj-rot">Senha provisória de {p.senhaGerada.quem}</span>
          <span className="aj-senha-valor">
            <code>{p.senhaGerada.senha}</code>
            <BotaoCopiar texto={p.senhaGerada.senha} />
          </span>
          <p>
            Repasse agora: ela não fica guardada e não aparece de novo.
            {p.senhaGerada.ate && ` Vale até ${dataBelem(p.senhaGerada.ate)} às ${horaBelem(p.senhaGerada.ate)}.`} No
            primeiro acesso, a pessoa cria a própria senha. Se a provisória vencer, gere outra aqui.
          </p>
        </div>
      )}

      <div className="aj-cartao">
        {/* Criar acesso fica no TOPO (Flávio, 26/11): no pé, numa equipe
            grande, o formulário sumia depois da rolagem. */}
        {coordeno && (
          <form className="aj-convite" onSubmit={p.criar}>
            <label>
              <span className="aj-rot">Nome</span>
              <input
                value={p.novoNome}
                onChange={(e) => p.setNovoNome(e.target.value)}
                placeholder="Nome e sobrenome"
                required
              />
            </label>
            <label>
              <span className="aj-rot">E-mail</span>
              <input
                type="email"
                value={p.novoEmail}
                onChange={(e) => p.setNovoEmail(e.target.value)}
                placeholder="nome@prefeitura.pa.gov.br"
                required
              />
            </label>
            <div className="papel">
              <span className="aj-rot" id="aj-papel">
                Papel
              </span>
              <div className="aj-seg" role="group" aria-labelledby="aj-papel">
                <button type="button" className={p.novoPapel === 'fiscal' ? 'on' : ''} aria-pressed={p.novoPapel === 'fiscal'} onClick={() => p.setNovoPapel('fiscal')}>
                  Fiscal
                </button>
                <button
                  type="button"
                  className={p.novoPapel === 'coordenador' ? 'on' : ''}
                  aria-pressed={p.novoPapel === 'coordenador'}
                  onClick={() => p.setNovoPapel('coordenador')}
                >
                  Coordenação
                </button>
              </div>
            </div>
            <button type="submit" className="aj-btn pri" disabled={ocupado}>
              {ocupado ? 'Criando...' : 'Criar acesso'}
            </button>
          </form>
        )}

        <ul
          className={coordeno ? `aj-eq com-acoes${colunas.ajustada ? ' ajustada' : ''}` : 'aj-eq'}
          style={coordeno ? ({ '--eq-cols': colunas.modelo } as React.CSSProperties) : undefined}
        >
          {coordeno && usuarios && usuarios.length > 0 && (
            <li className="cab">
              <span />
              {COLUNAS_DA_EQUIPE.map((c, i) => (
                <span key={c.rotulo} className="aj-col" title={c.dica}>
                  {c.rotulo}
                  {/* Arrastar a borda ajusta a largura; dois cliques voltam tudo ao padrão. */}
                  <span
                    className="aj-pegador"
                    role="separator"
                    aria-orientation="vertical"
                    aria-label={`Largura da coluna ${c.rotulo}`}
                    onPointerDown={(e) => colunas.arrastar(i, e)}
                    onDoubleClick={colunas.zerar}
                  />
                </span>
              ))}
              <span />
            </li>
          )}
          {usuarios === null && <li className="aj-vazio">Lendo a equipe...</li>}
          {usuarios?.length === 0 && <li className="aj-vazio">Nenhum usuário cadastrado neste município.</li>}
          {usuarios?.map((u) => {
            const d = detalhes.get(u.id)
            return (
              <li key={u.id} className={u.ativo ? '' : 'off'}>
                <span className="aj-avatar" aria-hidden="true">
                  {iniciais(u.nome)}
                </span>
                <span className="nm">
                  <b>{u.nome}</b>
                  {u.id === eu?.id && <span className="voce">você</span>}
                </span>
                {coordeno && (
                  <span className="em" title={d?.email ?? undefined}>
                    {d?.email ?? '-'}
                  </span>
                )}
                <span>
                  <span className={`aj-chip ${u.papel === 'coordenador' ? 'verde' : 'cinza'}`}>
                    {u.papel === 'coordenador' ? 'coordenação' : 'fiscal'}
                  </span>
                </span>
                <span className="sit">
                  <span className={`aj-ponto ${u.ativo ? 'ok' : 'nd'}`} />
                  {u.ativo ? 'ativo' : 'desativado'}
                  {u.ativo && d?.provisoria_ate && (
                    // Ainda não criou a própria senha: a coordenação vê até
                    // quando a provisória vale, e se já venceu.
                    <span
                      className={`aj-prov ${new Date(d.provisoria_ate) < new Date() ? 'venceu' : ''}`}
                      title={`Senha provisória: vale até ${dataBelem(d.provisoria_ate)} às ${horaBelem(d.provisoria_ate)}`}
                    >
                      {new Date(d.provisoria_ate) < new Date() ? 'provisória vencida' : `provisória até ${horaBelem(d.provisoria_ate)}`}
                    </span>
                  )}
                </span>
                {coordeno && (
                  <span
                    className="uso"
                    title={
                      [
                        d?.ultimo_uso_app && `App: ${dataBelem(d.ultimo_uso_app)} às ${horaBelem(d.ultimo_uso_app)}`,
                        d?.ultimo_login && `Último login (app ou web): ${dataBelem(d.ultimo_login)}`,
                      ]
                        .filter(Boolean)
                        .join(' · ') || undefined
                    }
                  >
                    {d?.ultimo_uso_app ? dataBelem(d.ultimo_uso_app) : d ? 'nunca' : '-'}
                  </span>
                )}
                {coordeno &&
                  (d?.varios_orgaos ? (
                    // A função recusa: conta de vários órgãos é da equipe da
                    // Iara. Melhor dizer antes do clique do que depois.
                    <span className="acs fixo" title="Atende vários municípios; quem administra é a equipe da Iara">
                      equipe da Iara
                    </span>
                  ) : (
                    <span className="acs">
                      <button className="aj-link" disabled={ocupado} onClick={() => agir({ acao: 'resetar', id: u.id }, u.nome)}>
                        nova senha
                      </button>
                      {d?.removivel && (
                        // Só quem nunca registrou nada (0130): conta criada por engano.
                        <button
                          className="aj-link fraco"
                          disabled={ocupado}
                          title="Esta pessoa nunca registrou nada: a conta pode sair de vez"
                          onClick={() => {
                            if (
                              window.confirm(
                                `Remover ${u.nome}? A conta sai de vez e o e-mail fica livre. ` +
                                  'Só é possível porque esta pessoa nunca registrou nada.',
                              )
                            )
                              agir({ acao: 'remover', id: u.id }, u.nome)
                          }}
                        >
                          remover
                        </button>
                      )}
                      {u.ativo ? (
                        // Desativar a si mesmo trancaria a coordenação para fora.
                        <button
                          className="aj-link fraco"
                          disabled={ocupado || u.id === eu?.id}
                          title={u.id === eu?.id ? 'Você não pode desativar o próprio acesso' : undefined}
                          onClick={() => agir({ acao: 'desativar', id: u.id })}
                        >
                          desativar
                        </button>
                      ) : (
                        <button className="aj-link" disabled={ocupado} onClick={() => agir({ acao: 'reativar', id: u.id })}>
                          reativar
                        </button>
                      )}
                    </span>
                  ))}
              </li>
            )
          })}
        </ul>
      </div>
    </>
  )
}

// Copia a senha provisória para a área de transferência (Flávio, 03/12): a
// coordenação cola no WhatsApp em vez de redigitar. Diz "Copiada" por 2 s.
function BotaoCopiar({ texto }: { texto: string }) {
  const [copiada, setCopiada] = useState(false)
  return (
    <button
      type="button"
      className="aj-btn"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(texto)
          setCopiada(true)
          setTimeout(() => setCopiada(false), 2000)
        } catch {
          window.prompt('Copie a senha:', texto)
        }
      }}
    >
      {copiada ? 'Copiada' : 'Copiar'}
    </button>
  )
}

// Colunas da Equipe com largura ajustável (Flávio, 03/12): o e-mail cortado não
// dizia de quem era a conta. A largura escolhida fica neste navegador.
const COLUNAS_DA_EQUIPE: { rotulo: string; padrao: string; dica?: string }[] = [
  // O e-mail inteiro precisa caber sem arrastar nada (Flávio, 03/12).
  { rotulo: 'Nome', padrao: 'minmax(170px, 1fr)' },
  { rotulo: 'E-mail', padrao: 'minmax(260px, 1.5fr)' },
  { rotulo: 'Papel', padrao: '100px' },
  { rotulo: 'Situação', padrao: '140px' },
  {
    rotulo: 'Último uso do app',
    padrao: '130px',
    dica: 'Último evento que o aplicativo mandou deste órgão, no horário do aparelho',
  },
]
const CHAVE_COLUNAS = 'iara.equipe.colunas'

function useColunasDaEquipe() {
  const [larguras, setLarguras] = useState<(number | null)[]>(() => {
    try {
      const salvo = JSON.parse(localStorage.getItem(CHAVE_COLUNAS) ?? '[]')
      // Ou todas em px, ou todas no padrão: meio a meio desalinha as linhas.
      const todas = COLUNAS_DA_EQUIPE.every((_, i) => typeof salvo[i] === 'number')
      return COLUNAS_DA_EQUIPE.map((_, i) => (todas ? salvo[i] : null))
    } catch {
      return COLUNAS_DA_EQUIPE.map(() => null)
    }
  })
  const guardar = (novas: (number | null)[]) => {
    setLarguras(novas)
    localStorage.setItem(CHAVE_COLUNAS, JSON.stringify(novas))
  }
  const arrastar = (i: number, e: React.PointerEvent<HTMLSpanElement>) => {
    e.preventDefault()
    const celula = e.currentTarget.parentElement
    const cabecalho = celula?.parentElement
    if (!celula || !cabecalho) return
    // Congela TODAS as colunas na largura que têm agora: só a arrastada muda, e
    // a tabela inteira alarga (ou estreita) com ela. Com as outras em `fr`,
    // cada linha recalculava a própria grade e as colunas desalinhavam.
    const congeladas = [...cabecalho.querySelectorAll<HTMLElement>('.aj-col')].map((c) =>
      Math.round(c.getBoundingClientRect().width),
    )
    const inicio = e.clientX
    const largura = congeladas[i]
    const com = (m: PointerEvent) => {
      const novas = [...congeladas]
      novas[i] = Math.max(60, Math.round(largura + m.clientX - inicio))
      return novas
    }
    const mover = (m: PointerEvent) => setLarguras(com(m))
    const soltar = (m: PointerEvent) => {
      window.removeEventListener('pointermove', mover)
      window.removeEventListener('pointerup', soltar)
      guardar(com(m))
    }
    window.addEventListener('pointermove', mover)
    window.addEventListener('pointerup', soltar)
  }
  // Dois cliques em qualquer borda volta a tabela inteira ao padrão: misturar
  // colunas em px com colunas em `fr` desalinha as linhas.
  const zerar = () => guardar(larguras.map(() => null))
  const modelo = [
    '34px',
    ...COLUNAS_DA_EQUIPE.map((c, i) => (larguras[i] ? `${larguras[i]}px` : c.padrao)),
    '170px',
  ].join(' ')
  return { modelo, ajustada: larguras.some((l) => l !== null), arrastar, zerar }
}

// ------------------------------------------------------------------- bases

function Bases(p: { bases: BaseEnviada[] | null; coordeno: boolean; ocupado: boolean; enviar: (a: File[]) => void }) {
  const arquivo = useRef<HTMLInputElement>(null)
  const [sobre, setSobre] = useState(false)
  // O storage devolve um marcador de pasta vazia quando a pasta foi criada pelo
  // painel; ele não é arquivo de ninguém.
  const lista = (p.bases ?? []).filter((b) => !b.name.startsWith('.'))
  const abrir = () => {
    if (!p.ocupado) arquivo.current?.click()
  }

  return (
    <>
      {p.coordeno ? (
        <div
          className={`aj-soltar ${sobre ? 'sobre' : ''} ${p.ocupado ? 'ocupado' : ''}`}
          role="button"
          tabIndex={0}
          aria-disabled={p.ocupado}
          onClick={abrir}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              abrir()
            }
          }}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) {
              e.preventDefault()
              setSobre(true)
            }
          }}
          onDragLeave={() => setSobre(false)}
          onDrop={(e) => {
            e.preventDefault()
            setSobre(false)
            if (!p.ocupado) p.enviar(Array.from(e.dataTransfer.files))
          }}
        >
          <span className="mais" aria-hidden="true">
            +
          </span>
          <b>{p.ocupado ? 'Enviando...' : 'Solte aqui um arquivo da secretaria'}</b>
          <span>ou clique para escolher · shapefile (de preferência em .zip), KML, KMZ ou GeoJSON</span>
          <input
            ref={arquivo}
            type="file"
            hidden
            multiple
            accept={EXTENSOES.join(',')}
            onChange={(e) => {
              const fs = Array.from(e.target.files ?? [])
              e.target.value = ''
              p.enviar(fs)
            }}
          />
        </div>
      ) : (
        <p className="aj-nota">Enviar arquivo é função da coordenação. A lista abaixo mostra o que já chegou.</p>
      )}

      <ul className="aj-arqs">
        {p.bases === null && <li className="aj-vazio">Lendo os arquivos enviados...</li>}
        {p.bases !== null && lista.length === 0 && <li className="aj-vazio">Nenhum arquivo enviado ainda.</li>}
        {lista.map((b) => (
          <li key={b.name}>
            <span className="ext">{extensao(b.name)}</span>
            <span className="nm" title={b.name}>
              <b>{nomeMostrado(b.name)}</b>
              {/* A data é de quando o arquivo subiu, não do dado dentro dele:
                  a base da secretaria não tem carimbo de atualização. */}
              <span className="u">enviado em {b.created_at ? dataBelem(b.created_at) : 'data desconhecida'}</span>
            </span>
            {b.metadata?.size != null && <span className="tam">{tamanho(b.metadata.size)}</span>}
          </li>
        ))}
      </ul>
    </>
  )
}

// ------------------------------------------------------------------ fontes

function Fontes({ fontes }: { fontes: FonteAtualizacao[] | null }) {
  const agora = Date.now()
  const ordenadas = (fontes ?? [])
    .slice()
    .sort((a, b) =>
      a.fonte === 'deter' ? -1 : b.fonte === 'deter' ? 1 : (FONTE[a.fonte] ?? a.fonte).localeCompare(FONTE[b.fonte] ?? b.fonte, 'pt-BR'),
    )

  return (
    <>
      <div className="aj-cartao">
        <ul className="aj-fontes">
          {fontes === null && <li className="aj-vazio">Lendo as fontes...</li>}
          {fontes?.length === 0 && (
            // Vazio quer dizer carga manual, sem carimbo (migração 0036), não
            // "nenhum dado".
            <li className="aj-vazio">Nenhuma leitura registrada para este município. A carga ainda foi manual.</li>
          )}
          {ordenadas.map((f) => {
            // Mesma régua do Início: DETER há mais de 2 dias sem leitura nova é
            // sinal de que a carga diária falhou.
            const atrasada = f.fonte === 'deter' && agora - new Date(f.executado_em).getTime() > 2 * DIA
            return (
              <li key={f.fonte}>
                <span
                  className={`aj-ponto ${atrasada ? 'at' : 'ok'}`}
                  title={atrasada ? 'Mais de 2 dias sem leitura nova' : 'Lida em dia'}
                />
                <span className="nm">
                  <b>{FONTE[f.fonte] ?? f.fonte}</b>
                  <span className="u">
                    {f.dado_ate ? `dado até ${dataPura(f.dado_ate)}` : 'sem data do dado'}
                    {f.registros != null && ` · ${f.registros.toLocaleString('pt-BR')} registros`}
                  </span>
                </span>
                <span className="q">
                  <span className="aj-rot">lida em</span>
                  {dataBelem(f.executado_em)} {horaBelem(f.executado_em)}
                </span>
              </li>
            )
          })}
        </ul>
      </div>
      <p className="aj-nota">
        Cada base é lida pela carga diária; a hora é a de Belém. Ponto âmbar: o DETER está há mais de 2 dias sem
        leitura nova e os alertas podem estar defasados. Os arquivos enviados em Bases da secretaria não aparecem
        aqui: eles não têm carimbo de leitura.
      </p>
    </>
  )
}

// --------------------------------------------------------------- município

// ------------------------------------------------------------- minha senha
// Qualquer pessoa, não só a coordenação. Pede a atual (ver trocarMinhaSenha).

function MinhaSenha() {
  const [atual, setAtual] = useState('')
  const [nova, setNova] = useState('')
  const [repetida, setRepetida] = useState('')
  const [ver, setVer] = useState(false)
  const [estado, setEstado] = useState<{ tom: 'erro' | 'ok'; texto: string } | null>(null)
  const [salvando, setSalvando] = useState(false)

  async function salvar(evento: React.FormEvent) {
    evento.preventDefault()
    const problema = problemaDaSenha(nova, repetida)
    if (problema) return setEstado({ tom: 'erro', texto: problema })
    setSalvando(true)
    setEstado(null)
    const erro = await trocarMinhaSenha(atual, nova)
    setSalvando(false)
    if (erro) return setEstado({ tom: 'erro', texto: erro })
    setAtual('')
    setNova('')
    setRepetida('')
    setEstado({
      tom: 'ok',
      texto: 'Senha trocada. Use a nova na web e no aplicativo; onde ela for pedida de novo, é ela que vale.',
    })
  }

  const tipo = ver ? 'text' : 'password'
  return (
    <form className="aj-cartao aj-minha" onSubmit={salvar}>
      <label>
        <span className="aj-rot">Senha atual</span>
        <input type={tipo} value={atual} onChange={(e) => setAtual(e.target.value)} autoComplete="current-password" required />
      </label>
      <label>
        <span className="aj-rot">Nova senha</span>
        <input type={tipo} value={nova} onChange={(e) => setNova(e.target.value)} autoComplete="new-password" required />
      </label>
      <label>
        <span className="aj-rot">Repita a nova senha</span>
        <input type={tipo} value={repetida} onChange={(e) => setRepetida(e.target.value)} autoComplete="new-password" required />
      </label>
      <p className="aj-nota">Pelo menos 8 caracteres, com letra maiúscula, letra minúscula e número.</p>
      {estado && (
        <p className={`aj-aviso ${estado.tom}`} role={estado.tom === 'erro' ? 'alert' : 'status'}>
          {estado.texto}
        </p>
      )}
      <div className="aj-minha-acoes">
        <button type="button" className="aj-btn" onClick={() => setVer((v) => !v)} aria-pressed={ver}>
          {ver ? 'Esconder as senhas' : 'Mostrar as senhas'}
        </button>
        <button type="submit" className="aj-btn pri" disabled={salvando}>
          {salvando ? 'Salvando...' : 'Salvar'}
        </button>
      </div>
    </form>
  )
}

function Municipio({ tenant }: { tenant: Tenant | null }) {
  const [semBrasao, setSemBrasao] = useState(false)
  if (!tenant) return <p className="aj-nota">Não foi possível identificar o município desta sessão.</p>
  return (
    <div className="aj-cartao aj-mun">
      <span className="disco">
        {semBrasao ? (
          <span className="sigla">{iniciais(tenant.nome.replace(/^SEMMA\s+/i, ''))}</span>
        ) : (
          <img
            key={tenant.cod_municipio_ibge}
            src={`/brasoes/${tenant.cod_municipio_ibge}.png`}
            alt={`Brasão de ${tenant.nome}`}
            onError={() => setSemBrasao(true)}
          />
        )}
      </span>
      <dl>
        <div>
          <dt className="aj-rot">Órgão</dt>
          <dd>{tenant.nome}</dd>
        </div>
        <div>
          <dt className="aj-rot">Código IBGE</dt>
          <dd className="mono">{tenant.cod_municipio_ibge}</dd>
        </div>
        <div>
          <dt className="aj-rot">Hora dos registros</dt>
          <dd>Belém (UTC-3)</dd>
        </div>
      </dl>
    </div>
  )
}
