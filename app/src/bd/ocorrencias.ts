// Repositório local de ocorrências e constatações (F5).
// Regra de ouro: nada é obrigatório para salvar; obrigatoriedade só ao concluir.
import type { TipoDano } from '../componentes/tipoDano';
import { gerarId } from '../ids';
import { BancoLocal, obterBanco } from './conexao';
import { donoAtual } from './dono';
import {
  enfileirarExclusao,
  enfileirarMutacao,
  registrarEvento,
  removerMutacoesDaEntidade,
} from './fila';

export type StatusSync = 'pendente' | 'enviando' | 'sincronizado' | 'falha';

export interface Ocorrencia {
  id: string;
  titulo: string;
  car: string | null;
  // alerta DETER que originou a ocorrência, quando nasceu do mapa
  alerta_id: number | null;
  // retrato do alerta na hora em que a ocorrência nasceu dele (JSON). Fica no
  // aparelho: o servidor tem o alerta inteiro pelo alerta_id.
  alerta_dados: string | null;
  // quando o CAR foi informado, para a linha do tempo. Só local.
  car_em: string | null;
  status: 'aberta' | 'concluida';
  // quando foi arquivada (ISO), ou null. Arquivar tira da lista e do trabalho
  // do dia; não apaga nada nem impede a ocorrência de subir.
  arquivada_em: string | null;
  sync_status: StatusSync;
  criado_em: string;
  atualizado_em: string;
  // nome do fiscal que abriu, quando a ocorrência é de outro e este aparelho
  // só registra nela (aviso de ocorrência aberta perto). null: é deste fiscal.
  alheia_de?: string | null;
  alheia_registros?: string | null;
}

export interface Constatacao {
  id: string;
  ocorrencia_id: string;
  // os seis valores do enum `tipo_dano` do servidor (ver componentes/tipoDano.ts)
  tipo_dano: TipoDano | null;
  // preenchido só quando tipo_dano é 'outro': o nome que o fiscal deu
  tipo_outro: string | null;
  descricao: string | null;
  // quando a nota e a área foram escritas, para a linha do tempo. Só local.
  descricao_em: string | null;
  area_em: string | null;
  area_estimada_ha: number | null;
  // O local do fato, em texto. O GPS dá o ponto; o papel pede o endereço, e os
  // quatro talões de Tailândia pedem os três.
  endereco: string | null;
  bairro: string | null;
  cep: string | null;
  lat: number | null;
  lon: number | null;
  precisao_m: number | null;
  sync_status: StatusSync;
  criado_em: string;
  atualizado_em: string;
}

function agora(): string {
  return new Date().toISOString();
}

// Título automático da ocorrência "de 1 toque": o fiscal ajusta depois, se quiser.
export function tituloAutomatico(data: Date = new Date()): string {
  const dia = String(data.getDate()).padStart(2, '0');
  const mes = String(data.getMonth() + 1).padStart(2, '0');
  const hora = String(data.getHours()).padStart(2, '0');
  const minuto = String(data.getMinutes()).padStart(2, '0');
  return `Ocorrência ${dia}/${mes} ${hora}:${minuto}`;
}

export interface DadosDoAlerta {
  alerta_id: number;
  data_alerta?: string | null;
  area_ha?: number | null;
  classe?: string | null;
  cod_imovel?: string | null;
}

export interface OrigemDaOcorrencia {
  car?: string | null;
  alerta_id?: number | null;
  alerta_dados?: DadosDoAlerta | null;
}

export async function criarOcorrencia(
  titulo?: string,
  banco?: BancoLocal,
  origem: OrigemDaOcorrencia = {}
): Promise<Ocorrencia> {
  const db = banco ?? (await obterBanco());
  const ocorrencia: Ocorrencia = {
    id: gerarId(),
    titulo: titulo ?? tituloAutomatico(),
    car: origem.car ?? null,
    alerta_id: origem.alerta_id ?? null,
    alerta_dados: origem.alerta_dados ? JSON.stringify(origem.alerta_dados) : null,
    car_em: origem.car ? agora() : null,
    status: 'aberta',
    arquivada_em: null,
    sync_status: 'pendente',
    criado_em: agora(),
    atualizado_em: agora(),
  };
  await db.runAsync(
    'INSERT INTO ocorrencia (id, titulo, car, car_em, alerta_id, alerta_dados, status, sync_status, criado_em, atualizado_em, dono) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      ocorrencia.id,
      ocorrencia.titulo,
      ocorrencia.car,
      ocorrencia.car_em,
      ocorrencia.alerta_id,
      ocorrencia.alerta_dados,
      ocorrencia.status,
      ocorrencia.sync_status,
      ocorrencia.criado_em,
      ocorrencia.atualizado_em,
      donoAtual(),
    ]
  );
  await enfileirarMutacao(
    'ocorrencia',
    ocorrencia.id,
    {
      titulo: ocorrencia.titulo,
      car: ocorrencia.car,
      alerta_id: ocorrencia.alerta_id,
      status: ocorrencia.status,
      criado_em: ocorrencia.criado_em,
    },
    ocorrencia.atualizado_em,
    db
  );
  await registrarEvento('ocorrencia_criada', null, db);
  return ocorrencia;
}

export async function listarOcorrencias(banco?: BancoLocal): Promise<Ocorrencia[]> {
  const db = banco ?? (await obterBanco());
  // Só as de quem está logado: celular compartilhado não mostra (nem limpa, em
  // `descartarVaziasAntigas`) o que é de outra pessoa (bd/dono.ts).
  return db.getAllAsync<Ocorrencia>(
    'SELECT * FROM ocorrencia WHERE dono IS ? ORDER BY criado_em DESC',
    [donoAtual()]
  );
}

// A ocorrência de outro fiscal, trazida do servidor pelo aviso de ocorrência
// aberta perto. Nasce já "No Servidor" e sem nada na fila: ela existe lá, e
// daqui só sobem as evidências deste fiscal (o servidor recusa cabeçalho de
// ocorrência alheia). Abrir de novo a mesma devolve a que já está aqui.
export async function abrirOcorrenciaAlheia(
  info: {
    id: string;
    titulo: string | null;
    autor_nome: string;
    cod_imovel: string | null;
    criada_em: string;
    registros?: Record<string, number>;
  },
  banco?: BancoLocal
): Promise<Ocorrencia> {
  const db = banco ?? (await obterBanco());
  const registros = info.registros ? JSON.stringify(info.registros) : null;
  const existente = await obterOcorrencia(info.id, db);
  if (existente) {
    // abrir de novo pelo aviso traz a contagem mais nova
    if (existente.alheia_de && registros) {
      await db.runAsync('UPDATE ocorrencia SET alheia_registros = ? WHERE id = ?', [registros, info.id]);
      return (await obterOcorrencia(info.id, db))!;
    }
    return existente;
  }
  const agoraIso = agora();
  await db.runAsync(
    'INSERT INTO ocorrencia (id, titulo, car, car_em, status, sync_status, criado_em, atualizado_em, alheia_de, alheia_registros, dono) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      info.id,
      info.titulo ?? tituloAutomatico(),
      info.cod_imovel,
      info.cod_imovel ? info.criada_em : null,
      'aberta',
      'sincronizado',
      info.criada_em,
      agoraIso,
      info.autor_nome,
      registros,
      donoAtual(),
    ]
  );
  await registrarEvento('registro_em_ocorrencia_alheia', null, db);
  return (await obterOcorrencia(info.id, db))!;
}

export async function obterOcorrencia(id: string, banco?: BancoLocal): Promise<Ocorrencia | null> {
  const db = banco ?? (await obterBanco());
  return db.getFirstAsync<Ocorrencia>('SELECT * FROM ocorrencia WHERE id = ?', [id]);
}

export async function atualizarOcorrencia(
  id: string,
  mudancas: Partial<Pick<Ocorrencia, 'titulo' | 'car' | 'status'>>,
  banco?: BancoLocal
): Promise<void> {
  const db = banco ?? (await obterBanco());
  const atual = await obterOcorrencia(id, db);
  if (!atual) throw new Error('Ocorrência não encontrada');
  const novoTitulo = mudancas.titulo ?? atual.titulo;
  const novoCar = mudancas.car !== undefined ? mudancas.car : atual.car;
  const novoStatus = mudancas.status ?? atual.status;
  const atualizadoEm = agora();
  // o carimbo do CAR só se mexe quando o CAR muda: editar o título não pode
  // reposicionar o CAR na linha do tempo
  const carEm =
    novoCar === atual.car ? atual.car_em : novoCar == null ? null : atualizadoEm;
  await db.runAsync(
    'UPDATE ocorrencia SET titulo = ?, car = ?, car_em = ?, status = ?, sync_status = ?, atualizado_em = ? WHERE id = ?',
    [novoTitulo, novoCar, carEm, novoStatus, 'pendente', atualizadoEm, id]
  );
  await enfileirarMutacao(
    'ocorrencia',
    id,
    {
      titulo: novoTitulo,
      car: novoCar,
      alerta_id: atual.alerta_id,
      status: novoStatus,
      arquivada_em: atual.arquivada_em,
      criado_em: atual.criado_em,
    },
    atualizadoEm,
    db
  );
}

// Arquivar e desarquivar. Sai da lista de trabalho e continua existindo: no
// aparelho, na fila (se ainda não subiu) e no servidor. Por isso o dado é a
// DATA do arquivamento, e não um status: desarquivar devolve a ocorrência ao
// que ela era, sem inventar de volta um estado que ninguém guardou.
export async function arquivarOcorrencia(
  id: string,
  arquivar: boolean,
  banco?: BancoLocal
): Promise<void> {
  const db = banco ?? (await obterBanco());
  const atual = await obterOcorrencia(id, db);
  if (!atual) throw new Error('Ocorrência não encontrada');
  const arquivadaEm = arquivar ? agora() : null;
  const atualizadoEm = agora();
  await db.runAsync(
    'UPDATE ocorrencia SET arquivada_em = ?, sync_status = ?, atualizado_em = ? WHERE id = ?',
    [arquivadaEm, 'pendente', atualizadoEm, id]
  );
  await enfileirarMutacao(
    'ocorrencia',
    id,
    {
      titulo: atual.titulo,
      car: atual.car,
      alerta_id: atual.alerta_id,
      status: atual.status,
      arquivada_em: arquivadaEm,
      criado_em: atual.criado_em,
    },
    atualizadoEm,
    db
  );
  await registrarEvento(arquivar ? 'ocorrencia_arquivada' : 'ocorrencia_desarquivada', null, db);
}

export type ResultadoExclusao = 'apagada';

// Apagar a ocorrência inteira, com a ficha, as evidências e o que ainda estava
// na fila. Some do aparelho na hora e do servidor quando houver
// rede: lá a RPC `apagar_entidade` derruba a ocorrência e tudo que pende dela
// por cascade, apaga os objetos do Storage e escreve na auditoria quem apagou
// (TdR §12).
//
// Até 23/08 esta função recusava apagar o que já tinha subido. A regra protegia
// o processo no papel e atrapalhava na prática: ocorrência de teste e engano de
// campo ficavam na conta do fiscal para sempre, e o aparelho passava a mentir
// sobre o que existe. "Deleção é um ato tal qual edição" (Flávio, 23/08).
//
// Devolve também os arquivos que saíram do banco, para a tela apagar os bytes
// do disco: a camada de dados não mexe em FileSystem.
// ⚠ Ocorrência aberta e abandonada sem nada dentro é descartada (Flávio,
// 25/08): "não faz sentido ficar salvando vazio". O botão do meio cria a
// ocorrência antes de existir registro, de propósito, e um toque errado deixava
// um esqueleto no aparelho e no servidor para sempre.
//
// Vazia é o que a lista já define: sem evidência, sem nota, sem área, sem CAR e
// sem alerta de origem. A CATEGORIA não salva a ocorrência do descarte, porque
// classificar não é registrar.
//
// Quem apaga é `apagarOcorrencia`, a mesma porta de sempre: o recado de apagar
// entra na fila e o servidor obedece quando houver rede.
export async function descartarSeVazia(
  id: string,
  banco?: BancoLocal
): Promise<boolean> {
  const db = banco ?? (await obterBanco());
  const ocorrencia = await obterOcorrencia(id, db);
  if (!ocorrencia) return false;
  if (ocorrencia.car != null || ocorrencia.alerta_id != null) return false;

  const evidencias = await db.getFirstAsync<{ quantas: number }>(
    'SELECT COUNT(*) AS quantas FROM evidencia WHERE ocorrencia_id = ?',
    [id]
  );
  if ((evidencias?.quantas ?? 0) > 0) return false;

  const ficha = await obterConstatacao(id, db);
  if ((ficha?.descricao ?? '') !== '' || ficha?.area_estimada_ha != null) return false;

  await apagarOcorrencia(id, db);
  return true;
}

// Quantos registros a ocorrência tem AGORA, lidos do banco.
//
// A conta é a mesma de `temAlgumRegistro` na lista, só que contando em vez de
// responder sim ou não: evidência (foto, documento, áudio, ponto), nota, área,
// CAR e o alerta que originou a ida. A CATEGORIA não conta, pelo mesmo motivo
// de sempre: classificar não é registrar.
//
// Serve para o detalhe saber, na saída, se a visita rendeu alguma coisa: é o
// que decide entre confirmar "Ocorrência salva" e sair calado. Conta EVIDÊNCIA,
// e não cartão da linha do tempo, de propósito: acrescentar uma página a um
// documento que já existe não muda a quantidade de cartões e é registro novo
// do mesmo jeito.
export async function contarRegistros(id: string, banco?: BancoLocal): Promise<number> {
  const db = banco ?? (await obterBanco());
  const ocorrencia = await obterOcorrencia(id, db);
  if (!ocorrencia) return 0;

  const evidencias = await db.getFirstAsync<{ quantas: number }>(
    'SELECT COUNT(*) AS quantas FROM evidencia WHERE ocorrencia_id = ?',
    [id]
  );
  const ficha = await obterConstatacao(id, db);

  let quantos = evidencias?.quantas ?? 0;
  if (ocorrencia.alerta_id != null) quantos++;
  if (ocorrencia.car != null) quantos++;
  if ((ficha?.descricao ?? '') !== '') quantos++;
  if (ficha?.area_estimada_ha != null) quantos++;
  return quantos;
}

// Varredura de abertura do aplicativo: recolhe o que sessões anteriores
// deixaram vazio. Só roda aqui, e não a cada carga da lista, porque a
// ocorrência que o fiscal ABRIU AGORA também está vazia, e uma varredura de
// fundo apagaria a que ele tem na frente.
export async function descartarVaziasAntigas(banco?: BancoLocal): Promise<number> {
  const db = banco ?? (await obterBanco());
  const todas = await listarOcorrencias(db);
  let descartadas = 0;
  for (const o of todas) {
    if (await descartarSeVazia(o.id, db)) descartadas++;
  }
  return descartadas;
}

export async function apagarOcorrencia(
  id: string,
  banco?: BancoLocal
): Promise<{ resultado: ResultadoExclusao; arquivos: string[] }> {
  const db = banco ?? (await obterBanco());
  const atual = await obterOcorrencia(id, db);
  if (!atual) return { resultado: 'apagada', arquivos: [] };

  const evidencias = await db.getAllAsync<{
    id: string;
    uri: string;
    sync_status: string;
    status_midia: string;
  }>('SELECT id, uri, sync_status, status_midia FROM evidencia WHERE ocorrencia_id = ?', [id]);
  const constatacoes = await db.getAllAsync<{ id: string }>(
    'SELECT id FROM constatacao WHERE ocorrencia_id = ?',
    [id]
  );

  // ordem obrigatória pelas chaves estrangeiras: filhos antes da ocorrência
  await db.runAsync('DELETE FROM evidencia WHERE ocorrencia_id = ?', [id]);
  await db.runAsync('DELETE FROM constatacao WHERE ocorrencia_id = ?', [id]);
  await db.runAsync('DELETE FROM ocorrencia WHERE id = ?', [id]);

  for (const e of evidencias) await removerMutacoesDaEntidade('evidencia', e.id, db);
  for (const c of constatacoes) await removerMutacoesDaEntidade('constatacao', c.id, db);
  await removerMutacoesDaEntidade('ocorrencia', id, db);

  // uma exclusão só: o servidor derruba constatação e registros por cascade, e
  // um recado por linha faria a fila repetir trabalho à toa.
  //
  // ⚠ Não basta olhar o sync_status da ocorrência. O metadado da evidência sobe
  // no mesmo lote, mas a ocorrência pode ter voltado para 'pendente' por uma
  // edição posterior: nesse caso ela ESTÁ no servidor, com os registros dela, e
  // sem este recado ficaria lá para sempre com a ocorrência já apagada aqui.
  const subiuAlgo =
    atual.sync_status === 'sincronizado' ||
    evidencias.some((e) => e.sync_status === 'sincronizado' || e.status_midia === 'armazenada');
  if (atual.alheia_de) {
    // A ocorrência é de outro fiscal e fica no servidor: daqui só saem as
    // evidências deste aparelho que já subiram, uma a uma.
    for (const e of evidencias) {
      if (e.sync_status === 'sincronizado' || e.status_midia === 'armazenada') {
        await enfileirarExclusao('evidencia', e.id, db);
      }
    }
  } else if (subiuAlgo) {
    await enfileirarExclusao('ocorrencia', id, db);
  }
  await registrarEvento('ocorrencia_apagada', null, db);
  return { resultado: 'apagada', arquivos: evidencias.map((e) => e.uri) };
}

export async function obterConstatacao(
  ocorrenciaId: string,
  banco?: BancoLocal
): Promise<Constatacao | null> {
  const db = banco ?? (await obterBanco());
  return db.getFirstAsync<Constatacao>(
    'SELECT * FROM constatacao WHERE ocorrencia_id = ? ORDER BY criado_em DESC',
    [ocorrenciaId]
  );
}

export interface DadosConstatacao {
  tipo_dano?: Constatacao['tipo_dano'];
  tipo_outro?: string | null;
  descricao?: string | null;
  area_estimada_ha?: number | null;
  endereco?: string | null;
  bairro?: string | null;
  cep?: string | null;
  lat?: number | null;
  lon?: number | null;
  precisao_m?: number | null;
}

// Upsert: a primeira gravação cria; as seguintes editam o mesmo registro (rascunho).
export async function salvarConstatacao(
  ocorrenciaId: string,
  dados: DadosConstatacao,
  banco?: BancoLocal
): Promise<Constatacao> {
  const db = banco ?? (await obterBanco());
  const existente = await obterConstatacao(ocorrenciaId, db);
  if (existente) {
    const agoraIso = agora();
    const mudouDescricao =
      dados.descricao !== undefined && dados.descricao !== existente.descricao;
    const mudouArea =
      dados.area_estimada_ha !== undefined && dados.area_estimada_ha !== existente.area_estimada_ha;
    const atualizada: Constatacao = {
      ...existente,
      descricao_em: mudouDescricao
        ? dados.descricao == null
          ? null
          : agoraIso
        : existente.descricao_em,
      area_em: mudouArea
        ? dados.area_estimada_ha == null
          ? null
          : agoraIso
        : existente.area_em,
      tipo_dano: dados.tipo_dano !== undefined ? dados.tipo_dano : existente.tipo_dano,
      tipo_outro: dados.tipo_outro !== undefined ? dados.tipo_outro : existente.tipo_outro,
      descricao: dados.descricao !== undefined ? dados.descricao : existente.descricao,
      area_estimada_ha:
        dados.area_estimada_ha !== undefined ? dados.area_estimada_ha : existente.area_estimada_ha,
      endereco: dados.endereco !== undefined ? dados.endereco : existente.endereco,
      bairro: dados.bairro !== undefined ? dados.bairro : existente.bairro,
      cep: dados.cep !== undefined ? dados.cep : existente.cep,
      lat: dados.lat !== undefined ? dados.lat : existente.lat,
      lon: dados.lon !== undefined ? dados.lon : existente.lon,
      precisao_m: dados.precisao_m !== undefined ? dados.precisao_m : existente.precisao_m,
      sync_status: 'pendente',
      atualizado_em: agora(),
    };
    await db.runAsync(
      'UPDATE constatacao SET tipo_dano = ?, tipo_outro = ?, descricao = ?, descricao_em = ?, area_estimada_ha = ?, area_em = ?, endereco = ?, bairro = ?, cep = ?, lat = ?, lon = ?, precisao_m = ?, sync_status = ?, atualizado_em = ? WHERE id = ?',
      [
        atualizada.tipo_dano,
        atualizada.tipo_outro,
        atualizada.descricao,
        atualizada.descricao_em,
        atualizada.area_estimada_ha,
        atualizada.area_em,
        atualizada.endereco,
        atualizada.bairro,
        atualizada.cep,
        atualizada.lat,
        atualizada.lon,
        atualizada.precisao_m,
        atualizada.sync_status,
        atualizada.atualizado_em,
        existente.id,
      ]
    );
    await enfileirarMutacao(
      'constatacao',
      existente.id,
      snapshotConstatacao(atualizada),
      atualizada.atualizado_em,
      db
    );
    return atualizada;
  }
  const nova: Constatacao = {
    id: gerarId(),
    ocorrencia_id: ocorrenciaId,
    tipo_dano: dados.tipo_dano ?? null,
    tipo_outro: dados.tipo_outro ?? null,
    descricao: dados.descricao ?? null,
    descricao_em: dados.descricao != null ? agora() : null,
    area_estimada_ha: dados.area_estimada_ha ?? null,
    area_em: dados.area_estimada_ha != null ? agora() : null,
    endereco: dados.endereco ?? null,
    bairro: dados.bairro ?? null,
    cep: dados.cep ?? null,
    lat: dados.lat ?? null,
    lon: dados.lon ?? null,
    precisao_m: dados.precisao_m ?? null,
    sync_status: 'pendente',
    criado_em: agora(),
    atualizado_em: agora(),
  };
  await db.runAsync(
    'INSERT INTO constatacao (id, ocorrencia_id, tipo_dano, tipo_outro, descricao, descricao_em, area_estimada_ha, area_em, endereco, bairro, cep, lat, lon, precisao_m, sync_status, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [
      nova.id,
      nova.ocorrencia_id,
      nova.tipo_dano,
      nova.tipo_outro,
      nova.descricao,
      nova.descricao_em,
      nova.area_estimada_ha,
      nova.area_em,
      nova.endereco,
      nova.bairro,
      nova.cep,
      nova.lat,
      nova.lon,
      nova.precisao_m,
      nova.sync_status,
      nova.criado_em,
      nova.atualizado_em,
    ]
  );
  await enfileirarMutacao('constatacao', nova.id, snapshotConstatacao(nova), nova.atualizado_em, db);
  return nova;
}

function snapshotConstatacao(c: Constatacao): Record<string, unknown> {
  return {
    ocorrencia_id: c.ocorrencia_id,
    tipo_dano: c.tipo_dano,
    // O nome livre viaja em campos_extras. Os seis valores de fábrica vão em
    // `tipo_dano`, que é o enum do servidor; `tipo_outro` é só para o que o
    // fiscal escreveu e não cabe em nenhum deles.
    campos_extras: c.tipo_outro ? { tipo_outro: c.tipo_outro } : null,
    descricao: c.descricao,
    area_estimada_ha: c.area_estimada_ha,
    endereco: c.endereco,
    bairro: c.bairro,
    cep: c.cep,
    lat: c.lat,
    lon: c.lon,
    precisao_m: c.precisao_m,
    criado_em: c.criado_em,
  };
}

