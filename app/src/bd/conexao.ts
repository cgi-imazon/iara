// Banco local do aparelho (expo-sqlite). Toda escrita de campo nasce aqui;
// a sincronização (E3) drena a fila para o servidor. Offline é o estado normal.
import * as SQLite from 'expo-sqlite';

// Migrações locais versionadas por PRAGMA user_version. Só acrescentar no fim.
// Um passo é SQL solto ou uma função, quando ele precisa olhar o banco antes
// de agir (ver `adicionarColuna`).
type PassoDeMigracao = string | ((db: SQLite.SQLiteDatabase) => Promise<void>);

const MIGRACOES: PassoDeMigracao[] = [
  `
  CREATE TABLE IF NOT EXISTS ocorrencia (
    id TEXT PRIMARY KEY,
    titulo TEXT NOT NULL,
    car TEXT,
    status TEXT NOT NULL DEFAULT 'aberta',
    sync_status TEXT NOT NULL DEFAULT 'pendente',
    criado_em TEXT NOT NULL,
    atualizado_em TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS constatacao (
    id TEXT PRIMARY KEY,
    ocorrencia_id TEXT NOT NULL REFERENCES ocorrencia(id),
    tipo_dano TEXT,
    descricao TEXT,
    area_estimada_ha REAL,
    lat REAL,
    lon REAL,
    precisao_m REAL,
    sync_status TEXT NOT NULL DEFAULT 'pendente',
    criado_em TEXT NOT NULL,
    atualizado_em TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_constatacao_ocorrencia ON constatacao (ocorrencia_id);
  `,
  `
  CREATE TABLE IF NOT EXISTS fila_mutacoes (
    id TEXT PRIMARY KEY,
    entidade TEXT NOT NULL,
    entidade_id TEXT NOT NULL,
    dados TEXT NOT NULL,
    atualizado_em TEXT NOT NULL,
    criado_em TEXT NOT NULL,
    tentativas INTEGER NOT NULL DEFAULT 0,
    ultimo_erro TEXT
  );
  CREATE TABLE IF NOT EXISTS evento_uso_local (
    id TEXT PRIMARY KEY,
    evento TEXT NOT NULL,
    criado_em TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE IF NOT EXISTS evidencia (
    id TEXT PRIMARY KEY,
    ocorrencia_id TEXT NOT NULL REFERENCES ocorrencia(id),
    tipo TEXT NOT NULL,
    tipo_documento TEXT,
    numero_documento TEXT,
    pagina INTEGER,
    uri TEXT NOT NULL,
    mime TEXT NOT NULL DEFAULT 'image/jpeg',
    capturada_em TEXT NOT NULL,
    lat REAL,
    lon REAL,
    precisao_m REAL,
    hash_sha256 TEXT NOT NULL,
    tamanho_bytes INTEGER,
    status_midia TEXT NOT NULL DEFAULT 'local',
    sync_status TEXT NOT NULL DEFAULT 'pendente',
    ultimo_erro_midia TEXT,
    criado_em TEXT NOT NULL,
    atualizado_em TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_evidencia_ocorrencia ON evidencia (ocorrencia_id);
  `,
  `
  CREATE TABLE IF NOT EXISTS trilha (
    id TEXT PRIMARY KEY,
    ocorrencia_id TEXT NOT NULL REFERENCES ocorrencia(id),
    pontos TEXT NOT NULL DEFAULT '[]',
    iniciada_em TEXT NOT NULL,
    encerrada_em TEXT,
    sync_status TEXT NOT NULL DEFAULT 'pendente',
    criado_em TEXT NOT NULL,
    atualizado_em TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_trilha_ocorrencia ON trilha (ocorrencia_id);
  `,
  `
  -- Preferências deste aparelho: sede da secretaria (para o filtro por
  -- distância) e foto do agente. Chave/valor de propósito: é ajuste local, não
  -- entidade de domínio, e não entra na fila de sincronização.
  CREATE TABLE IF NOT EXISTS preferencia (
    chave TEXT PRIMARY KEY,
    valor TEXT NOT NULL,
    atualizado_em TEXT NOT NULL
  );
  -- Duração do áudio, em milissegundos. Fica só no aparelho: o servidor lê a
  -- duração do próprio arquivo quando precisar, e registro não tem coluna para ela.
  ALTER TABLE evidencia ADD COLUMN duracao_ms INTEGER;
  `,
  // De onde veio a coordenada da evidência: 'camera' (o disparo aconteceu aqui),
  // 'exif' (o arquivo já sabia onde esteve), 'registro' (o aparelho emprestou a
  // posição de agora a uma foto importada) ou 'ausente'. Viaja até o servidor:
  // as três têm valor probatório diferente e o processo precisa distinguir.
  (db) => adicionarColuna(db, 'evidencia', 'origem_coordenada', 'TEXT'),
  async (db) => {
    // O que o fiscal escreveu quando o tipo foi "Outro". Vai ao servidor dentro
    // de campos_extras, porque constatacao.tipo_dano lá é enum de três valores
    // e alargar enum é migração com deploy coordenado.
    await adicionarColuna(db, 'constatacao', 'tipo_outro', 'TEXT');

    // Catálogo de tipos que o próprio fiscal criou. Fica no aparelho e não entra
    // na fila: é vocabulário de trabalho, não evidência. Sobe junto com a
    // constatação que o usa, dentro de campos_extras.
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS tipo_personalizado (
        nome TEXT PRIMARY KEY,
        criado_em TEXT NOT NULL,
        usos INTEGER NOT NULL DEFAULT 1
      );
    `);
  },
  // Alerta que originou a ocorrência, quando ela nasce do mapa (22/08). O
  // servidor já tinha a coluna; o aparelho não guardava.
  (db) => adicionarColuna(db, 'ocorrencia', 'alerta_id', 'INTEGER'),
  // Retrato do alerta no momento em que a ocorrência nasceu dele: data de
  // detecção, área, classe e CAR, como JSON. Não sobe (o servidor tem o alerta
  // inteiro pelo alerta_id): serve para a linha do tempo mostrar de onde veio
  // a ocorrência mesmo sem rede e mesmo depois de o cache de alertas trocar.
  (db) => adicionarColuna(db, 'ocorrencia', 'alerta_dados', 'TEXT'),
  // Arquivamento (23/08): a ocorrência sai da lista sem sair do processo.
  // Guarda QUANDO foi arquivada, não um estado "arquivada", para desarquivar
  // devolver a ocorrência ao status que ela tinha (aberta ou concluída) sem
  // precisar lembrar qual era.
  (db) => adicionarColuna(db, 'ocorrencia', 'arquivada_em', 'TEXT'),
  // Reparo da fusão de 22/08 (achado em campo, 23/08): as duas linhas paralelas
  // gastaram os MESMOS índices deste array, então um aparelho que avançou o
  // user_version por uma linha nunca roda as migrações da outra, e o guard de
  // coluna duplicada não cura quem já passou do índice. Este passo reaplica
  // TUDO que as duas linhas acrescentaram, de forma idempotente. Sintoma no
  // aparelho do Guilherme: "table evidencia has no column named
  // origem_coordenada" em toda captura de foto e áudio.
  async (db) => {
    await adicionarColuna(db, 'evidencia', 'duracao_ms', 'INTEGER');
    await adicionarColuna(db, 'evidencia', 'origem_coordenada', 'TEXT');
    await adicionarColuna(db, 'constatacao', 'tipo_outro', 'TEXT');
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS tipo_personalizado (
        nome TEXT PRIMARY KEY,
        criado_em TEXT NOT NULL,
        usos INTEGER NOT NULL DEFAULT 1
      );
    `);
    await adicionarColuna(db, 'ocorrencia', 'alerta_id', 'INTEGER');
    await adicionarColuna(db, 'ocorrencia', 'alerta_dados', 'TEXT');
    await adicionarColuna(db, 'ocorrencia', 'arquivada_em', 'TEXT');
  },
  // O que o fiscal escreveu sobre a foto (23/08). Vai ao servidor em
  // `registro.texto` e NÃO é carimbado na imagem: carimbo recodifica o arquivo
  // e muda o hash que prova integridade.
  (db) => adicionarColuna(db, 'evidencia', 'descricao', 'TEXT'),
  // Carimbo de QUANDO cada campo da ficha foi preenchido (23/08). A constatação
  // tem um `atualizado_em` só, e a linha do tempo passou a mostrar nota, área e
  // CAR como itens: sem carimbo por campo, os três apareceriam todos na hora da
  // última edição, o que é mentira sobre o que aconteceu em campo. Só local: o
  // servidor guarda a ficha inteira com o carimbo do dispositivo.
  async (db) => {
    await adicionarColuna(db, 'constatacao', 'descricao_em', 'TEXT');
    await adicionarColuna(db, 'constatacao', 'area_em', 'TEXT');
    await adicionarColuna(db, 'ocorrencia', 'car_em', 'TEXT');
  },
  // Exclusões que ainda não chegaram ao servidor (23/08). O fiscal apaga sem
  // rede, no meio do mato, e a linha some do aparelho na hora; o recado de
  // apagar lá fica aqui até haver sinal. É fila separada da de mutações de
  // propósito: mutação carrega o estado da entidade, e exclusão só carrega o
  // nome dela (a entidade já não existe mais para tirar snapshot).
  async (db) => {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS exclusao (
        id TEXT PRIMARY KEY,
        entidade TEXT NOT NULL,
        entidade_id TEXT NOT NULL,
        criado_em TEXT NOT NULL,
        tentativas INTEGER NOT NULL DEFAULT 0,
        ultimo_erro TEXT
      );
    `);
    // o nome que o fiscal deu quando o tipo do documento é "outro"
    await adicionarColuna(db, 'evidencia', 'tipo_documento_outro', 'TEXT');
  },
  // Detalhe do evento de telemetria (24/08), JSON: { motivo } da falha de
  // sync, { bytes, duracao_ms } do download. Sobe para evento_uso.propriedades
  // no servidor (0077).
  (db) => adicionarColuna(db, 'evento_uso_local', 'propriedades', 'TEXT'),
  // ⚠ Identidade do documento lavrado (25/08). Até aqui o "documento" era o
  // PAR tipo + número, e nada mais: dois termos de embargo sem número eram a
  // mesma coisa para o aplicativo, e as páginas do primeiro apareciam dentro do
  // segundo. O fiscal lavra dois autos parecidos no mesmo dia, e o aplicativo
  // não tem o direito de decidir que são um só.
  //
  // Agora cada documento nasce com um id próprio, como a ocorrência. Página
  // antiga fica com a coluna nula e continua agrupando pelo par, que é o que
  // ela sabe: sem isso, todo documento já capturado viraria uma página solta.
  (db) => adicionarColuna(db, 'evidencia', 'documento_id', 'TEXT'),
  // ⚠ Onde o carimbo mora NESTA foto (26/08). Era um estado só do visor, então
  // arrastar o carimbo de uma foto movia o de todas, inclusive o das páginas de
  // documento. Cada foto tem o seu enquadramento e o seu assunto: o lugar em
  // que o carimbo não atrapalha é decisão por foto.
  //
  // Fica SÓ no aparelho: é escolha de leitura, não dado do processo. O que
  // prova continua sendo lat, lon e capturada_em.
  async (db) => {
    await adicionarColuna(db, 'evidencia', 'carimbo_x', 'REAL');
    await adicionarColuna(db, 'evidencia', 'carimbo_y', 'REAL');
    await adicionarColuna(db, 'evidencia', 'carimbo_giro', 'INTEGER');
  },
  // O carimbo passou a ser manipulado com os dedos (26/08), como o texto sobre
  // uma foto no Instagram: arrastar, girar e ABRIR. Faltava onde guardar o
  // tamanho.
  (db) => adicionarColuna(db, 'evidencia', 'carimbo_escala', 'REAL'),
  // Orientação EXIF da foto na origem (Tailândia, 04/09: "legenda na vertical
  // em foto deitada"). Instrumentação: gravar aqui o que câmera e galeria
  // reportam para, com o dado real do aparelho, decidir o giro padrão do
  // carimbo. Só no aparelho; não sobe.
  (db) => adicionarColuna(db, 'evidencia', 'orientacao', 'INTEGER'),
  // O autuado (19/09): quem responde pelo que foi constatado. Espelha a tabela
  // do servidor criada pela migração 0098, coluna a coluna, porque é a fila que
  // carrega o snapshot e `fronteira.test.ts` cobra os dois lados.
  //
  // ⚠ Uma ocorrência tem NO MÁXIMO um autuado, e pode não ter nenhum: em
  // Tailândia cerca de metade dos embargos é preventiva, sem dono identificado.
  // Linha ausente É o autuado não identificado; não existe flag para isso.
  (db) =>
    db.execAsync(`
      CREATE TABLE IF NOT EXISTS autuado (
        id TEXT PRIMARY KEY,
        ocorrencia_id TEXT NOT NULL,
        nome TEXT,
        cpf_cnpj TEXT,
        logradouro TEXT,
        cep TEXT,
        atividade TEXT,
        telefone TEXT,
        bairro TEXT,
        municipio TEXT,
        uf TEXT,
        numero TEXT,
        rg TEXT,
        complemento TEXT,
        apelido TEXT,
        inscricao_estadual TEXT,
        representante TEXT,
        naturalidade TEXT,
        estado_civil TEXT,
        email TEXT,
        sync_status TEXT NOT NULL DEFAULT 'pendente',
        criado_em TEXT NOT NULL,
        atualizado_em TEXT NOT NULL
      );
    `),
  // Documento EMITIDO pelo órgão (19/09), espelho da migração 0099. Não
  // confundir com `evidencia.documento_id`, que agrupa as páginas de um talão
  // FOTOGRAFADO: um é saída, o outro é entrada.
  //
  // `fatos` guarda o retrato congelado do que foi impresso. Sem ele, corrigir a
  // descrição da constatação em outubro mudaria o auto lavrado em setembro.
  async (db) => {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS documento_emitido (
        id TEXT PRIMARY KEY,
        ocorrencia_id TEXT NOT NULL,
        tipo TEXT NOT NULL,
        cod_municipio_ibge TEXT NOT NULL,
        modelo TEXT,
        numero TEXT,
        serie TEXT,
        ano INTEGER,
        autuado_id TEXT,
        documento_base_id TEXT,
        penalidades TEXT NOT NULL DEFAULT '[]',
        lei_municipal TEXT,
        lei_municipal_data TEXT,
        fatos TEXT NOT NULL,
        sync_status TEXT NOT NULL DEFAULT 'pendente',
        criado_em TEXT NOT NULL,
        atualizado_em TEXT NOT NULL
      );
    `);
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS testemunha (
        id TEXT PRIMARY KEY,
        documento_id TEXT NOT NULL,
        ordem INTEGER NOT NULL,
        nome TEXT,
        endereco TEXT,
        sync_status TEXT NOT NULL DEFAULT 'pendente',
        criado_em TEXT NOT NULL,
        atualizado_em TEXT NOT NULL
      );
    `);
  },
  // O local da ocorrência (19/09): endereço, bairro e CEP saem nos QUATRO
  // talões e eram estado de tela - o fiscal redigitava tudo ao lavrar o segundo
  // documento da mesma ocorrência. Espelha a migração 0102.
  async (db) => {
    await adicionarColuna(db, 'constatacao', 'endereco', 'TEXT');
    await adicionarColuna(db, 'constatacao', 'bairro', 'TEXT');
    await adicionarColuna(db, 'constatacao', 'cep', 'TEXT');
  },
  // O PDF do documento lavrado vira arquivo e sobe para o bucket, como a foto
  // (19/09). `status_pdf` segue o mesmo vocabulário de `evidencia`: local,
  // enviando, armazenada, falha.
  async (db) => {
    await adicionarColuna(db, 'documento_emitido', 'uri_pdf', 'TEXT');
    await adicionarColuna(db, 'documento_emitido', 'hash_pdf', 'TEXT');
    await adicionarColuna(db, 'documento_emitido', 'status_pdf', 'TEXT');
  },
  // ⚠ ESTE PASSO REPETE O DE CIMA DE PROPÓSITO, e a duplicata é o conserto de
  // um erro meu em 19/09: acrescentei o passo do local NO MEIO do vetor, e o
  // índice do vetor É a versão. Aparelho que já estava além daquele índice
  // pulou o passo novo e passou a recusar toda escrita na ficha com "table
  // constatacao has no column named endereco".
  //
  // Reordenar não resolveria: esses aparelhos já têm `user_version` no fim do
  // vetor, e o laço só roda índice MAIOR que ele. A única coisa que os alcança
  // é um passo NOVO, aqui. `adicionarColuna` é idempotente, então quem instalar
  // do zero roda os dois sem estrago.
  //
  // É o mesmo remédio do comentário de `adicionarColuna`, para o mesmo tipo de
  // erro: dois trabalhos gastando o mesmo índice. Passo novo vai no FIM, sempre.
  async (db) => {
    await adicionarColuna(db, 'constatacao', 'endereco', 'TEXT');
    await adicionarColuna(db, 'constatacao', 'bairro', 'TEXT');
    await adicionarColuna(db, 'constatacao', 'cep', 'TEXT');
  },
  // 20/09: o documento lavrado passa a dizer de QUAL modelo saiu.
  // `tipo` é a categoria jurídica e não distingue os dois autos de infração de
  // Ulianópolis nem as duas notificações dela. Espelha a coluna `modelo` da
  // migração 0104 do servidor.
  async (db) => {
    await adicionarColuna(db, 'documento_emitido', 'modelo', 'TEXT');
  },
  // 19/10: o brasão do órgão na cópia compartilhada vira escolha POR FOTO, e
  // desligado por padrão (Flávio). Até aqui ele saía em toda cópia, fixo no
  // canto (pedido de Tailândia, 04/09). Posição e tamanho como os do carimbo,
  // em fração da foto. Só local, como o carimbo: não sobe.
  async (db) => {
    await adicionarColuna(db, 'evidencia', 'brasao_ligado', 'INTEGER NOT NULL DEFAULT 0');
    await adicionarColuna(db, 'evidencia', 'brasao_x', 'REAL');
    await adicionarColuna(db, 'evidencia', 'brasao_y', 'REAL');
    await adicionarColuna(db, 'evidencia', 'brasao_escala', 'REAL');
  },
  // 19/10: saem do aparelho as tabelas de duas funcionalidades aposentadas.
  // O autuado (tela retirada hoje: virá da leitura por OCR do papel) e a
  // lavratura de documentos (retirada em 05/10: `documento_emitido` e
  // `testemunha`). Os passos que as criaram ficam no vetor, porque o índice É a
  // versão; quem instala do zero cria e apaga na mesma abertura, sem estrago.
  // ⚠ O autuado só sai se NÃO houver nada dele por enviar. O iOS build 13 e o
  // versionCode 6 têm a tela (revisão de 20/10/2026, APP-03): um fiscal que
  // preencheu offline e atualizou antes de sincronizar perdia o autuado. Com
  // algo pendente, a tabela e a fila ficam, o sync envia (o servidor aceita
  // `autuado` desde a 0116) e um passo futuro apaga quando estiver vazio.
  async (db) => {
    const linha = await db.getFirstAsync<{ n: number }>(
      `SELECT (SELECT count(*) FROM fila_mutacoes WHERE entidade = 'autuado')
            + (SELECT count(*) FROM autuado WHERE sync_status <> 'sincronizado') AS n`
    );
    const pendente = (linha?.n ?? 0) > 0;
    await db.execAsync(`
      DROP TABLE IF EXISTS testemunha;
      DROP TABLE IF EXISTS documento_emitido;
      ${pendente ? '' : 'DROP TABLE IF EXISTS autuado;'}
    `);
  },
  // Ocorrência de OUTRO fiscal, aberta aqui pelo aviso de ocorrência perto
  // (F2, 0127): `alheia_de` é o nome de quem abriu. Ela existe no aparelho só
  // para receber as fotos deste fiscal; cabeçalho e exclusão dela não sobem.
  'ALTER TABLE ocorrencia ADD COLUMN alheia_de TEXT;',
  // o que o colega já tinha registrado nela quando este fiscal abriu
  // ({"foto": 2}, JSON), para a tela não parecer vazia
  'ALTER TABLE ocorrencia ADD COLUMN alheia_registros TEXT;',
  // Dono de cada linha (03/12/2026, ver bd/dono.ts): celular compartilhado não
  // mistura o que é de um fiscal com o que é de outro, nem manda a fila de um
  // com o token do outro. Nasce nulo e é adotado por quem estiver logado.
  async (db) => {
    for (const tabela of ['ocorrencia', 'fila_mutacoes', 'exclusao', 'evento_uso_local']) {
      await adicionarColuna(db, tabela, 'dono', 'TEXT');
    }
  },
];

// Acrescenta coluna só se ela ainda não existe (SQLite não tem ADD COLUMN IF
// NOT EXISTS). Necessário desde a fusão de 22/08: duas linhas de trabalho
// paralelas gastaram o MESMO índice do array, uma com `origem_coordenada` e a
// outra com `alerta_id`. Qualquer ordem escolhida no merge deixaria um dos
// aparelhos rodando de novo o ALTER que já rodou, e "duplicate column" derruba
// o aplicativo na abertura do banco.
async function adicionarColuna(
  db: SQLite.SQLiteDatabase,
  tabela: string,
  coluna: string,
  tipo: string
): Promise<void> {
  const colunas = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${tabela})`);
  if (colunas.some((c) => c.name === coluna)) return;
  await db.execAsync(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${tipo}`);
}

export type BancoLocal = SQLite.SQLiteDatabase;

let banco: BancoLocal | null = null;
// Abertura em curso. Sem isso, duas telas que montam juntas (a faixa da fila, a
// lista e o menu lateral pedem o banco no mesmo quadro) entram os dois em
// `abrir()` ao mesmo tempo, leem o mesmo `user_version` e rodam a mesma
// migração duas vezes. Enquanto tudo era CREATE TABLE IF NOT EXISTS isso passou
// batido; o primeiro ALTER TABLE derruba o aplicativo com "duplicate column".
let abrindo: Promise<BancoLocal> | null = null;

export async function obterBanco(): Promise<BancoLocal> {
  if (banco) {
    try {
      // A conexão nativa pode morrer quando o Android recria a Activity
      // (ex.: volta da câmera). Sonda barata; se falhar, reabre.
      await banco.getFirstAsync('SELECT 1');
      return banco;
    } catch {
      banco = null;
    }
  }
  if (!abrindo) {
    abrindo = abrir().finally(() => {
      abrindo = null;
    });
  }
  return abrindo;
}

async function abrir(): Promise<BancoLocal> {
  // useNewConnection evita o cache nativo compartilhado, cuja conexão
  // fica órfã após recarga/recriação e rejeita tudo com NullPointerException.
  const db = SQLite.openDatabaseSync('imazon-campo.db', { useNewConnection: true });
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const linha = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const versaoAtual = linha?.user_version ?? 0;
  for (let v = versaoAtual; v < MIGRACOES.length; v++) {
    const passo = MIGRACOES[v];
    if (typeof passo === 'string') {
      await db.execAsync(passo);
    } else {
      await passo(db);
    }
    await db.execAsync(`PRAGMA user_version = ${v + 1}`);
  }
  banco = db;
  return db;
}

// Só para testes: descarta o singleton para reabrir um banco limpo.
export function __zerarConexao() {
  banco = null;
  abrindo = null;
}

// "Apagar dados locais" dos Ajustes. Ordem obrigatória por causa das chaves
// estrangeiras: filhos antes de ocorrencia. Apaga só o que está NESTE
// aparelho; o que já subiu continua no servidor.
//
// ⚠ Só o de quem está logado (03/12/2026, bd/dono.ts): num celular
// compartilhado, o "apagar" de uma pessoa levava junto o que a outra ainda não
// tinha enviado, sem aviso, porque a contagem da tela já era só da primeira.
export async function apagarDadosLocais(
  dono: string | null,
  bancoExterno?: BancoLocal
): Promise<void> {
  const db = bancoExterno ?? (await obterBanco());
  const minhas = 'SELECT id FROM ocorrencia WHERE dono IS ?';
  await db.runAsync('DELETE FROM fila_mutacoes WHERE dono IS ?', [dono]);
  // as exclusões pendentes ficam: são pedidos de apagar no servidor que a
  // pessoa já fez, e "limpar o aparelho" não pode desfazê-los
  await db.runAsync('DELETE FROM evento_uso_local WHERE dono IS ?', [dono]);
  await db.runAsync(`DELETE FROM trilha WHERE ocorrencia_id IN (${minhas})`, [dono]);
  await db.runAsync(`DELETE FROM evidencia WHERE ocorrencia_id IN (${minhas})`, [dono]);
  await db.runAsync(`DELETE FROM constatacao WHERE ocorrencia_id IN (${minhas})`, [dono]);
  await db.runAsync('DELETE FROM ocorrencia WHERE dono IS ?', [dono]);
}
