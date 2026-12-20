// Detalhes da ocorrência (canvas Orvalho da Mata): a ocorrência virou linha do
// tempo. Cada coisa registrada aparece na hora em que aconteceu, com o estado
// de envio ao pé, e o trilho vertical amarra tudo numa saída de campo só.
//
// Isso substituiu os blocos por assunto (evidências, constatação, coordenadas)
// do desenho anterior. O motivo é o depoimento: o fiscal reconstrói o que fez
// pela ordem do relógio, não por categoria.
//
// O cabeçalho é só leitura. Título, CAR, tipo e área se editam na ficha, que
// é o cartão logo abaixo do título.
//
// Não existe botão de salvar, nem de concluir, nem de reabrir a ocorrência. O
// que o fiscal registra é gravado no aparelho no ato: em campo, botão de salvar
// é armadilha, porque o aplicativo vai ser fechado no meio, ficar sem bateria e
// cair no barranco.
//
// ⚠ Só que a AUSÊNCIA do botão não se explica sozinha (Flávio, 26/08): o fiscal
// hesita com o dedo parado sobre a seta de voltar, porque em todo formulário
// que ele conhece sair sem salvar perde o trabalho. Quem responde a isso são
// duas peças, e nenhuma das duas grava nada: a faixa fixa deste topo, que diz o
// estado em uma linha, e o aviso "Ocorrência salva" que a LISTA mostra quando
// esta tela sai da pilha tendo rendido registro novo.
//
// ⚠ A faixa trazia a hora da última alteração ao lado, como prova de que a
// frase é viva. Saiu no mesmo dia (Flávio): num box de uma linha, o relógio
// puxa o olho para o canto e cobra leitura de quem só precisava da frase. Cada
// registro da linha do tempo já carrega a sua hora, logo abaixo.
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import * as Location from 'expo-location';
import { posicaoAtual } from '../posicao';

import { resolverUri } from '../arquivos';
import { dataCurtaBelem, horaBelem } from '../horario';
import {
  apagarEvidencia,
  Evidencia,
  listarEvidencias,
  registrarPonto,
} from '../bd/evidencias';
import {
  listarTiposPersonalizados,
  registrarTipoPersonalizado,
  TIPOS_DE_FABRICA,
  TipoPersonalizado,
} from '../bd/tiposOcorrencia';
import {
  apagarOcorrencia,
  arquivarOcorrencia,
  contarRegistros,
  descartarSeVazia,
  atualizarOcorrencia,
  Constatacao,
  DadosDoAlerta,
  obterConstatacao,
  obterOcorrencia,
  Ocorrencia,
  salvarConstatacao,
  StatusSync,
} from '../bd/ocorrencias';
import * as FileSystem from 'expo-file-system/legacy';

import { emitir, useEventoLocal } from '../eventos';
import { useDicas } from '../onboarding';
import { compartilhar, mimeDoGrupo, montarPacote, montarResumo, prepararMidias } from '../exportar';
import { formatarCoordenada } from '../geo';
import type { PilhaOcorrencias } from '../navegacao';
import { useEspacoInferior } from '../margens';
import { cores, elevacao, espacamento, fontes, raio, tipografia } from '../tema';
import { useCarimbador } from '../componentes/CarimbadorFotos';
import AvisoRapido from '../componentes/AvisoRapido';
import { contarAviso, somarAviso } from '../bd/preferencias';
import Chip from '../componentes/Chip';
import PilulaAutor from '../componentes/PilulaAutor';
import Dica from '../componentes/Dica';
import FolhaAlerta from '../componentes/FolhaAlerta';
import FolhaCompartilhar, { EscolhaCompartilhar } from '../componentes/FolhaCompartilhar';
import FolhaOcorrencia from '../componentes/FolhaOcorrencia';
import FolhaRegistrar, { AcaoRegistro } from '../componentes/FolhaRegistrar';
import Icone, { NomeIcone } from '../componentes/Icone';
import { APRESENTACAO_TIPO, TipoDano } from '../componentes/tipoDano';
import TocadorAudio from '../componentes/TocadorAudio';
import VisorFoto from '../componentes/VisorFoto';
import { descreverRegistros } from '../ocorrenciasPerto';

type Props = NativeStackScreenProps<PilhaOcorrencias, 'Detalhe'>;


const NOMES_DOCUMENTO: Record<string, string> = {
  auto_infracao: 'Auto de infração',
  notificacao: 'Notificação',
  termo_embargo: 'Termo de embargo',
  termo_apreensao: 'Termo de apreensão',
  outro: 'Documento',
};

/** Acima deste raio a leitura entra como "o GPS ainda não assentou".
 *
 *  ⚠ NÃO É NORMA DE NINGUÉM, é corte nosso. O GPS civil a céu aberto assenta
 *  entre 3 e 10 m; debaixo de dossel fechado fica em dezenas. Quinze metros é
 *  onde a leitura ainda descreve o lugar certo e abaixo do qual esperar mais
 *  não paga. Se um dia alguém medir e o número tiver que mudar, ele muda aqui,
 *  num lugar só, e não espalhado por telas. */
const PRECISAO_ASSENTADA_M = 15;

/** Quanto se espera antes de reler, quando o fiscal escolhe tentar de novo.
 *  Tempo suficiente para o receptor pegar mais satélites, curto o bastante
 *  para ninguém achar que o aplicativo travou. */
const ESPERA_DO_GPS_MS = 12000;

interface ItemLinha {
  chave: string;
  quando: number;
  hora: string;
  icone: NomeIcone;
  titulo: string;
  sub: string;
  /** Teto de linhas do subtítulo; sem isso ele vai até onde o texto for. */
  subLinhas?: number;
  // as evidências que este item representa: é por elas que se apaga
  pecas: Evidencia[];
  audio: { uri: string; duracaoMs: number | null } | null;
  status: StatusSync;
  // campo da ficha que este item representa: tocar no cartão abre a tela de
  // texto com o valor atual, e o cesto limpa o campo
  campo?: CampoDaFicha;
  // documento: tocar no cartão volta para a tela onde ele foi montado, para
  // acrescentar páginas ou corrigir o número (Flávio, 23/08)
  documento?: { tipo: string; numero: string; id: string | null };
  // APP-06 do Imazon: "permitir nomear os pontos de coordenadas registrados".
  // A evidência que este cartão descreve, quando tocar nele abre a tela de
  // texto para batizá-la. A foto já tinha esse caminho, pelo visor; o ponto não
  // tinha visor nenhum, e por isso ficava com o rótulo fixo "Ponto marcado".
  descreverEvidenciaId?: string;
  // o título pede atenção: documento que ficou sem tipo (APP-04). Cor de
  // atenção sem gravidade, para o fiscal ver e voltar para escolher.
  atencao?: boolean;
}

// O que dá para editar e apagar direto da linha do tempo. Foto, áudio,
// documento e ponto são evidências e se apagam pela peça; estes três são
// campos, e "apagar" quer dizer esvaziar.
type CampoDaFicha = 'nota' | 'area' | 'car';

const ROTULO_ESTADO: Record<StatusSync, string> = {
  pendente: 'salvo no aparelho',
  enviando: 'subindo agora',
  sincronizado: 'confirmado no servidor',
  falha: 'falhou, vai tentar de novo',
};

// Data E hora em todo item: a ocorrência não acaba no mesmo dia em que começa,
// e uma linha do tempo só com "15:29" mente sobre uma volta ao local no dia
// seguinte (achado em campo, 23/08).
// SEMPRE no fuso de Belém (04/09), como o carimbo da foto.
function hora(iso: string): string {
  return `${dataCurtaBelem(iso)} ${horaBelem(iso)}`;
}

// Fotos tiradas em sequência são um só momento da ocorrência: agrupa quem
// estiver a menos de 15 minutos da anterior, como no mockup ("2 fotos").
const JANELA_MS = 15 * 60 * 1000;

function formatarDuracao(ms: number | null): string {
  if (ms == null) return '';
  const total = Math.floor(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function agruparFotos(fotos: Evidencia[]): Evidencia[][] {
  const blocos: Evidencia[][] = [];
  for (const foto of fotos) {
    const bloco = blocos[blocos.length - 1];
    const anterior = bloco?.[bloco.length - 1];
    if (
      anterior &&
      new Date(foto.capturada_em).getTime() - new Date(anterior.capturada_em).getTime() < JANELA_MS
    ) {
      bloco.push(foto);
    } else {
      blocos.push([foto]);
    }
  }
  return blocos;
}

function piorEstado(estados: StatusSync[]): StatusSync {
  if (estados.includes('falha')) return 'falha';
  if (estados.includes('pendente')) return 'pendente';
  if (estados.includes('enviando')) return 'enviando';
  return 'sincronizado';
}

// O retrato do alerta que originou a ocorrência, gravado no aparelho na hora
// em que ela nasceu (`alerta_dados`). Não é lido do cache do mapa de propósito:
// o pacote de alertas é trocado a cada atualização, e o que a ocorrência viu
// precisa continuar disponível meses depois, sem rede.
// O retrato do alerta como objeto, para a folha. Devolve null quando a
// ocorrência é anterior a 23/08 e guardou só o número.
export function lerDadosDoAlerta(ocorrencia: Ocorrencia): DadosDoAlerta | null {
  if (!ocorrencia.alerta_dados) return null;
  try {
    return JSON.parse(ocorrencia.alerta_dados) as DadosDoAlerta;
  } catch {
    return null;
  }
}

function descreverAlerta(
  ocorrencia: Ocorrencia
): { alerta_id: number; linhas: string[] } | null {
  if (!ocorrencia.alerta_dados) {
    // ocorrência antiga, criada antes de 23/08: guardou só o número
    return ocorrencia.alerta_id != null
      ? { alerta_id: ocorrencia.alerta_id, linhas: ['alerta de origem'] }
      : null;
  }
  const dados = lerDadosDoAlerta(ocorrencia);
  if (dados) {
    const linhas = [
      dados.data_alerta ? `detectado em ${dados.data_alerta}` : null,
      dados.area_ha != null ? `${dados.area_ha.toLocaleString('pt-BR')} ha` : null,
      dados.classe ? `classe ${dados.classe}` : null,
      dados.cod_imovel ? `CAR ${dados.cod_imovel}` : null,
    ].filter((l): l is string => l !== null);
    return { alerta_id: dados.alerta_id, linhas };
  }
  return ocorrencia.alerta_id != null
    ? { alerta_id: ocorrencia.alerta_id, linhas: ['alerta de origem'] }
    : null;
}

// O que exatamente vai embora se o fiscal apagar a ocorrência. A folha de
// confirmação mostra esta lista: apagar sem inventário é o botão que se toca
// uma vez na vida, e erra.
function descreverOQueSai(evidencias: Evidencia[], ficha: Constatacao | null): string[] {
  const partes: string[] = [];
  const fotos = evidencias.filter((e) => e.tipo === 'foto').length;
  const audios = evidencias.filter((e) => e.tipo === 'audio').length;
  const paginas = evidencias.filter((e) => e.tipo === 'documento').length;
  if (fotos > 0) partes.push(`${fotos} ${fotos === 1 ? 'foto' : 'fotos'}`);
  if (audios > 0) partes.push(`${audios} ${audios === 1 ? 'áudio' : 'áudios'}`);
  if (paginas > 0) {
    partes.push(`${paginas} ${paginas === 1 ? 'página de documento' : 'páginas de documento'}`);
  }
  if (ficha?.lat != null && ficha?.lon != null) partes.push('o ponto marcado');
  if (ficha?.descricao || ficha?.tipo_dano || ficha?.area_estimada_ha != null) {
    partes.push('a ficha');
  }
  // ocorrência recém-aberta não tem nada dentro, e dizer "nada" é mais honesto
  // que uma lista vazia
  return partes.length > 0 ? partes : ['a ocorrência, ainda sem nada registrado'];
}


// Exportada para o teste: é aqui que se decide o que cada cartão diz, e essa
// decisão já saiu errada (o texto da nota do documento ficava invisível).
export function montarLinha(
  ocorrencia: Ocorrencia,
  ficha: Constatacao | null,
  evidencias: Evidencia[]
): ItemLinha[] {
  const itens: ItemLinha[] = [];

  // ⚠ "Ocorrência aberta" saiu da linha do tempo (Flávio, 25/08). Ele ocupava
  // o lugar mais nobre da tela para dizer o que a própria existência da tela já
  // diz, e numa ocorrência recém-criada era o ÚNICO cartão: o fiscal via um
  // registro onde não havia registro nenhum. No lugar dele, enquanto a linha
  // estiver vazia, a tela diz qual é o primeiro passo.

  // Quando a ocorrência nasceu de um alerta do mapa, o alerta é o primeiro
  // item registrado nela: é o que motivou a ida, e o depoimento começa por
  // ele. Fica logo depois da abertura, com um milissegundo a mais para não
  // depender de desempate na ordenação.
  const alerta = descreverAlerta(ocorrencia);
  if (alerta) {
    itens.push({
      chave: 'alerta',
      quando: new Date(ocorrencia.criado_em).getTime() + 1,
      hora: `${hora(ocorrencia.criado_em)} · do mapa`,
      icone: 'warning',
      titulo: `Alerta ${alerta.alerta_id}`,
      // duas linhas no máximo: o dado inteiro está a um toque, na folha, e
      // quem manda na tela é o que o fiscal registrou
      sub: alerta.linhas.slice(0, 2).join(' · '),
      pecas: [],
      audio: null,
      status: ocorrencia.sync_status,
    });
  }

  // Cada ponto marcado é um registro próprio, com a hora em que o fiscal
  // apertou o botão. Antes vinha da `constatacao`, que só cabe UM e carimbava a
  // hora da ficha: dois pontos no mesmo local viravam um, na hora errada.
  for (const ponto of evidencias.filter((e) => e.tipo === 'ponto')) {
    itens.push({
      chave: `ponto-${ponto.id}`,
      quando: new Date(ponto.capturada_em).getTime(),
      hora: hora(ponto.capturada_em),
      icone: 'location_on',
      // ⚠ O NOME DADO PELO FISCAL MANDA, e o rótulo genérico é só o que sobra
      // quando ninguém nomeou. "Entrada da vicinal" e "Forno 3" dizem o que
      // sete pontos chamados "Ponto marcado" não dizem.
      titulo: ponto.descricao?.trim() || 'Ponto marcado',
      sub:
        (ponto.lat != null && ponto.lon != null
          ? formatarCoordenada(ponto.lat, ponto.lon)
          : 'sem coordenada') +
        (ponto.precisao_m != null ? ` · ±${Math.round(ponto.precisao_m)} m` : ''),
      pecas: [ponto],
      audio: null,
      status: ponto.sync_status,
      descreverEvidenciaId: ponto.id,
    });
  }

  if (ficha?.descricao) {
    const quando = ficha.descricao_em ?? ficha.atualizado_em;
    itens.push({
      chave: 'nota',
      quando: new Date(quando).getTime(),
      hora: hora(quando),
      icone: 'edit_note',
      titulo: 'Nota escrita',
      sub: ficha.descricao,
      pecas: [],
      audio: null,
      status: ficha.sync_status,
      campo: 'nota',
    });
  }

  if (ficha?.area_estimada_ha != null) {
    const quando = ficha.area_em ?? ficha.atualizado_em;
    itens.push({
      chave: 'area',
      quando: new Date(quando).getTime(),
      hora: hora(quando),
      icone: 'crop_free',
      titulo: `Área estimada: ${ficha.area_estimada_ha.toLocaleString('pt-BR')} ha`,
      sub: '',
      pecas: [],
      audio: null,
      status: ficha.sync_status,
      campo: 'area',
    });
  }

  if (ocorrencia.car) {
    const quando = ocorrencia.car_em ?? ocorrencia.criado_em;
    itens.push({
      chave: 'car',
      quando: new Date(quando).getTime(),
      hora: hora(quando),
      icone: 'folder',
      titulo: 'Registro CAR',
      sub: ocorrencia.car,
      pecas: [],
      audio: null,
      status: ocorrencia.sync_status,
      campo: 'car',
    });
  }

  for (const bloco of agruparFotos(evidencias.filter((e) => e.tipo === 'foto'))) {
    const precisoes = bloco.map((f) => f.precisao_m).filter((p): p is number => p != null);
    // O que o fiscal escreveu sobre as fotos aparece aqui: era gravado em
    // `evidencia.descricao` e não se via em tela nenhuma, o que passa a
    // impressão de que o texto se perdeu.
    const descritas = bloco
      .map((f) => f.descricao)
      .filter((d): d is string => d != null && d.trim() !== '');
    itens.push({
      chave: `fotos-${bloco[0].id}`,
      quando: new Date(bloco[0].capturada_em).getTime(),
      hora:
        hora(bloco[0].capturada_em) +
        (precisoes.length > 0 ? ` · ±${Math.round(Math.min(...precisoes))} m` : ''),
      icone: 'photo_camera',
      titulo: `${bloco.length} ${bloco.length === 1 ? 'foto' : 'fotos'}`,
      sub: descritas.join(' · '),
      pecas: bloco,
      audio: null,
      status: piorEstado(bloco.map((f) => f.sync_status)),
    });
  }

  for (const audio of evidencias.filter((e) => e.tipo === 'audio')) {
    itens.push({
      chave: `audio-${audio.id}`,
      quando: new Date(audio.capturada_em).getTime(),
      hora:
        hora(audio.capturada_em) +
        (audio.precisao_m != null ? ` · ±${Math.round(audio.precisao_m)} m` : ''),
      icone: 'mic',
      titulo: `Áudio ${formatarDuracao(audio.duracao_ms)}`,
      sub: '',
      pecas: [audio],
      audio: { uri: audio.uri, duracaoMs: audio.duracao_ms },
      status: audio.sync_status,
    });
  }

  // ⚠ O documento é agrupado pelo ID dele, nunca pelo nome (Flávio, 25/08).
  // Antes a chave era tipo + número, e dois "Termo de embargo" sem número na
  // mesma ocorrência viravam UM cartão com as páginas dos dois misturadas. O
  // fiscal lavra dois autos parecidos no mesmo dia, e o aplicativo não decide
  // que são o mesmo papel. Página capturada antes da coluna existir não tem id
  // e continua agrupando pelo par, que é o que ela sabe de si.
  const documentos = new Map<string, Evidencia[]>();
  for (const e of evidencias.filter((d) => d.tipo === 'documento')) {
    const chave =
      e.documento_id != null
        ? `id:${e.documento_id}`
        : `par:${e.tipo_documento ?? 'outro'}|${e.numero_documento ?? ''}`;
    documentos.set(chave, [...(documentos.get(chave) ?? []), e]);
  }
  for (const [chave, paginas] of documentos) {
    const tipoDoc = paginas[0].tipo_documento ?? 'outro';
    const numero = paginas[0].numero_documento ?? '';
    // o nome livre vem de QUALQUER página que o tenha: quem batizou o
    // documento depois da primeira foto só marcou as seguintes
    const nomeLivre = paginas.find((p) => p.tipo_documento_outro)?.tipo_documento_outro;
    // ⚠ Tipo vazio (ou nulo) NÃO é "Documento": é documento que o fiscal saiu
    // sem classificar (APP-04). O cartão diz isso com todas as letras, senão o
    // erro só aparece no servidor, quando ninguém mais está no local.
    const semTipo = !paginas[0].tipo_documento;
    itens.push({
      chave: `doc-${chave}`,
      quando: new Date(paginas[0].capturada_em).getTime(),
      hora: hora(paginas[0].capturada_em),
      icone: 'description',
      titulo: `${
        nomeLivre ?? (semTipo ? 'Documento sem tipo' : (NOMES_DOCUMENTO[tipoDoc] ?? 'Documento'))
      }${numero ? ` ${numero}` : ''}`,
      atencao: semTipo && !nomeLivre,
      // A nota do documento ganha da contagem de páginas (Flávio, 25/08): as
      // miniaturas já estão no cartão, logo abaixo, dizendo quantas são, e o
      // que o fiscal escreveu ali é a única coisa deste cartão que não se vê
      // em lugar nenhum. Sem nota, a contagem volta.
      sub:
        paginas.find((p) => p.descricao?.trim())?.descricao?.trim() ??
        `${paginas.length} ${paginas.length === 1 ? 'página fotografada' : 'páginas fotografadas'}`,
      // duas linhas e reticências: nota longa empurraria as miniaturas para
      // fora da tela e faria o cartão do documento crescer sem limite
      subLinhas: 2,
      pecas: paginas,
      audio: null,
      status: piorEstado(paginas.map((p) => p.sync_status)),
      documento: { tipo: tipoDoc, numero, id: paginas[0].documento_id },
    });
  }

  return itens.sort((a, b) => a.quando - b.quando);
}

// Campos que o relatório precisa e que ainda estão vazios. É o que o cartão do


// Quantas vezes o "Salvo automaticamente" aparece antes de parar de aparecer
// (5 até 04/12/2026; Flávio baixou para 3, a mesma conta do "Funciona sem sinal").
const VEZES_DO_AVISO_SALVO = 3;
export default function TelaOcorrencia({ route, navigation }: Props) {
  // As duas primeiras dicas do onboarding (opção C): a primeira explica o
  // estado de envio, presa ao registro mais antigo; a segunda aponta o botão
  // fixo do rodapé. Aparecem uma de cada vez, e só no aparelho que nunca as viu.
  const dicas = useDicas();
  // desenha a cópia carimbada fora da tela, uma foto de cada vez
  const { carimbar, elemento: carimbador } = useCarimbador();
  const dicaSalvo = dicas.dica('salvo');

  const dicaRegistrar = dicas.dica('registrar');
  // a lista rola atrás da barra de ação fixa: o respiro do fim tem que caber
  // a barra inteira, senão o último item da linha do tempo nasce embaixo dela
  const espacoInferior = useEspacoInferior({ sobBarraDeAbas: false, extra: 108 });
  const espacoBotao = useEspacoInferior({ sobBarraDeAbas: false, extra: 12 });
  const { id } = route.params;

  // ⚠ Sair daqui sem ter registrado NADA descarta a ocorrência (Flávio, 25/08).
  //
  // O gatilho é `beforeRemove`, e não o desfoque da tela: ir para a câmera, a
  // folha de texto ou o mapa também desfoca, e descartar ali apagaria a
  // ocorrência no exato momento em que ela está prestes a receber a primeira
  // foto. `beforeRemove` só dispara quando esta tela sai da pilha, que é o
  // fiscal voltando.
  //
  // Quem decide é `descartarSeVazia`, no banco, e não o que esta tela tem em
  // memória: entre o último `recarregar()` e o voltar pode ter entrado coisa.
  //
  // A mesma saída responde a outra pergunta: a visita rendeu alguma coisa? Se
  // rendeu, a lista confirma com "Ocorrência salva" (evento `ocorrencia-salva`,
  // consumido pela `TelaOcorrencias`). Quem só abriu para conferir uma foto sai
  // em silêncio: aviso que aparece sem motivo é aviso que ninguém lê.
  //
  // A régua é a contagem de registros na ENTRADA contra a da saída, as duas
  // lidas do banco. Ocorrência descartada por vazia não avisa nada, e cai
  // sozinha nessa conta (a contagem de saída é zero).
  const registrosNaEntrada = useRef<number | null>(null);
  useEffect(() => {
    let vivo = true;
    contarRegistros(id)
      .then((quantos) => {
        if (vivo && registrosNaEntrada.current === null) registrosNaEntrada.current = quantos;
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [id]);

  useEffect(
    () =>
      navigation.addListener('beforeRemove', () => {
        descartarSeVazia(id)
          .then(async (descartada) => {
            if (descartada) {
              emitir('fila-mudou');
              return;
            }
            const antes = registrosNaEntrada.current;
            if (antes === null) return;
            if ((await contarRegistros(id)) > antes) emitir('ocorrencia-salva');
          })
          .catch(() => {});
      }),
    [navigation, id]
  );
  const [ocorrencia, setOcorrencia] = useState<Ocorrencia | null>(null);
  const [ficha, setFicha] = useState<Constatacao | null>(null);
  const [linha, setLinha] = useState<ItemLinha[]>([]);
  const [compartilhando, setCompartilhando] = useState(false);
  // id (ou 'pacote'/'resumo') do que está sendo preparado, para a folha dizer
  // "preparando..." no item certo: montar zip de uma ocorrência cheia demora
  const [preparando, setPreparando] = useState<string | null>(null);
  // o visor abre o BLOCO inteiro e a posição da tocada: dentro dele o fiscal
  // desliza de uma foto à outra sem voltar para a linha do tempo (26/08)
  const [vendo, setVendo] = useState<{ pecas: Evidencia[]; indice: number } | null>(null);
  const [registrando, setRegistrando] = useState(false);
  const [tiposProprios, setTiposProprios] = useState<TipoPersonalizado[]>([]);
  const [marcando, setMarcando] = useState(false);
  // ⚠ ESTADO SEPARADO DE `marcando`, de propósito. Durante a espera de doze
  // segundos o `marcarPonto` NÃO está rodando - ele já voltou, e o guarda
  // `if (marcando) return` precisa estar liberado para a releitura entrar. Sem
  // este segundo estado o botão voltava ao normal e a tela dava a entender que
  // nada estava acontecendo.
  const [esperandoGps, setEsperandoGps] = useState(false);
  // ⚠ O relógio da espera vive fora do estado, e morre com a tela. Sem isto,
  // "Esperar e tentar de novo" seguido de voltar gravava um ponto numa tela
  // que já não existia, doze segundos depois, sem ninguém ver (APP-10).
  const relogioDoGps = useRef<ReturnType<typeof setTimeout> | null>(null);
  const telaViva = useRef(true);
  useEffect(() => {
    telaViva.current = true;
    return () => {
      telaViva.current = false;
      if (relogioDoGps.current) clearTimeout(relogioDoGps.current);
      relogioDoGps.current = null;
    };
  }, []);
  const [evidencias, setEvidencias] = useState<Evidencia[]>([]);
  const [opcoesAbertas, setOpcoesAbertas] = useState(false);
  const [alertaAberto, setAlertaAberto] = useState(false);

  const recarregar = useCallback(() => {
    let vivo = true;
    (async () => {
      const o = await obterOcorrencia(id);
      if (!o || !vivo) return;
      const [c, evidencias] = await Promise.all([
        obterConstatacao(id).catch(() => null),
        listarEvidencias(id).catch(() => [] as Evidencia[]),
      ]);
      if (!vivo) return;
      setOcorrencia(o);
      setFicha(c);
      setEvidencias(evidencias);
      setLinha(montarLinha(o, c, evidencias));
      listarTiposPersonalizados().then((t) => vivo && setTiposProprios(t));
    })();
    return () => {
      vivo = false;
    };
  }, [id]);

  useFocusEffect(recarregar);
  // "Salvo automaticamente" aparece ao entrar na tela e esmaece, e só nas três
  // primeiras vezes neste aparelho (Flávio, 03/12): depois disso a pessoa já
  // aprendeu, e a frase só cobre a tela.
  const [avisoSalvo, setAvisoSalvo] = useState(0);
  useFocusEffect(
    useCallback(() => {
      let vivo = true;
      contarAviso('salvo')
        .then(async (vezes) => {
          if (!vivo || vezes >= VEZES_DO_AVISO_SALVO) return;
          await somarAviso('salvo');
          if (vivo) setAvisoSalvo((n) => n + 1);
        })
        .catch(() => undefined);
      return () => {
        vivo = false;
      };
    }, [])
  );
  // a linha do tempo troca "salvo no aparelho" por "confirmado no servidor"
  // com a tela aberta, conforme a fila sobe
  useEventoLocal('sync-mudou', recarregar);

  // O tipo se grava aqui mesmo, sem passar pela ficha: é o que identifica a
  // ocorrência na lista, e pedir uma tela a mais para isso é o que fazia toda
  // ocorrência ficar sem categoria para sempre.
  async function escolherTipo(tipo: TipoDano) {
    // tocar no tipo já escolhido desmarca: enganar-se é barato, e desfazer
    // não pode exigir entrar na ficha
    const novo = ficha?.tipo_dano === tipo && !ficha?.tipo_outro ? null : tipo;
    await salvarConstatacao(id, { tipo_dano: novo, tipo_outro: null });
    recarregar();
  }

  async function escolherTipoProprio(nome: string) {
    const desmarcando = ficha?.tipo_outro === nome;
    await salvarConstatacao(id, {
      tipo_dano: desmarcando ? null : 'outro',
      tipo_outro: desmarcando ? null : nome,
    });
    recarregar();
  }

  /** Grava a leitura, venha ela da primeira tentativa ou do "marcar assim
   *  mesmo". Existe separada porque o aviso de precisão devolve o controle para
   *  um botão do Alert, e o caminho de gravação tem que ser um só. */
  async function gravarPonto(ponto: { lat: number; lon: number; precisaoM: number | null }) {
    await registrarPonto(id, ponto);
    // ocorrência de outro fiscal: a ficha é de quem abriu, o ponto fica só
    // como registro deste
    if (ocorrencia?.alheia_de) {
      recarregar();
      return;
    }
    // o primeiro ponto também vira a coordenada da ficha, que é o que a web
    // usa para pôr a ocorrência no mapa e o que o filtro por distância lê.
    // Os seguintes ficam só como registro: a ficha tem um lugar só.
    if (ficha?.lat == null || ficha?.lon == null) {
      await salvarConstatacao(id, {
        lat: ponto.lat,
        lon: ponto.lon,
        precisao_m: ponto.precisaoM,
      });
    }
    recarregar();
  }

  // Ponto: a coordenada de onde o fiscal está, na ficha da ocorrência. É o
  // registro mais barato que existe e o mais pedido em campo.
  //
  // APP-10 do relatório do Imazon: "incluir aviso de calibração do GPS. O app
  // precisa de tempo para localizar o ponto, e isso deve ser sinalizado."
  //
  // ⚠ O AVISO ÚTIL NÃO É "ESPERE", É "ESTÁ RUIM, QUER TENTAR DE NOVO?". Dizer
  // que o GPS demora não muda nada: o fiscal já sabe que demorou, porque ficou
  // parado olhando o botão. O que ele não sabe é que a leitura que acabou de
  // entrar tem raio de sessenta metros, e que esperar mais quinze segundos a
  // céu aberto costuma resolver. Por isso o aviso vem DEPOIS da leitura, com o
  // número na mão, e não antes, como texto genérico.
  //
  // ⚠ MARCAR ASSIM MESMO CONTINUA SENDO OPÇÃO, e sai primeiro na lista. Debaixo
  // de mata fechada a precisão não melhora por esperar, e travar o registro
  // deixaria o fiscal sem nada. A precisão vai gravada em `precisao_m` de
  // qualquer jeito: o documento diz o raio, e quem lê julga.
  async function marcarPonto(jaAvisado = false) {
    if (marcando) return;
    setMarcando(true);
    try {
      const permissao = await Location.requestForegroundPermissionsAsync();
      if (permissao.status !== 'granted') {
        Alert.alert(
          'Sem permissão de localização',
          'O aparelho precisa liberar a localização para marcar o ponto.'
        );
        return;
      }
      const ponto = await posicaoAtual({ accuracy: Location.Accuracy.High });

      if (!jaAvisado && (ponto.precisaoM == null || ponto.precisaoM > PRECISAO_ASSENTADA_M)) {
        const raio =
          ponto.precisaoM == null
            ? 'O aparelho não informou a precisão'
            : `A leitura está com raio de ±${Math.round(ponto.precisaoM)} m`;
        Alert.alert(
          'O GPS ainda está se acertando',
          `${raio}. A céu aberto ele costuma fechar em poucos segundos; debaixo de mata fechada pode não melhorar.`,
          [
            {
              text: 'Marcar assim mesmo',
              onPress: () => {
                void gravarPonto(ponto);
              },
            },
            {
              text: 'Esperar e tentar de novo',
              onPress: () => {
                setEsperandoGps(true);
                relogioDoGps.current = setTimeout(() => {
                  relogioDoGps.current = null;
                  if (!telaViva.current) return;
                  setEsperandoGps(false);
                  void marcarPonto(true);
                }, ESPERA_DO_GPS_MS);
              },
            },
            { text: 'Cancelar', style: 'cancel' },
          ]
        );
        return;
      }

      await gravarPonto(ponto);
    } catch {
      Alert.alert(
        'Não deu para marcar o ponto',
        'O GPS não respondeu. Confira se a localização está ligada em alta precisão e tente de novo a céu aberto.'
      );
    } finally {
      setMarcando(false);
    }
  }

  function registrar(acao: AcaoRegistro) {
    if (acao === 'area' || acao === 'car' || acao === 'nota') {
      setRegistrando(false);
      navigation.navigate('Texto', { ocorrenciaId: id, campo: acao });
      return;
    }
    if (acao === 'ponto') {
      setRegistrando(false);
      marcarPonto();
      return;
    }
    setRegistrando(false);
    if (acao === 'foto') navigation.navigate('Camera', { ocorrenciaId: id, tipo: 'foto' });
    if (acao === 'documento') navigation.navigate('Documento', { ocorrenciaId: id });
    if (acao === 'audio') navigation.navigate('Audio', { ocorrenciaId: id });
  }

  // Apagar um campo da ficha é esvaziá-lo: nota, área e CAR não são arquivos,
  // e some da linha do tempo quem não tem valor.
  function confirmarApagarCampo(campo: CampoDaFicha, oQue: string) {
    Alert.alert(`Apagar ${oQue}?`, 'O campo fica vazio. Dá para escrever de novo depois.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Apagar',
        style: 'destructive',
        onPress: async () => {
          if (campo === 'car') await atualizarOcorrencia(id, { car: null });
          else if (campo === 'nota') await salvarConstatacao(id, { descricao: null });
          else await salvarConstatacao(id, { area_estimada_ha: null });
          recarregar();
        },
      },
    ]);
  }

  // Apagar peça a peça: uma foto de um grupo de três, uma página de um auto,
  // um áudio. O grupo só some quando a última peça dele sai.
  function confirmarApagar(pecas: Evidencia[], oQue: string) {
    Alert.alert(
      `Apagar ${oQue}?`,
      'Sai deste aparelho e também do servidor, com registro de quem apagou. Não dá para desfazer.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Apagar',
          style: 'destructive',
          onPress: async () => {
            for (const peca of pecas) {
              await apagarEvidencia(peca.id);
              FileSystem.deleteAsync(resolverUri(peca.uri), { idempotent: true }).catch(() => {});
            }
            recarregar();
          },
        },
      ]
    );
  }

  // Arquivar tira da lista de trabalho, então o lugar de voltar é a lista.
  // Desarquivar devolve a ocorrência ao trabalho, e aí o fiscal fica onde está.
  async function alternarArquivamento() {
    if (!ocorrencia) return;
    const arquivando = ocorrencia.arquivada_em == null;
    setOpcoesAbertas(false);
    await arquivarOcorrencia(id, arquivando);
    if (arquivando) navigation.goBack();
    else recarregar();
  }

  async function apagarTudo() {
    setOpcoesAbertas(false);
    const { arquivos } = await apagarOcorrencia(id);
    // os bytes saem depois do banco: se o aplicativo morrer no meio, sobra
    // arquivo órfão no disco, que é barato, e não linha sem arquivo, que a
    // sincronização tentaria enviar para sempre
    for (const uri of arquivos) {
      FileSystem.deleteAsync(resolverUri(uri), { idempotent: true }).catch(() => {});
    }
    navigation.goBack();
  }

  // Compartilhar é cópia de trabalho, não entrega oficial: o que vale como
  // prova continua sendo o que sobe para o servidor, com hash. Montar o pacote
  // demora (lê cada arquivo do disco e monta o zip), então a folha fica aberta
  // dizendo "preparando..." até o menu do sistema aparecer.
  async function compartilharEscolha(escolha: EscolhaCompartilhar) {
    if (!ocorrencia) return;
    const marca = escolha.tipo === 'grupo' ? escolha.midia : escolha.tipo;
    setPreparando(marca);
    try {
      let uris: string[];
      let mime: string;
      if (escolha.tipo === 'pacote') {
        // ⚠ o que sai do aplicativo sai CARIMBADO (Flávio, 26/08): sem lugar e
        // hora dentro da imagem, uma foto de mata não prova nada para quem
        // recebe. O original fica cru, com o hash intacto.
        const carimbadas = await carimbar(evidencias);
        uris = [await montarPacote(ocorrencia, ficha, evidencias, carimbadas)];
        mime = 'application/zip';
      } else if (escolha.tipo === 'resumo') {
        uris = [await montarResumo(ocorrencia, ficha, evidencias)];
        mime = 'text/plain';
      } else {
        // as mídias vão SOLTAS, quantas forem: no WhatsApp elas chegam como
        // fotos na conversa, e não como um zip para o outro lado abrir
        const doTipo = evidencias.filter((e) => e.tipo === escolha.midia && e.uri !== '');
        const carimbadas = await carimbar(doTipo);
        uris = await prepararMidias(doTipo, carimbadas);
        mime = mimeDoGrupo(doTipo);
      }
      await compartilhar(uris, mime);
      setCompartilhando(false);
    } catch (e) {
      Alert.alert(
        'Não deu para compartilhar',
        e instanceof Error ? e.message : 'Tente de novo.'
      );
    } finally {
      setPreparando(null);
    }
  }

  // Leva à aba do mapa com o alerta aberto e enquadrado. A pergunta que vem
  // depois de ver os metadados é sempre "onde é isso".
  function verAlertaNoMapa(alertaId: number) {
    setAlertaAberto(false);
    (navigation as unknown as { navigate: (tela: string, params: object) => void }).navigate(
      'Mapa',
      { screen: 'MapaBase', params: { alertaId } }
    );
  }

  if (!ocorrencia) return <View style={estilos.tela} />;
  const jaRegistrado = ocorrencia.alheia_registros
    ? descreverRegistros(JSON.parse(ocorrencia.alheia_registros) as Record<string, number>)
    : null;

  return (
    <View style={estilos.tela}>
      {/* Aviso que aparece no topo ao entrar e esmaece (03/12): flutua por cima
          e não empurra nada, porque some em três segundos. `pointerEvents` none:
          o toque passa para o cartão de baixo. */}
      <View pointerEvents="none" style={estilos.avisoSalvo}>
        <AvisoRapido
          texto="Salvo automaticamente. Sair da tela não perde nada."
          gatilho={avisoSalvo}
          esperaMs={2600}
          tom="limao"
          testID="faixa-salvo"
        />
      </View>
      {/* APP-10 do Imazon: "o app precisa de tempo para localizar o ponto, e
          isso deve ser sinalizado ao usuário". Fica NA TELA, e não na folha de
          registrar: a folha fecha antes de o GPS ser lido, e os rótulos que
          ela recebia nunca chegaram a aparecer. */}
      {marcando || esperandoGps ? (
        <View style={estilos.faixaGps} testID="faixa-gps">
          <ActivityIndicator size="small" color={cores.primaria} />
          <Text style={estilos.faixaGpsTexto}>
            {esperandoGps
              ? `Esperando o GPS assentar, ${ESPERA_DO_GPS_MS / 1000} s`
              : 'Lendo o GPS'}
          </Text>
        </View>
      ) : null}
      <ScrollView contentContainerStyle={[estilos.conteudo, { paddingBottom: espacoInferior }]}>
        {/* O título editável e a linha de resumo saíram do topo (Flávio,
            23/08): repetiam, em letra grande, o que os chips logo abaixo já
            dizem, e o título automático não identificava nada. Quem batiza a
            ocorrência na lista é a CATEGORIA. */}
        <View style={estilos.cabecalho}>
          <Text style={estilos.secao}>Categoria</Text>
          <Pressable
            onPress={() => setCompartilhando(true)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Compartilhar ocorrência"
            testID="botao-compartilhar-ocorrencia"
            style={({ pressed }) => [estilos.botaoOpcoes, pressed && estilos.botaoOpcoesPressionado]}
          >
            <Icone nome="share" cor={cores.sobreSuperficieVariante} tamanho={19} />
          </Pressable>
          <Pressable
            onPress={() => setOpcoesAbertas(true)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Opções da ocorrência"
            testID="botao-opcoes-ocorrencia"
            style={({ pressed }) => [estilos.botaoOpcoes, pressed && estilos.botaoOpcoesPressionado]}
          >
            <Icone nome="more_vert" cor={cores.sobreSuperficieVariante} tamanho={20} />
          </Pressable>
        </View>
        {ocorrencia.arquivada_em ? (
          <View style={estilos.selaArquivada} testID="selo-arquivada">
            <Icone nome="archive" cor={cores.sobreSuperficieVariante} tamanho={14} />
            <Text style={estilos.selaTexto}>Arquivada</Text>
          </View>
        ) : null}

        {/* Tipo de ocorrência no mesmo lugar em que se registra qualquer outra
            coisa: é a informação que a lista usa para identificar o cartão, e
            escondê-la dentro da ficha fazia toda ocorrência nascer anônima. */}
        {ocorrencia.alheia_de ? (
          <View style={estilos.faixaAlheia} testID="faixa-ocorrencia-alheia">
            <Text style={estilos.faixaAlheiaTexto}>
              Ocorrência de <Text style={estilos.faixaAlheiaNome}>{ocorrencia.alheia_de}</Text>.
              {jaRegistrado ? ` Quando você abriu, já tinha ${jaRegistrado}, que ficam no servidor.` : ''} Suas
              fotos, documentos, áudios e pontos entram nela; categoria, área, nota e CAR são de quem
              abriu.
            </Text>
          </View>
        ) : (
        <View style={estilos.tipos}>
          {TIPOS_DE_FABRICA.filter((t) => t !== 'outro').map((t) => (
            <Chip
              key={t}
              rotulo={APRESENTACAO_TIPO[t].rotulo}
              ativo={ficha?.tipo_dano === t && !ficha?.tipo_outro}
              aoTocar={() => escolherTipo(t)}
              testID={`tipo-ocorrencia-${t}`}
            />
          ))}
          {/* o que o fiscal já criou vira opção de um toque: escrever "Garimpo"
              uma vez basta, e é o que impede a lista de virar um monte de
              "Outro" que ninguém consegue filtrar depois */}
          {tiposProprios.map((t) => (
            <Chip
              key={t.nome}
              rotulo={t.nome}
              ativo={ficha?.tipo_outro === t.nome}
              aoTocar={() => escolherTipoProprio(t.nome)}
              testID={`tipo-ocorrencia-proprio-${t.nome}`}
            />
          ))}
          <Chip
            rotulo="Outro"
            ativo={false}
            aoTocar={() => navigation.navigate('Texto', { ocorrenciaId: id, campo: 'tipo' })}
            testID="tipo-ocorrencia-outro"
          />
        </View>
        )}

        {/* Quem abriu, logo abaixo da categoria (versão C, 03/12). */}
        <View style={estilos.autoria}>
          <PilulaAutor nome={ocorrencia.alheia_de} testID="autor-da-ocorrencia" />
          <Text style={estilos.autoriaQuando}>abriu em {dataCurtaBelem(ocorrencia.criado_em)}, {horaBelem(ocorrencia.criado_em)}</Text>
        </View>


        {linha.length === 0 ? (
          <View style={estilos.primeiroPasso} testID="primeiro-passo">
            <Icone nome="add" cor={cores.primaria} tamanho={22} />
            <Text style={estilos.primeiroPassoTexto}>
              Nada registrado ainda. Clique no botão abaixo "+ Registrar nesta ocorrência" para
              incluir o material
            </Text>
          </View>
        ) : null}

        <View style={estilos.linha}>
          <View style={estilos.trilho} />
          {linha.map((item, indice) => (
            <Fragment key={item.chave}>
            <View style={estilos.item}>
              <View style={estilos.no} />
              <Text style={estilos.itemHora}>{item.hora}</Text>
              <Pressable
                style={estilos.itemCartao}
                onPress={
                  item.chave === 'alerta'
                    ? () => setAlertaAberto(true)
                    : item.campo
                      ? () =>
                          navigation.navigate('Texto', {
                            ocorrenciaId: id,
                            campo: item.campo as CampoDaFicha,
                          })
                      : item.documento
                        ? () =>
                            navigation.navigate('Documento', {
                              ocorrenciaId: id,
                              tipoInicial: item.documento!.tipo,
                              // o id manda; o par tipo + número só serve para
                              // reabrir documento capturado antes da 25/08
                              documentoId: item.documento!.id ?? undefined,
                              numeroInicial: item.documento!.numero,
                            })
                        : item.descreverEvidenciaId
                          ? () =>
                              navigation.navigate('Texto', {
                                ocorrenciaId: id,
                                campo: 'nome_ponto',
                                evidenciaId: item.descreverEvidenciaId,
                              })
                          : undefined
                }
                disabled={
                  item.chave !== 'alerta' &&
                  !item.campo &&
                  !item.documento &&
                  !item.descreverEvidenciaId
                }
                accessibilityRole={
                  item.chave === 'alerta' ||
                  item.campo ||
                  item.documento ||
                  item.descreverEvidenciaId
                    ? 'button'
                    : undefined
                }
                accessibilityLabel={
                  item.campo
                    ? `Editar ${item.titulo}`
                    : item.descreverEvidenciaId
                      ? `Nomear ${item.titulo}`
                      : undefined
                }
                testID={
                  item.chave === 'alerta'
                    ? 'abrir-alerta-da-ocorrencia'
                    : item.campo
                      ? `editar-${item.campo}`
                      : item.documento
                        ? `abrir-${item.chave}`
                        : undefined
                }
              >
                <View style={estilos.itemTopo}>
                  <Icone nome={item.icone} cor={cores.primaria} tamanho={18} />
                  <Text style={[estilos.itemTitulo, item.atencao && estilos.itemTituloAtencao]}>
                    {item.titulo}
                  </Text>
                  {item.chave === 'alerta' || item.documento ? (
                    <Icone nome="chevron_right" cor={cores.sobreSuperficieSuave} tamanho={20} />
                  ) : null}
                  {item.pecas.length > 0 || item.campo ? (
                    <Pressable
                      onPress={() =>
                        item.campo
                          ? confirmarApagarCampo(item.campo, item.titulo.toLowerCase())
                          : confirmarApagar(item.pecas, item.titulo.toLowerCase())
                      }
                      hitSlop={10}
                      accessibilityRole="button"
                      accessibilityLabel={`Apagar ${item.titulo}`}
                      testID={`apagar-${item.chave}`}
                    >
                      <Icone nome="delete" cor={cores.sobreSuperficieSuave} tamanho={20} />
                    </Pressable>
                  ) : null}
                </View>
                {item.sub ? (
                  <Text
                    style={estilos.itemSub}
                    numberOfLines={item.subLinhas}
                    ellipsizeMode="tail"
                  >
                    {item.sub}
                  </Text>
                ) : null}
                {item.audio ? (
                  <TocadorAudio uri={resolverUri(item.audio.uri)} duracaoMs={item.audio.duracaoMs} />
                ) : null}
                {/* Só quem tem arquivo ganha miniatura. O ponto marcado é uma
                    evidência sem bytes (uri vazia): a moldura cinza dele
                    aparecia como se houvesse uma foto que não carregou. */}
                {item.pecas.some((p) => p.uri !== '') && !item.audio ? (
                  <View style={estilos.miniaturas}>
                    {item.pecas.filter((p) => p.uri !== '').map((peca, indice) => (
                      <View key={peca.id} style={estilos.peca}>
                        <Pressable
                          onPress={() =>
                            setVendo({
                              pecas: item.pecas.filter((p) => p.uri !== ''),
                              indice,
                            })
                          }
                          accessibilityRole="imagebutton"
                          accessibilityLabel={`Ver o item ${indice + 1} de ${item.titulo}`}
                          testID={`ver-peca-${peca.id}`}
                          style={({ pressed }) => pressed && { opacity: 0.7 }}
                        >
                          <Image source={{ uri: resolverUri(peca.uri) }} style={estilos.miniatura} />
                        </Pressable>
                        <Pressable
                          onPress={() =>
                            confirmarApagar(
                              [peca],
                              item.pecas.length === 1
                                ? item.titulo.toLowerCase()
                                : `o item ${indice + 1}`
                            )
                          }
                          accessibilityRole="button"
                          accessibilityLabel={`Apagar o item ${indice + 1} de ${item.titulo}`}
                          testID={`apagar-peca-${peca.id}`}
                          hitSlop={8}
                          style={({ pressed }) => [estilos.selo, pressed && { opacity: 0.7 }]}
                        >
                          <Icone nome="close" cor={cores.superficieMinima} tamanho={13} />
                        </Pressable>
                      </View>
                    ))}
                  </View>
                ) : null}
                <View style={estilos.itemEstado}>
                  <View
                    style={[
                      estilos.pontoEstado,
                      {
                        backgroundColor:
                          item.status === 'sincronizado'
                            ? cores.primariaProfunda
                            : item.status === 'falha'
                              ? cores.erro
                              : cores.sobreSecundariaContainerSuave,
                      },
                    ]}
                  />
                  <Text
                    style={[
                      estilos.itemEstadoTexto,
                      {
                        color:
                          item.status === 'sincronizado'
                            ? cores.primariaProfunda
                            : item.status === 'falha'
                              ? cores.erro
                              : cores.sobreSecundariaContainerSuave,
                      },
                    ]}
                  >
                    {ROTULO_ESTADO[item.status]}
                  </Text>
                </View>
              </Pressable>
            </View>
            {indice === 0 && dicaSalvo.visivel ? (
              <View style={estilos.dicaNaLinha}>
                <Dica
                  titulo="Já está salvo"
                  texto="Nada aqui depende de internet. O ponto ao pé de cada registro fica verde quando ele chega ao servidor."
                  aoEntender={dicaSalvo.entendi}
                  aoPular={dicaSalvo.pular}
                  bico="cima"
                  testID="dica-salvo"
                />
              </View>
            ) : null}
            </Fragment>
          ))}
        </View>

        {/* A ficha fecha a leitura, e não a abre: depois de percorrer o que
            aconteceu, ela mostra o mesmo conteúdo consolidado em campos, que é
            a forma que vira relatório. No topo ela só cobrava. */}
        <Pressable
          onPress={() => navigation.navigate('Constatacao', { ocorrenciaId: id })}
          testID="abrir-constatacao"
          style={({ pressed }) => [estilos.ficha, pressed && estilos.fichaPressionada]}
        >
          <View style={estilos.fichaIcone}>
            <Icone nome="description" cor={cores.primaria} tamanho={21} />
          </View>
          <View style={estilos.fichaTextos}>
            <Text style={estilos.fichaTitulo}>Ficha da ocorrência</Text>
            <Text style={estilos.fichaSub}>o que você registrou, reunido em campos</Text>
          </View>
          <Icone nome="chevron_right" cor={cores.sobreSuperficieSuave} tamanho={20} />
        </Pressable>

        {/* O cartão "Autuado" saiu em 19/10/2026 (Flávio): quem responde pelo
            fato vem da leitura por OCR do papel escaneado, não de digitação no
            campo. No aparelho não sobrou nada (a tabela local sai no último
            passo de `conexao.ts`); no servidor a tabela e o ramo da porta
            única (0116) ficam, vazios, até o OCR decidir onde o autuado mora. */}

        {dicaRegistrar.visivel ? (
          <View style={estilos.dicaNoRodape}>
          <Dica
            titulo="Tudo entra aqui"
            texto="Foto, áudio, documento, ponto, área e CAR entram nesta ocorrência, cada um com a hora e a coordenada de quando você registrou."
            aoEntender={dicaRegistrar.entendi}
            aoPular={dicaRegistrar.pular}
            bico="nenhum"
            testID="dica-registrar"
          />
          </View>
        ) : null}
      </ScrollView>

      {/* Fixo no rodapé: é a ação da tela, e ela não pode depender de rolar
          até o fim de uma linha do tempo que cresce o dia inteiro. */}
      <View style={[estilos.barraAcao, { paddingBottom: espacoBotao }]}>
        <Pressable
          onPress={() => setRegistrando(true)}
          accessibilityRole="button"
          testID="botao-registrar-aqui"
          style={({ pressed }) => [estilos.registrar, pressed && { opacity: 0.88 }]}
        >
          <Icone nome="add" cor={cores.sobrePrimaria} tamanho={22} />
          <Text style={estilos.registrarTexto}>Registrar nesta ocorrência</Text>
        </Pressable>
      </View>

      {ocorrencia.alerta_id != null ? (
        <FolhaAlerta
          visivel={alertaAberto}
          alertaId={ocorrencia.alerta_id}
          dados={lerDadosDoAlerta(ocorrencia)}
          aoVerNoMapa={() => verAlertaNoMapa(ocorrencia.alerta_id as number)}
          aoFechar={() => setAlertaAberto(false)}
        />
      ) : null}

      <FolhaOcorrencia
        visivel={opcoesAbertas}
        arquivada={ocorrencia.arquivada_em != null}
        oQueSai={descreverOQueSai(evidencias, ficha)}
        aoArquivar={alternarArquivamento}
        aoApagar={apagarTudo}
        aoFechar={() => setOpcoesAbertas(false)}
      />

      <FolhaRegistrar
        visivel={registrando}
        rotulos={
          esperandoGps
            ? { ponto: 'Esperando o GPS assentar...' }
            : marcando
              ? { ponto: 'Procurando satélites...' }
              : undefined
        }
        ocultas={ocorrencia.alheia_de ? ['nota', 'area', 'car'] : undefined}
        aoEscolher={registrar}
        aoFechar={() => setRegistrando(false)}
      />

      <FolhaCompartilhar
        visivel={compartilhando}
        evidencias={evidencias}
        preparando={preparando}
        aoEscolher={compartilharEscolha}
        aoFechar={() => setCompartilhando(false)}
      />

      {carimbador}

      <VisorFoto
        evidencias={vendo?.pecas ?? []}
        indiceInicial={vendo?.indice ?? null}
        aoFechar={() => {
          setVendo(null);
          // a posição do carimbo foi gravada no banco pelo visor; a linha do
          // tempo relê para a próxima abertura já vir no lugar escolhido
          recarregar();
        }}
        aoDescrever={(foto) => {
          setVendo(null);
          navigation.navigate('Texto', {
            ocorrenciaId: id,
            campo: 'descricao',
            evidenciaId: foto.id,
          });
        }}
      />
    </View>
  );
}

const estilos = StyleSheet.create({
  // Some sozinha quando o primeiro item entra: é instrução de primeira vez, não
  // aviso permanente. Caixa embutida e não cartão branco, para não parecer mais
  // um registro na linha do tempo.
  primeiroPasso: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    // respiro contra os chips de categoria: encostado no topo ele lia como
    // parte do bloco de cima, e não como o convite que é
    marginTop: espacamento.pilha,
    backgroundColor: cores.superficieBaixa,
    borderRadius: raio.grande,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  primeiroPassoTexto: { ...tipografia.corpoP, flex: 1, color: cores.sobreSuperficieVariante },
  // rótulo da categoria à esquerda, compartilhar e opções à direita
  cabecalho: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: espacamento.margemTela,
    paddingRight: espacamento.margemTela,
    paddingTop: 16,
  },
  secao: { ...tipografia.secao, color: cores.sobreSuperficieSuave, flex: 1 },
  botaoOpcoes: {
    width: 36,
    height: 36,
    borderRadius: raio.total,
    backgroundColor: cores.superficieMinima,
    borderWidth: 1,
    borderColor: cores.contorno,
    alignItems: 'center',
    justifyContent: 'center',
  },
  botaoOpcoesPressionado: { backgroundColor: cores.superficieBaixa },
  selaArquivada: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    marginTop: 8,
    marginLeft: espacamento.margemTela,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: raio.total,
    backgroundColor: cores.superficieAlta,
  },
  selaTexto: { ...tipografia.apoio, color: cores.sobreSuperficieVariante },
  faixaAlheia: {
    backgroundColor: cores.superficieBaixa,
    borderRadius: raio.medio,
    padding: 12,
  },
  faixaAlheiaTexto: { ...tipografia.apoio, color: cores.sobreSuperficieVariante },
  faixaAlheiaNome: { fontFamily: fontes.negrito, color: cores.sobreSuperficie },
  tela: { flex: 1, backgroundColor: cores.superficie },
  // O aviso de "salvo" flutua no topo e esmaece (AvisoRapido); não ocupa espaço.
  // cada bloco do topo carrega a própria margem lateral (não há padding no
  // conteúdo do ScrollView): sem ela a pílula colava na borda da tela
  autoria: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    paddingHorizontal: espacamento.margemTela,
  },
  autoriaQuando: { ...tipografia.apoio, color: cores.sobreSuperficieSuave },
  avisoSalvo: {
    position: 'absolute',
    top: 8,
    left: espacamento.margemTela,
    right: espacamento.margemTela,
    alignItems: 'center',
    zIndex: 10,
    elevation: 10,
  },
  // mesma caixa da faixa de "salvo", no tom claro da terracota com filete, como
  // a faixa de "sem internet": é espera, não erro
  faixaGps: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: espacamento.margemTela,
    marginTop: 6,
    // Caixa embutida do B3 (03/12): sem tarja lateral nem azul de pendência,
    // que é cor da fila. Ler o GPS é espera, não pendência.
    backgroundColor: cores.superficieBaixa,
    borderRadius: raio.total,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  faixaGpsTexto: { ...tipografia.rotuloP, flex: 1, color: cores.sobreSuperficieVariante },
  conteudo: { paddingBottom: espacamento.secao },
  tipos: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: espacamento.margemTela,
    marginTop: 10,
  },
  ficha: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: espacamento.margemTela,
    marginTop: 14,
    backgroundColor: cores.superficieMinima,
    borderWidth: 1,
    borderColor: cores.contorno,
    borderRadius: raio.grande,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  barraAcao: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: espacamento.margemTela,
    paddingTop: 12,
    backgroundColor: cores.superficie,
    borderTopWidth: 1,
    borderTopColor: cores.contorno,
  },
  fichaPressionada: { backgroundColor: cores.superficieBaixa },
  fichaIcone: {
    width: 38,
    height: 38,
    borderRadius: raio.medio,
    backgroundColor: cores.superficieBaixa,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fichaTextos: { flex: 1 },
  fichaTitulo: { ...tipografia.rotuloP, fontSize: 15, color: cores.sobreSuperficie },
  fichaSub: { ...tipografia.apoio, color: cores.sobreSuperficieSuave, marginTop: 2 },

  linha: { paddingHorizontal: espacamento.margemTela, paddingTop: 18, paddingBottom: 4 },
  // trilho vertical: sai de dentro do primeiro nó e morre antes do último
  trilho: {
    position: 'absolute',
    left: espacamento.margemTela + 7,
    top: 26,
    bottom: 40,
    width: 2,
    backgroundColor: cores.contorno,
  },
  item: { paddingLeft: 30, marginBottom: 20 },
  // a dica ocupa a MESMA coluna dos cartões (paddingLeft 30, que é o espaço do
  // nó e do trilho), senão o balão nasce 30px à esquerda de tudo e o bico
  // aponta para o trilho em vez de apontar para o registro
  // -10 contra os 20 de marginBottom do item: 10px entre o registro e o bico,
  // que é o suficiente para o balão parecer sair dele
  dicaNaLinha: { paddingLeft: 30, marginTop: -10, marginBottom: 16 },
  // o ScrollView não tem margem lateral: cada bloco põe a sua, e sem isto a
  // dica encostaria nas duas bordas da tela
  dicaNoRodape: { marginHorizontal: espacamento.margemTela, marginTop: 14 },
  no: {
    position: 'absolute',
    left: 0,
    top: 2,
    width: 16,
    height: 16,
    borderRadius: raio.total,
    backgroundColor: cores.superficie,
    borderWidth: 2,
    borderColor: cores.primaria,
  },
  itemHora: { ...tipografia.dadoP, fontSize: 12, color: cores.sobreSuperficieSuave, marginBottom: 6 },
  itemCartao: {
    backgroundColor: cores.superficieMinima,
    borderWidth: 1,
    borderColor: cores.contorno,
    borderRadius: raio.grande,
    paddingHorizontal: 14,
    paddingVertical: 13,
    ...elevacao.cartao,
  },
  itemTopo: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  itemTitulo: { ...tipografia.rotuloP, fontSize: 15, color: cores.sobreSuperficie, flex: 1 },
  // terracota escura: atenção sem gravidade, a mesma da faixa "sem internet"
  itemTituloAtencao: { color: cores.secundariaEscura },
  itemSub: { ...tipografia.corpoP, color: cores.sobreSuperficieVariante },
  miniaturas: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 9 },
  peca: {},
  // selo de apagar no canto da miniatura: o alvo é a miniatura inteira, o selo
  // só avisa que ela é tocável e o que o toque faz
  selo: {
    position: 'absolute',
    top: -4,
    right: -4,
    width: 20,
    height: 20,
    borderRadius: raio.total,
    // cinza da paleta, não o tijolo do erro (Flávio, 23/08): apagar é ação
    // comum, e vermelho na miniatura lê como "esta foto deu problema"
    backgroundColor: cores.sobreSuperficieVariante,
    borderWidth: 2,
    borderColor: cores.superficieMinima,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniatura: {
    width: 64,
    height: 64,
    borderRadius: raio.pequeno,
    backgroundColor: cores.superficieAlta,
  },
  itemEstado: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 9 },
  pontoEstado: { width: 6, height: 6, borderRadius: raio.total },
  itemEstadoTexto: { ...tipografia.rotuloP, fontSize: 11.5 },
  registrar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    minHeight: espacamento.alvoCampo,
    borderRadius: raio.grande,
    backgroundColor: cores.primaria,
  },
  registrarTexto: { ...tipografia.rotuloForte, color: cores.sobrePrimaria },

    });
