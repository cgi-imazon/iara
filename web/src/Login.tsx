// Tela de entrada da Iara (13/11/2026): o mapa de Altamira com o degradê verde
// da apresentação, a assinatura do kit do Imazon e duas abas, "Entrar" e
// "Solicitar acesso". A segunda é para quem chegou agora e ainda não tem conta:
// manda uma mensagem pelo mesmo serviço do formulário do site (FormSubmit),
// sem tocar no banco.
import { useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { adminUsuarios } from './dados'
import { problemaDaSenha } from './regraSenha'
import { supabase } from './supabase'
import './login.css'

// Para onde vai o pedido de acesso (um endpoint que aceite POST em JSON, como
// o FormSubmit) e quem recebe cópia. Sem endereço, a aba "Solicitar acesso"
// não aparece: numa instalação de uma secretaria só, conta nova se pede ao
// coordenador.
const FORMULARIO_CONTATO = (import.meta.env.VITE_FORMULARIO_CONTATO as string | undefined)?.trim() ?? ''
const COPIA_CONTATO = (import.meta.env.VITE_FORMULARIO_COPIA as string | undefined)?.trim() ?? ''

// Recado opcional no pé da tela de entrada (ex.: troca de nome do sistema).
// Sem texto, não aparece.
const AVISO_LOGIN = (import.meta.env.VITE_AVISO_LOGIN as string | undefined)?.trim() ?? ''

type Aba = 'entrar' | 'pedir'

export function Login() {
  const [aba, setAba] = useState<Aba>('entrar')

  return (
    <div className="login">
      <img className="login-mapa" src="/login/fundo-mapa.jpg" alt="" />
      <div className="login-veu" aria-hidden="true" />
      <main className="login-bloco">
        <h1 className="login-assinatura" aria-label="Iara, Inteligência Artificial para Relatórios Ambientais">
          <img src="/marca/iara-nome-sobre-verde.svg" alt="" />
          <span className="barra" aria-hidden="true" />
          <span className="desc" aria-hidden="true">
            Inteligência Artificial para
            <br />
            Relatórios Ambientais
          </span>
        </h1>
        {!FORMULARIO_CONTATO ? (
          <>
            <Entrar />
            <p className="login-ok">Não tem conta? Peça ao coordenador da sua secretaria.</p>
          </>
        ) : (<>
        <div className="login-abas" role="tablist" aria-label="Entrar ou solicitar acesso">
          <button
            type="button"
            role="tab"
            id="aba-entrar"
            aria-selected={aba === 'entrar'}
            aria-controls="painel-entrar"
            onClick={() => setAba('entrar')}
          >
            Entrar
          </button>
          <button
            type="button"
            role="tab"
            id="aba-pedir"
            aria-selected={aba === 'pedir'}
            aria-controls="painel-pedir"
            onClick={() => setAba('pedir')}
          >
            Solicitar acesso
          </button>
        </div>
        {aba === 'entrar' ? <Entrar /> : <SolicitarAcesso />}
        </>)}
      </main>
      {AVISO_LOGIN && <p className="login-aviso">{AVISO_LOGIN}</p>}
    </div>
  )
}

function Entrar() {
  // Sem e-mail preenchido: a tela é a mesma para as quatro secretarias, e um
  // padrão de Paragominas aqui é a primeira coisa que o fiscal de outro
  // município veria.
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [verSenha, setVerSenha] = useState(false)
  // Um erro só, numa linha embaixo da senha (13/11/2026). `ambos` marca também o
  // e-mail: com credencial errada não dá para saber qual dos dois está errado.
  const [erro, setErro] = useState<{ texto: string; ambos: boolean } | null>(null)
  const [carregando, setCarregando] = useState(false)
  const [esqueci, setEsqueci] = useState(false)
  const campoSenha = useRef<HTMLInputElement>(null)

  async function entrar(evento: React.FormEvent) {
    evento.preventDefault()
    setCarregando(true)
    setErro(null)
    if (!senha) {
      setErro({ texto: 'Digite a senha.', ambos: false })
      setCarregando(false)
      campoSenha.current?.focus()
      return
    }
    const { error } = await supabase.auth.signInWithPassword({ email, password: senha })
    if (error) {
      setErro({ texto: 'E-mail ou senha incorretos.', ambos: true })
      // O foco volta para a senha, que é o que se digita de novo; a mensagem é
      // lida pelo leitor de tela porque a linha tem role="alert".
      campoSenha.current?.select()
    }
    setCarregando(false)
  }

  return (
    <form id="painel-entrar" role="tabpanel" aria-labelledby="aba-entrar" onSubmit={entrar}>
      <label>
        <span>E-mail</span>
        <input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="username"
          className={erro?.ambos ? 'com-erro' : undefined}
          aria-invalid={erro?.ambos ? true : undefined}
          aria-describedby={erro?.ambos ? 'erro-login' : undefined}
        />
      </label>
      <label>
        <span>Senha</span>
        <span className="login-senha">
          <input
            id="senha"
            ref={campoSenha}
            type={verSenha ? 'text' : 'password'}
            className={erro ? 'com-erro' : undefined}
            aria-describedby={erro ? 'erro-login' : undefined}
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            autoComplete="current-password"
            aria-invalid={erro ? true : undefined}
          />
          {/* Mostrar a senha é escolha de quem digita; nasce escondida. */}
          <button
            type="button"
            className="login-olho"
            onClick={() => setVerSenha((v) => !v)}
            aria-label={verSenha ? 'Esconder a senha' : 'Mostrar a senha'}
            aria-pressed={verSenha}
          >
            <Olho aberto={!verSenha} />
          </button>
        </span>
      </label>
      {erro && (
        <p className="login-erro" id="erro-login" role="alert">
          <svg viewBox="0 -960 960 960" width="20" height="20" aria-hidden="true">
            <path
              fill="currentColor"
              d="M480-280q17 0 28.5-11.5T520-320q0-17-11.5-28.5T480-360q-17 0-28.5 11.5T440-320q0 17 11.5 28.5T480-280Zm-40-160h80v-240h-80v240Zm40 360q-83 0-156-31.5T197-197q-54-54-85.5-127T80-480q0-83 31.5-156T197-763q54-54 127-85.5T480-880q83 0 156 31.5T763-763q54 54 85.5 127T880-480q0 83-31.5 156T763-197q-54 54-127 85.5T480-80Z"
            />
          </svg>
          {erro.texto}
        </p>
      )}
      <button type="submit" className="login-principal" disabled={carregando}>
        {carregando ? 'Entrando...' : 'Entrar'}
      </button>
      {/* Sem e-mail de recuperação na E6 (precisa de SMTP, ver
          docs/contas-e-acesso-opcoes.html): a tela diz o caminho que existe. */}
      <button type="button" className="login-esqueci" aria-expanded={esqueci} onClick={() => setEsqueci((v) => !v)}>
        Esqueci minha senha
      </button>
      {esqueci && (
        <p className="login-dica" role="status">
          Peça à coordenação da sua secretaria uma senha nova. Ela gera na hora, pela web ou pelo celular. A senha
          nova vale por 24 horas, e no primeiro acesso você cria a sua.
        </p>
      )}
      {/* Quem entra concorda: a frase é o aceite. Depois do login, os dois
          textos ficam no pé da barra lateral (Lado.tsx). */}
      <p className="aceite">
        Ao entrar, você concorda com os{' '}
        <a href="/termos.html" target="_blank" rel="noreferrer">
          Termos de uso
        </a>{' '}
        e a{' '}
        <a href="/privacidade.html" target="_blank" rel="noreferrer" className="nw">
          Política de privacidade
        </a>
        .
      </p>
    </form>
  )
}

// Primeiro acesso com a senha que a coordenação gerou (provisória, 24 h).
// A sessão já existe, mas a 0128 não deixa ela ver nada: aqui a pessoa cria
// a própria senha, a função tira a marca, e a sessão renovada entra normal.
export function CriarSenha({ sessao }: { sessao: Session }) {
  const ate = String(sessao.user.app_metadata?.provisoria_ate ?? '')
  const [vencida, setVencida] = useState(!ate || new Date(ate) < new Date())
  const [senha, setSenha] = useState('')
  const [confirma, setConfirma] = useState('')
  const [verSenha, setVerSenha] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [salvando, setSalvando] = useState(false)

  async function salvar(evento: React.FormEvent) {
    evento.preventDefault()
    setErro(null)
    const problema = problemaDaSenha(senha, confirma)
    if (problema) return setErro(problema)
    setSalvando(true)
    const r = await adminUsuarios({ acao: 'definir_senha', senha })
    if (r.erro) {
      setSalvando(false)
      if (r.codigo === 'vencida') setVencida(true)
      else setErro(r.erro.charAt(0).toUpperCase() + r.erro.slice(1) + '.')
      return
    }
    // Trocar a senha no Auth encerra TODAS as sessões da conta, inclusive
    // esta (a provisória): renovar falha. Entra de novo com a senha nova; o
    // token vem sem a marca e o App troca esta tela pelo trabalho.
    const { error } = await supabase.auth.signInWithPassword({ email: sessao.user.email ?? '', password: senha })
    if (error) {
      setSalvando(false)
      setErro('Senha criada. Entre de novo com ela.')
      await supabase.auth.signOut()
    }
  }

  return (
    <div className="login">
      <img className="login-mapa" src="/login/fundo-mapa.jpg" alt="" />
      <div className="login-veu" aria-hidden="true" />
      <main className="login-bloco">
        <h1 className="login-assinatura" aria-label="Iara">
          <img src="/marca/iara-nome-sobre-verde.svg" alt="" />
        </h1>
        {vencida ? (
          <div className="login-criar">
            <h2>A senha provisória venceu</h2>
            <p className="login-intro">
              Ela valia por 24 horas. Peça à coordenação da sua secretaria uma senha nova e entre de novo com ela.
            </p>
            <button type="button" className="login-principal" onClick={() => supabase.auth.signOut()}>
              Voltar para a entrada
            </button>
          </div>
        ) : (
          <form className="login-criar" onSubmit={salvar}>
            <h2>Crie sua senha</h2>
            <p className="login-intro">
              Você entrou com a senha provisória que a coordenação gerou. Antes de começar, crie a sua: pelo menos 8
              caracteres, com letra maiúscula, letra minúscula e número. Ela vale para a web e para o aplicativo.
            </p>
            <label>
              <span>Nova senha</span>
              <span className="login-senha">
                <input
                  type={verSenha ? 'text' : 'password'}
                  value={senha}
                  onChange={(e) => setSenha(e.target.value)}
                  autoComplete="new-password"
                  className={erro ? 'com-erro' : undefined}
                  autoFocus
                />
                <button
                  type="button"
                  className="login-olho"
                  onClick={() => setVerSenha((v) => !v)}
                  aria-label={verSenha ? 'Esconder a senha' : 'Mostrar a senha'}
                  aria-pressed={verSenha}
                >
                  <Olho aberto={!verSenha} />
                </button>
              </span>
            </label>
            <label>
              <span>Repita a senha</span>
              <input
                type={verSenha ? 'text' : 'password'}
                value={confirma}
                onChange={(e) => setConfirma(e.target.value)}
                autoComplete="new-password"
                className={erro ? 'com-erro' : undefined}
              />
            </label>
            {erro && (
              <p className="login-erro" role="alert">
                {erro}
              </p>
            )}
            <button type="submit" className="login-principal" disabled={salvando}>
              {salvando ? 'Salvando...' : 'Salvar e entrar'}
            </button>
            <button type="button" className="login-esqueci" onClick={() => supabase.auth.signOut()}>
              Sair
            </button>
          </form>
        )}
      </main>
    </div>
  )
}

function SolicitarAcesso() {
  const [estado, setEstado] = useState<'livre' | 'enviando' | 'enviado' | 'falhou'>('livre')

  async function enviar(evento: React.FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const { _honey: isca, ...dados } = Object.fromEntries(new FormData(evento.currentTarget).entries())
    // Campo escondido que só robô preenche: mostra o sucesso e não envia nada.
    if (isca) {
      setEstado('enviado')
      return
    }
    setEstado('enviando')
    try {
      const resposta = await fetch(FORMULARIO_CONTATO, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          ...dados,
          ...(COPIA_CONTATO ? { _cc: COPIA_CONTATO } : {}),
          _subject: 'Pedido de acesso pela tela de entrada da Iara',
          _template: 'table',
        }),
      })
      setEstado(resposta.ok ? 'enviado' : 'falhou')
    } catch {
      setEstado('falhou')
    }
  }

  if (estado === 'enviado') {
    return (
      <div id="painel-pedir" role="tabpanel" aria-labelledby="aba-pedir">
        <p className="login-ok" role="status">
          Recebemos sua mensagem. A resposta chega por e-mail.
        </p>
      </div>
    )
  }

  return (
    <form id="painel-pedir" role="tabpanel" aria-labelledby="aba-pedir" onSubmit={enviar} className="login-pedir">
      <p className="login-intro">Conte onde você trabalha e conversamos sobre a implantação.</p>
      <input name="_honey" tabIndex={-1} autoComplete="off" aria-hidden="true" style={{ display: 'none' }} />
      <div className="login-dupla">
        <label>
          <span>Nome</span>
          <input name="name" required autoComplete="name" />
        </label>
        <label>
          <span>Órgão ou instituição</span>
          <input name="company" autoComplete="organization" />
        </label>
      </div>
      <label>
        <span>E-mail</span>
        <input name="email" type="email" required autoComplete="email" />
      </label>
      <label>
        <span>Mensagem</span>
        <textarea name="message" rows={3} required />
      </label>
      {estado === 'falhou' && (
        <p className="erro" role="alert">
          A mensagem não saiu. Tente de novo em alguns minutos.
        </p>
      )}
      <button type="submit" className="login-principal" disabled={estado === 'enviando'}>
        {estado === 'enviando' ? 'Enviando...' : 'Enviar mensagem'}
      </button>
    </form>
  )
}

// Ícone de olho (Material Symbols "visibility"/"visibility_off"), em SVG para não
// carregar a fonte de ícones só por causa da tela de entrada.
function Olho({ aberto }: { aberto: boolean }) {
  return aberto ? (
    <svg viewBox="0 -960 960 960" width="22" height="22" aria-hidden="true">
      <path
        fill="currentColor"
        d="M480-320q75 0 127.5-52.5T660-500q0-75-52.5-127.5T480-680q-75 0-127.5 52.5T300-500q0 75 52.5 127.5T480-320Zm0-72q-45 0-76.5-31.5T372-500q0-45 31.5-76.5T480-608q45 0 76.5 31.5T588-500q0 45-31.5 76.5T480-392Zm0 192q-146 0-266-81.5T40-500q54-137 174-218.5T480-800q146 0 266 81.5T920-500q-54 137-174 218.5T480-200Zm0-300Zm0 220q113 0 207.5-59.5T832-500q-50-101-144.5-160.5T480-720q-113 0-207.5 59.5T128-500q50 101 144.5 160.5T480-280Z"
      />
    </svg>
  ) : (
    <svg viewBox="0 -960 960 960" width="22" height="22" aria-hidden="true">
      <path
        fill="currentColor"
        d="m644-428-58-58q9-47-27-88t-93-32l-58-58q17-8 34.5-12t37.5-4q75 0 127.5 52.5T660-500q0 20-4 37.5T644-428Zm128 126-58-56q38-29 67.5-63.5T832-500q-50-101-143.5-160.5T480-720q-29 0-57 4t-55 12l-62-62q41-17 84-25.5t90-8.5q151 0 269 83.5T920-500q-23 59-60.5 109.5T772-302Zm20 246L624-222q-35 11-70.5 16.5T480-200q-151 0-269-83.5T40-500q21-53 53-98.5t73-81.5L56-792l56-56 736 736-56 56ZM222-624q-29 26-53 57t-41 67q50 101 143.5 160.5T480-280q20 0 39-2.5t39-5.5l-36-38q-11 3-21 4.5t-21 1.5q-75 0-127.5-52.5T300-500q0-11 1.5-21t4.5-21l-84-82Zm319 93Zm-151 75Z"
      />
    </svg>
  )
}
