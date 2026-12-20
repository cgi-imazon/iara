// Cliente Supabase falso para os testes. O Jest pega este arquivo quando um
// teste chama jest.mock('./supabase').
//
// A ideia é ser configurável e burro: cada teste declara o que a chamada deve
// devolver e depois confere o que foi pedido. Nada de simular o Postgres.

type Resposta = { data?: unknown; error?: unknown };
/** Uma resposta fixa, ou uma função dos argumentos da chamada. */
type Responder = Resposta | ((argumentos: any) => Resposta);

interface Estado {
  rpc: Map<string, Responder>;
  upload: Resposta;
  download: Resposta;
  urlsAssinadas: Resposta;
  update: Resposta;
  insert: Resposta;
  select: Map<string, Resposta>;
  login: Responder;
  sessao: Resposta;
  funcoes: Map<string, Responder>;
  chamadas: { metodo: string; alvo: string; argumentos: unknown[] }[];
}

const estado: Estado = criarEstado();

function criarEstado(): Estado {
  return {
    rpc: new Map(),
    upload: { error: null },
    download: { data: null, error: { message: 'nao encontrado' } },
    urlsAssinadas: { data: [], error: null },
    update: { data: [{ id: 'ok' }] },
    insert: { error: null },
    select: new Map(),
    login: { data: { user: { id: 'usuario-teste' } }, error: null },
    sessao: {
      data: { session: { access_token: 'jwt', user: { id: 'usuario-teste' } } },
      error: null,
    },
    funcoes: new Map(),
    chamadas: [],
  };
}

function registrar(metodo: string, alvo: string, ...argumentos: unknown[]) {
  estado.chamadas.push({ metodo, alvo, argumentos });
}

// ---------------------------------------------------------------------------
// Controles para os testes
// ---------------------------------------------------------------------------

export function __limpar(): void {
  Object.assign(estado, criarEstado());
}

export function __definirRpc(nome: string, resposta: Responder): void {
  estado.rpc.set(nome, resposta);
}

export function __definirUpload(resposta: Resposta): void {
  estado.upload = resposta;
}

/** Conteúdo do objeto baixado do Storage, como texto. */
export function __definirDownload(conteudo: string | null): void {
  estado.download =
    conteudo === null
      ? { data: null, error: { message: 'nao encontrado' } }
      : { data: { text: async () => conteudo }, error: null };
}

export function __definirUrlsAssinadas(urls: { path: string; signedUrl: string }[]): void {
  estado.urlsAssinadas = { data: urls, error: null };
}

export function __definirUpdate(resposta: Resposta): void {
  estado.update = resposta;
}

export function __definirInsert(resposta: Resposta): void {
  estado.insert = resposta;
}

export function __definirSelect(tabela: string, resposta: Resposta): void {
  estado.select.set(tabela, resposta);
}

/** Resposta de uma Edge Function (`functions.invoke`). */
export function __definirFuncao(nome: string, resposta: Responder): void {
  estado.funcoes.set(nome, resposta);
}

/** Fixa, ou função das credenciais (para a senha nova entrar e a velha não). */
export function __definirLogin(resposta: Responder): void {
  estado.login = resposta;
}

export function __definirSessao(resposta: Resposta): void {
  estado.sessao = resposta;
}

export function __chamadas(): Estado['chamadas'] {
  return estado.chamadas;
}

/** Erro com a cara de falha de rede, que o código trata como "fica para depois". */
export const ERRO_DE_REDE = { message: 'Network request failed', status: 0 };

// ---------------------------------------------------------------------------
// O cliente
// ---------------------------------------------------------------------------

function construtorDeConsulta(tabela: string) {
  const encadeavel: Record<string, unknown> = {};
  const devolver = () => estado.select.get(tabela) ?? { data: null, error: null };

  const alvo = {
    select: (..._a: unknown[]) => {
      registrar('select', tabela, ..._a);
      return alvo;
    },
    eq: (..._a: unknown[]) => alvo,
    order: (..._a: unknown[]) => alvo,
    limit: (..._a: unknown[]) => alvo,
    single: async () => devolver(),
    maybeSingle: async () => devolver(),
    insert: async (linhas: unknown) => {
      registrar('insert', tabela, linhas);
      return estado.insert;
    },
    upsert: async (linhas: unknown, opcoes?: unknown) => {
      registrar('upsert', tabela, linhas, opcoes);
      return estado.insert;
    },
    update: (valores: unknown) => {
      registrar('update', tabela, valores);
      return {
        eq: () => ({
          select: async () => estado.update,
        }),
      };
    },
    // permite `await supabase.from('x').select(...)` sem .single()
    then: (resolver: (v: Resposta) => unknown) => Promise.resolve(devolver()).then(resolver),
  };
  Object.assign(encadeavel, alvo);
  return alvo;
}

export const supabase = {
  functions: {
    invoke: async (nome: string, opcoes?: { body?: unknown }) => {
      registrar('invoke', nome, opcoes?.body);
      const r = estado.funcoes.get(nome);
      if (!r) return { data: null, error: { message: `função ${nome} sem resposta no teste` } };
      return typeof r === 'function' ? r(opcoes?.body) : r;
    },
  },
  from: (tabela: string) => construtorDeConsulta(tabela),

  rpc: async (nome: string, argumentos?: unknown) => {
    registrar('rpc', nome, argumentos);
    const responder = estado.rpc.get(nome);
    if (!responder) return { data: null, error: null };
    return typeof responder === 'function' ? responder(argumentos) : responder;
  },

  storage: {
    from: (bucket: string) => ({
      upload: async (caminho: string, bytes: unknown, opcoes?: unknown) => {
        registrar('upload', `${bucket}/${caminho}`, opcoes);
        return estado.upload;
      },
      download: async (caminho: string) => {
        registrar('download', `${bucket}/${caminho}`);
        return estado.download;
      },
      createSignedUrls: async (caminhos: string[], validade: number) => {
        registrar('createSignedUrls', bucket, caminhos, validade);
        return estado.urlsAssinadas;
      },
      remove: async (caminhos: string[]) => {
        registrar('remove', bucket, caminhos);
        return { error: null };
      },
    }),
  },

  auth: {
    signInWithPassword: async (credenciais: unknown) => {
      registrar('signInWithPassword', 'auth', credenciais);
      return typeof estado.login === 'function' ? estado.login(credenciais) : estado.login;
    },
    getSession: async () => estado.sessao,
    // o cliente real renova o token aqui; no falso, devolver a mesma sessão
    // basta para separar "expirado" de "sem rede" nos testes
    refreshSession: async () => {
      registrar('refreshSession', 'auth');
      return estado.sessao;
    },
    startAutoRefresh: async () => undefined,
    stopAutoRefresh: async () => undefined,
    signOut: async () => {
      registrar('signOut', 'auth');
      return { error: null };
    },
  },
};
