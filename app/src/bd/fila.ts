// Fila de mutações da sincronização (F4) e eventos locais de telemetria.
// Cada escrita de campo entra aqui como um snapshot da entidade; o motor de
// sync (src/sync.ts) drena a fila quando há rede. mutation_id nasce no aparelho.
import { emitir } from '../eventos';
import { gerarId } from '../ids';
import { BancoLocal, obterBanco } from './conexao';
import { donoAtual } from './dono';

export interface ItemFila {
  id: string;
  // `trilha` saiu em 23/08: a gravação de trilha não entra na V1 (F2, modo
  // Avenza) e nada no aplicativo criava uma desde 21/08. A tabela do servidor
  // fica de pé para quando a feature voltar.
  entidade: 'ocorrencia' | 'constatacao' | 'evidencia' | 'autuado';
  entidade_id: string;
  dados: string; // JSON serializado
  atualizado_em: string;
  criado_em: string;
  tentativas: number;
  ultimo_erro: string | null;
}

export async function enfileirarMutacao(
  entidade: ItemFila['entidade'],
  entidadeId: string,
  dados: Record<string, unknown>,
  atualizadoEm: string,
  banco?: BancoLocal
): Promise<void> {
  const db = banco ?? (await obterBanco());
  // Ocorrência de outro fiscal (aviso de ocorrência perto): o cabeçalho é de
  // quem abriu e o servidor recusaria. Não entra na fila, e a linha local
  // continua "No Servidor".
  if (entidade === 'ocorrencia' || entidade === 'constatacao') {
    const ocorrenciaId = entidade === 'ocorrencia' ? entidadeId : String(dados.ocorrencia_id ?? '');
    const dona = await db.getFirstAsync<{ alheia_de: string | null }>(
      'SELECT alheia_de FROM ocorrencia WHERE id = ?',
      [ocorrenciaId]
    );
    if (dona?.alheia_de) {
      await db.runAsync(`UPDATE ${entidade} SET sync_status = 'sincronizado' WHERE id = ?`, [
        entidadeId,
      ]);
      return;
    }
  }
  await db.runAsync(
    'INSERT INTO fila_mutacoes (id, entidade, entidade_id, dados, atualizado_em, criado_em, dono) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [
      gerarId(),
      entidade,
      entidadeId,
      JSON.stringify(dados),
      atualizadoEm,
      new Date().toISOString(),
      donoAtual(),
    ]
  );
  // acorda o motor de sincronização: o que o fiscal acabou de registrar sobe
  // agora, se houver sinal, sem esperar a próxima ronda nem o botão
  emitir('fila-mudou');
}

export async function listarFila(banco?: BancoLocal): Promise<ItemFila[]> {
  const db = banco ?? (await obterBanco());
  // Só a fila de quem está logado: a de outra pessoa no mesmo celular subiria
  // com o token errado e trocaria o autor no servidor (bd/dono.ts).
  return db.getAllAsync<ItemFila>(
    'SELECT * FROM fila_mutacoes WHERE dono IS ? ORDER BY criado_em LIMIT 200',
    [donoAtual()]
  );
}

// Quanto trabalho ainda espera rede: mutações, exclusões e os bytes das mídias
// cujo metadado já subiu (o mesmo critério de `listarMidiasPendentes`). O motor
// só agenda a ronda de fundo enquanto isto for maior que zero; contando só as
// mutações, uma foto cujo upload falhou com a fila já vazia ficava parada até o
// próximo gatilho (revisão de 20/10/2026, APP-04).
export async function contarFila(banco?: BancoLocal): Promise<number> {
  const db = banco ?? (await obterBanco());
  const linha = await db.getFirstAsync<{ total: number }>(
    `SELECT (SELECT count(*) FROM fila_mutacoes WHERE dono IS ?1)
          + (SELECT count(*) FROM exclusao WHERE dono IS ?1)
          + (SELECT count(*) FROM evidencia e JOIN ocorrencia o ON o.id = e.ocorrencia_id
              WHERE e.status_midia IN ('local', 'falha') AND e.sync_status = 'sincronizado'
                AND o.dono IS ?1) AS total`,
    [donoAtual()]
  );
  return linha?.total ?? 0;
}

export async function removerDaFila(ids: string[], banco?: BancoLocal): Promise<void> {
  if (ids.length === 0) return;
  const db = banco ?? (await obterBanco());
  const marcadores = ids.map(() => '?').join(',');
  await db.runAsync(`DELETE FROM fila_mutacoes WHERE id IN (${marcadores})`, ids);
  emitir('fila-mudou');
}

// Some com o que ainda não subiu de uma entidade apagada no aparelho. Sem isto,
// o fiscal apaga a foto e a fila continua tentando enviar o metadado dela para
// sempre, com o arquivo já fora do disco.
export async function removerMutacoesDaEntidade(
  entidade: ItemFila['entidade'],
  entidadeId: string,
  banco?: BancoLocal
): Promise<void> {
  const db = banco ?? (await obterBanco());
  await db.runAsync('DELETE FROM fila_mutacoes WHERE entidade = ? AND entidade_id = ?', [
    entidade,
    entidadeId,
  ]);
  emitir('fila-mudou');
}

export async function registrarFalha(
  id: string,
  motivo: string,
  banco?: BancoLocal
): Promise<void> {
  const db = banco ?? (await obterBanco());
  await db.runAsync(
    'UPDATE fila_mutacoes SET tentativas = tentativas + 1, ultimo_erro = ? WHERE id = ?',
    [motivo, id]
  );
}

export async function marcarStatusEntidade(
  entidade: ItemFila['entidade'],
  entidadeId: string,
  status: 'pendente' | 'enviando' | 'sincronizado' | 'falha',
  banco?: BancoLocal
): Promise<void> {
  const db = banco ?? (await obterBanco());
  await db.runAsync(`UPDATE ${entidade} SET sync_status = ? WHERE id = ?`, [status, entidadeId]);
}

// Telemetria local (evento_uso): sobe junto com a sync. `propriedades` é o
// detalhe que o nome do evento não carrega ({ motivo }, { bytes, duracao_ms });
// nunca dado pessoal.
export async function registrarEvento(
  evento: string,
  propriedades?: Record<string, unknown> | null,
  banco?: BancoLocal
): Promise<void> {
  const db = banco ?? (await obterBanco());
  await db.runAsync(
    'INSERT INTO evento_uso_local (id, evento, propriedades, criado_em, dono) VALUES (?, ?, ?, ?, ?)',
    [
      gerarId(),
      evento,
      propriedades ? JSON.stringify(propriedades) : null,
      new Date().toISOString(),
      donoAtual(),
    ]
  );
}

export async function listarEventos(
  banco?: BancoLocal
): Promise<{ id: string; evento: string; propriedades: string | null; criado_em: string }[]> {
  const db = banco ?? (await obterBanco());
  return db.getAllAsync(
    'SELECT * FROM evento_uso_local WHERE dono IS ? ORDER BY criado_em LIMIT 200',
    [donoAtual()]
  );
}

export async function removerEventos(ids: string[], banco?: BancoLocal): Promise<void> {
  if (ids.length === 0) return;
  const db = banco ?? (await obterBanco());
  const marcadores = ids.map(() => '?').join(',');
  await db.runAsync(`DELETE FROM evento_uso_local WHERE id IN (${marcadores})`, ids);
}

// ---------------------------------------------------------------------------
// Exclusões pendentes
//
// Apagar é um ato como editar (relatado por Flávio, 23/08): o aparelho apaga na
// hora e o servidor obedece quando houver rede. Até 23/08 o aplicativo se
// RECUSAVA a apagar o que já tinha subido, e o fiscal ficava com foto errada e
// ocorrência de teste na conta dele para sempre.
// ---------------------------------------------------------------------------

export interface Exclusao {
  id: string;
  entidade: ItemFila['entidade'];
  entidade_id: string;
  criado_em: string;
  tentativas: number;
  ultimo_erro: string | null;
}

export async function enfileirarExclusao(
  entidade: ItemFila['entidade'],
  entidadeId: string,
  banco?: BancoLocal
): Promise<void> {
  const db = banco ?? (await obterBanco());
  await db.runAsync(
    'INSERT INTO exclusao (id, entidade, entidade_id, criado_em, dono) VALUES (?, ?, ?, ?, ?)',
    [gerarId(), entidade, entidadeId, new Date().toISOString(), donoAtual()]
  );
  emitir('fila-mudou');
}

export async function listarExclusoes(banco?: BancoLocal): Promise<Exclusao[]> {
  const db = banco ?? (await obterBanco());
  return db.getAllAsync<Exclusao>(
    'SELECT * FROM exclusao WHERE dono IS ? ORDER BY criado_em LIMIT 100',
    [donoAtual()]
  );
}

export async function removerExclusoes(ids: string[], banco?: BancoLocal): Promise<void> {
  if (ids.length === 0) return;
  const db = banco ?? (await obterBanco());
  const marcadores = ids.map(() => '?').join(',');
  await db.runAsync(`DELETE FROM exclusao WHERE id IN (${marcadores})`, ids);
  emitir('fila-mudou');
}

export async function registrarFalhaExclusao(
  id: string,
  motivo: string,
  banco?: BancoLocal
): Promise<void> {
  const db = banco ?? (await obterBanco());
  await db.runAsync(
    'UPDATE exclusao SET tentativas = tentativas + 1, ultimo_erro = ? WHERE id = ?',
    [motivo, id]
  );
}
