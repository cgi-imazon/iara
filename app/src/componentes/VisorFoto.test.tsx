// O visor existe para o carimbo, e o carimbo tem que dizer a verdade.
import { render, screen, userEvent } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { Evidencia } from '../bd/evidencias';
import VisorFoto from './VisorFoto';

function foto(extra: Partial<Evidencia> = {}): Evidencia {
  return {
    id: 'e1',
    ocorrencia_id: 'o1',
    tipo: 'foto',
    tipo_documento: null,
    documento_id: null,
    tipo_documento_outro: null,
    numero_documento: null,
    pagina: null,
    uri: 'file:///evidencias/1.jpg',
    mime: 'image/jpeg',
    capturada_em: '2026-08-22T17:42:00.000Z',
    lat: -2.99,
    lon: -47.35,
    precisao_m: 15,
    origem_coordenada: 'camera',
    hash_sha256: 'abc',
    tamanho_bytes: 10,
    status_midia: 'local',
    sync_status: 'pendente',
    ultimo_erro_midia: null,
    duracao_ms: null,
    descricao: null,
    carimbo_x: null,
    carimbo_y: null,
    carimbo_giro: null,
    carimbo_escala: null,
    orientacao: null,
    criado_em: '2026-08-22T17:42:00.000Z',
    atualizado_em: '2026-08-22T17:42:00.000Z',
    ...extra,
  };
}

// O visor mede a margem inferior do aparelho (a barra do Android come os
// botões sem ela), e para isso precisa do provedor, como no App.
const MEDIDAS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 24, left: 0, right: 0, bottom: 34 },
};

function comProvedor(no: React.ReactElement) {
  return <SafeAreaProvider initialMetrics={MEDIDAS}>{no}</SafeAreaProvider>;
}

describe('VisorFoto', () => {
  it('sem evidência não desenha nada', async () => {
    await render(comProvedor(<VisorFoto evidencias={[]} indiceInicial={null} aoFechar={() => {}} />));
    expect(screen.queryByTestId('carimbo-foto')).toBeNull();
  });

  // A descrição era gravada e não aparecia em tela nenhuma: quem escrevia
  // ficava sem saber se tinha salvado.
  it('mostra a descrição escrita sobre a foto', async () => {
    await render(
      comProvedor(
        <VisorFoto
          evidencias={[foto({ descricao: 'tora na beira do ramal' })]}
          indiceInicial={0}
          aoFechar={() => {}}
          aoDescrever={() => {}}
        />
      )
    );
    // a descrição virou o próprio alvo de toque, com a canetinha ao lado (o
    // glifo do ícone entra no conteúdo de texto, daí a expressão regular)
    expect(screen.getByTestId('botao-descrever-no-visor')).toHaveTextContent(
      /tora na beira do ramal/
    );
  });

  it('o botão de descrever devolve a foto para quem abriu o visor', async () => {
    let pedida: string | null = null;
    await render(
      comProvedor(
        <VisorFoto evidencias={[foto()]} indiceInicial={0} aoFechar={() => {}} aoDescrever={(e) => { pedida = e.id; }} />
      )
    );
    await userEvent.press(screen.getByTestId('botao-descrever-no-visor'));
    expect(pedida).toBe('e1');
  });

  it('sem aoDescrever o botão não existe', async () => {
    await render(comProvedor(<VisorFoto evidencias={[foto()]} indiceInicial={0} aoFechar={() => {}} />));
    expect(screen.queryByTestId('botao-descrever-no-visor')).toBeNull();
  });

  it('o carimbo traz coordenada em GMS, data e hora', async () => {
    await render(comProvedor(<VisorFoto evidencias={[foto()]} indiceInicial={0} aoFechar={() => {}} />));
    expect(screen.getByTestId('carimbo-foto')).toBeTruthy();
    expect(screen.getByText(/°/)).toBeTruthy();
    expect(screen.getByText(/22\/08\/2026/)).toBeTruthy();
  });

  it('declara quando a coordenada é do registro, e não da câmera', async () => {
    await render(
      comProvedor(<VisorFoto evidencias={[foto({ origem_coordenada: 'registro' })]} indiceInicial={0} aoFechar={() => {}} />)
    );
    // a procedência saiu do carimbo (uma linha só, sobre a foto) e continua na
    // barra, porque coordenada do registro e coordenada da câmera não valem a
    // mesma coisa num processo
    expect(screen.getByText(/momento do registro/)).toBeTruthy();
  });

  it('foto sem coordenada não inventa uma', async () => {
    await render(
      comProvedor(
        <VisorFoto evidencias={[foto({ lat: null, lon: null, origem_coordenada: 'ausente' })]} indiceInicial={0} aoFechar={() => {}} />
      )
    );
    // o carimbo é uma linha só: coordenada e hora juntas
    expect(screen.getByText(/^sem coordenada/)).toBeTruthy();
    expect(screen.getByText('Esta foto não tem coordenada.')).toBeTruthy();
  });

  // ⚠ Página de documento não leva carimbo (Flávio, 26/08): o papel já traz
  // data, número e assinatura, e o carimbo cobriria justamente o que se lê.
  it('página de documento abre SEM carimbo', async () => {
    await render(
      comProvedor(
        <VisorFoto
          evidencias={[foto({ tipo: 'documento', tipo_documento: 'auto_infracao' })]}
          indiceInicial={0}
          aoFechar={() => {}}
        />
      )
    );

    expect(screen.queryByTestId('carimbo-foto')).toBeNull();
    // e sem o botão que gira o que não existe
    expect(screen.queryByTestId('botao-girar-carimbo')).toBeNull();
  });

  // ⚠ A posição do carimbo é por foto: era estado do visor, e arrastar numa
  // movia o carimbo de todas, inclusive o das páginas de documento.
  it('cada foto abre o carimbo na posição gravada nela', async () => {
    const daEsquerda = foto({ id: 'a', carimbo_x: -0.3, carimbo_y: 0.2, carimbo_giro: 90 });
    const semPosicao = foto({ id: 'b' });
    await render(
      comProvedor(
        <VisorFoto evidencias={[daEsquerda, semPosicao]} indiceInicial={0} aoFechar={() => {}} />
      )
    );

    // cada página desenha o SEU carimbo, com os seus próprios valores animados:
    // é isso que faz o arrasto de uma não mexer na outra. O quanto cada um está
    // girado se verifica em `posicaoNaCopia`, que é a mesma conta usada na
    // cópia carimbada e não depende de animação.
    expect(screen.getAllByTestId('carimbo-foto')).toHaveLength(2);
  });

  it('o visor abre na foto tocada, e não sempre na primeira', async () => {
    await render(
      comProvedor(
        <VisorFoto
          evidencias={[foto({ id: 'a' }), foto({ id: 'b' }), foto({ id: 'c' })]}
          indiceInicial={2}
          aoFechar={() => {}}
        />
      )
    );

    expect(screen.getByText('3 de 3')).toBeTruthy();
  });

  it('salvar fecha e avisa quem abriu', async () => {
    const usuario = userEvent.setup();
    let fechou = false;
    await render(comProvedor(<VisorFoto evidencias={[foto()]} indiceInicial={0} aoFechar={() => { fechou = true; }} />));
    await usuario.press(screen.getByTestId('botao-salvar-visor'));
    expect(fechou).toBe(true);
  });
});
