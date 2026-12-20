// O que este teste protege: a fila subir SOZINHA. Era o defeito que Flávio viu
// no aparelho em 23/08, com três registros parados em "No Aparelho" e sinal
// cheio: sincronizar() funcionava, e ninguém o chamava na hora certa.
import { emitir, __limparOuvintes } from './eventos';
import { agendarSync, iniciarMotorSync, __zerarMotor } from './motorSync';
import { sincronizar } from './sync';

jest.mock('./sync', () => ({ sincronizar: jest.fn() }));
jest.mock('./bd/fila', () => ({ contarFila: jest.fn() }));

const sincronizarFalso = sincronizar as jest.MockedFunction<typeof sincronizar>;
const { contarFila } = jest.requireMock('./bd/fila');

const RESUMO_LIMPO = {
  enviadas: 1,
  apagadas: 0,
  duplicadas: 0,
  conflitos: 0,
  falhas: 0,
  midias: 0,
  semRede: false,
  precisaEntrar: false,
};

beforeEach(() => {
  jest.useFakeTimers();
  __limparOuvintes();
  __zerarMotor();
  sincronizarFalso.mockReset().mockResolvedValue(RESUMO_LIMPO);
  contarFila.mockReset().mockResolvedValue(0);
});

afterEach(() => {
  jest.useRealTimers();
});

// deixa as promessas pendentes resolverem entre um avanço de relógio e outro
async function respirar() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('motor de sincronização', () => {
  it('tenta subir assim que liga', async () => {
    const desligar = iniciarMotorSync();
    jest.advanceTimersByTime(0);
    await respirar();
    expect(sincronizarFalso).toHaveBeenCalledTimes(1);
    desligar();
  });

  it('sobe o que o fiscal acabou de registrar, sem esperar botão', async () => {
    const desligar = iniciarMotorSync();
    jest.advanceTimersByTime(0);
    await respirar();
    sincronizarFalso.mockClear();

    emitir('fila-mudou');
    jest.advanceTimersByTime(2_000);
    await respirar();

    expect(sincronizarFalso).toHaveBeenCalledTimes(1);
    desligar();
  });

  it('a rajada de escritas de uma captura vira uma subida só', async () => {
    const desligar = iniciarMotorSync();
    jest.advanceTimersByTime(0);
    await respirar();
    sincronizarFalso.mockClear();

    // uma foto grava evidência, ficha e mutação em sequência
    emitir('fila-mudou');
    emitir('fila-mudou');
    emitir('fila-mudou');
    jest.advanceTimersByTime(2_000);
    await respirar();

    expect(sincronizarFalso).toHaveBeenCalledTimes(1);
    desligar();
  });

  it('insiste enquanto sobrar fila e para quando ela esvazia', async () => {
    contarFila.mockResolvedValueOnce(2).mockResolvedValue(0);
    const desligar = iniciarMotorSync();
    jest.advanceTimersByTime(0);
    await respirar();
    expect(sincronizarFalso).toHaveBeenCalledTimes(1);

    // ainda havia 2 na fila: a ronda de fundo volta
    jest.advanceTimersByTime(30_000);
    await respirar();
    expect(sincronizarFalso).toHaveBeenCalledTimes(2);

    // agora a fila zerou: nada mais é agendado
    jest.advanceTimersByTime(10 * 60_000);
    await respirar();
    expect(sincronizarFalso).toHaveBeenCalledTimes(2);
    desligar();
  });

  it('sem rede, espera cada vez mais em vez de martelar a bateria', async () => {
    contarFila.mockResolvedValue(1);
    sincronizarFalso.mockResolvedValue({ ...RESUMO_LIMPO, enviadas: 0, semRede: true });

    const desligar = iniciarMotorSync();
    jest.advanceTimersByTime(0);
    await respirar();
    expect(sincronizarFalso).toHaveBeenCalledTimes(1);

    // a primeira espera dobrou: 30s não basta mais
    jest.advanceTimersByTime(30_000);
    await respirar();
    expect(sincronizarFalso).toHaveBeenCalledTimes(1);

    jest.advanceTimersByTime(30_000);
    await respirar();
    expect(sincronizarFalso).toHaveBeenCalledTimes(2);
    desligar();
  });

  it('desligar para de tentar: tela desmontada não sincroniza em segundo plano', async () => {
    contarFila.mockResolvedValue(5);
    const desligar = iniciarMotorSync();
    jest.advanceTimersByTime(0);
    await respirar();
    sincronizarFalso.mockClear();

    desligar();
    emitir('fila-mudou');
    jest.advanceTimersByTime(10 * 60_000);
    await respirar();

    expect(sincronizarFalso).not.toHaveBeenCalled();
  });

  it('agendarSync com atraso zero não espera o respiro', async () => {
    agendarSync(0);
    jest.advanceTimersByTime(0);
    await respirar();
    expect(sincronizarFalso).toHaveBeenCalledTimes(1);
  });
});
