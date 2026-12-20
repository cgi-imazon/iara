// Onde o aparelho está - ou onde mandaram dizer que está.
//
// ⚠ ISTO EXISTE SÓ PARA TESTE FORA DO BRASIL. O desenvolvimento acontece a
// 5 mil km de Tailândia, e sem isto todo ponto marcado, toda foto e todo
// documento gerado saem com coordenada da Geórgia, EUA: o mapa abre no lugar
// errado, o ponto não cai em município nenhum e o cruzamento com o CAR nunca
// acontece. Não dá para exercitar o caminho do documento assim.
//
// LIGA POR VARIÁVEL DE PROCESSO, nunca por interruptor na tela:
//
//   EXPO_PUBLIC_POSICAO_FALSA="-3.046398,-48.690242"   # centro de Tailândia
//
// Ela é exportada pelo `rodar-teste-branch.sh`, que é gitignored e só aponta
// para a branch do Supabase. O `.env` de produção não a tem, e por isso o build
// oficial não consegue ligar isto nem por engano.
//
// ⚠ E QUANDO LIGADA, A TELA PRECISA DIZER. Coordenada inventada sem aviso é a
// mesma falha do EXIF 0,0 que apareceu no primeiro campo real: afirmar uma
// procedência que não se tem, num aplicativo cujo produto é prova. Quem desenhar
// tela que mostre posição pergunta a `posicaoEhFalsa()` e avisa.

import * as Location from 'expo-location';

export interface Posicao {
  lat: number;
  lon: number;
  precisaoM: number | null;
}

function lerVariavel(): Posicao | null {
  const bruto = process.env.EXPO_PUBLIC_POSICAO_FALSA;
  if (!bruto) return null;
  const [lat, lon] = bruto.split(',').map((p: string) => Number(p.trim()));
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  // Precisão inventada seria mentira sobre mentira: quem lê o registro precisa
  // conseguir desconfiar. 999 m é grosseiro de propósito.
  return { lat, lon, precisaoM: 999 };
}

/** A tela pergunta isto para avisar o usuário. */
export function posicaoEhFalsa(): boolean {
  return lerVariavel() !== null;
}

/** A posição simulada, para a tela poder mostrar qual é. */
export function posicaoFalsa(): Posicao | null {
  return lerVariavel();
}

/** Substitui `Location.getCurrentPositionAsync` em todo o aplicativo. */
export async function posicaoAtual(
  opcoes?: Location.LocationOptions
): Promise<Posicao> {
  const falsa = lerVariavel();
  if (falsa) return falsa;
  const posicao = await Location.getCurrentPositionAsync(opcoes);
  return {
    lat: posicao.coords.latitude,
    lon: posicao.coords.longitude,
    precisaoM: posicao.coords.accuracy ?? null,
  };
}
