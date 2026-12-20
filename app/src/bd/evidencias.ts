// Evidências locais: foto (F3), documento lavrado (F17) e áudio. Toda evidência
// nasce DENTRO de uma ocorrência, nunca solta na galeria do aparelho; o hash
// SHA-256 é calculado na captura e conferido pelo servidor (integridade
// indicativa).
//
// Os três tipos cabem na mesma tabela porque no servidor eles já cabem na mesma:
// `registro.tipo` aceita foto, audio, ponto, nota e documento desde a migração
// 0002. O que muda entre eles é o mime e, no áudio, a duração.
import { sha256 } from 'js-sha256';

import type { OrigemCoordenada } from '../galeria';
import { gerarId } from '../ids';
import { BancoLocal, obterBanco } from './conexao';
import { donoAtual } from './dono';
import {
  enfileirarExclusao,
  enfileirarMutacao,
  registrarEvento,
  removerMutacoesDaEntidade,
} from './fila';
import type { StatusSync } from './ocorrencias';

export type StatusMidia = 'local' | 'enviando' | 'armazenada' | 'falha';

// 'ponto' não tem arquivo: é a coordenada de onde o fiscal está, e mora na
// mesma tabela porque no servidor já mora na mesma (`registro.tipo` aceita os
// quatro desde a 0002). Guardar ponto na `constatacao` limitava a UM por
// ocorrência e carimbava a hora errada (a da ficha, não a da marcação).
export type TipoEvidencia = 'foto' | 'documento' | 'audio' | 'ponto';

export interface Evidencia {
  id: string;
  ocorrencia_id: string;
  tipo: TipoEvidencia;
  tipo_documento: string | null;
  // ⚠ Identidade do documento a que esta página pertence. O tipo NÃO serve de
  // chave: dois termos de embargo diferentes no mesmo dia são dois documentos,
  // e quem decide isso é o fiscal, não o nome que ele escolheu. Nulo nas
  // páginas capturadas antes de 25/08, que ainda agrupam por tipo + número.
  documento_id: string | null;
  // o que o fiscal escreveu quando o tipo é "outro" (o enum do servidor tem
  // cinco valores e alargar enum é migração com deploy coordenado)
  tipo_documento_outro: string | null;
  numero_documento: string | null;
  pagina: number | null;
  uri: string;
  mime: string;
  capturada_em: string;
  lat: number | null;
  lon: number | null;
  precisao_m: number | null;
  origem_coordenada: OrigemCoordenada;
  hash_sha256: string;
  tamanho_bytes: number | null;
  status_midia: StatusMidia;
  sync_status: StatusSync;
  ultimo_erro_midia: string | null;
  // só áudio preenche; fica no aparelho (o servidor lê do próprio arquivo)
  duracao_ms: number | null;
  // o que o fiscal escreveu sobre esta evidência; sobe em `registro.texto`
  descricao: string | null;
  // posição e giro do carimbo NESTA foto, em fração do lado da imagem (-0,5 a
  // 0,5) para a escolha sobreviver a telas de tamanhos diferentes. Só local.
  carimbo_x: number | null;
  carimbo_y: number | null;
  carimbo_giro: number | null;
  carimbo_escala: number | null;
  // Brasão do órgão NESTA foto (19/10): 1 leva o brasão na cópia, 0 não (o
  // padrão). Posição em fração do lado da imagem, a partir do canto superior
  // esquerdo, e tamanho relativo. Só local. Opcionais porque linha antiga e
  // objeto montado à mão não os têm: ausente é desligado.
  brasao_ligado?: number | null;
  brasao_x?: number | null;
  brasao_y?: number | null;
  brasao_escala?: number | null;
  // Orientação EXIF reportada na origem (câmera ou galeria), valores 1-8 do
  // padrão. Instrumentação do achado de Tailândia 04/09 ("legenda na vertical
  // em foto deitada"): primeiro medir o que os aparelhos reportam, depois
  // decidir o giro padrão do carimbo. Só local; não sobe.
  orientacao: number | null;
  criado_em: string;
  atualizado_em: string;
}

// Hash dos BYTES da imagem (não do texto base64), igual ao servidor.
export function hashDeBase64(base64: string): { hash: string; tamanho: number } {
  const binario = globalThis.atob(base64);
  const bytes = new Uint8Array(binario.length);
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
  return { hash: sha256(bytes), tamanho: bytes.length };
}

export interface NovaEvidencia {
  ocorrenciaId: string;
  tipo: TipoEvidencia;
  uri: string;
  base64: string;
  lat?: number | null;
  lon?: number | null;
  precisaoM?: number | null;
  /** Padrão 'camera': quem chama sem dizer está fotografando pelo aplicativo. */
  origemCoordenada?: OrigemCoordenada;
  tipoDocumento?: string | null;
  tipoDocumentoOutro?: string | null;
  numeroDocumento?: string | null;
  documentoId?: string | null;
  pagina?: number | null;
  // padrão image/jpeg: quem grava áudio manda o mime do arquivo que saiu
  mime?: string;
  duracaoMs?: number | null;
  descricao?: string | null;
  /** Ponto não tem arquivo para subir: nasce sem mídia pendente. */
  semMidia?: boolean;
  /** Orientation do EXIF (1-8), quando a origem reporta. */
  orientacao?: number | null;
}

const EVENTO_POR_TIPO: Record<TipoEvidencia, string> = {
  foto: 'foto_capturada',
  documento: 'documento_capturado',
  audio: 'audio_gravado',
  ponto: 'ponto_marcado',
};

// O que viaja para o servidor. Ponto não tem arquivo: manda hash, tamanho e
// mime nulos, em vez do hash de zero bytes, que seria uma prova de integridade
// de coisa nenhuma.
function snapshotEvidencia(e: Evidencia): Record<string, unknown> {
  const temArquivo = e.tipo !== 'ponto';
  return {
    ocorrencia_id: e.ocorrencia_id,
    tipo: e.tipo,
    tipo_documento: e.tipo_documento,
    tipo_documento_outro: e.tipo_documento_outro,
    numero_documento: e.numero_documento,
    // A que documento esta página pertence. Chegou ao servidor pela migração
    // 0085; o `fronteira.test.ts` cobra que esta chave e a coluna de lá andem
    // juntas, e é ele que impede a próxima de subir para o vazio.
    documento_id: e.documento_id,
    pagina: e.pagina,
    capturada_em: e.capturada_em,
    lat: e.lat,
    lon: e.lon,
    precisao_m: e.precisao_m,
    origem_coordenada: e.origem_coordenada,
    hash_sha256: temArquivo ? e.hash_sha256 : null,
    tamanho_bytes: temArquivo ? e.tamanho_bytes : null,
    mime: temArquivo ? e.mime : null,
    texto: e.descricao,
    criado_em: e.criado_em,
  };
}

export async function registrarEvidencia(
  nova: NovaEvidencia,
  banco?: BancoLocal
): Promise<Evidencia> {
  const db = banco ?? (await obterBanco());
  const { hash, tamanho } = hashDeBase64(nova.base64);
  const agora = new Date().toISOString();
  const evidencia: Evidencia = {
    id: gerarId(),
    ocorrencia_id: nova.ocorrenciaId,
    tipo: nova.tipo,
    tipo_documento: nova.tipoDocumento ?? null,
    documento_id: nova.documentoId ?? null,
    tipo_documento_outro: nova.tipoDocumentoOutro ?? null,
    numero_documento: nova.numeroDocumento ?? null,
    pagina: nova.pagina ?? null,
    uri: nova.uri,
    mime: nova.mime ?? 'image/jpeg',
    capturada_em: agora,
    lat: nova.lat ?? null,
    lon: nova.lon ?? null,
    precisao_m: nova.precisaoM ?? null,
    origem_coordenada:
      nova.origemCoordenada ?? (nova.lat != null ? 'camera' : 'ausente'),
    hash_sha256: hash,
    tamanho_bytes: tamanho,
    // 'armazenada' para quem não tem arquivo: assim o ponto nunca entra na fila
    // de upload, que tentaria ler um arquivo que não existe
    status_midia: nova.semMidia ? 'armazenada' : 'local',
    sync_status: 'pendente',
    ultimo_erro_midia: null,
    duracao_ms: nova.duracaoMs ?? null,
    descricao: nova.descricao ?? null,
    carimbo_x: null,
    carimbo_y: null,
    carimbo_giro: null,
    carimbo_escala: null,
    orientacao: nova.orientacao ?? null,
    criado_em: agora,
    atualizado_em: agora,
  };
  await db.runAsync(
    `INSERT INTO evidencia (id, ocorrencia_id, tipo, tipo_documento, documento_id, tipo_documento_outro,
      numero_documento, pagina,
      uri, mime, capturada_em, lat, lon, precisao_m, origem_coordenada, hash_sha256,
      tamanho_bytes, status_midia, sync_status, duracao_ms, descricao, orientacao, criado_em, atualizado_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      evidencia.id,
      evidencia.ocorrencia_id,
      evidencia.tipo,
      evidencia.tipo_documento,
      evidencia.documento_id,
      evidencia.tipo_documento_outro,
      evidencia.numero_documento,
      evidencia.pagina,
      evidencia.uri,
      evidencia.mime,
      evidencia.capturada_em,
      evidencia.lat,
      evidencia.lon,
      evidencia.precisao_m,
      evidencia.origem_coordenada,
      evidencia.hash_sha256,
      evidencia.tamanho_bytes,
      evidencia.status_midia,
      evidencia.sync_status,
      evidencia.duracao_ms,
      evidencia.descricao,
      evidencia.orientacao,
      evidencia.criado_em,
      evidencia.atualizado_em,
    ]
  );
  await enfileirarMutacao(
    'evidencia',
    evidencia.id,
    snapshotEvidencia(evidencia),
    evidencia.atualizado_em,
    db
  );
  await registrarEvento(EVENTO_POR_TIPO[nova.tipo], null, db);
  return evidencia;
}

// Quantas evidências cada ocorrência tem, numa consulta só. A lista precisa
// disso para não mostrar ocorrência vazia, e fazer um SELECT por ocorrência
// dentro do laço da tela é o caminho conhecido para a lista travar com 200
// ocorrências no aparelho.
export async function contarEvidenciasPorOcorrencia(
  banco?: BancoLocal
): Promise<Record<string, number>> {
  const db = banco ?? (await obterBanco());
  const linhas = await db.getAllAsync<{ ocorrencia_id: string; quantas: number }>(
    'SELECT ocorrencia_id, COUNT(*) AS quantas FROM evidencia GROUP BY ocorrencia_id'
  );
  return Object.fromEntries(linhas.map((l) => [l.ocorrencia_id, l.quantas]));
}

// Onde o carimbo ficou nesta foto. Escrita direta, sem passar pela fila: a
// posição não sobe (o servidor guarda lat, lon e hora, que é o que prova) e
// gravar isso como mutação encheria a fila de ruído a cada arrasto.
export async function salvarCarimbo(
  id: string,
  posicao: { x: number; y: number; giro: number; escala: number },
  banco?: BancoLocal
): Promise<void> {
  const db = banco ?? (await obterBanco());
  await db.runAsync(
    'UPDATE evidencia SET carimbo_x = ?, carimbo_y = ?, carimbo_giro = ?, carimbo_escala = ? WHERE id = ?',
    [posicao.x, posicao.y, posicao.giro, posicao.escala, id]
  );
}

export async function salvarBrasao(
  id: string,
  brasao: { ligado: boolean; x: number; y: number; escala: number },
  banco?: BancoLocal
): Promise<void> {
  const db = banco ?? (await obterBanco());
  await db.runAsync(
    'UPDATE evidencia SET brasao_ligado = ?, brasao_x = ?, brasao_y = ?, brasao_escala = ? WHERE id = ?',
    [brasao.ligado ? 1 : 0, brasao.x, brasao.y, brasao.escala, id]
  );
}

export async function listarEvidencias(
  ocorrenciaId: string,
  banco?: BancoLocal
): Promise<Evidencia[]> {
  const db = banco ?? (await obterBanco());
  return db.getAllAsync<Evidencia>(
    'SELECT * FROM evidencia WHERE ocorrencia_id = ? ORDER BY criado_em',
    [ocorrenciaId]
  );
}

// Quanto as fotos e páginas ainda não armazenadas ocupam no aparelho. É o
// número que a tela de fila mostra: o fiscal precisa saber o tamanho do que vai
// subir antes de decidir se espera o Wi-Fi da sede.
export async function bytesGuardados(banco?: BancoLocal): Promise<number> {
  const db = banco ?? (await obterBanco());
  const linha = await db.getFirstAsync<{ total: number | null }>(
    "SELECT SUM(tamanho_bytes) AS total FROM evidencia WHERE status_midia <> 'armazenada'"
  );
  return linha?.total ?? 0;
}

// Mídias com metadado já no servidor e binário ainda no aparelho.
export async function obterEvidencia(
  id: string,
  banco?: BancoLocal
): Promise<Evidencia | null> {
  const db = banco ?? (await obterBanco());
  return db.getFirstAsync<Evidencia>('SELECT * FROM evidencia WHERE id = ?', [id]);
}

// Edição do que o fiscal escreveu sobre a evidência. Os BYTES nunca mudam: o
// hash SHA-256 é a prova de integridade, e reescrever o arquivo o invalidaria.
export async function atualizarEvidencia(
  id: string,
  mudancas: { descricao?: string | null },
  banco?: BancoLocal
): Promise<void> {
  const db = banco ?? (await obterBanco());
  const atual = await obterEvidencia(id, db);
  if (!atual) return;
  const descricao = mudancas.descricao !== undefined ? mudancas.descricao : atual.descricao;
  const agora = new Date().toISOString();
  await db.runAsync(
    'UPDATE evidencia SET descricao = ?, sync_status = ?, atualizado_em = ? WHERE id = ?',
    [descricao, 'pendente', agora, id]
  );
  await enfileirarMutacao(
    'evidencia',
    id,
    snapshotEvidencia({ ...atual, descricao }),
    agora,
    db
  );
}

// ⚠ Trocar o tipo de um documento troca o de TODAS as páginas dele (26/08).
//
// O tipo era travado depois da primeira página, e Flávio pediu que a trava
// caísse: "o usuário deve poder voltar e editar isso quantas vezes quiser".
// Agora a trava não é mais necessária, porque o que agrupa as páginas é o
// `documento_id` e não o tipo: nada some da tela ao trocar. O que faltava era
// isto, e é a parte que quebra em silêncio se ficar de fora: sem reescrever as
// páginas já capturadas, o documento ficaria com o tipo NOVO na tela e o
// ANTIGO no cartão da linha do tempo e no servidor.
//
// Cada página vira uma mutação, porque `tipo_documento` sobe.
export async function trocarTipoDoDocumento(
  documentoId: string,
  tipo: string,
  nomeOutro: string | null,
  banco?: BancoLocal
): Promise<void> {
  const db = banco ?? (await obterBanco());
  const paginas = await db.getAllAsync<Evidencia>(
    'SELECT * FROM evidencia WHERE documento_id = ?',
    [documentoId]
  );
  const agora = new Date().toISOString();
  for (const pagina of paginas) {
    if (pagina.tipo_documento === tipo && (pagina.tipo_documento_outro ?? null) === nomeOutro) {
      continue;
    }
    await db.runAsync(
      `UPDATE evidencia SET tipo_documento = ?, tipo_documento_outro = ?, sync_status = ?,
         atualizado_em = ? WHERE id = ?`,
      [tipo, nomeOutro, 'pendente', agora, pagina.id]
    );
    await enfileirarMutacao(
      'evidencia',
      pagina.id,
      snapshotEvidencia({
        ...pagina,
        tipo_documento: tipo,
        tipo_documento_outro: nomeOutro,
      }),
      agora,
      db
    );
  }
}

// Ponto marcado: a coordenada de onde o fiscal está, com a hora em que ele
// apertou o botão. Sem arquivo, sem hash de bytes (o hash aqui é do texto da
// coordenada, e serve só para a linha ter um valor estável).
export async function registrarPonto(
  ocorrenciaId: string,
  posicao: { lat: number; lon: number; precisaoM?: number | null },
  banco?: BancoLocal
): Promise<Evidencia> {
  return registrarEvidencia(
    {
      ocorrenciaId,
      tipo: 'ponto',
      uri: '',
      base64: '',
      lat: posicao.lat,
      lon: posicao.lon,
      precisaoM: posicao.precisaoM ?? null,
      origemCoordenada: 'camera',
      mime: 'application/geo+json',
      semMidia: true,
    },
    banco
  );
}

export async function listarMidiasPendentes(banco?: BancoLocal): Promise<Evidencia[]> {
  const db = banco ?? (await obterBanco());
  return db.getAllAsync<Evidencia>(
    // só as mídias das ocorrências de quem está logado (bd/dono.ts)
    `SELECT e.* FROM evidencia e JOIN ocorrencia o ON o.id = e.ocorrencia_id
      WHERE e.status_midia IN ('local', 'falha') AND e.sync_status = 'sincronizado' AND o.dono IS ?
      ORDER BY e.criado_em LIMIT 50`,
    [donoAtual()]
  );
}

// Apaga UMA evidência do aparelho: a linha, a mutação que ainda não subiu e o
// arquivo no disco.
//
// Só apaga o que ainda não chegou ao servidor. Evidência já armazenada lá não
// se remove pelo aplicativo: apagar prova do processo é ato de coordenação, com
// trilha de auditoria, e não um toque de quem está com o celular na mão.
// Devolve false quando recusa, para a tela poder explicar.
// Apagar uma evidência: some do aparelho na hora e do servidor quando houver
// rede. Até 23/08 esta função RECUSAVA apagar o que já tinha subido, e o fiscal
// ficava com a foto errada na conta dele para sempre. O que protege o processo
// não é impedir, é registrar: a exclusão no servidor passa pela RPC
// `apagar_entidade`, que escreve na auditoria quem apagou, quando e o quê
// (TdR §12).
export async function apagarEvidencia(id: string, banco?: BancoLocal): Promise<boolean> {
  const db = banco ?? (await obterBanco());
  const evidencia = await db.getFirstAsync<Evidencia>('SELECT * FROM evidencia WHERE id = ?', [id]);
  if (!evidencia) return false;

  await db.runAsync('DELETE FROM evidencia WHERE id = ?', [id]);
  await removerMutacoesDaEntidade('evidencia', id, db);
  // só o que chegou lá precisa ser apagado lá
  if (evidencia.sync_status === 'sincronizado' || evidencia.status_midia === 'armazenada') {
    await enfileirarExclusao('evidencia', id, db);
  }
  await registrarEvento('evidencia_apagada', null, db);
  return true;
}

export async function marcarMidia(
  id: string,
  status: StatusMidia,
  erro?: string,
  banco?: BancoLocal
): Promise<void> {
  const db = banco ?? (await obterBanco());
  await db.runAsync('UPDATE evidencia SET status_midia = ?, ultimo_erro_midia = ? WHERE id = ?', [
    status,
    erro ?? null,
    id,
  ]);
}
