// A fronteira entre o aparelho e o servidor, cobrada nas DUAS direções.
//
// Por que este arquivo existe: quatro defeitos distintos nasceram exatamente
// aqui, e os quatro quebraram EM SILÊNCIO, com todos os outros testes verdes.
//
//   20/08  a fila dizia `evidencia` e a função só aceita `registro`: toda foto
//          voltava com "entidade desconhecida" e nunca subia
//   21/08  a tabela local diz `capturada_em` e a coluna é `capturado_em`, NOT
//          NULL: toda evidência falhava e reenviava para sempre
//   22/08  o aparelho mandava `car` e a função lê `cod_imovel`: o CAR nunca
//          chegava ao servidor
//   24/08  o servidor lia `caminho_armazenamento` de um payload que NUNCA o
//          continha, e o upsert zerava o caminho do arquivo a cada reenvio: a
//          evidência sumia da web com o arquivo intacto no bucket (migração 0076)
//
// Os três primeiros são a mesma falha: o aparelho manda uma chave que o servidor
// não lê. O quarto é a falha INVERSA: o servidor lê uma chave que o aparelho
// nunca manda. Por isso o teste cobra os dois sentidos.
//
// ⚠ Este teste não fala com o Postgres de propósito (quem valida SQL é o banco).
// Ele compara o que a fila produz contra uma transcrição do que a função lê. Se
// `aplicar_mutacoes` mudar, ESTA LISTA muda junto, e é isso que se quer: obriga
// quem mexe de um lado a olhar o outro.
import { __zerarConexao } from './bd/conexao';
import { registrarEvidencia, registrarPonto, atualizarEvidencia } from './bd/evidencias';
import { listarFila } from './bd/fila';
import {
  arquivarOcorrencia,
  atualizarOcorrencia,
  criarOcorrencia,
  salvarConstatacao,
} from './bd/ocorrencias';
import { dadosNoServidor } from './sync';

jest.mock('expo-sqlite');
jest.mock('expo-crypto');

const { __limparBancos } = jest.requireMock('expo-sqlite');

beforeEach(() => {
  __limparBancos();
  __zerarConexao();
});

// ---------------------------------------------------------------------------
// O contrato: cada chave que `aplicar_mutacoes` lê de `dados`.
// Transcrito da migração 0124 (a versão vigente; as chaves lidas são as mesmas
// desde a 0116 para as quatro entidades abaixo), ramo por ramo.
// `lat` e `lon` entram por `ponto(dados)`, que é chamada com o payload inteiro.
// ---------------------------------------------------------------------------
const LIDAS_PELO_SERVIDOR: Record<string, string[]> = {
  ocorrencia: ['titulo', 'alerta_id', 'cod_imovel', 'status', 'arquivada_em', 'criado_em'],
  constatacao: [
    'ocorrencia_id', 'tipo_dano', 'descricao', 'area_estimada_ha', 'precisao_m',
    'campos_extras', 'criado_em', 'lat', 'lon',
    // 0102: o local do fato em texto, que sai nos quatro talões.
    'endereco', 'bairro', 'cep',
  ],
  registro: [
    'ocorrencia_id', 'tipo', 'texto', 'caminho_armazenamento', 'hash_sha256', 'precisao_m',
    'capturado_em', 'origem_coordenada', 'tipo_documento', 'documento_id',
    'numero_documento',
    'tipo_documento_outro', 'serie', 'pagina', 'mime', 'tamanho_bytes', 'criado_em',
    'lat', 'lon',
  ],
  trilha: ['ocorrencia_id', 'pontos', 'iniciada_em', 'encerrada_em', 'criado_em'],
};

// Chaves que o servidor lê e o aparelho NUNCA manda, de propósito. Toda entrada
// aqui é uma decisão, não um esquecimento, e precisa do porquê escrito.
const SO_O_SERVIDOR_PREENCHE: Record<string, string[]> = {
  ocorrencia: [],
  constatacao: [],
  registro: [
    // Quem sabe onde o objeto ficou é o servidor, DEPOIS que os bytes sobem
    // (`sync.ts` grava por PostgREST). Mandar do aparelho seria mentira, e foi
    // o upsert sobrescrever com o nada que causou o defeito de 24/08. Desde a
    // 0076 o ON CONFLICT protege com coalesce.
    'caminho_armazenamento',
    // O aparelho manda `tipo_documento_outro`; a 0070 é que decide guardar esse
    // nome livre em `serie`, que é coluna de texto que nunca teve uso.
    'serie',
  ],
  trilha: [],
};

// A tradução de entidade, que é a fronteira mais grosseira: a fila local fala
// "evidencia" e o servidor só conhece "registro".
const ENTIDADE_NO_SERVIDOR: Record<string, string> = {
  ocorrencia: 'ocorrencia',
  constatacao: 'constatacao',
  evidencia: 'registro',
};

/** Roda tudo que o fiscal faz em campo e devolve as chaves que cada entidade
 *  põe na fila, já traduzidas para o vocabulário do servidor. */
async function chavesQueOAparelhoManda(): Promise<Record<string, Set<string>>> {
  const o = await criarOcorrencia('Fronteira');
  await atualizarOcorrencia(o.id, { car: 'PA-1500602-ABC', titulo: 'Editada' });
  await arquivarOcorrencia(o.id, true);

  await salvarConstatacao(o.id, {
    tipo_dano: 'mineracao',
    tipo_outro: null,
    descricao: 'clareira',
    area_estimada_ha: 3.5,
    lat: -2.99,
    lon: -47.35,
    precisao_m: 8,
  });
  // segunda gravação: é o caminho de EDIÇÃO da ficha, que tem snapshot próprio
  await salvarConstatacao(o.id, { tipo_dano: 'outro', tipo_outro: 'Transporte de madeira' });
  // o local do fato, que todo documento da ocorrência reusa
  await salvarConstatacao(o.id, {
    endereco: 'Vicinal do Km 35',
    bairro: 'Zona rural',
    cep: '68695-000',
  });

  const foto = await registrarEvidencia({
    ocorrenciaId: o.id,
    tipo: 'foto',
    uri: 'file:///f.jpg',
    base64: 'YWJj',
    lat: -2.99,
    lon: -47.35,
    precisaoM: 8,
    origemCoordenada: 'camera',
    mime: 'image/jpeg',
    descricao: 'porteira',
  });
  // editar a descrição REENFILEIRA a evidência: é o gesto que zerava o caminho
  await atualizarEvidencia(foto.id, { descricao: 'porteira da fazenda' });

  await registrarEvidencia({
    ocorrenciaId: o.id,
    tipo: 'documento',
    uri: 'file:///d.jpg',
    base64: 'YWJj',
    mime: 'image/jpeg',
    tipoDocumento: 'outro',
    tipoDocumentoOutro: 'Termo de doação',
    numeroDocumento: '12/2026',
    pagina: 1,
  });

  await registrarEvidencia({
    ocorrenciaId: o.id,
    tipo: 'audio',
    uri: 'file:///a.m4a',
    base64: 'YWJj',
    mime: 'audio/m4a',
    duracaoMs: 4200,
  });

  await registrarPonto(o.id, { lat: -2.99, lon: -47.35, precisaoM: 5 });

  const porEntidade: Record<string, Set<string>> = {};
  for (const item of await listarFila()) {
    const alvo = ENTIDADE_NO_SERVIDOR[item.entidade];
    const dados = dadosNoServidor(item.entidade, JSON.parse(item.dados));
    porEntidade[alvo] ??= new Set();
    for (const chave of Object.keys(dados)) porEntidade[alvo].add(chave);
  }
  return porEntidade;
}

describe('a fronteira entre o aparelho e o servidor', () => {
  it('toda entidade da fila tem nome conhecido no servidor', async () => {
    const enviadas = await chavesQueOAparelhoManda();
    for (const entidade of Object.keys(enviadas)) {
      // undefined aqui é o defeito de 20/08: "entidade desconhecida: evidencia"
      expect(entidade).toBeDefined();
      expect(LIDAS_PELO_SERVIDOR[entidade]).toBeDefined();
    }
  });

  it('não manda chave que o servidor ignora', async () => {
    // Este é o teste que teria pego `capturada_em` e `car`: o aparelho gravava
    // com carinho um campo que a função nunca lia, e ninguém via.
    const enviadas = await chavesQueOAparelhoManda();
    for (const [entidade, chaves] of Object.entries(enviadas)) {
      const conhecidas = LIDAS_PELO_SERVIDOR[entidade];
      const ignoradas = [...chaves].filter((c) => !conhecidas.includes(c)).sort();
      expect({ entidade, ignoradas }).toEqual({ entidade, ignoradas: [] });
    }
  });

  it('não deixa o servidor lendo chave que ninguém preenche', async () => {
    // A direção inversa, e é a que faltava: em 24/08 o servidor lia
    // `caminho_armazenamento` de um payload que nunca o trazia, e o upsert
    // apagava o ponteiro do arquivo. Chave sem remetente ou é bug, ou é decisão
    // escrita em SO_O_SERVIDOR_PREENCHE.
    const enviadas = await chavesQueOAparelhoManda();
    for (const [entidade, conhecidas] of Object.entries(LIDAS_PELO_SERVIDOR)) {
      if (entidade === 'trilha') continue; // aposentada em 23/08, nada a enfileira
      const mandadas = enviadas[entidade] ?? new Set<string>();
      const permitidas = SO_O_SERVIDOR_PREENCHE[entidade] ?? [];
      const semRemetente = conhecidas
        .filter((c) => !mandadas.has(c) && !permitidas.includes(c))
        .sort();
      expect({ entidade, semRemetente }).toEqual({ entidade, semRemetente: [] });
    }
  });

  it('a trilha não entra mais na fila', async () => {
    // Aposentada em 23/08. O ramo continua no servidor para a F2 voltar sem
    // migração, mas nada no aparelho pode criar uma.
    const enviadas = await chavesQueOAparelhoManda();
    expect(enviadas['trilha']).toBeUndefined();
  });

  it('a evidência carrega a procedência da coordenada, sempre', async () => {
    // `origem_coordenada` distingue foto tirada aqui, foto com EXIF e foto que
    // pegou emprestada a posição do aparelho. As três valem coisas diferentes
    // num processo, e a coluna é do servidor desde a 0060.
    const enviadas = await chavesQueOAparelhoManda();
    expect(enviadas['registro'].has('origem_coordenada')).toBe(true);
  });
});
