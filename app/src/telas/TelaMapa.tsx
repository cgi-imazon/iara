// Mapa offline (F1): o recorte do município (CAR, embargos, extensão) e os
// alertas da janela vêm do banco pelas RPCs recorte_do_municipio e
// pacote_de_alertas, baixados uma vez com rede e lidos de arquivo depois. A
// data dos alertas fica sempre visível (nunca esconder incerteza). O satélite
// vem da EOX com rede e do cache em file:// sem rede.
//
// Controles do canvas Orvalho da Mata: barra flutuante no topo com o menu e o
// município, chips de camada com o ponto na cor com que a camada é desenhada,
// botões redondos à direita e o cartão do alvo selecionado embaixo. Ao abrir
// um alerta entram o contexto (imóvel, embargo, desembargo) e a legenda.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import * as Location from 'expo-location';
import { posicaoAtual, posicaoEhFalsa } from '../posicao';
import {
  Camera,
  GeoJSONSource,
  Layer,
  Map as Mapa,
  UserLocation,
  type CameraRef,
  type GeoJSONSourceRef,
  type MapRef,
  type StyleSpecification,
} from '@maplibre/maplibre-react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useEspacoInferior } from '../margens';

import { registrarEvento } from '../bd/fila';
import { criarOcorrencia, listarOcorrencias, type Ocorrencia } from '../bd/ocorrencias';
import {
  abrirAlerta,
  atualizarAlertas,
  carregarAlertasCache,
  type AlertaAberto,
  type CacheAlertas,
} from '../mapa/alertas';
import { buscar, type ResultadoBusca, type TipoResultado } from '../mapa/busca';
import {
  atualizarCar,
  atualizarRecorte,
  carregarCarCache,
  SITUACAO_CAR,
  carregarRecorteCache,
  HORAS_ATE_AVISAR_RECORTE,
  idadeDoRecorteHoras,
  type CacheCar,
  type CacheRecorte,
} from '../mapa/recorte';
import {
  SATELITE_EOX,
  apagarArea,
  apagarSatelite,
  areaDoRaio,
  areaEmDownload,
  areaMunicipio,
  assinarDownloadSatelite,
  bboxDoRaio,
  cancelarDownloadSatelite,
  erroDownloadSatelite,
  haDownloadSatelite,
  ID_MUNICIPIO,
  areaDoMunicipio,
  areaDosAlertas,
  iniciarDownloadArea,
  iniciarDownloadSatelite,
  planejarAreas,
  obterEstadoSatelite,
  planejarSatelite,
  progressoDownloadSatelite,
  urlTemplateLocal,
  ZOOM_RAIO,
  type EstadoSatelite,
} from '../mapa/satelite';
import { useTemSinal } from '../rede';
import { cores, elevacao, espacamento, raio, tipografia } from '../tema';
import Botao from '../componentes/Botao';
import Chip from '../componentes/Chip';
import Dica from '../componentes/Dica';
import EscalaMapa, { calcularEscala, type Escala } from '../componentes/EscalaMapa';
import Folha from '../componentes/Folha';
import RespostaCarNoPonto from '../componentes/RespostaCarNoPonto';
import { perguntarOndeEstou, type RespostaOndeEstou } from '../mapa/ondeEstou';
import { useAvisoDeConexao } from '../componentes/FaixaConexao';
import Icone from '../componentes/Icone';
import CaixaDoAlvo from '../componentes/CaixaDoAlvo';
import {
  areaHa,
  dataBR,
  diasDesde,
  etiquetasDoAlerta,
  idade,
  maiuscula,
  nomeDaClasse,
  notaDoCar,
  type LinhaDaTabela,
} from '../mapa/fichaDoAlerta';
import { CORES_MAPA } from '../componentes/LegendaMapa';
import ReguaLegenda, { type SecaoLegenda } from '../componentes/ReguaLegenda';
import { useDicas } from '../onboarding';

interface Props {
  /** Alerta a abrir e enquadrar assim que o mapa tiver o pacote em mãos. */
  alertaParaAbrir?: number;
  /** Chamado depois de abrir, para o parâmetro da rota não ficar grudado. */
  aoConsumirAlerta?: () => void;
}

type ChaveCamada = 'car' | 'alertas' | 'embargos';

interface CamadasVisiveis {
  car: boolean;
  alertas: boolean;
  embargos: boolean;
}

const PRESET: CamadasVisiveis = { car: true, alertas: true, embargos: true };

// Nome e cor de cada camada. A cor é a mesma do desenho no mapa: o ponto do
// chip é a legenda, não enfeite.
const CAMADAS: { chave: ChaveCamada; nome: string; cor: string }[] = [
  { chave: 'car', nome: 'Imóveis', cor: CORES_MAPA.imovel },
  { chave: 'alertas', nome: 'Alertas', cor: CORES_MAPA.outrosAlertas },
  { chave: 'embargos', nome: 'Embargos', cor: CORES_MAPA.embargo },
];

// Abaixo deste zoom os alertas viram grupos com o número (decisão do
// Guilherme em 22/08, olhando 681 bolinhas em Paragominas); a partir dele,
// polígono. Alerta pequeno em zoom baixo vira mancha de poucos pixels.
const ZOOM_DO_POLIGONO = 11;

// Fonte dos números dos grupos. Precisa de rede: sem ela o grupo continua
// desenhado, com o tamanho do círculo dizendo quantos, só sem o número.
const GLYPHS = 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf';

// Enquanto não há recorte, a câmera abre sobre Paragominas, o município do
// piloto. Não é dado inventado: é o primeiro município carregado.
const CENTRO_PADRAO: [number, number] = [-47.35, -2.99];

// Fonte vazia: as fontes do mapa ficam SEMPRE montadas e alternam entre o
// dado e isto. Montar sob condição fazia a fonte que chegasse por último
// (CAR baixado, embargo religado) entrar por cima de TUDO na pilha nativa,
// inclusive das bolas de alerta - a ordem do JSX só vale para quem monta
// junto. Decisão de 04/09: nada desenha na frente do alerta.
const FONTE_VAZIA: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

function limitesDe(geometria: GeoJSON.Geometry): [number, number, number, number] | null {
  let xmin = 180, ymin = 90, xmax = -180, ymax = -90;
  let achou = false;
  const varrer = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === 'number') {
      const [x, y] = c as number[];
      xmin = Math.min(xmin, x); xmax = Math.max(xmax, x);
      ymin = Math.min(ymin, y); ymax = Math.max(ymax, y);
      achou = true;
    } else if (Array.isArray(c)) {
      for (const parte of c) varrer(parte);
    }
  };
  if ('coordinates' in geometria) varrer(geometria.coordinates);
  return achou ? [xmin, ymin, xmax, ymax] : null;
}

// Altura que o cartão do alerta cobre no pé da tela, em pontos. A câmera
// enquadra o polígono acima dela; sem isso o cartão tapava o alerta.
const ALTURA_DO_CARTAO = 330;

// Rótulo de cada grupo na lista da busca.
const ROTULO_DO_TIPO: Record<TipoResultado, string> = {
  alerta: 'ALERTA',
  imovel: 'IMÓVEL',
  embargo: 'EMBARGO',
  ocorrencia: 'OCORRÊNCIA',
};

// Cartão do alvo tocado (imóvel do CAR, embargo ou desembargo): linhas com
// nome, não o despejo das chaves da feição. Até 25/08 o cartão listava
// `camada`, `rotulo`, `fonte`, `data` crus e chamava tudo de "Embargo", porque
// o imóvel chegava sem dado nenhum do CAR (0084 resolveu o dado; isto, a tela).
function dataLonga(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

// Códigos do SICAR como o fiscal os lê; código desconhecido aparece cru.
const STATUS_CAR: Record<string, string> = {
  AT: 'ativo',
  PE: 'pendente',
  SU: 'suspenso',
  CA: 'cancelado',
};
const TIPO_CAR: Record<string, string> = {
  IRU: 'imóvel rural',
  AST: 'assentamento',
  PCT: 'povos e comunidades tradicionais',
};

// Rótulo, título e linhas da caixa do alvo (imóvel, embargo, desembargo), na
// forma da caixa do alerta (V2, 03/12/2026): rótulo com inicial maiúscula,
// valor formatado, código em fonte de dado.
function caixaDoAlvo(props: GeoJSON.GeoJsonProperties): { rotulo: string; titulo: string; linhas: LinhaDaTabela[] } {
  const p = props ?? {};
  const camada = String(p.camada ?? 'embargo');
  const detalhe = (p.detalhe ?? {}) as Record<string, unknown>;
  const texto = (v: unknown) => (v != null && v !== '' ? String(v) : null);
  const traduzir = (v: unknown, tabela: Record<string, string>) => {
    const cru = texto(v);
    return cru ? maiuscula(tabela[cru] ?? cru) : null;
  };
  const alertas = Array.isArray(p.alerta_ids) ? p.alerta_ids.length : 0;
  const linha = (rotulo: string, valor: string | null, codigo = false): LinhaDaTabela | null =>
    valor ? { rotulo, valor, codigo } : null;
  const nAlertas = alertas > 0 ? linha('Alertas na janela', String(alertas)) : null;
  if (camada === 'imovel') {
    const tipo = traduzir(detalhe.tipo, TIPO_CAR);
    return {
      rotulo: 'Imóvel (CAR)',
      titulo: tipo ?? 'Imóvel do CAR',
      linhas: [
        linha('Código', texto(p.rotulo), true),
        linha('Situação', traduzir(detalhe.status, STATUS_CAR)),
        linha('Condição', texto(detalhe.condicao) ? maiuscula(String(detalhe.condicao)) : null),
        linha('Área', areaHa(detalhe.area_ha as number | null)),
        linha('Cadastro atualizado em', dataLonga(texto(detalhe.atualizado_em))),
        nAlertas,
      ].filter((l): l is LinhaDaTabela => l != null),
    };
  }
  const base = camada === 'desembargo' ? 'Desembargo' : 'Embargo';
  const fonte = texto(p.fonte);
  const de = fonte ? (/semma|secretaria/i.test(fonte) ? ' da secretaria' : ` do ${fonte}`) : '';
  return {
    rotulo: base,
    titulo: base + de,
    linhas: [
      linha('Número', texto(p.rotulo), true),
      linha('Fonte', fonte),
      linha('Lavrado em', dataLonga(texto(p.data))),
      linha('Imóvel (CAR)', texto(p.cod_car), true),
      nAlertas,
    ].filter((l): l is LinhaDaTabela => l != null),
  };
}

function dataCurta(iso: string | null | undefined): string {
  if (!iso) return '?';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export default function TelaMapa({
  alertaParaAbrir,
  aoConsumirAlerta,
}: Props) {
  // margens seguras do aparelho (barra de status, notch); o mapa é tela cheia
  const margens = useSafeAreaInsets();
  const { height: alturaDaTela, width: larguraDaTela } = useWindowDimensions();
  // Com a faixa de conexão na tela, o desconto da barra de status já foi feito
  // por ela: somar `margens.top` de novo abriria um vão sob a faixa.
  const aviso = useAvisoDeConexao();
  const topo = aviso ? 0 : margens.top;
  const espacoInferior = useEspacoInferior({ sobBarraDeAbas: true, extra: 14 });
  const navegacao = useNavigation();
  const temSinal = useTemSinal();
  const camera = useRef<CameraRef>(null);
  const mapa = useRef<MapRef>(null);
  const fontePontos = useRef<GeoJSONSourceRef>(null);
  const [recorte, setRecorte] = useState<CacheRecorte | null>(null);
  // Terceira e última dica do onboarding (opção C): só depois de o recorte
  // estar no aparelho, porque antes dele não há alerta nenhum para tocar.
  const dicaAlerta = useDicas().dica('alerta');
  const [alertas, setAlertas] = useState<CacheAlertas | null>(null);
  // malha completa do CAR (download próprio; o chip Imóveis desenha as duas:
  // a malha fina e, por cima, os imóveis tocados por alerta)
  const [car, setCar] = useState<CacheCar | null>(null);
  // recorte com mais de 24h também se baixa sozinho (G, 27/10): antes abria uma
  // folha perguntando, e o foco são as SEMMAs, que não devem precisar decidir
  const [defasado, setDefasado] = useState(false);
  // O recorte se baixa sozinho (19/10/2026, Flávio): são menos de 5 MB e o
  // mapa não funciona sem eles, então o cartão com o botão "Baixar recorte"
  // só atrasava. `lidoDoAparelho` impede baixar antes de ler o que já está
  // guardado; `tentouSozinho` faz uma tentativa por sinal recuperado e por
  // visita à tela.
  const [lidoDoAparelho, setLidoDoAparelho] = useState(false);
  const tentouSozinho = useRef(false);
  // ocorrências do aparelho, só para a busca da barra
  const [ocorrencias, setOcorrencias] = useState<Ocorrencia[]>([]);
  // busca na barra do topo: com texto, a lista de resultados cai por baixo
  const [termo, setTermo] = useState('');
  const campoBusca = useRef<TextInput>(null);
  const [visiveis, setVisiveis] = useState<CamadasVisiveis>(PRESET);
  const [mostrarChips, setMostrarChips] = useState(true);
  // régua do canto: recalculada a cada movimento, a partir dos limites que o
  // mapa informa (ver o comentário em EscalaMapa)
  const [escala, setEscala] = useState<Escala | null>(null);
  // o ponto azul só aparece com permissão concedida; sem ela, o botão de
  // centralizar pede e a tela não finge que sabe onde o fiscal está
  const [seguindoLocal, setSeguindoLocal] = useState(false);
  const [painelSatelite, setPainelSatelite] = useState(false);
  // "Qual CAR?" (F1, 07/11): a conta é feita no toque, com a posição daquele
  // instante, sobre a malha completa do aparelho. Sob demanda, não contínuo.
  const [ondeEstou, setOndeEstou] = useState<RespostaOndeEstou | null>(null);
  const [perguntandoCar, setPerguntandoCar] = useState(false);
  // Fundo: satélite (EOX, com cache offline) ou desenho (OpenStreetMap, só com rede).
  const [fundo, setFundo] = useState<'satelite' | 'desenho'>('satelite');
  // alvo tocado no CAR ou nos embargos: cartão com os atributos
  const [selecionado, setSelecionado] = useState<GeoJSON.Feature | null>(null);
  // alerta tocado: ficha com motivos, contexto no mapa e legenda
  const [alertaAberto, setAlertaAberto] = useState<AlertaAberto | null>(null);
  const [baixando, setBaixando] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [estadoSatelite, setSatelite] = useState<EstadoSatelite | null>(null);
  // município z8-13; é ele que liga o fundo local no estilo do mapa
  const satelite = areaMunicipio(estadoSatelite);
  const raios = estadoSatelite?.areas.filter((a) => a.id !== ID_MUNICIPIO) ?? [];
  const [baixandoSatelite, setBaixandoSatelite] = useState<string | null>(null);
  const [areaBaixando, setAreaBaixando] = useState<string | null>(null);
  const [erroSatelite, setErroSatelite] = useState<string | null>(null);
  // raio em z14 em volta do centro do mapa, escolhido pelo fiscal
  const [raioKm, setRaioKm] = useState<2 | 5 | 10>(5);
  const [centroRaio, setCentroRaio] = useState<[number, number] | null>(null);

  // O download roda num gerenciador fora da tela (não morre ao trocar de aba);
  // aqui só refletimos o estado dele.
  useEffect(() => {
    const refletir = async () => {
      if (haDownloadSatelite()) {
        const progresso = progressoDownloadSatelite();
        setAreaBaixando(areaEmDownload());
        setBaixandoSatelite(
          progresso
            ? `baixando ${progresso.feitos} de ${progresso.total} (${Math.floor((100 * progresso.feitos) / Math.max(1, progresso.total))}%)...`
            : 'preparando...'
        );
      } else {
        setAreaBaixando(null);
        setBaixandoSatelite(null);
        setSatelite(await obterEstadoSatelite());
      }
      setErroSatelite(erroDownloadSatelite());
    };
    refletir();
    return assinarDownloadSatelite(refletir);
  }, []);

  const carregarLocal = useCallback(async () => {
    const [r, a, o, c] = await Promise.all([
      carregarRecorteCache(),
      carregarAlertasCache(),
      listarOcorrencias().catch(() => [] as Ocorrencia[]),
      carregarCarCache(),
    ]);
    // Troca de município apaga o recorte com a tela já montada (abas): sem
    // zerar aqui, a tentativa automática já gasta não volta e o mapa fica
    // vazio até baixar à mão nos Ajustes (21/10, Ulianópolis e Tailândia).
    if (!r) tentouSozinho.current = false;
    setRecorte(r);
    setAlertas(a);
    setOcorrencias(o);
    setCar(c);
    setLidoDoAparelho(true);
    setDefasado(!!r && idadeDoRecorteHoras(r.atualizadoEm) > HORAS_ATE_AVISAR_RECORTE);
    setSatelite(await obterEstadoSatelite());
  }, []);

  useFocusEffect(
    useCallback(() => {
      tentouSozinho.current = false;
      carregarLocal();
    }, [carregarLocal])
  );

  // Um toque baixa os três: o recorte estático, os alertas da janela e a malha
  // do CAR. Com erro em um deles os anteriores ficam gravados.
  async function baixar() {
    setErro(null);
    setBaixando('baixando o recorte...');
    try {
      const r = await atualizarRecorte();
      if (!r) {
        setErro('Sem rede. Tente na sede, com internet.');
        return;
      }
      setBaixando('baixando os alertas...');
      const a = await atualizarAlertas();
      if (!a) {
        setErro('O recorte veio, mas a rede caiu antes dos alertas. Tente de novo.');
      } else {
        setBaixando('baixando os imóveis do CAR...');
        // O motivo vai na tela e na telemetria: engolido, o erro de Altamira
        // (21/10) só aparecia como "a malha do CAR não".
        const c = await atualizarCar().catch(async (e: unknown) => {
          const motivo = e instanceof Error ? e.message : String(e);
          await registrarEvento('falha_car', { motivo: motivo.slice(0, 300) }).catch(() => {});
          return motivo;
        });
        if (!c) setErro('Recorte e alertas vieram; a malha do CAR não (sem rede). Tente de novo.');
        else if (typeof c === 'string') setErro(`Recorte e alertas vieram; a malha do CAR não: ${c}`);
      }
      await carregarLocal();
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Falha no download.');
    } finally {
      setBaixando(null);
    }
  }

  useEffect(() => {
    if (!lidoDoAparelho || (recorte && !defasado) || baixando !== null) return;
    if (temSinal === false) {
      tentouSozinho.current = false;
      return;
    }
    if (tentouSozinho.current) return;
    tentouSozinho.current = true;
    baixar();
    // baixar() é recriada a cada render e só lê estado; ela não entra aqui
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lidoDoAparelho, recorte, defasado, baixando, temSinal]);

  // Uma seção por camada ligada, com as mesmas cores que o mapa pinta.
  const secoesLegenda: SecaoLegenda[] = [
    {
      titulo: 'Alertas',
      itens: visiveis.alertas
        ? [
            { rotulo: 'grupo de alertas', cor: CORES_MAPA.alertaAberto, forma: 'circulo' },
            { rotulo: 'alerta', cor: CORES_MAPA.outrosAlertas, forma: 'contorno' },
          ]
        : [],
    },
    {
      titulo: 'Imóveis (CAR)',
      itens: visiveis.car
        ? [
            { rotulo: 'imóvel ligado a alerta', cor: CORES_MAPA.imovel, forma: 'contorno' as const },
            ...(car ? SITUACAO_CAR.map((x) => ({ rotulo: x.rotulo, cor: x.cor, forma: 'contorno' as const })) : []),
          ]
        : [],
    },
    {
      titulo: 'Embargos',
      itens: visiveis.embargos ? [{ rotulo: 'área embargada', cor: CORES_MAPA.embargo, forma: 'cheio' }] : [],
    },
    { titulo: 'Município', itens: [{ rotulo: 'limite do município', cor: '#FFFFFF', forma: 'linha' }] },
  ];

  const bbox = recorte?.recorte.bbox ?? null;

  const estiloMapa = useMemo<StyleSpecification>(() => {
    const fontes: StyleSpecification['sources'] = {};
    const camadasEstilo: StyleSpecification['layers'] = [
      { id: 'fundo', type: 'background', paint: { 'background-color': '#233C31' } },
    ];
    if (fundo === 'desenho') {
      // Mapa desenhado (estradas, rios, nomes). OpenStreetMap é provisório:
      // a política de uso deles não cobre aplicativo em produção, e não há
      // cache offline para este fundo. Pedido do Guilherme em 22/08.
      fontes.desenho = {
        type: 'raster',
        tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        tileSize: 256,
        attribution: '© OpenStreetMap',
      };
      camadasEstilo.push({ id: 'desenho', type: 'raster', source: 'desenho' });
    } else {
      // Com o satélite pré-baixado as imagens vêm do aparelho (funciona sem
      // sinal); sem ele, da EOX, que precisa de rede.
      fontes.satelite = {
        type: 'raster',
        tiles: [satelite ? urlTemplateLocal() : SATELITE_EOX.url_template],
        tileSize: 256,
        attribution: SATELITE_EOX.atribuicao,
      };
      camadasEstilo.push({ id: 'satelite', type: 'raster', source: 'satelite' });
    }
    return { version: 8, glyphs: GLYPHS, sources: fontes, layers: camadasEstilo };
  }, [satelite, fundo]);

  // Município em z8-12 mais o detalhe z13-14 em volta de cada alerta com
  // coordenada: é onde a nitidez serve, e corta ~2/3 do download (Altamira
  // saía a 232 MB com o município inteiro em z13).
  const pontosDeAlerta = useMemo(
    () =>
      (alertas?.pacote.alertas.features ?? [])
        .map((f) => [f.properties.lon, f.properties.lat])
        .filter((p): p is [number, number] => p[0] != null && p[1] != null),
    [alertas]
  );
  const planoSatelite = useMemo(() => {
    if (!bbox) return null;
    const areas = [areaDoMunicipio(bbox)];
    if (pontosDeAlerta.length > 0) areas.push(areaDosAlertas(pontosDeAlerta));
    return planejarAreas(areas);
  }, [bbox, pontosDeAlerta]);

  // initialViewState só vale na montagem: ao trocar de município a câmera
  // ficava no anterior (22/10). Enquadra quando o bbox MUDA de valor; o mesmo
  // recorte relido do disco não mexe na vista do fiscal.
  const chaveBbox = bbox?.join(',') ?? null;
  const bboxEnquadrado = useRef(chaveBbox);
  useEffect(() => {
    if (!bbox || chaveBbox === bboxEnquadrado.current) return;
    bboxEnquadrado.current = chaveBbox;
    camera.current?.fitBounds(bbox, { duration: 600 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveBbox]);

  function baixarImagensSatelite() {
    if (!bbox) return;
    // dispara e não espera: o gerenciador avisa os observadores do progresso
    iniciarDownloadSatelite(bbox, SATELITE_EOX.url_template, pontosDeAlerta);
  }

  async function apagarImagensSatelite() {
    await apagarSatelite();
    setSatelite(null);
  }

  // Centro do mapa direto do nativo (MapRef.getCenter, MapLibre RN v11).
  async function usarCentroDoMapa() {
    const centro = await mapa.current?.getCenter().catch(() => undefined);
    if (centro) setCentroRaio([centro[0], centro[1]]);
  }

  const planoRaio = useMemo(
    () =>
      centroRaio ? planejarSatelite(bboxDoRaio(centroRaio, raioKm), ZOOM_RAIO, ZOOM_RAIO) : null,
    [centroRaio, raioKm]
  );

  function baixarRaio() {
    if (!centroRaio) return;
    iniciarDownloadArea(areaDoRaio(centroRaio, raioKm)).catch((e: Error) =>
      setErroSatelite(e.message)
    );
  }

  async function apagarRaio(id: string) {
    setSatelite(await apagarArea(id));
  }

  // A régua se refaz a cada movimento do mapa. Só troca o estado quando o
  // rótulo muda de verdade, senão um pinça de dois dedos redesenha a tela a
  // cada quadro à toa.
  function medirEscala(limites: [number, number, number, number]) {
    const nova = calcularEscala(limites, larguraDaTela);
    if (!nova) return;
    setEscala((atual) =>
      atual && atual.rotulo === nova.rotulo && atual.larguraDp === nova.larguraDp ? atual : nova
    );
  }

  // "Onde estou": o botão do canto, como no mapa do telefone. Sem permissão
  // ele pede; com ela, leva a câmera até o ponto e acende o pino.
  async function irParaMinhaPosicao() {
    const permissao = await Location.requestForegroundPermissionsAsync();
    if (permissao.status !== 'granted') {
      setErro('Sem permissão de localização. O mapa não sabe onde você está.');
      return;
    }
    setSeguindoLocal(true);
    const posicao = await posicaoAtual({ accuracy: Location.Accuracy.High });
    camera.current?.flyTo({
      center: [posicao.lon, posicao.lat],
      zoom: 15,
      duration: 900,
    });
  }

  async function perguntarQualCar() {
    setPerguntandoCar(true);
    try {
      setOndeEstou(await perguntarOndeEstou('mapa'));
    } catch {
      setErro('Não deu para ler a posição agora. Tente de novo em alguns segundos.');
    } finally {
      setPerguntandoCar(false);
    }
  }

  // Mesmo caminho do "Registrar" do alerta: a ocorrência nasce com o CAR e o
  // fiscal cai na linha do tempo dela.
  async function registrarNoCar(cod: string) {
    void registrarEvento('registro_via_car_no_ponto');
    const ocorrencia = await criarOcorrencia(undefined, undefined, { car: cod });
    setOndeEstou(null);
    (navegacao as unknown as { navigate: (tela: string, params: object) => void }).navigate(
      'Ocorrencias',
      { screen: 'Detalhe', params: { id: ocorrencia.id } }
    );
  }

  // Enquadra uma caixa 2,5 vezes maior que a geometria, acima do cartão do
  // pé da tela: colado no polígono ficava perto demais para ver a vizinhança
  // (Guilherme, 22/08).
  function enquadrar(geometria: GeoJSON.Geometry) {
    const limites = limitesDe(geometria);
    if (!limites) return;
    const [w, s, e, n] = limites;
    const dx = Math.max((e - w) * 0.75, 0.002);
    const dy = Math.max((n - s) * 0.75, 0.002);
    camera.current?.fitBounds([w - dx, s - dy, e + dx, n + dy], {
      padding: { top: 120, left: 40, right: 40, bottom: ALTURA_DO_CARTAO + espacoInferior },
      duration: 600,
    });
  }

  function abrirAlertaPorId(id: number) {
    if (!alertas) return;
    setSelecionado(null);
    const aberto = abrirAlerta(alertas, id);
    setAlertaAberto(aberto);
    if (aberto) {
      enquadrar(aberto.alerta.geometry);
      void registrarEvento('alerta_aberto');
    }
  }

  // Chegou de fora ("Ver no mapa" da ocorrência). Espera o pacote de alertas
  // carregar: sem ele não há geometria para enquadrar, e o efeito roda de novo
  // quando `alertas` chega.
  useEffect(() => {
    if (alertaParaAbrir == null || !alertas) return;
    abrirAlertaPorId(alertaParaAbrir);
    aoConsumirAlerta?.();
    // abrirAlertaPorId muda a cada render e não é dependência útil aqui
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alertaParaAbrir, alertas]);

  function tocarAlerta(feicao: GeoJSON.Feature | undefined) {
    const id = Number(feicao?.properties?.alerta_id);
    if (!Number.isFinite(id)) return;
    abrirAlertaPorId(id);
  }

  function limparBusca() {
    setTermo('');
    campoBusca.current?.blur();
  }

  // Tocar num resultado faz o mesmo que tocar a feição no mapa; ocorrência
  // abre a linha do tempo dela na aba de Ocorrências.
  function tocarResultado(r: ResultadoBusca) {
    limparBusca();
    if (r.tipo === 'alerta' && r.alertaId != null) {
      abrirAlertaPorId(r.alertaId);
      return;
    }
    if (r.tipo === 'ocorrencia') {
      (navegacao as unknown as { navigate: (tela: string, params: object) => void }).navigate(
        'Ocorrencias',
        { screen: 'Detalhe', params: { id: r.id } }
      );
      return;
    }
    if (!r.geometry) return;
    const colecao: GeoJSON.Feature[] | undefined =
      r.tipo === 'imovel' ? alertas?.pacote.contexto.features : recorte?.recorte.embargos.features;
    const feicao = colecao?.find((f) => f.properties?.rotulo === r.id);
    setAlertaAberto(null);
    setSelecionado(
      feicao ?? {
        type: 'Feature',
        geometry: r.geometry,
        properties: { camada: r.tipo === 'imovel' ? 'imovel' : 'embargo', rotulo: r.id },
      }
    );
    enquadrar(r.geometry);
  }

  // Registrar a partir do alerta: a ocorrência nasce com o alerta e o CAR
  // dele, e o fiscal cai direto em "Registrar o quê?". É o que liga o mapa
  // ao trabalho (Guilherme, 22/08: "registros e alertas estão desconectados").
  //
  // O título NÃO é "Alerta 390424" (Flávio, 23/08): alerta e ocorrência são
  // coisas diferentes, e batizar uma com o nome da outra ensina a confundir as
  // duas. A ocorrência nasce com o mesmo título automático de qualquer outra;
  // o alerta entra na linha do tempo como o item que a originou.
  async function registrarNoAlerta() {
    if (!alertaAberto) return;
    void registrarEvento('registro_via_alerta');
    const { alerta_id, cod_imovel, data_alerta, area_ha, classe } =
      alertaAberto.alerta.properties;
    const ocorrencia = await criarOcorrencia(undefined, undefined, {
      alerta_id,
      car: cod_imovel,
      alerta_dados: { alerta_id, data_alerta, area_ha, classe, cod_imovel },
    });
    setAlertaAberto(null);
    // 'Detalhe' com { id }: a rota 'Registrar' morreu junto com a TelaRegistrar
    // na reforma de 22/08, e este era o único chamador que sobrou apontando
    // para ela. O navegador ficava sem rota, jogava o fiscal na lista e
    // imprimia "The 'state' or 'screen' passed in the params couldn't be
    // applied" (achado em campo por Flávio e Guilherme, 23/08).
    (navegacao as unknown as { navigate: (tela: string, params: object) => void }).navigate(
      'Ocorrencias',
      { screen: 'Detalhe', params: { id: ocorrencia.id } }
    );
  }

  function tocarAlvo(feicao: GeoJSON.Feature | undefined) {
    setAlertaAberto(null);
    setSelecionado(feicao ?? null);
  }

  // Filtro das camadas de alerta: o aberto sai da camada geral e ganha a sua.
  const idAberto = alertaAberto?.alerta.properties.alerta_id ?? -1;
  const semOAberto: ['!=', ['get', string], number] = ['!=', ['get', 'alerta_id'], idAberto];

  const ficha = alertaAberto ? alertaAberto.alerta.properties : null;

  const resultados = useMemo(
    () =>
      buscar(termo, {
        alertas: alertas?.pacote.alertas,
        contexto: alertas?.pacote.contexto,
        car: car?.car,
        embargos: recorte?.recorte.embargos,
        ocorrencias,
      }),
    [termo, alertas, car, recorte, ocorrencias]
  );

  // Um evento por busca, não por tecla: registra quando o termo aparece e só
  // de novo depois de limpo. O termo em si não vai: pode conter nome ou CAR.
  const buscaRegistrada = useRef(false);
  useEffect(() => {
    if (!termo.trim()) {
      buscaRegistrada.current = false;
      return;
    }
    if (buscaRegistrada.current) return;
    buscaRegistrada.current = true;
    void registrarEvento('busca_usada');
  }, [termo]);

  // Um ponto por alerta (o centro que a RPC manda) para o agrupamento: o
  // MapLibre só agrupa pontos, não polígonos.
  const pontos = useMemo<GeoJSON.FeatureCollection>(() => {
    const features: GeoJSON.Feature[] = [];
    for (const f of alertas?.pacote.alertas.features ?? []) {
      const { lon, lat, alerta_id } = f.properties;
      if (lon == null || lat == null) continue;
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [lon, lat] },
        properties: { alerta_id },
      });
    }
    return { type: 'FeatureCollection', features };
  }, [alertas]);

  // Imóveis tocados por alerta: vêm deduplicados no contexto do pacote.
  const imoveisDosAlertas = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: (alertas?.pacote.contexto.features ?? []).filter(
        (f) => f.properties.camada === 'imovel'
      ),
    }),
    [alertas]
  );

  async function tocarPonto(feicao: GeoJSON.Feature | undefined) {
    if (!feicao) return;
    const props = feicao.properties ?? {};
    if (props.cluster) {
      // grupo: aproxima até ele abrir
      const id = Number(props.cluster_id);
      const zoom = await fontePontos.current?.getClusterExpansionZoom(id).catch(() => null);
      const centro = (feicao.geometry as GeoJSON.Point).coordinates as [number, number];
      camera.current?.easeTo({ center: centro, zoom: zoom ?? ZOOM_DO_POLIGONO, duration: 500 });
      return;
    }
    tocarAlerta(feicao);
  }

  if (!recorte) {
    // Sem cartão: o recorte se baixa sozinho (ver `tentouSozinho`). A faixa
    // só fala enquanto baixa, quando falta sinal ou quando deu erro.
    const semSinal = temSinal === false;
    return (
      <View style={estilos.tela}>
        <Mapa style={estilos.mapa} mapStyle={estiloMapa} testID="mapa">
          <Camera initialViewState={{ center: CENTRO_PADRAO, zoom: 8 }} />
        </Mapa>
        <View style={[estilos.barraTopo, { top: topo + 14 }]}>
          <Icone nome="search" cor={cores.sobreSuperficieVariante} tamanho={21} />
          <Text style={estilos.barraVazia} numberOfLines={1}>
            Buscar
          </Text>
        </View>
        {baixando || semSinal || erro ? (
          <View style={[estilos.faixaRecorte, { bottom: espacoInferior + 10 }]} testID="faixa-recorte">
            {baixando ? (
              <Text style={estilos.textoVazio}>Baixando os dados do município...</Text>
            ) : semSinal ? (
              <Text style={estilos.textoVazio}>Sem internet. Os dados do município baixam quando houver sinal.</Text>
            ) : (
              <>
                <Text style={estilos.erro}>{erro}</Text>
                <Botao
                  titulo="Tentar de novo"
                  icone="download"
                  variante="fantasma"
                  aoTocar={baixar}
                  testID="botao-baixar-recorte"
                />
              </>
            )}
          </View>
        ) : null}
      </View>
    );
  }

  const dados = recorte.recorte;

  return (
    <View style={estilos.tela}>
      <Mapa
        ref={mapa}
        style={estilos.mapa}
        mapStyle={estiloMapa}
        testID="mapa"
        onRegionIsChanging={(evento) => medirEscala(evento.nativeEvent.bounds)}
        onRegionDidChange={(evento) => medirEscala(evento.nativeEvent.bounds)}
      >
        {/* Ponto azul com o círculo de precisão, como no mapa do telefone. Só
            aparece depois de o fiscal tocar em "onde estou": ligar o GPS por
            conta própria gasta bateria de campo o dia inteiro. */}
        {seguindoLocal ? <UserLocation animated accuracy /> : null}
        {bbox ? (
          <Camera ref={camera} initialViewState={{ bounds: bbox }} />
        ) : (
          <Camera ref={camera} initialViewState={{ center: dados.centro, zoom: 9 }} />
        )}
        {/* Malha COMPLETA do CAR (pedido de Paragominas, 04/09): contorno
            fino, atrás de tudo; os imóveis tocados por alerta continuam por
            cima com o traço forte de sempre. Mesmo chip liga as duas. */}
        <GeoJSONSource id="car-completo" data={visiveis.car && car ? car.car : FONTE_VAZIA}>
            <Layer
              id="car-completo-linha"
              type="line"
              paint={{
                // cor por situação do CAR (16/09); desconhecido cai na cor de imóvel
                'line-color': [
                  'match',
                  ['get', 'situacao'],
                  'validado', '#3E6659',
                  'ativo', '#B8A1E0', // lavanda: o amarelo é do alerta aberto (04/12)
                  'pendente', '#7FB3E0',
                  'suspenso', '#A03B28',
                  'cancelado', '#8C8C8C',
                  CORES_MAPA.imovel,
                ],
                'line-width': 0.9,
                'line-opacity': 0.7,
              }}
            />
          </GeoJSONSource>
        {/* Limite municipal (malha do IBGE, pedido de Tailândia 04/09). Linha
            contínua: dasharray por feição derruba o MapLibre nativo, e camada
            própria com dasharray fixo seria a alternativa se o visual pedir. */}
        <GeoJSONSource id="limite" data={dados.limite ?? FONTE_VAZIA}>
            <Layer
              id="limite-linha"
              type="line"
              paint={{ 'line-color': '#FFFFFF', 'line-width': 1.8, 'line-opacity': 0.8 }}
            />
          </GeoJSONSource>
        <GeoJSONSource
            id="car"
            data={visiveis.car ? imoveisDosAlertas : FONTE_VAZIA}
            onPress={(evento) => tocarAlvo(evento.nativeEvent.features[0])}
          >
            <Layer
              id="car-area"
              type="fill"
              paint={{ 'fill-color': CORES_MAPA.imovel, 'fill-opacity': 0.1 }}
            />
            <Layer
              id="car-linha"
              type="line"
              paint={{ 'line-color': CORES_MAPA.imovel, 'line-width': 1.4 }}
            />
          </GeoJSONSource>
        <GeoJSONSource
            id="embargos"
            data={visiveis.embargos ? dados.embargos : FONTE_VAZIA}
            onPress={(evento) => tocarAlvo(evento.nativeEvent.features[0])}
          >
            <Layer
              id="embargos-area"
              type="fill"
              paint={{ 'fill-color': CORES_MAPA.embargo, 'fill-opacity': 0.25 }}
            />
            <Layer
              id="embargos-linha"
              type="line"
              paint={{ 'line-color': CORES_MAPA.embargo, 'line-width': 1.5 }}
            />
          </GeoJSONSource>
        <GeoJSONSource id="contexto" data={alertaAberto ? alertaAberto.contexto : FONTE_VAZIA}>
            <Layer
              id="contexto-area"
              type="fill"
              filter={['!=', ['get', 'camada'], 'imovel']}
              paint={{
                'fill-color': [
                  'case',
                  ['==', ['get', 'camada'], 'desembargo'],
                  CORES_MAPA.desembargo,
                  CORES_MAPA.embargo,
                ],
                'fill-opacity': 0.35,
              }}
            />
            {/* Duas camadas de linha, não uma com expressão: o MapLibre nativo
                não aceita line-dasharray por feição e derrubava o app ao
                abrir o alerta (22/08). */}
            <Layer
              id="contexto-linha-imovel"
              type="line"
              filter={['==', ['get', 'camada'], 'imovel']}
              paint={{
                'line-color': CORES_MAPA.imovelDoAlerta,
                'line-width': 2,
                'line-dasharray': [2, 1],
              }}
            />
            <Layer
              id="contexto-linha"
              type="line"
              filter={['!=', ['get', 'camada'], 'imovel']}
              paint={{ 'line-color': '#FFFFFF', 'line-width': 1.2 }}
            />
          </GeoJSONSource>
        <GeoJSONSource
            id="alertas"
            data={visiveis.alertas && alertas ? alertas.pacote.alertas : FONTE_VAZIA}
            onPress={(evento) => tocarAlerta(evento.nativeEvent.features[0])}
          >
            <Layer
              id="alertas-area"
              type="fill"
              minzoom={ZOOM_DO_POLIGONO}
              filter={semOAberto}
              paint={{ 'fill-color': CORES_MAPA.outrosAlertas, 'fill-opacity': 0.12 }}
            />
            <Layer
              id="alertas-linha"
              type="line"
              minzoom={ZOOM_DO_POLIGONO}
              filter={semOAberto}
              paint={{ 'line-color': CORES_MAPA.outrosAlertas, 'line-width': 1.4 }}
            />
          </GeoJSONSource>
        <GeoJSONSource
            ref={fontePontos}
            id="alertas-pontos"
            data={visiveis.alertas ? pontos : FONTE_VAZIA}
            cluster
            clusterRadius={44}
            clusterMaxZoom={ZOOM_DO_POLIGONO - 1}
            onPress={(evento) => tocarPonto(evento.nativeEvent.features[0])}
          >
            <Layer
              id="grupo-circulo"
              type="circle"
              maxzoom={ZOOM_DO_POLIGONO}
              filter={['has', 'point_count']}
              paint={{
                'circle-color': CORES_MAPA.alertaAberto,
                'circle-opacity': 0.9,
                'circle-stroke-color': '#233C31',
                'circle-stroke-width': 2,
                'circle-radius': ['step', ['get', 'point_count'], 14, 10, 18, 50, 23, 150, 28],
              }}
            />
            <Layer
              id="alerta-solto"
              type="circle"
              maxzoom={ZOOM_DO_POLIGONO}
              filter={['all', ['!', ['has', 'point_count']], semOAberto]}
              paint={{
                'circle-radius': 5,
                'circle-color': CORES_MAPA.outrosAlertas,
                'circle-opacity': 0.9,
                'circle-stroke-color': '#233C31',
                'circle-stroke-width': 1,
              }}
            />
          </GeoJSONSource>
        {/* Os números vivem numa fonte própria: o MapLibre segura o tile
            inteiro enquanto espera o glyph, e sem rede (ou com fonte errada,
            como o 404 de 22/08) os círculos sumiriam junto. Assim somem só
            os números. */}
        <GeoJSONSource
            id="alertas-numeros"
            data={visiveis.alertas ? pontos : FONTE_VAZIA}
            cluster
            clusterRadius={44}
            clusterMaxZoom={ZOOM_DO_POLIGONO - 1}
          >
            {/* ⚠ `afterId`: o número fica SEMPRE acima do círculo. Sem ele a
                ordem é a de montagem, e quando a fonte dos círculos é
                recriada (o filtro do alerta aberto muda) o círculo amarelo,
                a 90% de opacidade, volta por cima e esconde o número (visto
                no M52 e no S24 em 19/10). */}
            <Layer
              id="grupo-numero"
              type="symbol"
              afterId="grupo-circulo"
              maxzoom={ZOOM_DO_POLIGONO}
              filter={['has', 'point_count']}
              layout={{
                'text-field': ['get', 'point_count_abbreviated'],
                'text-font': ['Noto Sans Bold'],
                'text-size': 12,
                'text-allow-overlap': true,
              }}
              paint={{ 'text-color': '#233C31' }}
            />
          </GeoJSONSource>
        <GeoJSONSource
            id="selecionado"
            data={
              alertaAberto
                ? { type: 'FeatureCollection', features: [alertaAberto.alerta] }
                : FONTE_VAZIA
            }
          >
            <Layer
              id="selecionado-area"
              type="fill"
              paint={{ 'fill-color': CORES_MAPA.alertaAberto, 'fill-opacity': 0.25 }}
            />
            <Layer
              id="selecionado-linha"
              type="line"
              paint={{ 'line-color': CORES_MAPA.alertaAberto, 'line-width': 3 }}
            />
          </GeoJSONSource>
      </Mapa>

      {/* Campo de busca e nada mais (Flávio, 23/08). Antes esta barra era três
          coisas empilhadas: o hambúrguer do menu, um carimbo com município e
          data do cache, e a palavra "atualizar". Buscar é o que se faz numa
          barra no topo de um mapa; o menu virou botão redondo como os outros,
          o carimbo desceu para o painel de camadas e atualizar virou botão. */}
      <View style={[estilos.barraTopo, { top: topo + 14 }]}>
        <Icone nome="search" cor={cores.sobreSuperficieVariante} tamanho={21} />
        <TextInput
          ref={campoBusca}
          style={estilos.barraCampo}
          value={termo}
          onChangeText={setTermo}
          placeholder="Buscar alerta, CAR, imóvel, embargo"
          placeholderTextColor={cores.sobreSuperficieSuave}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          testID="campo-busca"
        />
        {termo ? (
          <Pressable onPress={limparBusca} hitSlop={10} testID="fechar-busca">
            <Icone nome="close" cor={cores.sobreSuperficieVariante} tamanho={22} />
          </Pressable>
        ) : null}
      </View>
      {termo.trim() ? (
        <View
          style={[
            estilos.resultados,
            { top: topo + 68, maxHeight: Math.round(alturaDaTela * 0.45) },
          ]}
          testID="resultados-busca"
        >
          {resultados.length === 0 ? (
            <Text style={estilos.resultadoVazio}>Nada no aparelho com "{termo.trim()}"</Text>
          ) : (
            <ScrollView keyboardShouldPersistTaps="handled">
              {resultados.map((r) => (
                <Pressable
                  key={`${r.tipo}-${r.id}`}
                  onPress={() => tocarResultado(r)}
                  style={({ pressed }) => [estilos.resultado, pressed && estilos.resultadoPressionado]}
                  testID={`resultado-${r.tipo}-${r.id}`}
                >
                  <Text style={estilos.resultadoTipo}>{ROTULO_DO_TIPO[r.tipo]}</Text>
                  <View style={estilos.resultadoTexto}>
                    <Text style={estilos.resultadoTitulo} numberOfLines={1}>
                      {r.titulo}
                    </Text>
                    <Text style={estilos.resultadoSub} numberOfLines={1}>
                      {r.sub}
                    </Text>
                  </View>
                </Pressable>
              ))}
            </ScrollView>
          )}
        </View>
      ) : null}
      {erro ? (
        <Text style={[estilos.erroFlutuante, { top: topo + 66 }]}>{erro}</Text>
      ) : baixando ? (
        // o progresso morava na palavra "atualizar" da barra; com o botão
        // redondo no lugar dela, ele precisa de uma linha própria
        <Text style={[estilos.avisoFlutuante, { top: topo + 66 }]} testID="aviso-baixando">
          {baixando}
        </Text>
      ) : null}

      {/* Enquanto se busca, os controles saem da frente: a lista de resultados
          cai exatamente sobre eles, e disputar espaço com chip de camada no
          meio de uma leitura é o que deixava a tela ilegível. */}
      {/* ⚠ Posição simulada tem que estar NA CARA. Só existe no build de teste
          (variável de processo do rodar-teste-branch.sh), mas enquanto estiver
          ligada todo ponto e toda foto nascem com coordenada inventada. O app
          já errou uma vez afirmando procedência que não tinha (EXIF 0,0 no
          primeiro campo real): calar aqui seria repetir de propósito. */}
      {posicaoEhFalsa() ? (
        <View style={estilos.avisoPosicaoFalsa} pointerEvents="none">
          <Text style={estilos.avisoPosicaoFalsaTexto}>
            POSIÇÃO SIMULADA · coordenadas não são reais
          </Text>
        </View>
      ) : null}

      {!termo.trim() ? (
        <View style={[estilos.cantoInferior, { bottom: espacoInferior + 8 }]}>
          {escala ? <EscalaMapa escala={escala} /> : null}
          <Pressable
            onPress={perguntarQualCar}
            disabled={perguntandoCar}
            testID="botao-qual-car"
            accessibilityRole="button"
            accessibilityLabel="Em que imóvel do CAR eu estou"
            style={({ pressed }) => [
              estilos.redondoClaro,
              pressed && estilos.redondoPressionado,
              perguntandoCar && estilos.lendoGps,
            ]}
          >
            {/* Círculo como os demais controles, empilhado sobre "minha
                posição" (os dois respondem "onde estou"). A sigla embaixo
                porque o ícone sozinho não diz o que faz. Escolha do G entre
                4 opções, uxui-v3/qual-car-opcoes.html (02/12). */}
            <Icone nome="home_pin" cor={cores.sobreSuperficie} tamanho={20} />
            <Text style={estilos.siglaRedondo}>CAR</Text>
          </Pressable>
          <Pressable
            onPress={irParaMinhaPosicao}
            testID="botao-minha-posicao"
            accessibilityRole="button"
            accessibilityLabel="Ir para onde estou"
            style={({ pressed }) => [estilos.redondoClaro, pressed && estilos.redondoPressionado]}
          >
            <Icone
              nome="my_location"
              cor={seguindoLocal ? cores.primaria : cores.sobreSuperficie}
              tamanho={22}
              preenchido={seguindoLocal}
            />
          </Pressable>
        </View>
      ) : null}

      {/* De onde vem o que está desenhado. É informação de procedência, que
          importa quando alguém pergunta "isso está atualizado?", e não o tempo
          todo: fica no pé, esmaecida, na letra dos demais dados. */}
      {!termo.trim() ? (
        <Text
          style={[estilos.carimbo, { bottom: espacoInferior + 26 }]}
          numberOfLines={1}
          testID="carimbo-alertas"
        >
          {dados.municipio.replace(/^SEMMA\s+/, '')}
          {alertas
            ? ` · alertas atualizados em ${dataCurta(alertas.pacote.carregado_em ?? alertas.atualizadoEm)}`
            : ' · alertas: sem cache'}
          {` · recorte baixado em ${dataCurta(recorte.atualizadoEm)}`}
          {/* APP-12: que imagem está embaixo do alerta. Com o fundo desenhado
              não há sensor nenhum, e dizer "Sentinel-2" ali seria mentira. */}
          {fundo === 'desenho' ? ' · fundo desenhado (OpenStreetMap)' : ` · ${SATELITE_EOX.procedencia}`}
        </Text>
      ) : null}

      {mostrarChips && !termo.trim() ? (
        <View style={[estilos.chips, { top: topo + 74 }]}>
          {CAMADAS.map((c) => (
            <Chip
              key={c.chave}
              rotulo={c.nome}
              ponto={c.cor}
              ativo={visiveis[c.chave]}
              aoTocar={() => setVisiveis({ ...visiveis, [c.chave]: !visiveis[c.chave] })}
              sobreMapa
              testID={`camada-${c.chave}`}
            />
          ))}
        </View>
      ) : null}

      {/* A legenda saiu de baixo dos chips (cobria o meio do mapa) e virou
          régua recolhida no pé. Some quando um cartão de alerta ou de imóvel
          está aberto, e o cartão NÃO traz legenda própria (Flávio, 03/12): não
          há espaço na tela, e quem quer ver a legenda fecha o cartão. */}
      {!termo.trim() && !alertaAberto && !selecionado ? (
        <ReguaLegenda secoes={secoesLegenda} baixo={espacoInferior} />
      ) : null}

      <View
        style={[estilos.botoes, { top: topo + 74 }, !!termo.trim() && estilos.escondido]}
        pointerEvents={termo.trim() ? 'none' : 'auto'}
      >
        <Pressable
          onPress={baixar}
          disabled={baixando !== null || temSinal === false}
          testID="botao-atualizar-recorte"
          accessibilityRole="button"
          accessibilityLabel="Atualizar o recorte do município"
          style={({ pressed }) => [
            estilos.redondo,
            (baixando !== null || temSinal === false) && estilos.redondoInativo,
            pressed && estilos.redondoPressionado,
          ]}
        >
          <Icone
            nome="download"
            cor={temSinal === false ? cores.sobreSuperficieSuave : cores.sobreSuperficie}
            tamanho={22}
          />
        </Pressable>
        <Pressable
          onPress={() => setMostrarChips(!mostrarChips)}
          style={({ pressed }) => [estilos.redondo, pressed && estilos.redondoPressionado]}
          testID="botao-camadas"
          accessibilityRole="button"
          accessibilityLabel="Mostrar ou esconder as camadas"
        >
          <Icone nome="layers" cor={cores.sobreSuperficie} tamanho={23} />
        </Pressable>
        <Pressable
          onPress={() => setFundo(fundo === 'satelite' ? 'desenho' : 'satelite')}
          style={({ pressed }) => [
            estilos.redondo,
            fundo === 'desenho' ? estilos.redondoAtivo : null,
            pressed && estilos.redondoPressionado,
          ]}
          testID="botao-fundo"
          accessibilityRole="button"
          accessibilityLabel={fundo === 'satelite' ? 'Mostrar mapa desenhado' : 'Mostrar satélite'}
        >
          <Icone
            nome="map"
            cor={fundo === 'desenho' ? cores.primaria : cores.sobreSuperficie}
            tamanho={23}
            preenchido={fundo === 'desenho'}
          />
        </Pressable>
        {planoSatelite ? (
          <Pressable
            onPress={() => setPainelSatelite(!painelSatelite)}
            style={({ pressed }) => [
              estilos.redondo,
              satelite ? estilos.redondoAtivo : null,
              pressed && estilos.redondoPressionado,
            ]}
            testID="botao-painel-satelite"
            accessibilityRole="button"
            accessibilityLabel="Satélite offline"
          >
            <Icone
              nome="satellite_alt"
              cor={satelite ? cores.primaria : cores.sobreSuperficie}
              tamanho={23}
              preenchido={satelite !== null}
            />
          </Pressable>
        ) : null}
      </View>

      {painelSatelite && planoSatelite ? (
        <View style={[estilos.painel, { top: topo + 74 }]}>
          <Text style={estilos.painelTitulo}>Satélite offline</Text>
          {satelite ? (
            <>
              <Text style={estilos.painelTexto}>
                {satelite.totalTiles} imagens no aparelho. O mapa mostra o satélite sem sinal.
              </Text>
              <Pressable onPress={apagarImagensSatelite} hitSlop={8} testID="botao-apagar-satelite">
                <Text style={estilos.painelAcaoDestrutiva}>apagar as imagens</Text>
              </Pressable>
            </>
          ) : baixandoSatelite && areaBaixando === ID_MUNICIPIO ? (
            <>
              <Text style={estilos.painelTexto}>{baixandoSatelite}</Text>
              <Pressable
                onPress={cancelarDownloadSatelite}
                hitSlop={8}
                testID="botao-cancelar-satelite"
              >
                <Text style={estilos.painelAcaoDestrutiva}>cancelar</Text>
              </Pressable>
            </>
          ) : (
            <>
              <Text style={estilos.painelTexto}>
                A foto de satélite para ver o terreno sem sinal: o município inteiro em zoom médio
                e o detalhe em volta dos alertas da janela. Opcional: os alertas e imóveis do
                recorte já funcionam sem ela. Download grande (~
                {planoSatelite.estimativaMB} MB,{' '}
                {planoSatelite.totalTiles.toLocaleString('pt-BR')} imagens), pode levar vários
                minutos. Prefira Wi-Fi.
              </Text>
              <Pressable onPress={baixarImagensSatelite} hitSlop={8} testID="botao-baixar-satelite">
                <Text style={estilos.painelAcao}>Baixar (~{planoSatelite.estimativaMB} MB)</Text>
              </Pressable>
            </>
          )}

          <Text style={[estilos.painelTitulo, estilos.painelSecao]}>
            Área em alta resolução (z{ZOOM_RAIO})
          </Text>
          {raios.map((a) => (
            <View key={a.id} style={estilos.painelLinha}>
              <Text style={estilos.painelTexto}>
                {a.nome} ·{' '}
                {new Date(a.baixadoEm).toLocaleDateString('pt-BR', {
                  day: '2-digit',
                  month: '2-digit',
                })}
              </Text>
              <Pressable
                onPress={() => apagarRaio(a.id)}
                hitSlop={8}
                testID={`botao-apagar-${a.id}`}
              >
                <Text style={estilos.painelAcaoDestrutiva}>apagar</Text>
              </Pressable>
            </View>
          ))}
          {baixandoSatelite && areaBaixando !== ID_MUNICIPIO ? (
            <View style={estilos.painelLinha}>
              <Text style={estilos.painelTexto}>{baixandoSatelite}</Text>
              <Pressable onPress={cancelarDownloadSatelite} hitSlop={8} testID="botao-cancelar-raio">
                <Text style={estilos.painelAcaoDestrutiva}>cancelar</Text>
              </Pressable>
            </View>
          ) : !satelite ? (
            <Text style={estilos.painelTexto}>
              Baixe o município primeiro: sem ele o mapa não usa as imagens do aparelho.
            </Text>
          ) : (
            <>
              <View style={estilos.painelChips}>
                {([2, 5, 10] as const).map((km) => (
                  <Chip
                    key={km}
                    rotulo={`${km} km`}
                    ativo={raioKm === km}
                    aoTocar={() => setRaioKm(km)}
                    testID={`chip-raio-${km}`}
                  />
                ))}
              </View>
              <View style={estilos.painelLinha}>
                <Pressable onPress={usarCentroDoMapa} hitSlop={8} testID="botao-centro-raio">
                  <Text style={estilos.painelAcao}>Usar o centro do mapa</Text>
                </Pressable>
                {planoRaio ? (
                  <Pressable onPress={baixarRaio} hitSlop={8} testID="botao-baixar-raio">
                    <Text style={estilos.painelAcao}>Baixar (~{planoRaio.estimativaMB} MB)</Text>
                  </Pressable>
                ) : null}
              </View>
              {centroRaio && planoRaio ? (
                <Text style={estilos.painelApoio}>
                  {centroRaio[1].toFixed(4)}, {centroRaio[0].toFixed(4)} · {planoRaio.totalTiles}{' '}
                  imagens
                </Text>
              ) : null}
            </>
          )}
          {erroSatelite ? <Text style={estilos.painelErro}>{erroSatelite}</Text> : null}
        </View>
      ) : null}

      {dicaAlerta.visivel && !alertaAberto && !selecionado && !termo.trim() ? (
        <View style={[estilos.dicaMapa, { bottom: espacoInferior }]}>
          <Dica
            titulo="Toque num alerta"
            texto="O mapa diz por que ele importa (embargo anterior, reincidência) e abre uma ocorrência já ligada a ele."
            aoEntender={dicaAlerta.entendi}
            aoPular={dicaAlerta.pular}
            bico="nenhum"
            testID="dica-alerta"
          />
        </View>
      ) : null}

      {alertaAberto && ficha ? (
        <View style={[estilos.cartaoAlvo, { bottom: espacoInferior }]}>
          <CaixaDoAlvo
            rotulo="Alerta DETER"
            codigo={String(ficha.alerta_id)}
            titulo={nomeDaClasse(ficha.classe)}
            etiquetas={etiquetasDoAlerta(ficha.motivos)}
            linhas={[
              {
                rotulo: 'Detectado em',
                valor: dataBR(ficha.data_alerta) ?? 'Sem data',
                nota: idade(diasDesde(ficha.data_alerta)),
              },
              { rotulo: 'Área', valor: areaHa(ficha.area_ha) ?? 'Não informada' },
              ficha.cod_imovel
                ? { rotulo: 'Imóvel (CAR)', valor: ficha.cod_imovel, codigo: true, nota: notaDoCar(ficha.motivos) }
                : { rotulo: 'Imóvel (CAR)', valor: 'Fora de imóvel com CAR' },
            ]}
            aoFechar={() => setAlertaAberto(null)}
            testIDFechar="fechar-alerta"
          >
            {/* "Levar até lá" saiu em 23/08: navegação assistida até o alvo é
                função de outra versão, e botão que promete rota e só marca um
                destino ensina o fiscal a não confiar na tela. */}
            <Botao
              titulo="Registrar ocorrência aqui"
              icone="add"
              variante="destaque"
              aoTocar={registrarNoAlerta}
              testID="botao-registrar-alerta"
            />
          </CaixaDoAlvo>
        </View>
      ) : null}

      {selecionado ? (
        <View style={[estilos.cartaoAlvo, { bottom: espacoInferior }]}>
          {/* "Definir como destino" saiu em 25/08 (feedback do Imazon): abria
              uma bússola que não traça caminho nenhum, e botão que promete rota
              e não entrega ensina o fiscal a não confiar na tela. Mesma razão
              do "Levar até lá" da ficha do alerta, tirado em 23/08. */}
          <CaixaDoAlvo {...caixaDoAlvo(selecionado.properties)} aoFechar={() => setSelecionado(null)} />
        </View>
      ) : null}

      <Folha
        visivel={ondeEstou !== null}
        titulo="Onde estou"
        aoFechar={() => setOndeEstou(null)}
        testID="folha-qual-car"
      >
        {ondeEstou ? (
          <RespostaCarNoPonto
            resposta={ondeEstou}
            acao={{ titulo: 'Nova ocorrência neste CAR', aoTocar: registrarNoCar }}
          />
        ) : null}
      </Folha>
    </View>
  );
}

const estilos = StyleSheet.create({
  avisoPosicaoFalsa: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    backgroundColor: cores.erro,
    paddingVertical: 6,
    paddingHorizontal: 12,
    zIndex: 99,
  },
  avisoPosicaoFalsaTexto: {
    ...tipografia.rotuloForte,
    color: cores.sobreErro,
    textAlign: 'center',
  },
  tela: { flex: 1, backgroundColor: cores.superficieInversa },
  mapa: { flex: 1 },

  // Controles flutuantes: fundo sólido claro, porque translúcido sobre imagem
  // de satélite fica ilegível ao sol.
  barraTopo: {
    position: 'absolute',
    left: 14,
    right: 14,
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    backgroundColor: cores.superficie,
    borderWidth: 1,
    borderColor: cores.contorno,
    borderRadius: raio.total,
    ...elevacao.sobreMapa,
  },
  barraTexto: { ...tipografia.dadoP, color: cores.sobreSuperficie },
  barraVazia: { ...tipografia.corpoM, flex: 1, color: cores.sobreSuperficieSuave },
  barraCampo: { ...tipografia.corpoM, flex: 1, height: 48, padding: 0, color: cores.sobreSuperficie },

  // Lista da busca: cartão branco sólido sob a barra. Cada linha tem o
  // mínimo tocável (48) e o rótulo do tipo à esquerda.
  resultados: {
    position: 'absolute',
    left: 14,
    right: 14,
    backgroundColor: cores.superficieMinima,
    borderWidth: 1,
    borderColor: cores.contorno,
    borderRadius: raio.folha,
    overflow: 'hidden',
    ...elevacao.sobreMapa,
    // No Android quem decide quem cobre quem é a `elevation`, não a ordem no
    // JSX: com a mesma dos chips e dos botões redondos, a lista de resultados
    // saía POR BAIXO deles e ficava ilegível. zIndex sozinho não resolve.
    elevation: 24,
    zIndex: 10,
  },
  resultado: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: espacamento.alvoMinimo,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: cores.contornoVariante,
  },
  resultadoPressionado: { backgroundColor: cores.superficieAlta },
  resultadoTipo: { ...tipografia.secao, width: 86, color: cores.sobreSuperficieVariante },
  resultadoTexto: { flex: 1 },
  resultadoTitulo: { ...tipografia.rotulo, color: cores.sobreSuperficie },
  resultadoSub: { ...tipografia.apoio, color: cores.sobreSuperficieVariante },
  resultadoVazio: {
    ...tipografia.corpoP,
    color: cores.sobreSuperficieVariante,
    paddingVertical: 14,
    paddingHorizontal: 14,
  },

  // Empilhados, não lado a lado: em coluna a legenda se lê de cima para baixo
  // como legenda de mapa, e nenhum nome quebra em duas linhas.
  chips: { position: 'absolute', left: 14, alignItems: 'flex-start', gap: 8 },
  carimbo: {
    // fonte do texto do aplicativo, e não a monoespaçada dos dados: aqui é
    // frase, não medida
    ...tipografia.apoio,
    position: 'absolute',
    left: 14,
    right: 90,
    fontSize: 11.5,
    color: 'rgba(255,255,255,0.85)',
    textShadowColor: 'rgba(0,0,0,0.75)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  botoes: { position: 'absolute', right: 14, gap: 12 },
  // régua e "onde estou" no canto de baixo à direita, na ordem do mapa do
  // telefone: a escala repousa em cima do botão
  cantoInferior: { position: 'absolute', right: 14, alignItems: 'flex-end', gap: 8 },
  redondoClaro: {
    width: 48,
    height: 48,
    borderRadius: raio.total,
    backgroundColor: cores.superficieMinima,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevacao.sobreMapa,
  },
  escondido: { opacity: 0 },
  siglaRedondo: { ...tipografia.pilula, fontSize: 9, lineHeight: 10, color: cores.sobreSuperficie },
  // enquanto o GPS responde, o círculo esmaece (antes o texto virava "Lendo GPS...")
  lendoGps: { opacity: 0.5 },
  redondo: {
    width: 48,
    height: 48,
    borderRadius: raio.total,
    backgroundColor: cores.superficie,
    borderWidth: 1,
    borderColor: cores.contorno,
    alignItems: 'center',
    justifyContent: 'center',
    ...elevacao.sobreMapa,
  },
  redondoAtivo: { borderWidth: 2, borderColor: cores.primaria },
  redondoInativo: { opacity: 0.55 },
  redondoPressionado: { backgroundColor: cores.superficieAlta },

  painel: {
    position: 'absolute',
    right: 74,
    left: 14,
    backgroundColor: cores.superficie,
    borderWidth: 1,
    borderColor: cores.contorno,
    borderRadius: raio.folha,
    padding: 14,
    gap: 8,
    ...elevacao.sobreMapa,
  },
  painelTitulo: { ...tipografia.secao, color: cores.sobreSuperficieVariante },
  painelTexto: { ...tipografia.corpoP, color: cores.sobreSuperficie },
  painelAcao: { ...tipografia.rotuloP, color: cores.primaria },
  painelAcaoDestrutiva: { ...tipografia.rotuloP, color: cores.secundariaEscura },
  painelErro: { ...tipografia.apoio, color: cores.erro },
  painelApoio: { ...tipografia.apoio, color: cores.sobreSuperficieVariante },
  painelSecao: { marginTop: 6 },
  painelLinha: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  painelChips: { flexDirection: 'row', gap: 8 },

  faixaRecorte: {
    position: 'absolute',
    left: espacamento.margemTela,
    right: espacamento.margemTela,
    backgroundColor: cores.superficie,
    borderRadius: raio.medio,
    paddingVertical: 10,
    paddingHorizontal: 14,
    gap: 10,
    ...elevacao.sobreMapa,
  },
  textoVazio: { ...tipografia.corpoP, color: cores.sobreSuperficieVariante },
  erro: { ...tipografia.corpoP, color: cores.erro },

  // a dica ocupa a mesma faixa do cartão do alvo, e só aparece quando ele não
  // está lá: duas caixas empilhadas sobre o mapa seria a tela que a opção C
  // existe para não ter
  dicaMapa: {
    position: 'absolute',
    left: espacamento.margemTela,
    right: espacamento.margemTela,
  },
  cartaoAlvo: {
    position: 'absolute',
    left: 12,
    right: 12,
    borderRadius: raio.folha + 4,
    ...elevacao.sobreMapa,
  },
  avisoFlutuante: {
    ...tipografia.apoio,
    color: cores.sobreSuperficie,
    backgroundColor: cores.superficie,
    position: 'absolute',
    left: 14,
    right: 14,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: raio.pequeno,
    zIndex: 2,
  },
  erroFlutuante: {
    ...tipografia.apoio,
    color: cores.sobreErroContainer,
    backgroundColor: cores.erroContainer,
    position: 'absolute',
    left: 14,
    right: 14,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: raio.pequeno,
    zIndex: 2,
  },
});
