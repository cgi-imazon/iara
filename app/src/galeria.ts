// Importar foto da galeria como evidência.
//
// De onde vem a coordenada, e por que isso fica gravado.
//
// O EXIF do arquivo manda quando existe: é a posição de onde a foto foi
// realmente tirada. Quando não existe, a foto recebe a coordenada do aparelho
// no momento do registro (relatado por Flávio, 22/08): sem ela a evidência
// entrava solta no processo e não aparecia no mapa, e o fiscal que importa uma
// foto está, na prática, dizendo "isto aconteceu aqui".
//
// ⚠ O que NÃO se negocia é a procedência ficar registrada. `origemCoordenada`
// viaja com a evidência até o servidor, e a interface diz qual é: coordenada do
// EXIF e coordenada do registro têm valor probatório diferente, e quem ler o
// processo depois precisa saber de qual se trata sem ter que adivinhar.
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';

import { gerarId } from './ids';

export interface FotoImportada {
  uri: string;
  base64: string;
  lat: number | null;
  lon: number | null;
  // de onde saiu a coordenada, para a interface e o processo poderem ser honestos:
  //   exif     a posição gravada pela câmera que tirou a foto
  //   registro a posição do aparelho na hora em que o fiscal importou
  //   ausente  nenhuma das duas existia
  origemCoordenada: OrigemCoordenada;
  // Orientation do EXIF (1-8), para instrumentar o giro padrão do carimbo
  // (Tailândia 04/09). Null quando o arquivo não traz.
  orientacao: number | null;
}

export type OrigemCoordenada = 'camera' | 'exif' | 'registro' | 'ausente';

// O EXIF guarda latitude sempre positiva e o hemisfério numa chave separada.
// Sem aplicar a referência, toda foto do Pará vira hemisfério norte.
function comHemisferio(valor: unknown, referencia: unknown): number | null {
  const numero = typeof valor === 'number' ? valor : Number(valor);
  if (!Number.isFinite(numero)) return null;
  const ref = String(referencia ?? '').toUpperCase();
  return ref === 'S' || ref === 'W' ? -Math.abs(numero) : numero;
}

export function orientacaoDoExif(exif: Record<string, unknown> | undefined | null): number | null {
  const bruto = exif?.Orientation ?? exif?.orientation;
  const numero = typeof bruto === 'number' ? bruto : Number(bruto);
  return Number.isInteger(numero) && numero >= 1 && numero <= 8 ? numero : null;
}

export function coordenadaDoExif(exif: Record<string, unknown> | undefined | null): {
  lat: number | null;
  lon: number | null;
} {
  if (!exif) return { lat: null, lon: null };
  const lat = comHemisferio(exif.GPSLatitude, exif.GPSLatitudeRef);
  const lon = comHemisferio(exif.GPSLongitude, exif.GPSLongitudeRef);
  if (lat === null || lon === null) return { lat: null, lon: null };

  // ⚠ ZERO E ZERO NÃO É COORDENADA, É CAMPO VAZIO. O Android não OMITE
  // GPSLatitude quando a foto não tem GPS: ele devolve 0. Como 0 é número
  // finito, a foto entrava como evidência com coordenada 0,0 e procedência
  // `exif` - isto é, o app AFIRMAVA que a câmera gravou aquele lugar. O ponto
  // fica no golfo da Guiné, a 7.000 km do Pará, e num registro com valor
  // probatório afirmar lugar falso é pior que não afirmar lugar nenhum.
  //
  // ⚠ SÓ O PAR EXATO É RECUSADO, e isso importa. Latitude 0 existe (linha do
  // equador, que corta o Pará perto de Macapá) e longitude 0 existe
  // (Greenwich). O que não existe é a câmera de um fiscal do Pará gravando as
  // duas exatamente zero. É a combinação que denuncia, nunca o número sozinho.
  //
  // Sem EXIF válido, quem responde é a posição do aparelho, com procedência
  // `registro`, ou `ausente`. As duas dizem a verdade; esta dizia mentira.
  if (lat === 0 && lon === 0) return { lat: null, lon: null };

  return { lat, lon };
}

// Copia para o diretório do aplicativo: o URI da galeria é temporário e o
// Android o recolhe sozinho, o que apagaria a evidência dias depois.
//
// ⚠ O nome do arquivo é um uuid, não o relógio (25/08). Esta função roda DENTRO
// do laço que importa várias fotos de uma vez: duas cópias no mesmo
// milissegundo caíam no mesmo caminho, a segunda sobrescrevia a primeira em
// silêncio e duas evidências diferentes passavam a apontar para o mesmo
// arquivo, cada uma com o hash da sua. Relógio não é identidade.
async function trazerParaOAplicativo(uri: string, extensao: string): Promise<string> {
  const destino = `${FileSystem.documentDirectory}evidencias/`;
  await FileSystem.makeDirectoryAsync(destino, { intermediates: true }).catch(() => {});
  const uriFinal = `${destino}${gerarId()}.${extensao}`;
  await FileSystem.copyAsync({ from: uri, to: uriFinal });
  return uriFinal;
}

export class GaleriaNegada extends Error {
  constructor() {
    super('O aparelho precisa liberar as fotos para você escolher uma.');
  }
}

/** Abre a galeria e devolve a foto pronta para virar evidência, ou null se o
 *  fiscal cancelou. Aceita várias de uma vez: no campo é comum voltar do local
 *  com um punhado de fotos tiradas pela câmera do sistema. */
export async function importarDaGaleria(
  varias = true,
  ondeEstou?: { lat: number; lon: number } | null
): Promise<FotoImportada[] | null> {
  const permissao = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permissao.granted) throw new GaleriaNegada();

  const resultado = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: varias,
    quality: 0.85,
    exif: true,
    base64: false,
  });
  if (resultado.canceled || resultado.assets.length === 0) return null;

  const importadas: FotoImportada[] = [];
  for (const asset of resultado.assets) {
    const uri = await trazerParaOAplicativo(asset.uri, 'jpg');
    const base64 = await FileSystem.readAsStringAsync(uri, { encoding: 'base64' });
    const doExif = coordenadaDoExif(asset.exif as Record<string, unknown> | null);
    // o EXIF manda; o aparelho entra só quando o arquivo não sabe onde esteve
    const doAparelho = ondeEstou ?? null;
    const lat = doExif.lat ?? doAparelho?.lat ?? null;
    const lon = doExif.lon ?? doAparelho?.lon ?? null;
    importadas.push({
      uri,
      base64,
      lat,
      lon,
      origemCoordenada:
        doExif.lat !== null ? 'exif' : doAparelho !== null ? 'registro' : 'ausente',
      orientacao: orientacaoDoExif(asset.exif as Record<string, unknown> | null),
    });
  }
  return importadas;
}
