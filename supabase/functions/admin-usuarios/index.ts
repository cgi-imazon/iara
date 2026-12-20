// Gestão de usuários do tenant, chamada pela tela de Ajustes da web.
//
// É a única superfície do sistema onde o service_role encosta em requisição de
// cliente, então a regra de ouro é: NADA acontece antes de provar que quem
// chama é coordenador ativo, e nenhuma ação alcança outro tenant. O cliente
// nunca escolhe o tenant: ele sai do perfil de quem chamou.
//
// Ações: definir_senha (a própria pessoa, com senha provisória) · listar · criar (nome, email, papel) · desativar (id) · reativar (id) ·
// resetar (id) · remover (id; só quem nunca registrou nada, 0130). Criar e resetar devolvem a senha gerada UMA vez; ela não é
// gravada em lugar nenhum além do Auth. Listar só lê (e-mail, último login,
// último uso do app e se a conta atende vários órgãos).

import { createClient } from 'npm:@supabase/supabase-js@2'
import { VALIDADE_PROVISORIA_HORAS, gerarSenhaProvisoria, senhaDefinitivaValida } from './senha.ts'
import { origemPermitida } from '../_comum/origens.ts'

// Endpoint privilegiado: CORS restrito às origens conhecidas da web, não '*'.
// A lista vem de `_comum/origens.ts` (segredo ORIGENS_PERMITIDAS, ou o padrão).
function cors(req: Request): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origemPermitida(req),
    'Access-Control-Allow-Headers': 'authorization, content-type, apikey, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  }
}

function resposta(req: Request, status: number, corpo: unknown): Response {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { ...cors(req), 'Content-Type': 'application/json' },
  })
}

// Senha gerada pela coordenação é PROVISÓRIA (02/12/2026): simples de ditar,
// vale por 24 h e só serve para a pessoa criar a própria (ver senha.ts e a
// migração 0128, que não deixa a sessão provisória ver nada). A marca vai em
// app_metadata, que só a chave de serviço escreve e que viaja no token.
function marcaProvisoria() {
  const ate = new Date(Date.now() + VALIDADE_PROVISORIA_HORAS * 3600 * 1000).toISOString()
  return { senha_provisoria: true, provisoria_ate: ate }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) })
  if (req.method !== 'POST') return resposta(req, 405, { erro: 'só POST' })

  const url = Deno.env.get('SUPABASE_URL')!
  const servico = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

  // Quem chama: o JWT da sessão vem no Authorization. getUser valida a
  // assinatura no servidor do Auth; token inválido para aqui.
  const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '')
  const { data: quem, error: erroQuem } = await servico.auth.getUser(token)
  if (erroQuem || !quem?.user) return resposta(req, 401, { erro: 'sessão inválida' })

  let corpo: Record<string, unknown>
  try {
    corpo = await req.json()
  } catch {
    return resposta(req, 400, { erro: 'corpo não é JSON' })
  }
  const acao = String(corpo.acao ?? '')

  // A ÚNICA ação que não é da coordenação: a própria pessoa, entrando com a
  // senha provisória, cria a definitiva. Vem antes do portão de propósito.
  // Vencida (24 h), não troca: a coordenação gera outra.
  if (acao === 'definir_senha') {
    const marca = quem.user.app_metadata ?? {}
    if (!marca.senha_provisoria) return resposta(req, 400, { erro: 'esta conta não está com senha provisória' })
    if (!marca.provisoria_ate || new Date(String(marca.provisoria_ate)) < new Date()) {
      return resposta(req, 403, {
        erro: 'a senha provisória venceu. Peça à coordenação da sua secretaria uma senha nova.',
        codigo: 'vencida',
      })
    }
    const senha = String(corpo.senha ?? '')
    const problema = senhaDefinitivaValida(senha)
    if (problema) return resposta(req, 400, { erro: problema })
    const { error } = await servico.auth.admin.updateUserById(quem.user.id, {
      password: senha,
      app_metadata: { senha_provisoria: false, provisoria_ate: null },
    })
    if (error) return resposta(req, 400, { erro: error.message })
    const { data: dono } = await servico.from('perfil').select('tenant_id').eq('id', quem.user.id).single()
    if (dono) {
      await servico.from('auditoria').insert({
        tenant_id: dono.tenant_id, autor_id: quem.user.id, acao: 'edicao', entidade: 'usuario',
        entidade_id: quem.user.id, detalhe: { acao: 'definir_senha', origem: 'admin-usuarios' },
      })
    }
    return resposta(req, 200, { ok: true })
  }

  const { data: perfilQuem } = await servico
    .from('perfil')
    .select('tenant_id, papel, ativo')
    .eq('id', quem.user.id)
    .single()
  if (!perfilQuem || perfilQuem.papel !== 'coordenador' || !perfilQuem.ativo) {
    return resposta(req, 403, { erro: 'só coordenação ativa gerencia usuários' })
  }
  const tenantId = perfilQuem.tenant_id

  // Toda ação deixa rastro em `auditoria` (revisão de 20/10/2026, FN-02): a
  // política de privacidade promete "acesso administrativo registrado", e
  // até aqui criar, desativar e trocar senha não deixavam nada. A senha gerada
  // NUNCA entra no detalhe.
  const auditar = async (acao: 'criacao' | 'edicao', alvo: string, detalhe: Record<string, unknown>) => {
    await servico.from('auditoria').insert({
      tenant_id: tenantId, autor_id: quem.user.id, acao, entidade: 'usuario', entidade_id: alvo,
      detalhe: { ...detalhe, origem: 'admin-usuarios' },
    })
  }

  // O que a lista de Equipe não acha sozinha: o e-mail vive em auth.users,
  // fora do alcance da RLS, e o uso do app está em evento_uso, que só a Moiru
  // lê (0079). Só leitura, só do órgão de quem chama, e só para a coordenação
  // (o portão acima). O "último uso do app" é o evento mais recente que o
  // aparelho mandou NESTE órgão: o app junta os eventos offline e sobe com a
  // fila, então o horário é o do aparelho, e não o da chegada. O "último
  // login" do Auth não serve para isso: o app entra uma vez e fica semanas sem
  // pedir senha.
  if (acao === 'listar') {
    const { data: vinculos, error: erroVinculos } = await servico
      .from('perfil_tenant')
      .select('perfil_id')
      .eq('tenant_id', tenantId)
    if (erroVinculos) return resposta(req, 500, { erro: erroVinculos.message })
    const ids = (vinculos ?? []).map((v) => v.perfil_id as string)

    // Conta que atende vários órgãos não se administra daqui (ver o portão
    // das ações com alvo); a tela precisa saber antes do clique.
    const { data: acessos } = await servico.from('perfil_tenant').select('perfil_id').in('perfil_id', ids)
    const quantos = new Map<string, number>()
    for (const a of acessos ?? []) quantos.set(a.perfil_id, (quantos.get(a.perfil_id) ?? 0) + 1)

    // Uma consulta por pessoa, e não listUsers: listar o Auth inteiro falha
    // ("Database error finding users") se QUALQUER conta do projeto, de
    // qualquer órgão, tiver sido criada por SQL com coluna de token nula.
    // Assim a falha fica restrita à pessoa, que aparece sem e-mail.
    const pessoas = await Promise.all(
      ids.map(async (id) => {
        const { data: ultimo } = await servico
          .from('evento_uso')
          .select('criado_em')
          .eq('tenant_id', tenantId)
          .eq('usuario_id', id)
          .eq('origem', 'app')
          .order('criado_em', { ascending: false })
          .limit(1)
        const { data: doAuth } = await servico.auth.admin.getUserById(id)
        const u = doAuth?.user
        // Remover só vale para quem nunca registrou nada (0130); o resto se desativa.
        const { data: temRegistro } = await servico.rpc('conta_tem_registro', { p_id: id })
        return {
          id,
          email: u?.email ?? null,
          ultimo_login: u?.last_sign_in_at ?? null,
          ultimo_uso_app: ultimo?.[0]?.criado_em ?? null,
          provisoria_ate: u?.app_metadata?.senha_provisoria ? (u.app_metadata.provisoria_ate ?? null) : null,
          varios_orgaos: (quantos.get(id) ?? 0) > 1,
          removivel: temRegistro === false && id !== quem.user.id,
        }
      }),
    )
    return resposta(req, 200, { ok: true, pessoas })
  }

  if (acao === 'criar') {
    const nome = String(corpo.nome ?? '').trim()
    const email = String(corpo.email ?? '').trim().toLowerCase()
    const papel = String(corpo.papel ?? 'fiscal')
    if (!nome || !email.includes('@') || !['fiscal', 'coordenador'].includes(papel)) {
      return resposta(req, 400, { erro: 'preciso de nome, e-mail válido e papel fiscal ou coordenador' })
    }
    const senha = gerarSenhaProvisoria()
    const marca = marcaProvisoria()
    const { data: criado, error: erroCriar } = await servico.auth.admin.createUser({
      email,
      password: senha,
      email_confirm: true,
      app_metadata: marca,
    })
    if (erroCriar || !criado?.user) {
      return resposta(req, 409, { erro: `não criou: ${erroCriar?.message ?? 'conta já existe?'}` })
    }
    const { error: erroPerfil } = await servico.from('perfil').insert({
      id: criado.user.id,
      tenant_id: tenantId,
      nome,
      papel,
    })
    if (erroPerfil) {
      // Sem perfil a conta é um zumbi que loga e não vê nada; desfaz.
      await servico.auth.admin.deleteUser(criado.user.id)
      return resposta(req, 500, { erro: `perfil falhou: ${erroPerfil.message}` })
    }
    await auditar('criacao', criado.user.id, { papel })
    return resposta(req, 200, { ok: true, id: criado.user.id, senha, ate: marca.provisoria_ate })
  }

  // As demais ações têm alvo; o alvo TEM que ser do mesmo tenant.
  const alvoId = String(corpo.id ?? '')
  if (!alvoId) return resposta(req, 400, { erro: 'faltou o id do usuário' })
  const { data: alvo } = await servico
    .from('perfil')
    .select('id, tenant_id, papel')
    .eq('id', alvoId)
    .single()
  if (!alvo || alvo.tenant_id !== tenantId) {
    return resposta(req, 404, { erro: 'usuário não encontrado neste município' })
  }
  // Conta que enxerga mais de um município (suporte da Moiru) não é da
  // secretaria: trocar a senha dela daria a quem pediu o acesso a todos os
  // municípios da conta. Quem cuida dessas contas é a própria Moiru.
  const { count: acessos } = await servico
    .from('perfil_tenant')
    .select('tenant_id', { count: 'exact', head: true })
    .eq('perfil_id', alvoId)
  if ((acessos ?? 0) > 1) {
    return resposta(req, 403, { erro: 'esta conta atende vários municípios e é administrada pela equipe da Iara' })
  }

  if (acao === 'desativar') {
    if (alvoId === quem.user.id) return resposta(req, 400, { erro: 'não dá para desativar a si mesmo' })
    // ban no Auth + ativo=false no perfil. O ban impede entrar de novo e
    // renovar; o ativo=false vale NA HORA, porque desde a 0128 `meu_tenant()`
    // responde "nenhum órgão" a quem está desativado, mesmo com o token que a
    // pessoa já tinha (antes sobrava até uma hora).
    const { error } = await servico.auth.admin.updateUserById(alvoId, { ban_duration: '876000h' })
    if (error) return resposta(req, 500, { erro: error.message })
    const { error: erroPerfil } = await servico.from('perfil').update({ ativo: false }).eq('id', alvoId)
    if (erroPerfil) return resposta(req, 500, { erro: `conta banida, mas perfil não atualizou: ${erroPerfil.message}` })
    await auditar('edicao', alvoId, { acao: 'desativar' })
    return resposta(req, 200, { ok: true })
  }

  if (acao === 'reativar') {
    const { error } = await servico.auth.admin.updateUserById(alvoId, { ban_duration: 'none' })
    if (error) return resposta(req, 500, { erro: error.message })
    const { error: erroPerfil } = await servico.from('perfil').update({ ativo: true }).eq('id', alvoId)
    if (erroPerfil) return resposta(req, 500, { erro: `ban removido, mas perfil não atualizou: ${erroPerfil.message}` })
    await auditar('edicao', alvoId, { acao: 'reativar' })
    return resposta(req, 200, { ok: true })
  }

  // Remover: só quem nunca registrou nada (o banco confere de novo, na mesma
  // transação que apaga). Quem já trabalhou se desativa: o histórico precisa
  // dizer quem fez. Nome e e-mail vão para a auditoria, que é o que sobra.
  if (acao === 'remover') {
    if (alvoId === quem.user.id) return resposta(req, 400, { erro: 'não dá para remover a si mesmo' })
    const [{ data: doAuth }, { data: doPerfil }] = await Promise.all([
      servico.auth.admin.getUserById(alvoId),
      servico.from('perfil').select('nome').eq('id', alvoId).single(),
    ])
    const { error } = await servico.rpc('remover_conta_sem_registro', { p_id: alvoId })
    if (error) return resposta(req, 409, { erro: error.message })
    await servico.from('auditoria').insert({
      tenant_id: tenantId, autor_id: quem.user.id, acao: 'exclusao', entidade: 'usuario', entidade_id: alvoId,
      detalhe: { acao: 'remover', nome: doPerfil?.nome ?? null, email: doAuth?.user?.email ?? null, origem: 'admin-usuarios' },
    })
    return resposta(req, 200, { ok: true })
  }

  if (acao === 'resetar') {
    const senha = gerarSenhaProvisoria()
    const marca = marcaProvisoria()
    const { error } = await servico.auth.admin.updateUserById(alvoId, { password: senha, app_metadata: marca })
    if (error) return resposta(req, 500, { erro: error.message })
    await auditar('edicao', alvoId, { acao: 'resetar_senha' })
    return resposta(req, 200, { ok: true, senha, ate: marca.provisoria_ate })
  }

  return resposta(req, 400, { erro: `ação desconhecida: ${acao}` })
})
