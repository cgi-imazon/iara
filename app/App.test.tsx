import { render, screen, userEvent, waitFor } from '@testing-library/react-native';

import NetInfo from '@react-native-community/netinfo';

import App from './App';
import { __zerarConexao } from './src/bd/conexao';
import { arquivarOcorrencia, criarOcorrencia, salvarConstatacao } from './src/bd/ocorrencias';
import { obterBanco } from './src/bd/conexao';

jest.mock('expo-secure-store');
jest.mock('expo-sqlite');
jest.mock('expo-crypto');
jest.mock('expo-location');
jest.mock('./src/supabase');

const { __limpar } = jest.requireMock('expo-secure-store');
const { __limparBancos } = jest.requireMock('expo-sqlite');
const {
  __limpar: __limparSupabase,
  __definirFuncao,
  __definirLogin,
  __definirSelect,
} = jest.requireMock('./src/supabase');

const PERFIL = {
  id: 'abc-123',
  nome: 'Fiscal Paragominas',
  papel: 'fiscal',
  ativo: true,
  tenant_id: 'tenant-1',
  tenant: { slug: 'paragominas', nome: 'SEMMA Paragominas' },
};

beforeEach(() => {
  __limpar();
  __limparBancos();
  __zerarConexao();
  __limparSupabase();
  __definirLogin({ data: { user: { id: 'abc-123' } }, error: null });
  __definirSelect('perfil', { data: PERFIL, error: null });
});

async function entrarNoApp() {
  await render(<App />);
  await waitFor(() => expect(screen.getByTestId('botao-entrar')).toBeTruthy());

  const usuario = userEvent.setup();
  await usuario.type(screen.getByTestId('campo-identificador'), 'fiscal@paragominas.dev');
  await usuario.type(screen.getByTestId('campo-senha'), 'campo-dev');
  await usuario.press(screen.getByTestId('botao-entrar'));

  // o botão do meio da barra inferior só existe depois da sessão
  await waitFor(() => expect(screen.getByTestId('botao-registrar')).toBeTruthy());
  return usuario;
}

// ⚠ Ocorrência vazia não aparece mais na lista (Flávio, 25/08). Todo teste que
// semeia uma ocorrência para depois abri-la pela lista precisa dar a ela o
// primeiro registro, que é o que o fiscal faria antes de ela virar cartão.
async function semearOcorrencia(titulo?: string) {
  const ocorrencia = await criarOcorrencia(titulo);
  await salvarConstatacao(ocorrencia.id, { descricao: 'primeiro registro' });
  return ocorrencia;
}

// Registra uma área pela folha: é o caminho mais curto para a ocorrência
// deixar de estar vazia sem passar por câmera nem por permissão de sistema.
async function registrarUmaArea(usuario: ReturnType<typeof userEvent.setup>) {
  await waitFor(() => expect(screen.getByTestId('botao-registrar-aqui')).toBeTruthy());
  await usuario.press(screen.getByTestId('botao-registrar-aqui'));
  await waitFor(() => expect(screen.getByTestId('registrar-area')).toBeTruthy());
  await usuario.press(screen.getByTestId('registrar-area'));
  await waitFor(() => expect(screen.getByTestId('campo-texto')).toBeTruthy());
  await usuario.type(screen.getByTestId('campo-texto'), '4,2');
  await usuario.press(screen.getByTestId('salvar-texto'));
  await waitFor(() => expect(screen.getByText('Área estimada: 4,2 ha')).toBeTruthy());
}

describe('App', () => {
  it('sem sessão, mostra a tela de login', async () => {
    await render(<App />);
    // o nome agora é a imagem do kit de marca; o leitor de tela lê "Iara"
    await waitFor(() => expect(screen.getByLabelText('Iara')).toBeTruthy());
    expect(screen.getByTestId('botao-entrar')).toBeTruthy();
  });

  it('login leva às abas de campo', async () => {
    await entrarNoApp();
    expect(screen.getByTestId('botao-registrar')).toBeTruthy();
    expect(screen.getByTestId('aba-mapa')).toBeTruthy();
  });

  it('esqueci minha senha mostra o caminho que existe: a coordenação gera outra', async () => {
    await render(<App />);
    await waitFor(() => expect(screen.getByTestId('esqueci-senha')).toBeTruthy());
    expect(screen.queryByTestId('dica-esqueci')).toBeNull();

    await userEvent.setup().press(screen.getByTestId('esqueci-senha'));
    expect(screen.getByTestId('dica-esqueci')).toHaveTextContent(/coordenação/);
  });

  it('senha provisória: cria a própria antes de entrar, e só então chega às abas', async () => {
    const ate = new Date(Date.now() + 3600 * 1000).toISOString();
    __definirLogin((c: { password: string }) => ({
      data: {
        user: {
          id: 'abc-123',
          app_metadata: c.password === 'Nova2026' ? {} : { senha_provisoria: true, provisoria_ate: ate },
        },
      },
      error: null,
    }));
    __definirFuncao('admin-usuarios', { data: { ok: true }, error: null });

    await render(<App />);
    await waitFor(() => expect(screen.getByTestId('botao-entrar')).toBeTruthy());
    const usuario = userEvent.setup();
    await usuario.type(screen.getByTestId('campo-identificador'), 'fiscal@paragominas.dev');
    await usuario.type(screen.getByTestId('campo-senha'), 'mata3rio');
    await usuario.press(screen.getByTestId('botao-entrar'));

    await waitFor(() => expect(screen.getByTestId('crie-sua-senha')).toBeTruthy());
    expect(screen.queryByTestId('botao-registrar')).toBeNull();

    // a régua vale antes de ir ao servidor
    await usuario.type(screen.getByTestId('campo-nova-senha'), 'curta1');
    await usuario.type(screen.getByTestId('campo-repetir-senha'), 'curta1');
    await usuario.press(screen.getByTestId('salvar-senha-nova'));
    expect(screen.getByText('A senha precisa ter pelo menos 8 caracteres.')).toBeTruthy();

    await usuario.clear(screen.getByTestId('campo-nova-senha'));
    await usuario.clear(screen.getByTestId('campo-repetir-senha'));
    await usuario.type(screen.getByTestId('campo-nova-senha'), 'Nova2026');
    await usuario.type(screen.getByTestId('campo-repetir-senha'), 'Nova2026');
    await usuario.press(screen.getByTestId('salvar-senha-nova'));

    await waitFor(() => expect(screen.getByTestId('botao-registrar')).toBeTruthy());
  });

  it('o filtro por distância fica esmaecido até a sede da secretaria ter coordenada', async () => {
    const usuario = await entrarNoApp();

    await usuario.press(screen.getByTestId('botao-filtro'));
    await waitFor(() => expect(screen.getByTestId('filtro-distancia-10 km')).toBeTruthy());

    // sem sede registrada: os chips existem, mas não recebem toque
    expect(screen.getByTestId('filtro-distancia-10 km').props.accessibilityState.disabled).toBe(
      true
    );
    // e a folha explica o porquê: a sede vem do backoffice, não do aparelho
    expect(screen.getByTestId('sem-sede')).toBeTruthy();

    // os outros eixos continuam livres
    expect(screen.getByTestId('filtro-tipo-desmatamento').props.accessibilityState.disabled).toBe(
      false
    );
  });

  it('o botão do meio abre uma ocorrência nova, direto na linha do tempo dela', async () => {
    await semearOcorrencia('Ocorrência da manhã');
    const usuario = await entrarNoApp();

    // não pergunta nada: fato novo é ocorrência nova, e continuar uma
    // existente é tocar nela na lista
    await usuario.press(screen.getByTestId('botao-registrar'));
    await waitFor(() => expect(screen.getByTestId('botao-registrar-aqui')).toBeTruthy());

    // a da manhã continua guardada, e a nova é outra
    expect(screen.queryByText('Ocorrência da manhã')).toBeNull();
  });

  it('aviso de ocorrência perto DESLIGADO (04/12): com sinal e ocorrência alheia perto, cria direto', async () => {
    const supa = jest.requireMock('./src/supabase');
    const rede = jest.spyOn(NetInfo, 'fetch').mockResolvedValue({ isConnected: true } as never);
    supa.__definirRpc('ocorrencias_abertas_perto', {
      data: [
        {
          id: 'e0000000-0000-0000-0000-00000000000a',
          titulo: 'Ocorrência 07/11 09:12',
          autor_nome: 'Sirlene',
          tipo_dano: 'desmatamento',
          tipo_outro: null,
          cod_imovel: null,
          criada_em: new Date(Date.now() - 17 * 60000).toISOString(),
          distancia_m: 80,
          registros: { nota: 2, ponto: 1 },
        },
      ],
    });
    try {
      const usuario = await entrarNoApp();
      await usuario.press(screen.getByTestId('botao-registrar'));
      await waitFor(() => expect(screen.getByTestId('botao-registrar-aqui')).toBeTruthy());
      expect(screen.queryByTestId('folha-ocorrencia-perto')).toBeNull();
      expect(supa.__chamadas().some((c: { alvo: string }) => c.alvo === 'ocorrencias_abertas_perto')).toBe(false);
    } finally {
      rede.mockRestore();
    }
  });

  it.skip('com sinal, ocorrência aberta perto por outro fiscal pergunta antes de criar (F2; aviso desligado em 04/12)', async () => {
    const supa = jest.requireMock('./src/supabase');
    const rede = jest.spyOn(NetInfo, 'fetch').mockResolvedValue({ isConnected: true } as never);
    supa.__definirRpc('ocorrencias_abertas_perto', {
      data: [
        {
          id: 'e0000000-0000-0000-0000-00000000000a',
          titulo: 'Ocorrência 07/11 09:12',
          autor_nome: 'Sirlene',
          tipo_dano: 'desmatamento',
          tipo_outro: null,
          cod_imovel: null,
          criada_em: new Date(Date.now() - 17 * 60000).toISOString(),
          distancia_m: 80,
          registros: { nota: 2, ponto: 1 },
        },
      ],
    });
    try {
      const usuario = await entrarNoApp();
      await usuario.press(screen.getByTestId('botao-registrar'));
      await waitFor(() => expect(screen.getByTestId('folha-ocorrencia-perto')).toBeTruthy());
      expect(screen.getByText(/abriu a ocorrência de desmatamento a 80 m, há 17 min\. Já tem 2 notas e 1 ponto\./)).toBeTruthy();

      await usuario.press(screen.getByTestId('registrar-nela-e0000000-0000-0000-0000-00000000000a'));
      await waitFor(() => expect(screen.getByTestId('faixa-ocorrencia-alheia')).toBeTruthy());
      expect(screen.getByText(/Quando você abriu, já tinha 2 notas e 1 ponto/)).toBeTruthy();
      // a categoria é de quem abriu: os chips não aparecem
      expect(screen.queryByTestId('tipo-ocorrencia-desmatamento')).toBeNull();

      await usuario.press(screen.getByTestId('botao-registrar-aqui'));
      await waitFor(() => expect(screen.getByTestId('registrar-foto')).toBeTruthy());
      expect(screen.queryByTestId('registrar-nota')).toBeNull();
      expect(screen.queryByTestId('registrar-car')).toBeNull();
    } finally {
      rede.mockRestore();
    }
  });

  it('registrar áudio abre a tela de gravação da ocorrência ativa', async () => {
    const usuario = await entrarNoApp();

    await usuario.press(screen.getByTestId('botao-registrar'));
    await waitFor(() => expect(screen.getByTestId('botao-registrar-aqui')).toBeTruthy());

    await usuario.press(screen.getByTestId('botao-registrar-aqui'));
    await waitFor(() => expect(screen.getByTestId('registrar-audio')).toBeTruthy());

    await usuario.press(screen.getByTestId('registrar-audio'));
    await waitFor(() => expect(screen.getByTestId('botao-gravar')).toBeTruthy());
  });

  it('tipo e título se resolvem no detalhe, sem passar pela ficha', async () => {
    await semearOcorrencia();
    const usuario = await entrarNoApp();

    await usuario.press(screen.getByTestId(/^ocorrencia-/));
    await waitFor(() => expect(screen.getByTestId('tipo-ocorrencia-desmatamento')).toBeTruthy());

    // O topo é a categoria, e só ela: o título grande e a linha de resumo
    // saíram em 23/08 porque repetiam o que os chips dizem.
    expect(screen.getByText('Categoria')).toBeTruthy();
    expect(screen.queryByTestId('campo-titulo-ocorrencia')).toBeNull();

    await usuario.press(screen.getByTestId('tipo-ocorrencia-desmatamento'));
    await waitFor(() => expect(screen.getAllByText('Desmatamento').length).toBe(1));

    // a cobrança de campos saiu do topo
    expect(screen.queryByText(/campos para concluir/)).toBeNull();
  });

  it('ciclo da E2: registrar pela folha e ver tudo reunido na ficha', async () => {
    await semearOcorrencia();
    const usuario = await entrarNoApp();

    await usuario.press(screen.getByTestId(/^ocorrencia-/));
    await waitFor(() => expect(screen.getByTestId('botao-registrar-aqui')).toBeTruthy());

    // a barra inferior não acompanha o detalhe: ali "REGISTRAR" seria ambíguo
    expect(screen.queryByTestId('aba-ocorrencias')).toBeNull();

    // tipo direto no topo, sem passar por tela nenhuma
    await usuario.press(screen.getByTestId('tipo-ocorrencia-desmatamento'));

    // área pela folha de registro, que é onde tudo se registra agora
    await usuario.press(screen.getByTestId('botao-registrar-aqui'));
    await waitFor(() => expect(screen.getByTestId('registrar-area')).toBeTruthy());
    await usuario.press(screen.getByTestId('registrar-area'));
    await waitFor(() => expect(screen.getByTestId('campo-texto')).toBeTruthy());
    await usuario.type(screen.getByTestId('campo-texto'), '4,2');
    await usuario.press(screen.getByTestId('salvar-texto'));

    // a área entra na linha do tempo, com a hora em que foi preenchida
    await waitFor(() => expect(screen.getByText('Área estimada: 4,2 ha')).toBeTruthy());

    // a ficha reúne o que foi registrado, sem pedir nada de novo
    await usuario.press(screen.getByTestId('abrir-constatacao'));
    await waitFor(() => expect(screen.getByTestId('ficha-area')).toBeTruthy());
    expect(screen.getByText('4,2 ha')).toBeTruthy();
    expect(screen.getByText('Desmatamento')).toBeTruthy();
    // campo que ninguém preencheu aparece como buraco, e não como cobrança
    expect(screen.getAllByText('não registrado').length).toBeGreaterThan(0);
  });

  it('o tipo escrito pelo fiscal vira opção na próxima ocorrência', async () => {
    await semearOcorrencia();
    const usuario = await entrarNoApp();

    await usuario.press(screen.getByTestId(/^ocorrencia-/));
    await waitFor(() => expect(screen.getByTestId('tipo-ocorrencia-outro')).toBeTruthy());

    await usuario.press(screen.getByTestId('tipo-ocorrencia-outro'));
    // entrada de texto é TELA, não folha: o teclado do Android cobre a folha
    await waitFor(() => expect(screen.getByTestId('campo-texto')).toBeTruthy());
    await usuario.type(screen.getByTestId('campo-texto'), 'garimpo');
    await usuario.press(screen.getByTestId('salvar-texto'));

    // normalizado, escolhido, e agora é um chip como os de fábrica
    await waitFor(() =>
      expect(screen.getByTestId('tipo-ocorrencia-proprio-Garimpo')).toBeTruthy()
    );
  });

  it('a palavra "diligência" não aparece em lugar nenhum da interface', async () => {
    await semearOcorrencia();
    const usuario = await entrarNoApp();

    expect(screen.queryByText(/ilig[êe]ncia/i)).toBeNull();
    await usuario.press(screen.getByTestId(/^ocorrencia-/));
    await waitFor(() => expect(screen.getByTestId('abrir-constatacao')).toBeTruthy());
    expect(screen.queryByText(/ilig[êe]ncia/i)).toBeNull();
  });

  it('a ocorrência arquivada some da lista e volta pelo filtro', async () => {
    const arquivada = await semearOcorrencia('Queimada na vicinal');
    await arquivarOcorrencia(arquivada.id, true);
    await semearOcorrencia('Fazenda Canaã');

    const usuario = await entrarNoApp();

    await waitFor(() => expect(screen.getByText('Fazenda Canaã')).toBeTruthy());
    expect(screen.queryByText('Queimada na vicinal')).toBeNull();

    await usuario.press(screen.getByTestId('botao-filtro'));
    await waitFor(() => expect(screen.getByTestId('filtro-mostrar-arquivadas')).toBeTruthy());
    await usuario.press(screen.getByTestId('filtro-mostrar-arquivadas'));
    await usuario.press(screen.getByTestId('botao-aplicar-filtros'));

    // as duas juntas: múltipla escolha, e não um "incluir arquivadas"
    await waitFor(() => expect(screen.getByText('Queimada na vicinal')).toBeTruthy());
    expect(screen.getByText('Fazenda Canaã')).toBeTruthy();

    // e só as arquivadas quando o fiscal desliga as ativas
    await usuario.press(screen.getByTestId('botao-filtro'));
    await waitFor(() => expect(screen.getByTestId('filtro-mostrar-ativas')).toBeTruthy());
    await usuario.press(screen.getByTestId('filtro-mostrar-ativas'));
    await usuario.press(screen.getByTestId('botao-aplicar-filtros'));

    await waitFor(() => expect(screen.queryByText('Fazenda Canaã')).toBeNull());
    expect(screen.getByText('Queimada na vicinal')).toBeTruthy();
  });

  it('a folha da ocorrência arquiva, e a ocorrência sai da lista', async () => {
    await semearOcorrencia('Fazenda Canaã');
    const usuario = await entrarNoApp();

    await usuario.press(screen.getByTestId(/^ocorrencia-/));
    await waitFor(() => expect(screen.getByTestId('botao-opcoes-ocorrencia')).toBeTruthy());
    await usuario.press(screen.getByTestId('botao-opcoes-ocorrencia'));

    await waitFor(() => expect(screen.getByTestId('folha-ocorrencia')).toBeTruthy());
    await usuario.press(screen.getByTestId('opcao-arquivar'));

    // volta para a lista, e a lista não mostra mais a ocorrência arquivada
    await waitFor(() => expect(screen.getByTestId('campo-busca')).toBeTruthy());
    expect(screen.queryByText('Fazenda Canaã')).toBeNull();
  });

  it('apagar a ocorrência pede confirmação e diz o que vai embora', async () => {
    await semearOcorrencia('Queimada na vicinal');
    const usuario = await entrarNoApp();

    await usuario.press(screen.getByTestId(/^ocorrencia-/));
    await waitFor(() => expect(screen.getByTestId('botao-opcoes-ocorrencia')).toBeTruthy());
    await usuario.press(screen.getByTestId('botao-opcoes-ocorrencia'));
    await waitFor(() => expect(screen.getByTestId('opcao-apagar')).toBeTruthy());

    // um toque não apaga: a folha vira o aviso, com o inventário
    await usuario.press(screen.getByTestId('opcao-apagar'));
    await waitFor(() => expect(screen.getByTestId('folha-apagar-ocorrencia')).toBeTruthy());
    expect(screen.getByText('Sai deste aparelho para sempre:')).toBeTruthy();

    await usuario.press(screen.getByTestId('confirmar-apagar-ocorrencia'));
    await waitFor(() => expect(screen.getByTestId('campo-busca')).toBeTruthy());
    expect(screen.queryByText('Queimada na vicinal')).toBeNull();
  });

  it('o alerta na linha do tempo abre os metadados e leva ao mapa', async () => {
    const ocorrencia = await criarOcorrencia(undefined, undefined, {
      alerta_id: 390424,
      car: 'PA-1505502-E6181403',
      alerta_dados: {
        alerta_id: 390424,
        data_alerta: '2026-07-19',
        area_ha: 575.52,
        classe: 'CS_GEOMETRICO',
        cod_imovel: 'PA-1505502-E6181403',
      },
    });
    expect((await obterBanco()) && ocorrencia.alerta_dados).toBeTruthy();

    const usuario = await entrarNoApp();
    await usuario.press(screen.getByTestId(/^ocorrencia-/));
    await waitFor(() => expect(screen.getByTestId('abrir-alerta-da-ocorrencia')).toBeTruthy());

    // a linha do tempo mostra o resumo; o dado inteiro está a um toque
    await usuario.press(screen.getByTestId('abrir-alerta-da-ocorrencia'));
    await waitFor(() => expect(screen.getByTestId('folha-alerta')).toBeTruthy());
    expect(screen.getByText('CS_GEOMETRICO')).toBeTruthy();
    expect(screen.getByTestId('ver-alerta-no-mapa')).toBeTruthy();
  });

  it('a ocorrência que nasce de um alerta não se chama "Alerta 390424"', async () => {
    await criarOcorrencia(undefined, undefined, { alerta_id: 390424 });
    await entrarNoApp();

    // o título é o automático de sempre: alerta e ocorrência são coisas
    // diferentes, e batizar uma com o nome da outra ensina a confundir
    await waitFor(() => expect(screen.getByTestId(/^ocorrencia-/)).toBeTruthy());
    expect(screen.queryByText('Alerta 390424')).toBeNull();
  });

  it('compartilhar abre a folha com o pacote e o resumo', async () => {
    await semearOcorrencia();
    const usuario = await entrarNoApp();

    await usuario.press(screen.getByTestId(/^ocorrencia-/));
    await waitFor(() =>
      expect(screen.getByTestId('botao-compartilhar-ocorrencia')).toBeTruthy()
    );

    await usuario.press(screen.getByTestId('botao-compartilhar-ocorrencia'));
    await waitFor(() => expect(screen.getByTestId('folha-compartilhar')).toBeTruthy());

    // as duas formas são coisas diferentes: o pacote se explica sozinho, a
    // mídia solta é o que se manda no grupo
    expect(screen.getByTestId('compartilhar-pacote')).toBeTruthy();
    expect(screen.getByTestId('compartilhar-resumo')).toBeTruthy();
    // ocorrência recém-aberta não tem mídia nenhuma: nada de grupo vazio
    expect(screen.queryByTestId('compartilhar-fotos')).toBeNull();
  });

  it('a nota se edita tocando no cartão da linha do tempo', async () => {
    const ocorrencia = await semearOcorrencia();
    await salvarConstatacao(ocorrencia.id, { descricao: 'primeira versão' });
    const usuario = await entrarNoApp();

    await usuario.press(screen.getByTestId(/^ocorrencia-/));
    await waitFor(() => expect(screen.getByTestId('editar-nota')).toBeTruthy());

    // tocar no cartão abre a tela de texto com o que já está escrito
    await usuario.press(screen.getByTestId('editar-nota'));
    await waitFor(() => expect(screen.getByTestId('campo-texto')).toBeTruthy());
    expect(screen.getByDisplayValue('primeira versão')).toBeTruthy();

    await usuario.type(screen.getByTestId('campo-texto'), ' e a segunda');
    await usuario.press(screen.getByTestId('salvar-texto'));

    await waitFor(() => expect(screen.getByText('primeira versão e a segunda')).toBeTruthy());
  });

  it('a faixa laranja da fila saiu do topo da lista', async () => {
    await semearOcorrencia();
    await entrarNoApp();

    // o estado da fila continua visível no ponto do atalho e na fila de envio
    expect(screen.queryByTestId('faixa-fila')).toBeNull();
    expect(screen.getByTestId('botao-fila')).toBeTruthy();
  });

  // --------------------------------------------------------------- onboarding
  //
  // A opção C (24/08) não tem tela de boas-vindas: quem ensina é o vazio que
  // já existe, e três dicas presas ao elemento que explicam. O que os testes
  // cobram é a disciplina disso: aparece uma de cada vez, some com o toque, e
  // "pular" apaga todas.

  it('aparelho novo: a lista vazia convida a registrar e aponta o manual', async () => {
    await entrarNoApp();

    await waitFor(() => expect(screen.getByTestId('boas-vindas')).toBeTruthy());
    expect(screen.getByText('Nenhuma ocorrência ainda')).toBeTruthy();
    // o anel do botão do meio é a única insistência do onboarding na barra
    expect(screen.getByTestId('halo-registrar')).toBeTruthy();
    // 04/12/2026: o cartão beta saiu da lista (fica no menu) e a ajuda entrou
    // como link no texto
    expect(screen.getByTestId('link-ajuda')).toBeTruthy();
    expect(screen.queryByTestId('aviso-beta')).toBeNull();
    // "Funciona sem sinal" deixou o texto e passa por cima da busca
    expect(screen.queryByText(/Funciona sem sinal/)).toBeTruthy();
    expect(screen.getByTestId('aviso-sem-sinal')).toBeTruthy();
    // sem cartão nenhum, "Registros recentes" seria um cabeçalho sem lista
    expect(screen.queryByText('Registros recentes')).toBeNull();
  });

  it('sem o mapa no aparelho, a lista vazia convida a baixá-lo antes de sair', async () => {
    const usuario = await entrarNoApp();
    await waitFor(() => expect(screen.getByTestId('convite-mapa')).toBeTruthy());

    await usuario.press(screen.getByTestId('convite-mapa'));

    // o convite leva à aba do mapa, que baixa o recorte sozinha (19/10); sem
    // rede, como aqui, ela só avisa que baixa quando houver sinal
    await waitFor(() => expect(screen.getByTestId('faixa-recorte')).toBeTruthy());
    expect(screen.getByText(/baixam quando houver sinal/)).toBeTruthy();
  });

  it('a primeira ocorrência apaga o anel do botão do meio', async () => {
    const usuario = await entrarNoApp();
    expect(screen.getByTestId('halo-registrar')).toBeTruthy();

    await usuario.press(screen.getByTestId('botao-registrar'));

    await waitFor(() => expect(screen.queryByTestId('halo-registrar')).toBeNull());
  });

  // ⚠ O aplicativo não tem botão de salvar, e a ausência dele não se explica
  // sozinha (Flávio, 26/08): o fiscal hesita com o dedo sobre a seta de voltar,
  // porque em todo formulário que ele conhece sair sem salvar perde o trabalho.
  // Estas duas peças respondem a isso, e nenhuma delas grava nada.
  it('a faixa do topo diz que grava sozinho, e nada mais', async () => {
    await semearOcorrencia();
    const usuario = await entrarNoApp();

    await usuario.press(screen.getByTestId(/^ocorrencia-/));

    await waitFor(() => expect(screen.getByTestId('faixa-salvo')).toBeTruthy());
    // "voltar" ficou de fora do texto de propósito: dá a entender voltar A ESTA
    // tela, e o que se quer dizer é sair dela
    expect(screen.getByText(/Salvo automaticamente/)).toBeTruthy();
    expect(screen.getByText(/Sair da tela não perde nada/)).toBeTruthy();
    expect(screen.queryByText(/Pode voltar/)).toBeNull();

    // ⚠ A hora da última alteração ficava no canto direito da faixa e saiu
    // (Flávio, 26/08): numa linha só, o relógio puxa o olho e cobra leitura de
    // quem já tinha a resposta na frase. Quem tem hora é cada registro.
    expect(screen.queryByTestId('faixa-salvo-hora')).toBeNull();
  });

  it('a dica do estado de envio aparece na ocorrência e sai com "Entendi"', async () => {
    const usuario = await entrarNoApp();
    await usuario.press(screen.getByTestId('botao-registrar'));

    // ⚠ A dica se cola ao registro mais antigo, e desde 25/08 a ocorrência
    // nasce com a linha do tempo VAZIA ("Ocorrência aberta" saiu). Sem nada
    // registrado não há a que colar, e dizer "já está salvo" seria mentira.
    await registrarUmaArea(usuario);

    await waitFor(() => expect(screen.getByTestId('dica-salvo')).toBeTruthy());
    // uma de cada vez: a segunda só entra depois que a primeira sai
    expect(screen.queryByTestId('dica-registrar')).toBeNull();

    await usuario.press(screen.getByTestId('dica-entendi'));

    await waitFor(() => expect(screen.queryByTestId('dica-salvo')).toBeNull());
    await waitFor(() => expect(screen.getByTestId('dica-registrar')).toBeTruthy());
  });

  it('"pular dicas" apaga as três de uma vez', async () => {
    const usuario = await entrarNoApp();
    await usuario.press(screen.getByTestId('botao-registrar'));
    await registrarUmaArea(usuario);
    await waitFor(() => expect(screen.getByTestId('dica-salvo')).toBeTruthy());

    await usuario.press(screen.getByTestId('dica-pular'));

    await waitFor(() => expect(screen.queryByTestId('dica-salvo')).toBeNull());
    expect(screen.queryByTestId('dica-registrar')).toBeNull();
  });

  it('a trilha saiu da tela de registro', async () => {
    const usuario = await entrarNoApp();

    await usuario.press(screen.getByTestId('botao-registrar'));
    await waitFor(() => expect(screen.getByTestId('botao-registrar-aqui')).toBeTruthy());
    await usuario.press(screen.getByTestId('botao-registrar-aqui'));
    await waitFor(() => expect(screen.getByTestId('registrar-foto')).toBeTruthy());

    expect(screen.queryByTestId('registrar-trilha')).toBeNull();
    expect(screen.getByTestId('registrar-audio')).toBeTruthy();
  });
});
