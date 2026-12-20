import { useEffect, useState } from 'react'
import type { Tenant, TenantDisponivel } from '../dados'
import './casca.css'

// Barra lateral da versão B. Recebe a tela e devolve cliques: o estado de
// navegação continua morando no Painel, como antes do redesenho.

export type ItemMenu = { id: string; texto: string; icone: keyof typeof ICONES; contador?: number; novo?: boolean }

const ICONES = {
  inicio: <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />,
  mapa: (
    <>
      <path d="m9 4-6 2.5v13L9 17l6 2.5 6-2.5v-13L15 6.5z" />
      <path d="M9 4v13M15 6.5v13" />
    </>
  ),
  lista: <path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />,
  doc: (
    <>
      <path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z" />
      <path d="M14 3v5h5M9 13h6M9 17h6" />
    </>
  ),
  grafico: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  ajuda: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.5V14M12 17h.01" />
    </>
  ),
  // manual de uso (livro aberto) e o aviso de que o link abre noutra aba
  livro: <path d="M12 6.5C10.5 5 8 4.5 3 4.5v14c5 0 7.5.5 9 2 1.5-1.5 4-2 9-2v-14c-5 0-7.5.5-9 2zM12 6.5v14" />,
  externo: <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />,
  equipe: (
    <>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 4.5a3.2 3.2 0 0 1 0 6.2M18 14c2 .6 3 2.6 3 6" />
    </>
  ),
  ajustes: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>
  ),
}

function Icone({ nome }: { nome: keyof typeof ICONES }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONES[nome]}
    </svg>
  )
}

function iniciais(texto: string) {
  const p = texto.replace(/@.*/, '').split(/[\s._-]+/).filter(Boolean)
  return ((p[0]?.[0] ?? '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase() || '?'
}

const CHAVE_RECOLHIDO = 'sumauma.lado.recolhido'

type Props = {
  tela: string
  itens: ItemMenu[]
  aoIr: (id: string) => void
  tenant: Tenant | null
  tenantsDisponiveis: TenantDisponivel[]
  aoTrocarTenant: (id: string) => void
  nome: string | null
  papel: string | null
  email: string
  aoSair: () => void
  // Reabre o tour de primeiro acesso (casca/Tour.tsx). Fica no pé, junto de
  // Ajustes: é onde o último passo do tour aponta "para rever, é aqui".
  aoReverTour: () => void
  // Na Bancada de relatórios a barra vira trilho sozinha (Flávio, 14/10: a
  // tela tinha colunas demais), sem mexer na preferência guardada. Abrir com
  // o botão vale até sair da Bancada.
  recolherSozinho?: boolean
}

export function Lado({ tela, itens, aoIr, tenant, tenantsDisponiveis, aoTrocarTenant, nome, papel, email, aoSair, aoReverTour, recolherSozinho }: Props) {
  const [guardado, setRecolhido] = useState(() => {
    try {
      return localStorage.getItem(CHAVE_RECOLHIDO) === '1'
    } catch {
      return false
    }
  })
  // O brasão é arquivo estático por código IBGE (A6). Sem arquivo, cai na
  // sigla do órgão em vez de um quadrado quebrado.
  const [semBrasao, setSemBrasao] = useState(false)
  const [selo, setSelo] = useState(false)
  const [abertoAqui, setAbertoAqui] = useState(false)
  useEffect(() => { if (!recolherSozinho) setAbertoAqui(false) }, [recolherSozinho])
  const recolhido = recolherSozinho ? !abertoAqui : guardado

  function alternar() {
    if (recolherSozinho) {
      setAbertoAqui(!abertoAqui)
      setTimeout(() => window.dispatchEvent(new Event('resize')), 200)
      return
    }
    const novo = !guardado
    setRecolhido(novo)
    try {
      localStorage.setItem(CHAVE_RECOLHIDO, novo ? '1' : '0')
    } catch {
      /* navegador sem storage: recolhe só nesta visita */
    }
    // O MapLibre só se redimensiona quando a janela muda; a barra mudar de
    // largura não conta. O evento avisa os mapas abertos.
    setTimeout(() => window.dispatchEvent(new Event('resize')), 200)
  }

  // Equipe e Ajustes moram no pé da barra, nessa ordem (Flávio, 03/12: dentro de
  // Ajustes a equipe ficava escondida). Para a coordenação o item se chama
  // "Gerenciar equipe"; para o fiscal, "Equipe", só leitura.
  const principais = itens.filter((i) => i.id !== 'ajustes' && i.id !== 'equipe')
  const equipe = itens.find((i) => i.id === 'equipe')
  const ajustes = itens.find((i) => i.id === 'ajustes')
  const orgao = tenant?.nome ?? 'Fiscalização ambiental municipal'

  const botao = (i: ItemMenu) => (
    <button
      key={i.id}
      className={[tela === i.id ? 'on' : '', i.contador || i.novo ? 'tem-c' : ''].join(' ')}
      data-tour={`nav-${i.id}`}
      aria-current={tela === i.id ? 'page' : undefined}
      onClick={() => aoIr(i.id)}
      title={recolhido ? i.texto : undefined}
    >
      <Icone nome={i.icone} />
      <span className="rotulo">{i.texto}</span>
      {!!i.contador && <span className="c">{i.contador}</span>}
      {i.novo && <span className="novo">Novo</span>}
    </button>
  )

  return (
    <nav className={recolhido ? 'b-lado recolhido' : 'b-lado'} aria-label="Navegação principal" data-tour="lado">
      <div className="b-topo">
      <button className="b-marca" onClick={() => aoIr('inicio')} title="Início">
        {/* Marca do kit do Imazon: o nome "iara" aberta, o ícone "ia" recolhida
            (o mesmo do aplicativo e do favicon). */}
        <img className="nome" src="/marca/iara-nome-sobre-verde.svg" alt="Iara" />
        <img className="icone" src="/marca/iara-icone.svg" alt="Iara" />
      </button>
      <button
        data-tour="recolher"
        className="b-recolher"
        onClick={alternar}
        aria-label={recolhido ? 'Mostrar a barra lateral' : 'Recolher a barra lateral'}
        title={recolhido ? 'Mostrar a barra lateral' : 'Recolher a barra lateral'}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {recolhido ? <path d="m9 6 6 6-6 6" /> : <path d="m15 6-6 6 6 6" />}
        </svg>
      </button>
      </div>

      <div className="b-orgao" title={recolhido ? orgao : undefined}>
        <span className="disco">
          {tenant && !semBrasao ? (
            <img key={tenant.cod_municipio_ibge} src={`/brasoes/${tenant.cod_municipio_ibge}.png`} alt={`Brasão de ${orgao}`} onError={() => setSemBrasao(true)} />
          ) : (
            <span className="sigla">{iniciais(orgao.replace(/^SEMMA\s+/i, ''))}</span>
          )}
        </span>
        <span className="txt">
          {/* Seletor só para quem tem mais de um município (Imazon e Moiru).
              Trocar recarrega a página: descarta todo cache do município
              anterior, que é a garantia de não misturar dado de duas SEMMAs. */}
          {tenantsDisponiveis.length > 1 ? (
            <select aria-label="Município" value={tenantsDisponiveis.find((t) => t.ativo)?.id ?? ''} onChange={(e) => aoTrocarTenant(e.target.value)}>
              {tenantsDisponiveis.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nome}
                </option>
              ))}
            </select>
          ) : (
            <b>{orgao.replace(/^SEMMA\s+/i, '')}</b>
          )}
          <span>{/^SEMMA\s/i.test(orgao) ? 'Secretaria de Meio Ambiente' : 'fiscalização ambiental'}</span>
        </span>
      </div>

      <div className="b-nav">{principais.map(botao)}</div>

      <div className="b-baixo">
        <div className="b-nav">
          {equipe && botao(equipe)}
          {ajustes && botao(ajustes)}
          {/* Ajuda logo abaixo de Ajustes (Flávio, 04/12/2026): o manual de uso,
              servido por web/public/ajuda.html. Abre em aba nova, e por isso é
              link e nunca fica aceso como item da tela atual. */}
          <a className="b-externo" href="/ajuda" target="_blank" rel="noreferrer" title={recolhido ? 'Ajuda' : undefined}>
            <Icone nome="livro" />
            <span className="rotulo">Ajuda</span>
            <span className="ext">
              <Icone nome="externo" />
            </span>
          </a>
          <button data-tour="rever" onClick={aoReverTour} title={recolhido ? 'Tour pelo site' : undefined}>
            <Icone nome="ajuda" />
            <span className="rotulo">Tour pelo site</span>
          </button>
        </div>
        <button className="b-selo" onClick={() => setSelo((x) => !x)} aria-expanded={selo} title="Versão beta">
          Versão beta
          {selo && (
            <span className="b-selo-pop" role="note">
              <strong>Versão beta.</strong> A Iara já funciona com os dados reais da secretaria e
              segue evoluindo com o uso de vocês. Os dados ainda não passaram por validação: por
              enquanto, não os use em processos oficiais.
            </span>
          )}
        </button>
        <div className="b-eu">
          <span className="b-avatar" title={recolhido ? `${nome ?? email} · sair pelo menu aberto` : undefined}>
            {iniciais(nome ?? email)}
          </span>
          <span className="quem">
            <b>{nome ?? email}</b>
            {papel === 'coordenador' ? 'coordenação' : papel ?? email}
          </span>
          <button className="sair" onClick={aoSair}>
            sair
          </button>
        </div>
        <p className="b-docs">
          <a href="/termos.html" target="_blank" rel="noreferrer">
            Termos
          </a>
          {' · '}
          <a href="/privacidade.html" target="_blank" rel="noreferrer">
            Privacidade
          </a>
        </p>
      </div>
    </nav>
  )
}
