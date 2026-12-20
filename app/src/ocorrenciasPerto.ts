// Aviso de ocorrência aberta perto (F2, 0127): ao tocar em Registrar, com
// sinal, o aparelho pergunta ao servidor se outro fiscal já abriu ocorrência a
// até 300 m nas últimas 12 h. Se abriu, o fiscal escolhe registrar nela em vez
// de criar outra, e a coordenação não precisa juntar depois.
//
// Sem sinal, sem permissão de GPS ou com o servidor lento, devolve lista vazia
// e o botão faz o que sempre fez: o aviso nunca pode atrasar o registro mais
// que alguns segundos, nem impedi-lo.
import NetInfo from '@react-native-community/netinfo';
import * as Location from 'expo-location';

import { posicaoAtual } from './posicao';
import { supabase } from './supabase';

export interface OcorrenciaPerto {
  id: string;
  titulo: string | null;
  autor_nome: string;
  tipo_dano: string | null;
  tipo_outro: string | null;
  cod_imovel: string | null;
  criada_em: string;
  distancia_m: number;
  // quantos registros de cada tipo ela já tem ({"foto": 2, "nota": 1})
  registros?: Record<string, number>;
}

const NOMES: Record<string, [string, string]> = {
  foto: ['foto', 'fotos'],
  documento: ['documento', 'documentos'],
  nota: ['nota', 'notas'],
  audio: ['áudio', 'áudios'],
  ponto: ['ponto', 'pontos'],
};

// "2 notas, 2 pontos e 1 foto": o aparelho não baixa a ocorrência do colega, e
// é isso que diz a quem chega que ela não está vazia.
export function descreverRegistros(registros: Record<string, number> | null | undefined): string | null {
  const partes = Object.entries(NOMES)
    .filter(([tipo]) => (registros?.[tipo] ?? 0) > 0)
    .map(([tipo, [um, varios]]) => {
      const n = registros![tipo];
      return `${n} ${n === 1 ? um : varios}`;
    });
  if (partes.length === 0) return null;
  if (partes.length === 1) return partes[0];
  return `${partes.slice(0, -1).join(', ')} e ${partes[partes.length - 1]}`;
}

export const ESPERA_MAXIMA_MS = 5000;

async function consultar(): Promise<OcorrenciaPerto[]> {
  const rede = await NetInfo.fetch();
  if (rede.isConnected !== true) return [];
  const permissao = await Location.getForegroundPermissionsAsync();
  if (!permissao.granted) return [];
  const p = await posicaoAtual({ accuracy: Location.Accuracy.Balanced });
  const { data, error } = await supabase.rpc('ocorrencias_abertas_perto', {
    p_lat: p.lat,
    p_lon: p.lon,
  });
  if (error || !Array.isArray(data)) return [];
  return data as OcorrenciaPerto[];
}

export async function buscarAbertasPerto(esperaMs = ESPERA_MAXIMA_MS): Promise<OcorrenciaPerto[]> {
  let relogio: ReturnType<typeof setTimeout> | undefined;
  const prazo = new Promise<OcorrenciaPerto[]>((resolver) => {
    relogio = setTimeout(() => resolver([]), esperaMs);
  });
  try {
    return await Promise.race([consultar().catch(() => []), prazo]);
  } finally {
    clearTimeout(relogio);
  }
}

// "há 17 min", "há 2 h": a idade é o que diz ao fiscal se é o mesmo fato.
export function haQuanto(iso: string, agora: Date = new Date()): string {
  const min = Math.max(0, Math.round((agora.getTime() - new Date(iso).getTime()) / 60000));
  if (min < 1) return 'agora há pouco';
  if (min < 60) return `há ${min} min`;
  return `há ${Math.round(min / 60)} h`;
}
