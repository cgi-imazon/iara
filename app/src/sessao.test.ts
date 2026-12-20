import {
  carregarSessao,
  criarSenhaDefinitiva,
  entrar,
  ERRO_PROVISORIA_VENCIDA,
  revalidarSessao,
  sair,
  SenhaProvisoria,
} from './sessao';

jest.mock('expo-secure-store');
jest.mock('./supabase');

const { __limpar: __limparSegredos } = jest.requireMock('expo-secure-store');
const {
  __limpar: __limparSupabase,
  __definirFuncao,
  __definirLogin,
  __definirSelect,
  __definirSessao,
  __chamadas,
  ERRO_DE_REDE,
} = jest.requireMock('./supabase');

const PERFIL = {
  id: 'abc-123',
  nome: 'Fiscal Paragominas',
  papel: 'fiscal',
  ativo: true,
  tenant_id: 'tenant-1',
  tenant: { slug: 'paragominas', nome: 'SEMMA Paragominas' },
};

function perfilResponde(perfil: object | null, erro: unknown = null) {
  __definirSelect('perfil', { data: perfil, error: erro });
}

beforeEach(() => {
  __limparSegredos();
  __limparSupabase();
  __definirLogin({ data: { user: { id: 'abc-123' } }, error: null });
  perfilResponde(PERFIL);
});

describe('entrar', () => {
  it('guarda a identidade e devolve órgão e papel', async () => {
    const sessao = await entrar('fiscal@paragominas.dev', 'senha-boa');

    expect(sessao.usuarioId).toBe('abc-123');
    expect(sessao.papel).toBe('fiscal');
    expect(sessao.orgaoSlug).toBe('paragominas');
    expect(sessao.tenantId).toBe('tenant-1');
    expect(await carregarSessao()).toEqual(sessao);
  });

  it('sem rede, a mensagem manda procurar sinal em vez de culpar a senha', async () => {
    __definirLogin({ data: null, error: ERRO_DE_REDE });

    await expect(entrar('fiscal@paragominas.dev', 'senha-boa')).rejects.toThrow(/precisa de rede/i);
    expect(await carregarSessao()).toBeNull();
  });

  it('credencial errada não vira mensagem de rede', async () => {
    __definirLogin({ data: null, error: { message: 'Invalid login credentials', status: 400 } });

    await expect(entrar('fiscal@paragominas.dev', 'errada')).rejects.toThrow(/e-mail ou senha incorretos/i);
  });

  it('conta sem perfil no órgão não entra', async () => {
    perfilResponde(null, { message: 'no rows' });

    await expect(entrar('estranho@outro.dev', 'senha')).rejects.toThrow(/sem perfil/i);
    expect(await carregarSessao()).toBeNull();
  });

  it('conta desativada não entra', async () => {
    perfilResponde({ ...PERFIL, ativo: false });

    await expect(entrar('fiscal@paragominas.dev', 'senha')).rejects.toThrow(/desativada/i);
  });
});

describe('carregarSessao', () => {
  it('não toca a rede: é o que faz o aplicativo abrir em campo', async () => {
    await entrar('fiscal@paragominas.dev', 'senha-boa');
    const antes = __chamadas().length;

    const sessao = await carregarSessao();

    expect(sessao?.nome).toBe('Fiscal Paragominas');
    expect(__chamadas().length).toBe(antes);
  });

  it('sem ninguém logado devolve null', async () => {
    expect(await carregarSessao()).toBeNull();
  });
});

describe('revalidarSessao', () => {
  it('falha de rede não derruba a sessão: sem sinal é o estado normal', async () => {
    const sessao = await entrar('fiscal@paragominas.dev', 'senha-boa');
    __definirSessao({ data: null, error: ERRO_DE_REDE });

    expect(await revalidarSessao()).toEqual(sessao);
    expect(await carregarSessao()).not.toBeNull();
  });

  it('refresh vencido ou conta removida encerra a sessão local', async () => {
    await entrar('fiscal@paragominas.dev', 'senha-boa');
    __definirSessao({ data: { session: null }, error: null });

    expect(await revalidarSessao()).toBeNull();
    expect(await carregarSessao()).toBeNull();
  });

  it('conta desativada no servidor encerra a sessão local (a 0128 já não deixa ela ver nada)', async () => {
    await entrar('fiscal@paragominas.dev', 'senha-boa');
    __definirSessao({
      data: { session: { access_token: 'jwt', user: { id: 'abc-123' } } },
      error: null,
    });
    perfilResponde({ ...PERFIL, ativo: false });

    expect(await revalidarSessao()).toBeNull();
    expect(await carregarSessao()).toBeNull();
  });

  it('com rede, atualiza o que mudou no perfil', async () => {
    await entrar('fiscal@paragominas.dev', 'senha-boa');
    __definirSessao({
      data: { session: { access_token: 'jwt', user: { id: 'abc-123' } } },
      error: null,
    });
    perfilResponde({ ...PERFIL, papel: 'coordenador' });

    expect((await revalidarSessao())?.papel).toBe('coordenador');
    expect((await carregarSessao())?.papel).toBe('coordenador');
  });
});

describe('sair', () => {
  it('apaga a identidade local', async () => {
    await entrar('fiscal@paragominas.dev', 'senha-boa');
    await sair();

    expect(await carregarSessao()).toBeNull();
    expect(__chamadas().some((c: { metodo: string }) => c.metodo === 'signOut')).toBe(true);
  });
});

describe('senha provisória', () => {
  const EM_UMA_HORA = () => new Date(Date.now() + 3600 * 1000).toISOString();
  const HA_UMA_HORA = () => new Date(Date.now() - 3600 * 1000).toISOString();

  function loginProvisorio(ate: string) {
    // A senha provisória abre sessão com a marca; a nova, sem ela.
    __definirLogin((c: { password: string }) =>
      c.password === 'Nova2026'
        ? { data: { user: { id: 'abc-123', app_metadata: {} } }, error: null }
        : {
            data: {
              user: { id: 'abc-123', app_metadata: { senha_provisoria: true, provisoria_ate: ate } },
            },
            error: null,
          }
    );
  }

  it('entrar com ela pede a senha nova e NÃO guarda identidade', async () => {
    loginProvisorio(EM_UMA_HORA());

    const erro = await entrar(' fiscal@paragominas.dev ', 'mata3rio').catch((e) => e);
    expect(erro).toBeInstanceOf(SenhaProvisoria);
    expect(erro.vencida).toBe(false);
    expect(erro.email).toBe('fiscal@paragominas.dev');
    expect(await carregarSessao()).toBeNull();
  });

  it('vencida, avisa sem oferecer o formulário', async () => {
    loginProvisorio(HA_UMA_HORA());

    const erro = await entrar('fiscal@paragominas.dev', 'mata3rio').catch((e) => e);
    expect(erro.vencida).toBe(true);
  });

  it('criar a senha chama a função e entra de novo com a nova', async () => {
    loginProvisorio(EM_UMA_HORA());
    __definirFuncao('admin-usuarios', { data: { ok: true }, error: null });

    const sessao = await criarSenhaDefinitiva('fiscal@paragominas.dev', 'Nova2026');

    expect(sessao.usuarioId).toBe('abc-123');
    expect(await carregarSessao()).toEqual(sessao);
    const invocacao = __chamadas().find((c: { metodo: string }) => c.metodo === 'invoke');
    expect(invocacao.argumentos[0]).toEqual({ acao: 'definir_senha', senha: 'Nova2026' });
    const logins = __chamadas().filter((c: { metodo: string }) => c.metodo === 'signInWithPassword');
    expect(logins.at(-1).argumentos[0]).toEqual({ email: 'fiscal@paragominas.dev', password: 'Nova2026' });
  });

  it('se venceu no meio do caminho, a função diz e a tela sabe', async () => {
    __definirFuncao('admin-usuarios', {
      data: null,
      error: {
        message: 'Edge Function returned a non-2xx status code',
        status: 403,
        context: { json: async () => ({ erro: 'a senha provisória venceu', codigo: 'vencida' }) },
      },
    });

    await expect(criarSenhaDefinitiva('fiscal@paragominas.dev', 'Nova2026')).rejects.toThrow(
      ERRO_PROVISORIA_VENCIDA
    );
    expect(await carregarSessao()).toBeNull();
  });

  it('recusa do servidor vira frase com maiúscula e ponto', async () => {
    __definirFuncao('admin-usuarios', {
      data: null,
      error: {
        message: 'Edge Function returned a non-2xx status code',
        status: 400,
        context: { json: async () => ({ erro: 'a senha precisa ter letra maiúscula, letra minúscula e número' }) },
      },
    });

    await expect(criarSenhaDefinitiva('fiscal@paragominas.dev', 'abcdefgh')).rejects.toThrow(
      'A senha precisa ter letra maiúscula, letra minúscula e número.'
    );
  });
});
