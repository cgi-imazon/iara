// Compartilhar a ocorrência para fora do aplicativo.
//
// O fiscal precisa mandar o que registrou para o delegado, para o colega que
// ficou na sede ou para o próprio e-mail, muitas vezes antes de a fila subir.
// Isso NÃO substitui a sincronização: o pacote daqui é cópia de trabalho, e a
// prova continua sendo o que está no servidor, com hash.
//
// Duas formas, e a diferença importa:
//
//   - o PACOTE (.zip) leva tudo junto mais um `resumo.txt` com a ficha, que é
//     o que faz o material se explicar sozinho do outro lado;
//   - as mídias vão SOLTAS, como os arquivos que são (jpg, m4a), inclusive
//     quando são muitas: no WhatsApp elas chegam como fotos na conversa, e não
//     como um anexo que o outro lado precisa baixar e descompactar.
//
// Mandar vários arquivos de uma vez é `ACTION_SEND_MULTIPLE` no Android (o que
// a galeria do sistema faz), e é por isso que aqui está `react-native-share` e
// não `expo-sharing`: a API do expo é de um arquivo por chamada.
//
// O zip é "store" na prática: JPEG e M4A já vêm comprimidos, e comprimir de
// novo só gasta bateria.
import * as FileSystem from 'expo-file-system/legacy';
import Share from 'react-native-share';
import JSZip from 'jszip';

import { resolverUri } from './arquivos';
import type { Evidencia } from './bd/evidencias';
import type { Constatacao, Ocorrencia } from './bd/ocorrencias';
import { formatarCoordenada } from './geo';
import { APRESENTACAO_TIPO } from './componentes/tipoDano';
import { extensaoDe } from './sync';

// Tudo que vai para o menu do sistema mora no CACHE, e não em `documentDirectory`.
// Motivo concreto: o `react-native-share` entrega o arquivo por um FileProvider
// próprio, e o dele só declara `cache-path`. Um arquivo em `files/` faz o
// `getUriForFile` estourar "Failed to find configured root" e o menu não abre.
// A cópia no cache tem outro ganho: o nome que o destinatário vê deixa de ser
// `1755988123456.jpg` e passa a ser `foto-01.jpg`.
const PASTA = 'compartilhar/';

function doisDigitos(n: number): string {
  return n.toString().padStart(2, '0');
}

function dataHora(iso: string): string {
  const d = new Date(iso);
  return `${doisDigitos(d.getDate())}/${doisDigitos(d.getMonth() + 1)}/${d.getFullYear()} ${doisDigitos(
    d.getHours()
  )}:${doisDigitos(d.getMinutes())}`;
}

function coordenadaDe(e: { lat: number | null; lon: number | null; precisao_m: number | null }): string {
  if (e.lat == null || e.lon == null) return 'sem coordenada';
  return (
    formatarCoordenada(e.lat, e.lon) +
    (e.precisao_m != null ? ` (±${Math.round(e.precisao_m)} m)` : '')
  );
}

/**
 * A ficha em texto puro, na mesma ordem da tela: quem abre o pacote precisa
 * entender o que está vendo sem ter o aplicativo. Campo vazio aparece como
 * "não registrado", igual à ficha, porque buraco declarado é informação.
 */
export function resumoDaOcorrencia(
  ocorrencia: Ocorrencia,
  ficha: Constatacao | null,
  evidencias: Evidencia[]
): string {
  const tipo =
    ficha?.tipo_outro ?? (ficha?.tipo_dano ? APRESENTACAO_TIPO[ficha.tipo_dano].rotulo : null);
  const pontos = evidencias.filter((e) => e.tipo === 'ponto');
  const fotos = evidencias.filter((e) => e.tipo === 'foto');
  const audios = evidencias.filter((e) => e.tipo === 'audio');
  const paginas = evidencias.filter((e) => e.tipo === 'documento');

  const linhas: string[] = [
    'IARA - FICHA DA OCORRÊNCIA',
    '',
    `Título: ${ocorrencia.titulo}`,
    `Categoria: ${tipo ?? 'não registrado'}`,
    `Aberta em: ${dataHora(ocorrencia.criado_em)}`,
    `Registro CAR: ${ocorrencia.car ?? 'não registrado'}`,
    `Área estimada: ${
      ficha?.area_estimada_ha != null
        ? `${ficha.area_estimada_ha.toLocaleString('pt-BR')} ha`
        : 'não registrado'
    }`,
    '',
  ];

  linhas.push(pontos.length > 1 ? `PONTOS MARCADOS (${pontos.length})` : 'PONTO MARCADO');
  if (pontos.length > 0) {
    for (const p of pontos) linhas.push(`  ${dataHora(p.capturada_em)}  ${coordenadaDe(p)}`);
  } else if (ficha?.lat != null && ficha?.lon != null) {
    linhas.push(`  ${coordenadaDe(ficha)}`);
  } else {
    linhas.push('  não registrado');
  }
  linhas.push('');

  linhas.push('NOTA ESCRITA');
  linhas.push(ficha?.descricao ? `  ${ficha.descricao}` : '  não registrado');
  linhas.push('');

  linhas.push(`FOTOS (${fotos.length})`);
  for (const [i, f] of fotos.entries()) {
    linhas.push(
      `  ${doisDigitos(i + 1)}. ${dataHora(f.capturada_em)}  ${coordenadaDe(f)}` +
        (f.descricao ? `\n      ${f.descricao}` : '')
    );
  }
  if (fotos.length === 0) linhas.push('  não registrado');
  linhas.push('');

  linhas.push(`ÁUDIOS (${audios.length})`);
  for (const [i, a] of audios.entries()) {
    linhas.push(`  ${doisDigitos(i + 1)}. ${dataHora(a.capturada_em)}  ${coordenadaDe(a)}`);
  }
  if (audios.length === 0) linhas.push('  não registrado');
  linhas.push('');

  linhas.push(`DOCUMENTOS LAVRADOS (${paginas.length} ${paginas.length === 1 ? 'página' : 'páginas'})`);
  for (const [i, d] of paginas.entries()) {
    const nome = d.tipo_documento_outro ?? d.tipo_documento ?? 'documento';
    linhas.push(
      `  ${doisDigitos(i + 1)}. ${nome}${d.numero_documento ? ` ${d.numero_documento}` : ''}` +
        `  página ${d.pagina ?? '?'}`
    );
  }
  if (paginas.length === 0) linhas.push('  não registrado');
  linhas.push('');

  return linhas.join('\n');
}

/** Nome legível para o arquivo dentro do pacote. */
export function nomeNoPacote(evidencia: Evidencia, indice: number): string {
  const pasta =
    evidencia.tipo === 'foto'
      ? 'fotos'
      : evidencia.tipo === 'audio'
        ? 'audios'
        : evidencia.tipo === 'documento'
          ? 'documentos'
          : 'outros';
  return `${pasta}/${doisDigitos(indice + 1)}.${extensaoDe(evidencia.mime)}`;
}

async function garantirPasta(): Promise<string> {
  const destino = `${FileSystem.cacheDirectory}${PASTA}`;
  await FileSystem.makeDirectoryAsync(destino, { intermediates: true }).catch(() => {});
  return destino;
}

/**
 * Monta o .zip da ocorrência inteira e devolve o caminho. Ponto marcado não
 * tem arquivo: ele existe só no `resumo.txt`.
 */
export async function montarPacote(
  ocorrencia: Ocorrencia,
  ficha: Constatacao | null,
  evidencias: Evidencia[],
  carimbadas: Record<string, string> = {}
): Promise<string> {
  return montarZip(
    ocorrencia,
    evidencias,
    resumoDaOcorrencia(ocorrencia, ficha, evidencias),
    '',
    carimbadas
  );
}

async function montarZip(
  ocorrencia: Ocorrencia,
  evidencias: Evidencia[],
  resumo: string,
  sufixo: string,
  carimbadas: Record<string, string> = {}
): Promise<string> {
  const zip = new JSZip();
  zip.file('resumo.txt', resumo);

  const comArquivo = evidencias.filter((e) => e.uri !== '');
  const contador: Record<string, number> = {};
  for (const evidencia of comArquivo) {
    const indice = contador[evidencia.tipo] ?? 0;
    contador[evidencia.tipo] = indice + 1;
    try {
      const bytes = await FileSystem.readAsStringAsync(
        carimbadas[evidencia.id] ?? resolverUri(evidencia.uri),
        { encoding: 'base64' }
      );
      zip.file(nomeNoPacote(evidencia, indice), bytes, { base64: true });
    } catch {
      // arquivo que sumiu do disco não derruba o pacote: o resumo continua
      // valendo, e o que falta está declarado nele
    }
  }

  const conteudo = await zip.generateAsync({ type: 'base64' });
  const destino = `${await garantirPasta()}${nomeDoArquivo(ocorrencia)}${sufixo}.zip`;
  await FileSystem.writeAsStringAsync(destino, conteudo, { encoding: 'base64' });
  return destino;
}

/** Nome do arquivo exportado: data e título, sem caractere que quebre sistema de arquivo. */
export function nomeDoArquivo(ocorrencia: Ocorrencia): string {
  const d = new Date(ocorrencia.criado_em);
  const carimbo = `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(d.getDate())}`;
  const limpo = ocorrencia.titulo
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return `sumauma-${carimbo}-${limpo || 'ocorrencia'}`;
}

/** Grava o resumo como .txt e devolve o caminho. */
export async function montarResumo(
  ocorrencia: Ocorrencia,
  ficha: Constatacao | null,
  evidencias: Evidencia[]
): Promise<string> {
  const destino = `${await garantirPasta()}${nomeDoArquivo(ocorrencia)}.txt`;
  await FileSystem.writeAsStringAsync(destino, resumoDaOcorrencia(ocorrencia, ficha, evidencias));
  return destino;
}

/**
 * Copia as mídias para o cache com nome legível e devolve os caminhos, prontos
 * para o menu do sistema. Evidência sem arquivo (o ponto marcado) fica de fora.
 */
export async function prepararMidias(
  evidencias: Evidencia[],
  // ⚠ A cópia CARIMBADA de cada foto, quando existe (ver `CarimbadorFotos`).
  // O original nunca vai: ele é o arquivo do processo, com o hash gravado na
  // captura, e quem sai do aplicativo é a cópia com lugar e hora dentro.
  carimbadas: Record<string, string> = {}
): Promise<string[]> {
  const pasta = await garantirPasta();
  const comArquivo = evidencias.filter((e) => e.uri !== '');
  const caminhos: string[] = [];
  for (const [indice, evidencia] of comArquivo.entries()) {
    const nome = nomeNoPacote(evidencia, indice).replace('/', '-');
    const destino = `${pasta}${nome}`;
    await FileSystem.deleteAsync(destino, { idempotent: true }).catch(() => {});
    try {
      const origem = carimbadas[evidencia.id] ?? resolverUri(evidencia.uri);
      await FileSystem.copyAsync({ from: origem, to: destino });
      caminhos.push(destino);
    } catch {
      // arquivo que sumiu do disco não impede os outros de irem
    }
  }
  return caminhos;
}

/**
 * Entrega os arquivos ao menu de compartilhar do sistema (WhatsApp, e-mail,
 * Drive, o que o aparelho tiver). Aceita vários de uma vez, que é o caso comum
 * das fotos de uma ocorrência.
 *
 * `failOnCancel: false` porque fechar o menu do sistema não é erro: o fiscal
 * mudou de ideia, e a tela não deve mostrar alerta nenhum por isso.
 */
export async function compartilhar(uris: string[], mime: string): Promise<void> {
  if (uris.length === 0) return;
  await Share.open({ urls: uris, type: mime, failOnCancel: false });
}

/** Mime que descreve o grupo inteiro: os arquivos podem variar entre jpg e png. */
export function mimeDoGrupo(evidencias: Evidencia[]): string {
  const tipos = new Set(evidencias.map((e) => e.mime));
  if (tipos.size === 1) return [...tipos][0];
  const familias = new Set([...tipos].map((m) => m.split('/')[0]));
  return familias.size === 1 ? `${[...familias][0]}/*` : '*/*';
}
