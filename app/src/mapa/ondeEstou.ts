// A pergunta "em que CAR eu estou?" com as peças que não são puras: permissão,
// GPS e a malha gravada no aparelho. Serve ao botão do mapa e ao campo de CAR
// da ocorrência, que fazem a mesma conta.
import * as Location from 'expo-location';

import { registrarEvento } from '../bd/fila';
import { posicaoAtual, type Posicao } from '../posicao';
import { carsNoPonto, type ResultadoCarNoPonto } from './carNoPonto';
import { carregarCarCache } from './recorte';

export type RespostaOndeEstou =
  | { tipo: 'semPermissao' }
  | { tipo: 'semMalha' }
  | { tipo: 'pronto'; posicao: Posicao; resultado: ResultadoCarNoPonto };

export async function perguntarOndeEstou(origem: 'mapa' | 'ocorrencia'): Promise<RespostaOndeEstou> {
  const permissao = await Location.requestForegroundPermissionsAsync();
  if (permissao.status !== 'granted') return { tipo: 'semPermissao' };
  const [cache, posicao] = await Promise.all([
    carregarCarCache(),
    posicaoAtual({ accuracy: Location.Accuracy.High }),
  ]);
  if (!cache) return { tipo: 'semMalha' };
  const resultado = carsNoPonto(cache.car, posicao.lon, posicao.lat);
  // Só contagens: o código do CAR e a posição não sobem na telemetria.
  void registrarEvento('car_no_ponto', {
    origem,
    dentro: resultado.dentro.length,
    divisa: resultado.divisa.length,
    precisao_m: posicao.precisaoM != null ? Math.round(posicao.precisaoM) : null,
  });
  return { tipo: 'pronto', posicao, resultado };
}
