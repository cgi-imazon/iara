// Sessão do fiscal: entra uma vez com rede e o aplicativo funciona por semanas
// sem ela. Portado do FastAPI para o Supabase Auth em 14/08/2026.
//
// A armadilha que este arquivo resolve: o token de acesso do Supabase vive uma
// hora e o refresh só acontece com rede. Se a identidade do usuário dependesse
// do token, o aplicativo abriria "deslogado" no segundo dia de campo, que é
// exatamente o cenário de uso. Então separamos duas coisas:
//
//   - a IDENTIDADE (quem é, de que órgão, que papel) fica em cache próprio no
//     armazenamento seguro e é o que a interface usa. Não expira.
//   - o TOKEN fica com o supabase-js, que o renova sozinho quando houver rede.
//     Ele só é necessário na hora de sincronizar, e sincronizar já exige rede.
//
// Sair é a única coisa que apaga a identidade.
import * as SecureStore from 'expo-secure-store';

import { adotarSemDono, definirDono } from './bd/dono';
import { supabase } from './supabase';

const CHAVE_IDENTIDADE = 'sumauma.identidade';

// Credencial errada: a tela de entrada marca os dois campos quando vê esta frase.
export const ERRO_CREDENCIAL = 'E-mail ou senha incorretos.';

export interface Sessao {
  usuarioId: string;
  nome: string;
  papel: string;
  tenantId: string;
  orgaoSlug: string | null;
  orgaoNome: string | null;
  // Os dois entraram em 19/09, para o documento lavrado. A matrícula sai
  // impressa na linha de assinatura dos QUATRO talões de Tailândia, e o código
  // do município é o que diz por qual modelo o documento foi gerado.
  //
  // ⚠ Opcionais porque a identidade em cache NÃO expira (é o que faz o segundo
  // dia de campo funcionar sem rede): quem entrou antes desta versão tem a
  // sessão gravada sem eles até o próximo login.
  matricula?: string | null;
  codMunicipioIbge?: string | null;
}

export async function entrar(email: string, senha: string): Promise<Sessao> {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password: senha,
  });

  if (error) {
    // erro de rede e credencial errada pedem mensagens diferentes: a primeira
    // se resolve procurando sinal, a segunda não
    if (semRede(error)) {
      throw new Error('Sem conexão com o servidor. O primeiro acesso precisa de rede.');
    }
    throw new Error(ERRO_CREDENCIAL);
  }
  if (!data.user) throw new Error('Não foi possível entrar. Tente de novo.');

  // Senha que a coordenação gerou: a sessão existe, mas a 0128 não deixa ela
  // ver nada. A identidade NÃO vai para o cache (ela não expira, e o aparelho
  // abriria "logado" numa conta que não vê nada); a tela pede a senha nova.
  const marca = (data.user as { app_metadata?: Record<string, unknown> }).app_metadata ?? {};
  if (marca.senha_provisoria) {
    const ate = typeof marca.provisoria_ate === 'string' ? marca.provisoria_ate : null;
    throw new SenhaProvisoria(email.trim(), ate);
  }

  const sessao = await buscarIdentidade(data.user.id);
  await SecureStore.setItemAsync(CHAVE_IDENTIDADE, JSON.stringify(sessao));
  await assumirAparelho(sessao.usuarioId);
  return sessao;
}

// O que está no aparelho passa a ser lido e enviado em nome de quem entrou
// (bd/dono.ts). O que já existia sem dono, de antes desta versão, é dele.
async function assumirAparelho(usuarioId: string): Promise<void> {
  definirDono(usuarioId);
  await adotarSemDono(usuarioId).catch(() => undefined);
}

/** Entrou com a senha provisória (24 h) que a coordenação gerou. */
export class SenhaProvisoria extends Error {
  readonly vencida: boolean;
  constructor(
    readonly email: string,
    readonly ate: string | null
  ) {
    super('Crie sua senha antes de começar.');
    this.name = 'SenhaProvisoria';
    this.vencida = !ate || new Date(ate) < new Date();
  }
}

export const ERRO_PROVISORIA_VENCIDA =
  'A senha provisória venceu. Peça à coordenação da sua secretaria uma senha nova.';

// Troca a senha provisória pela definitiva e entra. Quem tira a marca é a
// `admin-usuarios` (ação `definir_senha`), que confere a validade no servidor.
// Trocar a senha encerra TODAS as sessões da conta, inclusive a provisória: por
// isso entra de novo, agora com a senha nova, e o token já vem sem a marca.
export async function criarSenhaDefinitiva(email: string, nova: string): Promise<Sessao> {
  const { error } = await supabase.functions.invoke('admin-usuarios', {
    body: { acao: 'definir_senha', senha: nova },
  });
  if (error) {
    if (semRede(error))
      throw new Error('Sem conexão com o servidor. Procure sinal e tente de novo.');
    // O corpo da resposta tem a mensagem real; o `error` do supabase-js só diz
    // que a chamada falhou.
    let detalhe: { erro?: string; codigo?: string } | undefined;
    try {
      detalhe = await (error as { context?: Response }).context?.json();
    } catch {
      detalhe = undefined;
    }
    if (detalhe?.codigo === 'vencida') throw new Error(ERRO_PROVISORIA_VENCIDA);
    const texto = detalhe?.erro ?? 'Não foi possível criar a senha. Tente de novo.';
    throw new Error(
      texto.charAt(0).toUpperCase() + texto.slice(1) + (texto.endsWith('.') ? '' : '.')
    );
  }
  return entrar(email, nova);
}

// Lê a identidade do cache local. É o que a interface chama no boot, e por isso
// nunca toca a rede.
export async function carregarSessao(): Promise<Sessao | null> {
  const bruto = await SecureStore.getItemAsync(CHAVE_IDENTIDADE);
  if (!bruto) {
    definirDono(null);
    return null;
  }
  try {
    const sessao = JSON.parse(bruto) as Sessao;
    // sem rede também: dono é identidade local, não depende do token
    await assumirAparelho(sessao.usuarioId);
    return sessao;
  } catch {
    return null;
  }
}

/** Regrava a identidade em cache depois que o agente corrige nome ou matrícula.
 *  A identidade NÃO expira de propósito (é o que faz o segundo dia de campo
 *  funcionar sem rede), então ela não se corrige sozinha: quem muda, regrava. */
export async function guardarSessao(sessao: Sessao): Promise<void> {
  await SecureStore.setItemAsync(CHAVE_IDENTIDADE, JSON.stringify(sessao));
}

// Sair NÃO apaga o que está no aparelho: o que não subiu fica guardado, com
// dono, e sobe quando a pessoa entrar de novo. Quem entra depois não vê nem
// envia nada disso (bd/dono.ts). A tela avisa antes, se houver pendência.
export async function sair(): Promise<void> {
  definirDono(null);
  await SecureStore.deleteItemAsync(CHAVE_IDENTIDADE).catch(() => undefined);
  await supabase.auth.signOut().catch(() => undefined);
}

// Confirma que a sessão ainda vale, quando houver rede. Devolve null se a conta
// foi desativada ou o refresh venceu; nesse caso a identidade local é apagada.
// Falha de rede NÃO derruba a sessão: sem sinal é o estado normal em campo.
export async function revalidarSessao(): Promise<Sessao | null> {
  const local = await carregarSessao();
  if (!local) return null;

  const { data, error } = await supabase.auth.getSession();
  if (error) return local; // provavelmente sem rede
  if (!data.session) {
    await sair();
    return null;
  }

  try {
    const atualizada = await buscarIdentidade(data.session.user.id);
    await SecureStore.setItemAsync(CHAVE_IDENTIDADE, JSON.stringify(atualizada));
    return atualizada;
  } catch (e) {
    // O servidor RESPONDEU que a conta foi desativada (desde a 0128 ela não vê
    // nem grava mais nada): ficar com cara de logado só faria a fila falhar
    // em silêncio. Qualquer outra falha é rede, e a sessão local fica.
    if (e instanceof ContaDesativada) {
      await sair();
      return null;
    }
    return local;
  }
}

export type EstadoDoToken = 'valido' | 'sem_rede' | 'expirado';

// Em que pé está o token do Supabase, que é o que autoriza a sincronização.
//
// Existe por causa de um erro que custou uma tarde de campo em 23/08: a fila
// voltava com `permission denied for function aplicar_mutacoes`, que parece
// problema de permissão no banco e não é. Sem token, o PostgREST atende como
// `anon`, e `anon` não executa a função (nem deve). O aplicativo continuava
// "logado" porque a IDENTIDADE fica em cache próprio e não expira, de
// propósito: é o que faz o segundo dia de campo funcionar sem rede.
//
// As três respostas pedem condutas diferentes, e é por isso que não devolve
// booleano: sem rede a fila espera (nada falhou), expirado o fiscal precisa
// entrar de novo, e só 'valido' autoriza tentar.
export async function estadoDoToken(): Promise<EstadoDoToken> {
  const { data, error } = await supabase.auth.getSession();
  if (data?.session) return 'valido';
  if (error && semRede(error)) return 'sem_rede';

  // sem sessão em memória: pode ser refresh vencido ou só falta de rede na
  // hora de renovar. Tentar renovar é o que separa os dois casos.
  const renovada = await supabase.auth.refreshSession();
  if (renovada.data?.session) return 'valido';
  if (renovada.error && semRede(renovada.error)) return 'sem_rede';
  return 'expirado';
}

// Token para a sincronização. Só faz sentido com rede; devolve null sem ela.
export async function tokenAtual(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

// Perfil e órgão vêm do banco, com a RLS filtrando pelo tenant do próprio
// usuário. Uma consulta só, no login e na revalidação.
async function buscarIdentidade(usuarioId: string): Promise<Sessao> {
  const { data, error } = await supabase
    .from('perfil')
    .select(
      'id, nome, papel, ativo, matricula, tenant_id, tenant:tenant_id (slug, nome, cod_municipio_ibge)'
    )
    .eq('id', usuarioId)
    .single();

  if (error || !data) throw new Error('Conta sem perfil neste órgão. Fale com a coordenação.');
  if (!data.ativo) throw new ContaDesativada();

  // O tenant do perfil é o de origem; o que vale para gravar e para a pasta do
  // Storage é o ATIVO, que Imazon e Moiru trocam em Ajustes. Até 24/08 a
  // identidade ignorava a troca: o cabeçalho dizia "Paragominas", o sync
  // carimbava Ulianópolis e a foto ia para a pasta errada (política negava).
  const ativo = await tenantAtivo();
  const orgao = ativo ?? (data.tenant as unknown as { slug: string; nome: string } | null);
  return {
    usuarioId: data.id,
    nome: data.nome,
    papel: data.papel,
    tenantId: ativo?.id ?? data.tenant_id,
    orgaoSlug: orgao?.slug ?? null,
    orgaoNome: orgao?.nome ?? null,
    matricula: (data as { matricula?: string | null }).matricula ?? null,
    codMunicipioIbge:
      (data.tenant as unknown as { cod_municipio_ibge?: string | null } | null)
        ?.cod_municipio_ibge ?? null,
  };
}

async function tenantAtivo(): Promise<{ id: string; slug: string; nome: string } | null> {
  const { data, error } = await supabase.rpc('meus_tenants');
  if (error || !Array.isArray(data)) return null;
  return (
    (data as { id: string; slug: string; nome: string; ativo: boolean }[]).find((t) => t.ativo) ??
    null
  );
}

class ContaDesativada extends Error {
  constructor() {
    super('Esta conta foi desativada. Fale com a coordenação.');
    this.name = 'ContaDesativada';
  }
}

function semRede(erro: { message?: string; status?: number }): boolean {
  if (erro.status === 0 || erro.status === undefined) return true;
  const m = (erro.message ?? '').toLowerCase();
  return m.includes('network') || m.includes('fetch');
}
