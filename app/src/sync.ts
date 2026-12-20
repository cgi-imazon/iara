// Motor de sincronização (F4): drena a fila de mutações, sobe os binários das
// evidências e manda a telemetria quando há rede. Falha de rede não é erro:
// tudo fica "no aparelho" e a próxima tentativa resolve.
//
// Portado do FastAPI para o Supabase em 14/08/2026. O contrato não mudou: o
// lote continua indo inteiro e voltando com um veredito por item, só que agora
// quem responde é a função aplicar_mutacoes no Postgres. Reenviar um lote é
// sempre seguro porque a dedup é por mutation_id gerado no aparelho.
import { descreverAparelho } from './aparelho';
import * as FileSystem from 'expo-file-system/legacy';

import { listarMidiasPendentes, marcarMidia } from './bd/evidencias';
import {
  ItemFila,
  listarEventos,
  listarFila,
  marcarStatusEntidade,
  registrarEvento,
  registrarFalha,
  removerDaFila,
  removerEventos,
  listarExclusoes,
  registrarFalhaExclusao,
  removerExclusoes,
} from './bd/fila';
import { carregarSessao, estadoDoToken } from './sessao';
import { supabase } from './supabase';
import { emitir } from './eventos';
import { semAutorizacao, semRede } from './rede';
import { resolverUri } from './arquivos';

const BUCKET = 'evidencias';

// A fila local chama a coisa capturada de "evidencia"; o servidor chama de
// "registro" (aplicar_mutacoes rejeita qualquer outro nome). A tradução é aqui,
// na fronteira, e não nos repositórios: o vocabulário de cada lado fica intacto.
const ENTIDADE_NO_SERVIDOR: Record<ItemFila['entidade'], string> = {
  ocorrencia: 'ocorrencia',
  constatacao: 'constatacao',
  evidencia: 'registro',
  // Só o que sobrou de aparelho com a tela antiga (iOS build 13, versionCode 6):
  // nada novo nasce como autuado, mas o pendente precisa subir (ver conexao.ts).
  autuado: 'autuado',
};

// Mesma fronteira, um nível abaixo: o campo. A tabela local da evidência diz
// `capturada_em` (concorda com "evidência"); a coluna do servidor é
// `capturado_em`, de "registro", e é NOT NULL. Enquanto a tradução não existia,
// toda foto, áudio e página voltava com
// `null value in column "capturado_em" ... violates not-null constraint`,
// e reenviava para sempre. Traduzir aqui, e não no repositório, é o que faz a
// fila que já está no aparelho subir sem precisar ser refeita.
const CAMPOS_NO_SERVIDOR: Partial<Record<ItemFila['entidade'], Record<string, string>>> = {
  evidencia: { capturada_em: 'capturado_em' },
  // O aparelho diz `car`; aplicar_mutacoes (0045) lê `cod_imovel`. Sem este
  // mapa o CAR da ocorrência nunca chegava ao servidor (achado em 22/08).
  ocorrencia: { car: 'cod_imovel' },
};

export function dadosNoServidor(
  entidade: ItemFila['entidade'],
  dados: Record<string, unknown>
): Record<string, unknown> {
  const mapa = CAMPOS_NO_SERVIDOR[entidade];
  if (!mapa) return dados;
  const saida: Record<string, unknown> = {};
  for (const [chave, valor] of Object.entries(dados)) {
    saida[mapa[chave] ?? chave] = valor;
  }
  return saida;
}

// Extensão do objeto no Storage a partir do mime. Sem isso todo áudio subiria
// como .jpg e o navegador da web se recusaria a tocar.
const EXTENSAO_POR_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'audio/m4a': 'm4a',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
};

export function extensaoDe(mime: string): string {
  return EXTENSAO_POR_MIME[mime] ?? mime.split('/')[1] ?? 'bin';
}

export interface ResumoSync {
  enviadas: number;
  apagadas: number;
  duplicadas: number;
  conflitos: number;
  falhas: number;
  midias: number;
  semRede: boolean;
  // o refresh do Supabase venceu: nada sobe até o fiscal entrar de novo, e a
  // fila NÃO é marcada como falha, porque não há nada de errado com ela
  precisaEntrar: boolean;
}

interface ResultadoMutacao {
  id: string;
  resultado: 'aplicada' | 'duplicada' | 'conflito_descartada' | 'falha';
  motivo?: string;
}

let sincronizando = false;

export async function sincronizar(): Promise<ResumoSync | null> {
  if (sincronizando) return null; // uma sync por vez
  sincronizando = true;
  try {
    return await executar();
  } finally {
    sincronizando = false;
    // uma emissão no fim de tudo, qualquer que tenha sido o desfecho: as telas
    // abertas releem o banco e os estados de envio acompanham a fila sem que
    // ninguém precise sair e voltar
    emitir('sync-mudou');
  }
}

async function executar(): Promise<ResumoSync | null> {
  const sessao = await carregarSessao();
  if (!sessao) return null;

  const resumo: ResumoSync = {
    enviadas: 0,
    apagadas: 0,
    duplicadas: 0,
    conflitos: 0,
    falhas: 0,
    midias: 0,
    semRede: false,
    precisaEntrar: false,
  };

  // Sem token válido a chamada sai como `anon`, e o servidor responde
  // "permission denied for function aplicar_mutacoes", que manda investigar
  // permissão de banco quando o problema é sessão. Perguntar antes é barato e
  // evita marcar a fila inteira como falha por um motivo que não é dela.
  const token = await estadoDoToken();
  if (token === 'sem_rede') {
    resumo.semRede = true;
    return resumo;
  }
  if (token === 'expirado') {
    resumo.precisaEntrar = true;
    await registrarEvento('sessao_expirada');
    return resumo;
  }

  const itens = await listarFila();

  if (itens.length > 0) {
    for (const item of itens) {
      await marcarStatusEntidade(item.entidade, item.entidade_id, 'enviando');
    }
    // "Enviando..." precisa aparecer ENQUANTO sobe, não depois: quem está na
    // lista vê o cartão mudar sozinho, que é o sinal de que a fila anda
    emitir('sync-mudou');

    const mutacoes = itens.map((item) => ({
      id: item.id,
      entidade: ENTIDADE_NO_SERVIDOR[item.entidade],
      entidade_id: item.entidade_id,
      dados: dadosNoServidor(item.entidade, JSON.parse(item.dados)),
      atualizado_em: item.atualizado_em,
    }));

    const { data, error } = await supabase.rpc('aplicar_mutacoes', { mutacoes });

    if (error) {
      const rede = semRede(error);
      const sessao = semAutorizacao(error);
      // três desfechos, três condutas: sem rede e sem autorização a fila volta
      // inteira para "no aparelho" e espera (não há nada a corrigir nela); com
      // rede e erro de verdade, marca falha, porque aí há.
      for (const item of itens) {
        await marcarStatusEntidade(
          item.entidade,
          item.entidade_id,
          rede || sessao ? 'pendente' : 'falha'
        );
        if (!rede && !sessao) await registrarFalha(item.id, error.message);
      }
      await registrarEvento('sync_falhou', {
        motivo: rede ? 'rede' : sessao ? 'sessao' : 'servidor',
      });
      if (rede) resumo.semRede = true;
      else if (sessao) resumo.precisaEntrar = true;
      else resumo.falhas = itens.length;
      return resumo;
    }

    const resultados = (data?.resultados ?? []) as ResultadoMutacao[];
    const porId = new Map(itens.map((item) => [item.id, item]));
    const resolvidas: string[] = [];

    for (const resultado of resultados) {
      const item = porId.get(resultado.id);
      if (!item) continue;
      if (resultado.resultado === 'falha') {
        await marcarStatusEntidade(item.entidade, item.entidade_id, 'falha');
        await registrarFalha(item.id, resultado.motivo ?? 'falha no servidor');
        resumo.falhas++;
        continue;
      }
      resolvidas.push(item.id);
      await marcarStatusEntidade(item.entidade, item.entidade_id, 'sincronizado');
      if (resultado.resultado === 'aplicada') resumo.enviadas++;
      else if (resultado.resultado === 'duplicada') resumo.duplicadas++;
      else resumo.conflitos++;
    }

    await removerDaFila(resolvidas);
    if (resumo.enviadas > 0) await registrarEvento('sync_concluida');
  }

  // binários das evidências: o metadado já subiu na etapa anterior, agora vão
  // os bytes. O caminho é tenant/ocorrencia/evidencia, e a política do bucket
  // fecha a pasta de cada órgão.
  const midias = await listarMidiasPendentes();
  for (const midia of midias) {
    await marcarMidia(midia.id, 'enviando');
    const caminho = `${sessao.tenantId}/${midia.ocorrencia_id}/${midia.id}.${extensaoDe(midia.mime)}`;
    try {
      const bytes = await lerArquivo(midia.uri);
      // ⚠ Sem `upsert`. O bucket não tem política de UPDATE (de propósito: a
      // prova não se troca), e upsert sobre objeto que já existe exige UPDATE.
      // Quando os bytes chegavam mas a confirmação se perdia (sinal fraco), o
      // reenvio esbarrava nisso e a foto ficava "Falhou" para sempre (revisão
      // de 20/10/2026, APP-02). O caminho é do próprio registro: se o objeto
      // já está lá, são estes bytes, e o que falta é só amarrar.
      const { error } = await supabase.storage
        .from(BUCKET)
        .upload(caminho, bytes, { contentType: midia.mime });

      if (error && !jaExiste(error)) {
        if (semRede(error)) {
          await marcarMidia(midia.id, 'local');
          resumo.semRede = true;
          break;
        }
        await marcarMidia(midia.id, 'falha', error.message);
        resumo.falhas++;
        continue;
      }

      // amarra o objeto ao registro. Se o metadado ainda não chegou, a linha
      // não existe e a próxima sync resolve.
      const { data: atualizadas } = await supabase
        .from('registro')
        .update({ caminho_armazenamento: caminho, status_midia: 'armazenada' })
        .eq('id', midia.id)
        .select('id');

      if (!atualizadas || atualizadas.length === 0) {
        await marcarMidia(midia.id, 'local');
        continue;
      }

      await marcarMidia(midia.id, 'armazenada');
      resumo.midias++;
    } catch (erro) {
      await marcarMidia(midia.id, 'local');
      resumo.semRede = true;
      break;
    }
  }

  // Exclusões: o que o fiscal apagou no aparelho sai também do servidor. A RPC
  // `apagar_entidade` (0069) confere o tenant, apaga o objeto no Storage e
  // escreve na auditoria quem apagou. É idempotente de propósito: a fila do
  // aparelho é offline e repete, e apagar duas vezes tem que ser inofensivo.
  for (const exclusao of await listarExclusoes()) {
    const { data, error } = await supabase.rpc('apagar_entidade', {
      p_entidade: ENTIDADE_NO_SERVIDOR[exclusao.entidade],
      p_id: exclusao.entidade_id,
    });
    if (error) {
      if (semRede(error)) {
        resumo.semRede = true;
        break;
      }
      if (semAutorizacao(error)) {
        resumo.precisaEntrar = true;
        break;
      }
      await registrarFalhaExclusao(exclusao.id, error.message);
      resumo.falhas++;
      continue;
    }
    // Os bytes saem depois da linha, e não dentro da função: `delete from
    // storage.objects` no SQL apaga só o metadado e deixa o binário órfão no
    // bucket. A RPC devolve os caminhos e quem apaga é o Storage de verdade.
    const objetos = (data?.objetos ?? []) as string[];
    if (objetos.length > 0) await supabase.storage.from(BUCKET).remove(objetos);

    await removerExclusoes([exclusao.id]);
    resumo.apagadas++;
  }

  // telemetria pega carona na mesma janela de rede
  const eventos = await listarEventos();
  if (eventos.length > 0) {
    // Evento que já subiu (resposta perdida no caminho) volta na fila; com
    // insert puro o 409 travava o lote inteiro para sempre (21/10).
    const { error } = await supabase.from('evento_uso').upsert(
      eventos.map((e) => ({
        id: e.id,
        tenant_id: sessao.tenantId,
        usuario_id: sessao.usuarioId,
        evento: e.evento,
        propriedades: e.propriedades ? JSON.parse(e.propriedades) : null,
        origem: 'app',
        criado_em: e.criado_em,
        dispositivo: descreverAparelho(),
      })),
      { onConflict: 'id', ignoreDuplicates: true }
    );
    if (!error) await removerEventos(eventos.map((e) => e.id));
    // com erro fica para a próxima: telemetria nunca atrapalha o campo
  }

  return resumo;
}

// O Storage responde 409 ("The resource already exists") para objeto que já
// está no caminho; a forma do erro muda entre versões do supabase-js.
function jaExiste(erro: { message?: string; statusCode?: string | number; status?: number }): boolean {
  return (
    String(erro.statusCode ?? erro.status ?? '') === '409' ||
    /already exists|duplicate/i.test(erro.message ?? '')
  );
}

// O supabase-js em React Native não aceita FormData nem Blob de forma confiável
// para upload: o caminho que funciona é mandar os bytes. Lemos em base64 pelo
// FileSystem e convertemos, sem carregar a imagem duas vezes na memória.
async function lerArquivo(uri: string): Promise<Uint8Array> {
  const base64 = await FileSystem.readAsStringAsync(resolverUri(uri), { encoding: 'base64' });
  const binario = globalThis.atob(base64);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  return bytes;
}

export type { ItemFila };
