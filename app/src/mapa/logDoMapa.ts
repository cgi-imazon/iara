// O MapLibre nativo manda os próprios logs para o JS, e o que vem como "error"
// vira `console.error`: no dev client, tela vermelha; no release, nada, mas
// também nada de útil. Em 03/12/2026 o Flávio abriu o mapa e levou uma tela
// vermelha por "Failed to load tile ... for source satelite: Content-Length
// (15664) and stream length (14893) disagree": uma imagem de satélite que
// chegou cortada pela rede. O próprio MapLibre tenta de novo no próximo
// movimento; não há nada que o fiscal ou o código possa fazer naquela hora.
//
// Falha de rede ao baixar tile é rotina em campo (sinal fraco, troca de antena)
// e desce para `info`, que não aparece na tela. O resto continua como estava:
// estilo quebrado ou fonte inexistente ainda gritam.
import { LogManager } from '@maplibre/maplibre-react-native';

// A mesma falha chega duas vezes: como erro do estilo ("Failed to load tile")
// e como aviso da requisição ("Content-Length ... and stream length ... disagree").
export function ehFalhaDeTile(mensagem: string): boolean {
  return /Failed to load tile|Content-Length \(\d+\) and stream length/i.test(mensagem);
}

let instalado = false;

export function silenciarFalhaDeTile(): void {
  if (instalado || !LogManager?.onLog) return;
  instalado = true;
  LogManager.onLog(({ level, tag, message }) => {
    if ((level !== 'error' && level !== 'warn') || !ehFalhaDeTile(message)) return false;
    console.info(`MapLibre Native [tile] [${tag}] ${message}`);
    return true;
  });
}
