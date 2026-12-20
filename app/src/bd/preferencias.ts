// Preferências deste aparelho: a sede da secretaria e a foto do agente.
//
// Não entram na fila de sincronização de propósito. A sede é configuração de
// quem opera o aparelho (o mesmo celular pode rodar em outra base amanhã) e a
// foto do agente é dado pessoal: enquanto não houver decisão sobre onde ela
// mora no servidor, ela não sai daqui.
import { BancoLocal, obterBanco } from './conexao';

export interface Sede {
  // rótulo que o fiscal escreve; pode existir sozinho, antes da coordenada
  endereco: string;
  lat: number | null;
  lon: number | null;
  // como a coordenada chegou: pelo GPS do aparelho ou pelo endereço digitado
  origem: 'gps' | 'endereco' | null;
}

const CHAVE_SEDE = 'sede';
const CHAVE_FOTO = 'foto_agente';

async function ler(chave: string, banco?: BancoLocal): Promise<string | null> {
  const db = banco ?? (await obterBanco());
  const linha = await db.getFirstAsync<{ valor: string }>(
    'SELECT valor FROM preferencia WHERE chave = ?',
    [chave]
  );
  return linha?.valor ?? null;
}

async function gravar(chave: string, valor: string, banco?: BancoLocal): Promise<void> {
  const db = banco ?? (await obterBanco());
  await db.runAsync(
    'INSERT INTO preferencia (chave, valor, atualizado_em) VALUES (?, ?, ?) ' +
      'ON CONFLICT (chave) DO UPDATE SET valor = excluded.valor, atualizado_em = excluded.atualizado_em',
    [chave, valor, new Date().toISOString()]
  );
}

async function apagar(chave: string, banco?: BancoLocal): Promise<void> {
  const db = banco ?? (await obterBanco());
  await db.runAsync('DELETE FROM preferencia WHERE chave = ?', [chave]);
}

export async function obterSede(banco?: BancoLocal): Promise<Sede | null> {
  const bruto = await ler(CHAVE_SEDE, banco);
  if (!bruto) return null;
  try {
    return JSON.parse(bruto) as Sede;
  } catch {
    return null;
  }
}

export async function salvarSede(sede: Sede, banco?: BancoLocal): Promise<void> {
  await gravar(CHAVE_SEDE, JSON.stringify(sede), banco);
}

export async function apagarSede(banco?: BancoLocal): Promise<void> {
  await apagar(CHAVE_SEDE, banco);
}

// A sede só serve para filtrar por distância depois que tem coordenada. Só
// endereço escrito não basta: é por isso que o filtro fica esmaecido até aqui
// devolver true.
export function sedeLocalizada(sede: Sede | null): boolean {
  return sede?.lat != null && sede?.lon != null;
}

export async function obterFotoAgente(banco?: BancoLocal): Promise<string | null> {
  return ler(CHAVE_FOTO, banco);
}

export async function salvarFotoAgente(uri: string, banco?: BancoLocal): Promise<void> {
  await gravar(CHAVE_FOTO, uri, banco);
}

export async function apagarFotoAgente(banco?: BancoLocal): Promise<void> {
  await apagar(CHAVE_FOTO, banco);
}

// Tenants que o usuário pode olhar (RPC meus_tenants, 0066). Guardados aqui
// para a tela de Ajustes mostrar o município ativo sem rede; a troca em si
// sempre exige rede, porque quem recorta é o servidor.
export interface TenantDisponivel {
  id: string;
  nome: string;
  slug: string;
  cod_municipio_ibge: string;
  ativo: boolean;
}

const CHAVE_TENANTS = 'meus_tenants';

export async function obterTenants(banco?: BancoLocal): Promise<TenantDisponivel[]> {
  const bruto = await ler(CHAVE_TENANTS, banco);
  if (!bruto) return [];
  try {
    return JSON.parse(bruto) as TenantDisponivel[];
  } catch {
    return [];
  }
}

export async function salvarTenants(
  tenants: TenantDisponivel[],
  banco?: BancoLocal
): Promise<void> {
  await gravar(CHAVE_TENANTS, JSON.stringify(tenants), banco);
}

// ---------------------------------------------------------------- onboarding
//
// O aplicativo não tem tela de boas-vindas: quem ensina é a própria tela vazia,
// e três dicas curtas aparecem no momento em que decidem alguma coisa. O que
// precisa ser lembrado é só o que já foi visto, e isso é preferência DESTE
// aparelho: não entra na fila nem sobe para o servidor.
export interface EstadoOnboarding {
  /** dicas já dispensadas, na ordem em que foram vistas */
  vistas: string[];
  /** o fiscal pediu para parar de mostrar dicas */
  pulou: boolean;
  /** o convite para baixar o mapa, na lista vazia, foi dispensado */
  conviteMapaDispensado: boolean;
}

const CHAVE_ONBOARDING = 'onboarding';

const VAZIO: EstadoOnboarding = { vistas: [], pulou: false, conviteMapaDispensado: false };

export async function obterOnboarding(banco?: BancoLocal): Promise<EstadoOnboarding> {
  const bruto = await ler(CHAVE_ONBOARDING, banco);
  if (!bruto) return VAZIO;
  try {
    const lido = JSON.parse(bruto) as Partial<EstadoOnboarding>;
    return {
      vistas: Array.isArray(lido.vistas) ? lido.vistas : [],
      pulou: lido.pulou === true,
      conviteMapaDispensado: lido.conviteMapaDispensado === true,
    };
  } catch {
    return VAZIO;
  }
}

export async function salvarOnboarding(
  estado: EstadoOnboarding,
  banco?: BancoLocal
): Promise<void> {
  await gravar(CHAVE_ONBOARDING, JSON.stringify(estado), banco);
}

// Quantas vezes um aviso de orientação já apareceu NESTE aparelho (03/12/2026):
// "Salvo automaticamente" ensina uma coisa, e depois da quinta vez só enche.
// Conta por aparelho, como as dicas do onboarding; não sobe.
export async function contarAviso(chave: string, banco?: BancoLocal): Promise<number> {
  return Number((await ler(`aviso:${chave}`, banco)) ?? 0) || 0;
}

export async function somarAviso(chave: string, banco?: BancoLocal): Promise<number> {
  const n = (await contarAviso(chave, banco)) + 1;
  await gravar(`aviso:${chave}`, String(n), banco);
  return n;
}
