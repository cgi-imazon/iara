// Tenants do usuário (migração 0066). Fiscal e coordenador têm um só e nunca
// veem esta escolha; Imazon e Moiru têm os quatro municípios e trocam por
// aqui. A lista fica em cache na tabela preferencia para Ajustes funcionar sem
// rede; a troca em si só acontece com rede, porque quem recorta é o servidor.
import {
  obterTenants,
  salvarTenants,
  type TenantDisponivel,
} from './bd/preferencias';
import { apagarAlertasCache } from './mapa/alertas';
import { apagarRecorteCache } from './mapa/recorte';
import { apagarSatelite } from './mapa/satelite';
import { emitir } from './eventos';
import { semRede } from './rede';
import { revalidarSessao } from './sessao';
import { supabase } from './supabase';

export type { TenantDisponivel };

// Busca a lista no servidor e atualiza o cache. Sem rede devolve o cache.
export async function sincronizarTenants(): Promise<TenantDisponivel[]> {
  const { data, error } = await supabase.rpc('meus_tenants');
  if (error) {
    if (semRede(error)) return obterTenants();
    throw new Error(error.message);
  }
  const lista = (data ?? []) as TenantDisponivel[];
  await salvarTenants(lista);
  return lista;
}

// Troca o tenant ativo e descarta tudo que o mapa guardou: recorte, alertas e
// satélite eram do município anterior e mostrariam o lugar errado.
export async function escolherTenant(id: string): Promise<TenantDisponivel[]> {
  const { error } = await supabase.rpc('escolher_tenant', { p_tenant_id: id });
  if (error) {
    throw new Error(
      semRede(error)
        ? 'Sem rede. Trocar de município precisa de sinal.'
        : error.message,
    );
  }
  await apagarRecorteCache();
  await apagarAlertasCache();
  await apagarSatelite();
  const lista = await sincronizarTenants();
  // a identidade em cache carrega o tenant ativo (sync e Storage leem dela):
  // sem isto o aplicativo seguiria gravando no município anterior
  await revalidarSessao();
  emitir('sessao-mudou');
  return lista;
}
