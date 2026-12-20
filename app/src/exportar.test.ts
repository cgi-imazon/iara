// O resumo é o que faz o pacote se explicar do outro lado. Ele é texto puro e
// não depende de tela nenhuma, então se testa direto.
import Share from 'react-native-share';

import { compartilhar, mimeDoGrupo, nomeDoArquivo, nomeNoPacote, resumoDaOcorrencia } from './exportar';
import type { Evidencia } from './bd/evidencias';
import type { Constatacao, Ocorrencia } from './bd/ocorrencias';

const CRIADO = '2026-08-23T14:30:00.000Z';

function ocorrencia(extra: Partial<Ocorrencia> = {}): Ocorrencia {
  return {
    id: 'o1',
    titulo: 'Ocorrência 23/08 11:30',
    car: null,
    lat: null,
    lon: null,
    status: 'aberta',
    arquivada_em: null,
    alerta_id: null,
    alerta_dados: null,
    car_em: null,
    sync_status: 'pendente',
    criado_em: CRIADO,
    atualizado_em: CRIADO,
    ...extra,
  } as Ocorrencia;
}

function ficha(extra: Partial<Constatacao> = {}): Constatacao {
  return {
    id: 'c1',
    ocorrencia_id: 'o1',
    tipo_dano: null,
    tipo_outro: null,
    area_estimada_ha: null,
    descricao: null,
    descricao_em: null,
    area_em: null,
    lat: null,
    lon: null,
    precisao_m: null,
    sync_status: 'pendente',
    criado_em: CRIADO,
    atualizado_em: CRIADO,
    ...extra,
  } as Constatacao;
}

function evidencia(extra: Partial<Evidencia> = {}): Evidencia {
  return {
    id: 'e1',
    ocorrencia_id: 'o1',
    tipo: 'foto',
    tipo_documento: null,
    tipo_documento_outro: null,
    numero_documento: null,
    pagina: null,
    uri: 'file:///evidencias/1.jpg',
    mime: 'image/jpeg',
    capturada_em: CRIADO,
    lat: -2.99,
    lon: -47.35,
    precisao_m: 12,
    origem_coordenada: 'camera',
    hash_sha256: 'abc',
    tamanho_bytes: 10,
    status_midia: 'local',
    sync_status: 'pendente',
    ultimo_erro_midia: null,
    duracao_ms: null,
    descricao: null,
    criado_em: CRIADO,
    atualizado_em: CRIADO,
    ...extra,
  } as Evidencia;
}

describe('resumo da ocorrência', () => {
  it('a categoria escrita pelo fiscal vale mais que o rótulo do enum', () => {
    const texto = resumoDaOcorrencia(
      ocorrencia(),
      ficha({ tipo_dano: 'outro', tipo_outro: 'Garimpo' }),
      []
    );
    expect(texto).toContain('Categoria: Garimpo');
  });

  // O que falta é informação: quem lê o pacote precisa saber que o campo está
  // vazio, e não achar que a linha se perdeu no caminho.
  it('campo vazio aparece como "não registrado"', () => {
    const texto = resumoDaOcorrencia(ocorrencia(), null, []);
    expect(texto).toContain('Categoria: não registrado');
    expect(texto).toContain('Registro CAR: não registrado');
  });

  it('a coordenada sai em graus, minutos e segundos, com a incerteza', () => {
    const texto = resumoDaOcorrencia(ocorrencia(), null, [
      evidencia({ tipo: 'ponto', uri: '', mime: 'application/geo+json', precisao_m: 25 }),
    ]);
    expect(texto).toMatch(/2°59'\d+"S 47°21'\d+"O \(±25 m\)/);
  });

  it('a descrição escrita na câmera viaja junto da foto', () => {
    const texto = resumoDaOcorrencia(ocorrencia(), null, [
      evidencia({ descricao: 'tora na beira do ramal' }),
    ]);
    expect(texto).toContain('tora na beira do ramal');
  });

  it('termina no conteúdo, sem rodapé de aviso', () => {
    const texto = resumoDaOcorrencia(ocorrencia(), null, []);
    expect(texto).not.toContain('Cópia de trabalho');
    expect(texto).not.toContain('---');
  });
});

describe('nomes de arquivo', () => {
  it('o nome do pacote não carrega acento nem espaço', () => {
    expect(nomeDoArquivo(ocorrencia({ titulo: 'Área do Açaí' }))).toBe(
      'sumauma-2026-08-23-area-do-acai'
    );
  });

  it('cada tipo vai para a sua pasta, com a extensão do mime', () => {
    expect(nomeNoPacote(evidencia(), 0)).toBe('fotos/01.jpg');
    expect(nomeNoPacote(evidencia({ tipo: 'audio', mime: 'audio/m4a' }), 2)).toBe('audios/03.m4a');
  });
});

// Mandar N fotos de uma vez é ACTION_SEND_MULTIPLE (o que a galeria do sistema
// faz). É por isso que o compartilhamento não passa mais pelo expo-sharing,
// cuja API é de um arquivo por chamada.
describe('entrega ao menu do sistema', () => {
  beforeEach(() => {
    (Share.open as jest.Mock).mockClear();
  });

  it('manda os arquivos soltos, todos de uma vez', async () => {
    await compartilhar(['file:///a.jpg', 'file:///b.jpg'], 'image/jpeg');
    expect(Share.open).toHaveBeenCalledWith(
      expect.objectContaining({ urls: ['file:///a.jpg', 'file:///b.jpg'], type: 'image/jpeg' })
    );
  });

  // Fechar o menu do sistema não é erro: o fiscal mudou de ideia.
  it('cancelar não vira exceção', async () => {
    await compartilhar(['file:///a.jpg'], 'image/jpeg');
    expect((Share.open as jest.Mock).mock.calls[0][0].failOnCancel).toBe(false);
  });

  it('sem arquivo nenhum, não abre o menu', async () => {
    await compartilhar([], 'image/jpeg');
    expect(Share.open).not.toHaveBeenCalled();
  });

  it('o mime descreve o grupo inteiro quando os arquivos diferem', () => {
    expect(mimeDoGrupo([evidencia(), evidencia({ mime: 'image/png' })])).toBe('image/*');
    expect(mimeDoGrupo([evidencia(), evidencia()])).toBe('image/jpeg');
  });
});
