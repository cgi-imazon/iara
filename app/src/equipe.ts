// Nome, matrícula e senha: as três coisas do agente que vivem no SERVIDOR.
//
// ⚠ NADA AQUI FUNCIONA OFFLINE, e isso não é defeito a esconder. Senha mora no
// Auth; nome e matrícula moram no `perfil`, e o aparelho não tem fila para
// eles. A tela diz "precisa de sinal" antes do toque, em vez de falhar depois.
//
// Por que não passa por `aplicar_mutacoes`: aquela porta serve as tabelas de
// OPERAÇÃO (o que o fiscal registra em campo), com dedup e última-gravação-vence
// pelo relógio do aparelho. Perfil não é operação, não se edita offline e não
// tem conflito para resolver. O que protege aqui é o grant de coluna da 0101,
// que alcança `nome` e `matricula` e mais nada: `papel`, `ativo` e `tenant_id`
// continuam só na Edge Function, senão um agente se promoveria a coordenador.
import { erroDoAuth } from './regraSenha';
import { guardarSessao, type Sessao } from './sessao';
import { supabase } from './supabase';

export interface PessoaDaEquipe {
  id: string;
  nome: string;
  papel: string;
  ativo: boolean;
}

/** Corrige nome e matrícula do próprio agente. Devolve a sessão já regravada. */
export async function salvarMeusDados(
  sessao: Sessao,
  nome: string,
  matricula: string
): Promise<Sessao> {
  const { error } = await supabase
    .from('perfil')
    .update({ nome, matricula: matricula === '' ? null : matricula })
    .eq('id', sessao.usuarioId);
  if (error) throw new Error(error.message);

  const atualizada: Sessao = { ...sessao, nome, matricula: matricula === '' ? null : matricula };
  await guardarSessao(atualizada);
  return atualizada;
}

/** Troca a senha do próprio usuário. */
export async function trocarMinhaSenha(nova: string): Promise<void> {
  const { error } = await supabase.auth.updateUser({ password: nova });
  if (error) throw new Error(erroDoAuth(error.message));
}

/** Todo mundo da secretaria. A RLS recorta ao tenant da sessão sozinha. */
export async function listarEquipe(): Promise<PessoaDaEquipe[]> {
  const { data, error } = await supabase
    .from('perfil')
    .select('id, nome, papel, ativo')
    .order('nome');
  if (error) throw new Error(error.message);
  return (data ?? []) as PessoaDaEquipe[];
}

// Toda ação de equipe passa pela Edge Function `admin-usuarios`, que confere no
// servidor que quem chama é coordenação ATIVA e que o alvo é do mesmo órgão; o
// cliente só transporta. O corpo da resposta de erro traz a frase real; o
// `error` do supabase-js só diz que houve falha.
async function chamarAdmin(corpo: Record<string, unknown>): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.functions.invoke('admin-usuarios', { body: corpo });
  if (error) {
    let detalhe: { erro?: string } | undefined;
    try {
      detalhe = await (error as { context?: Response }).context?.json();
    } catch {
      detalhe = undefined;
    }
    const texto = detalhe?.erro ?? error.message ?? 'falha na chamada';
    throw new Error(
      texto.charAt(0).toUpperCase() + texto.slice(1) + (texto.endsWith('.') ? '' : '.')
    );
  }
  return (data ?? {}) as Record<string, unknown>;
}

/** Coordenador gera senha nova (provisória, 24 h) para alguém da própria
 *  secretaria. Volta UMA VEZ e não fica guardada - o coordenador entrega. */
export async function redefinirSenhaDe(perfilId: string): Promise<string> {
  const r = await chamarAdmin({ acao: 'resetar', id: perfilId });
  const senha = typeof r.senha === 'string' ? r.senha : null;
  if (!senha) throw new Error('O servidor não devolveu a senha.');
  return senha;
}

/** O que só a função sabe de cada pessoa: e-mail, se a senha ainda é
 *  provisória e se a conta pode ser removida (nunca registrou nada, 0130). */
export interface DetalheDaPessoa {
  id: string;
  email: string | null;
  provisoria_ate: string | null;
  varios_orgaos: boolean;
  removivel?: boolean;
}

export async function detalhesDaEquipe(): Promise<DetalheDaPessoa[]> {
  const r = await chamarAdmin({ acao: 'listar' });
  return Array.isArray(r.pessoas) ? (r.pessoas as DetalheDaPessoa[]) : [];
}

export async function desativarPessoa(perfilId: string): Promise<void> {
  await chamarAdmin({ acao: 'desativar', id: perfilId });
}

export async function reativarPessoa(perfilId: string): Promise<void> {
  await chamarAdmin({ acao: 'reativar', id: perfilId });
}

/** Só para quem nunca registrou nada; quem já trabalhou se desativa. */
export async function removerPessoa(perfilId: string): Promise<void> {
  await chamarAdmin({ acao: 'remover', id: perfilId });
}

/** Cria o acesso de alguém na secretaria de quem chama. Devolve a senha
 *  provisória (24 h), que aparece UMA vez para a coordenação repassar. */
export async function criarAcesso(
  nome: string,
  email: string,
  papel: 'fiscal' | 'coordenador'
): Promise<string> {
  const r = await chamarAdmin({ acao: 'criar', nome: nome.trim(), email: email.trim(), papel });
  const senha = typeof r.senha === 'string' ? r.senha : null;
  if (!senha) throw new Error('O servidor não devolveu a senha.');
  return senha;
}
