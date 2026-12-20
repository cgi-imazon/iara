// Lista de ocorrências (canvas Orvalho da Mata).
//
// O cartão é feito para ser lido de relance, sem foco: o círculo à direita traz
// a cor do estado de sincronização e o ícone do tipo de dano, e a caixa do meio
// traz o lugar em monoespaçada quando é coordenada. É assim que o fiscal olha o
// aparelho no meio do trabalho, de esguelha e com o sol batendo.
//
// O filtro saiu da fita horizontal de chips e virou folha que sobe de baixo,
// com quatro eixos: tipo de dano, período, distância da sede e estado de envio.
//
// O eixo de distância mede em linha reta da sede da secretaria até o ponto da
// ocorrência. A sede é configuração do ÓRGÃO e vem do backoffice web (decisão
// de 21/08); enquanto ela não chegar a este aparelho, os chips ficam esmaecidos
// e sem toque, com a explicação do porquê. Chip que parece filtrar e não filtra
// é pior que chip ausente.
//
// A leitura local (`obterSede`) continua de pé para quando o servidor mandar a
// sede junto do perfil: só a edição no aparelho é que saiu.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useEspacoInferior } from '../margens';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import {
  Constatacao,
  listarOcorrencias,
  obterConstatacao,
  Ocorrencia,
  StatusSync,
  tituloAutomatico,
} from '../bd/ocorrencias';
import { contarAviso, obterSede, Sede, sedeLocalizada, somarAviso } from '../bd/preferencias';
import { carregarRecorteCache } from '../mapa/recorte';
import { useConviteMapa } from '../onboarding';
import { contarEvidenciasPorOcorrencia } from '../bd/evidencias';
import { useEventoLocal } from '../eventos';
import { distanciaMetros } from '../geo';
import { cores, elevacao, espacamento, raio, tipografia } from '../tema';
import type { PilhaOcorrencias } from '../navegacao';
import AvisoRapido from '../componentes/AvisoRapido';
import EtapasSync from '../componentes/EtapasSync';
import { TIPOS_DE_FABRICA } from '../bd/tiposOcorrencia';
import { APRESENTACAO_TIPO } from '../componentes/tipoDano';
import BoasVindas from '../componentes/BoasVindas';
import Chip from '../componentes/Chip';
import PilulaAutor from '../componentes/PilulaAutor';
import Icone from '../componentes/Icone';

type Props = NativeStackScreenProps<PilhaOcorrencias, 'Lista'>;

type FiltroStatus = 'Todos' | StatusSync;
type FiltroTipo = 'Todos' | NonNullable<Constatacao['tipo_dano']>;
type FiltroPeriodo = 'Todos' | 'Hoje' | '7 dias' | '30 dias';
type FiltroDistancia = 'Todos' | '10 km' | '50 km' | '200 km';

const STATUS: { chave: FiltroStatus; rotulo: string }[] = [
  { chave: 'Todos', rotulo: 'Todos' },
  { chave: 'pendente', rotulo: 'No Aparelho' },
  { chave: 'enviando', rotulo: 'Enviando' },
  { chave: 'sincronizado', rotulo: 'No Servidor' },
  { chave: 'falha', rotulo: 'Falhou' },
];

// Derivado de TIPOS_DE_FABRICA de propósito: quando um valor entrar no enum do
// servidor, ele aparece aqui sem ninguém lembrar de vir mexer. A lista escrita à
// mão já ficou três valores atrás do enum uma vez.
const TIPOS: { chave: FiltroTipo; rotulo: string }[] = [
  { chave: 'Todos', rotulo: 'Todos' },
  ...TIPOS_DE_FABRICA.map((t) => ({ chave: t, rotulo: APRESENTACAO_TIPO[t].rotulo })),
];

const PERIODOS: FiltroPeriodo[] = ['Todos', 'Hoje', '7 dias', '30 dias'];

// Raios em torno da sede. São as três ordens de grandeza de uma fiscalização:
// dentro da cidade, dentro do município e a viagem do dia.
const DISTANCIAS: FiltroDistancia[] = ['Todos', '10 km', '50 km', '200 km'];

const RAIO_METROS: Record<Exclude<FiltroDistancia, 'Todos'>, number> = {
  '10 km': 10_000,
  '50 km': 50_000,
  '200 km': 200_000,
};


// O ícone do tipo tem o tamanho da fonte do título: ele acompanha a linha, e
// não vira um segundo bloco a disputar largura.
const TAMANHO_TITULO = tipografia.tituloSerifP.fontSize;

const DIAS: Record<Exclude<FiltroPeriodo, 'Todos'>, number> = {
  Hoje: 1,
  '7 dias': 7,
  '30 dias': 30,
};

function dataLonga(iso: string): string {
  const d = new Date(iso);
  const hoje = new Date();
  const ontem = new Date(hoje);
  ontem.setDate(hoje.getDate() - 1);
  const hora = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (d.toDateString() === hoje.toDateString()) return `Hoje, ${hora}`;
  if (d.toDateString() === ontem.toDateString()) return `Ontem, ${hora}`;
  const dia = String(d.getDate()).padStart(2, '0');
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  return `${dia}/${mes}, ${hora}`;
}

// Título do cartão: é a CATEGORIA que identifica a ocorrência na lista, e é o
// que o fiscal procura com o olho.
//
// ⚠ Categoria escrita pelo fiscal ganha do rótulo do enum. O que não cabe em
// nenhum dos seis valores do enum ("Transporte de madeira") viaja em
// `tipo_outro`; mostrar "Outro" no cartão apagava justamente a palavra que ele
// escolheu para reconhecer aquela ocorrência.
export function tituloDoCartao(
  ocorrencia: Ocorrencia,
  ficha: Constatacao | null | undefined
): { texto: string; area: string | null; semFicha: boolean } {
  const categoria =
    ficha?.tipo_outro ?? (ficha?.tipo_dano ? APRESENTACAO_TIPO[ficha.tipo_dano].rotulo : null);
  if (categoria) {
    const area =
      ficha?.area_estimada_ha != null
        ? `· ${ficha.area_estimada_ha.toLocaleString('pt-BR')} ha`
        : null;
    return { texto: categoria, area, semFicha: false };
  }
  const automatico = ocorrencia.titulo === tituloAutomatico(new Date(ocorrencia.criado_em));
  if (!automatico) return { texto: ocorrencia.titulo, area: null, semFicha: false };
  // "Sem ficha ainda" mandava o fiscal procurar uma tela de ficha que não cobra
  // nada; o que falta mesmo é escolher a categoria, no topo do detalhe
  return { texto: 'Sem categoria selecionada', area: null, semFicha: true };
}

// A linha do lugar: nome legível e distância da sede, nunca coordenada.
//
// Grau, minuto e segundo é a forma certa de DITAR uma coordenada no rádio, e a
// forma errada de varrer uma lista com o olho: ninguém reconhece um lugar por
// 2°59'24"S. A coordenada continua no detalhe, onde ela é para ler devagar.
//
// O nome do lugar ainda não existe: a ocorrência guarda latitude e longitude e
// mais nada. Enquanto não sair do recorte que já vai no aparelho (município
// pelo limite municipal, ramal pela malha viária), o que dá para dizer é o CAR,
// quando ele existe. A linha inteira some quando não há nada honesto a dizer.
export function descreverLugar(
  ocorrencia: Ocorrencia,
  ficha: Constatacao | null | undefined,
  sede: Sede | null
): string | null {
  const partes: string[] = [];
  if (ocorrencia.car) partes.push(`CAR ${ocorrencia.car}`);
  if (sedeLocalizada(sede) && ficha?.lat != null && ficha?.lon != null) {
    const km = distanciaMetros(sede!.lat!, sede!.lon!, ficha.lat, ficha.lon) / 1000;
    partes.push(`${km < 10 ? km.toFixed(1) : Math.round(km)} km da sede`);
  }
  return partes.length > 0 ? partes.join(' · ') : null;
}

// ⚠ A busca procura no que o CARTÃO MOSTRA (26/08). Ela procurava em
// `ocorrencia.titulo`, e o título foi aposentado em 23/08: hoje ele é um
// carimbo automático ("Ocorrência 26/08 14:30") e quem batiza o cartão é a
// CATEGORIA. Resultado: o fiscal digitava "garimpo", via o cartão "Garimpo" na
// tela e a busca não achava nada, porque procurava num campo invisível.
//
// Entra tudo o que está à vista no cartão, mais a nota da ficha (que o fiscal
// escreveu e lembra), e o carimbo de data continua valendo para quem procura
// por "26/08".
//
// Sem acento e sem caixa: em campo se digita com luva e sol na tela, e "infracao"
// tem que achar "Auto de infração".
export function semAcento(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function combinaComBusca(
  termo: string,
  ocorrencia: Ocorrencia,
  ficha: Constatacao | null | undefined,
  sede: Sede | null
): boolean {
  const limpo = semAcento(termo.trim());
  if (!limpo) return true;
  const procuravel = [
    tituloDoCartao(ocorrencia, ficha).texto,
    ocorrencia.car ?? '',
    descreverLugar(ocorrencia, ficha, sede) ?? '',
    ficha?.descricao ?? '',
    ocorrencia.titulo,
  ].join(' ');
  return semAcento(procuravel).includes(limpo);
}

// ⚠ Ocorrência sem NADA dentro não aparece na lista (Flávio, 25/08). O botão
// do meio cria a ocorrência antes de o fiscal registrar qualquer coisa, e é
// assim de propósito (o registro precisa de um dono antes de existir); o preço
// era um toque errado virar cartão "Sem categoria selecionada" para sempre.
//
// O que conta como conteúdo é o que APARECE na linha do tempo: evidência (foto,
// documento, áudio, ponto), nota, área, CAR e o alerta que originou a ida. A
// CATEGORIA não conta: ela classifica a ocorrência, não registra nada nela, e
// uma ocorrência que só tem categoria continua sendo uma ocorrência vazia.
//
// Ela não é apagada: continua no aparelho, sobe, e volta à lista sozinha no
// instante em que ganhar o primeiro item.
export function temAlgumRegistro(
  ocorrencia: Ocorrencia,
  ficha: Constatacao | null | undefined,
  quantasEvidencias: number
): boolean {
  return (
    quantasEvidencias > 0 ||
    ocorrencia.car != null ||
    ocorrencia.alerta_id != null ||
    (ficha?.descricao ?? '') !== '' ||
    ficha?.area_estimada_ha != null
  );
}

export default function TelaOcorrencias({ navigation }: Props) {
  const espacoInferior = useEspacoInferior({ sobBarraDeAbas: true, extra: 40 });
  // a folha de filtro é <Modal>: fora da árvore do navegador
  const espacoNaFolha = useEspacoInferior({ emModal: true, extra: 22 });
  const [ocorrencias, setOcorrencias] = useState<Ocorrencia[]>([]);
  const [fichas, setFichas] = useState<Record<string, Constatacao | null>>({});
  const [busca, setBusca] = useState('');
  const [aberto, setAberto] = useState(false);
  const [status, setStatus] = useState<FiltroStatus>('Todos');
  const [tipo, setTipo] = useState<FiltroTipo>('Todos');
  const [periodo, setPeriodo] = useState<FiltroPeriodo>('Todos');
  const [distancia, setDistancia] = useState<FiltroDistancia>('Todos');
  // O que a lista mostra: ativas, arquivadas ou as duas. Múltipla escolha de
  // propósito (Flávio, 23/08): "só as arquivadas" e "todas juntas" são duas
  // perguntas diferentes, e um chip de "incluir arquivadas" só responde uma.
  const [mostrarAtivas, setMostrarAtivas] = useState(true);
  const [mostrarArquivadas, setMostrarArquivadas] = useState(false);
  const [sede, setSede] = useState<Sede | null>(null);
  // o convite para baixar o mapa só faz sentido enquanto ele não está aqui
  const [temRecorte, setTemRecorte] = useState<boolean | null>(null);
  const convite = useConviteMapa();

  const carregar = useCallback(() => {
    let cancelado = false;
    Promise.all([listarOcorrencias(), contarEvidenciasPorOcorrencia()]).then(
      async ([lista, quantas]) => {
        if (cancelado) return;
        // a ficha traz tipo de dano e coordenada, que são o que o cartão mostra
        const encontradas: Record<string, Constatacao | null> = {};
        for (const o of lista) {
          encontradas[o.id] = await obterConstatacao(o.id).catch(() => null);
        }
        if (cancelado) return;
        setOcorrencias(lista.filter((o) => temAlgumRegistro(o, encontradas[o.id], quantas[o.id] ?? 0)));
        setFichas(encontradas);
      }
    );
    obterSede()
      .then((s) => !cancelado && setSede(s))
      .catch(() => {});
    // o convite do mapa some sozinho quando o recorte chega ao aparelho
    carregarRecorteCache()
      .then((r) => !cancelado && setTemRecorte(r !== null))
      .catch(() => !cancelado && setTemRecorte(true));
    return () => {
      cancelado = true;
    };
  }, []);

  useFocusEffect(carregar);
  // O estado de envio do cartão acompanha a fila sem sair da tela: era o que
  // faltava para "No Aparelho" virar "No Servidor" na frente do fiscal.
  useEventoLocal('sync-mudou', carregar);

  // "Ocorrência salva" (Flávio, 26/08): a resposta ao fiscal que voltou do
  // detalhe sem ter tocado em Salvar, porque Salvar não existe. Quem sabe se a
  // visita rendeu registro novo é a tela que saiu; aqui só se mostra.
  //
  // A lista é o lugar certo por ser onde ele chega: a confirmação tem que estar
  // no fim do gesto de voltar, e não na tela que já se foi.
  const [confirmacoesDeSalva, setConfirmacoesDeSalva] = useState(0);
  const anunciarSalva = useCallback(() => setConfirmacoesDeSalva((n) => n + 1), []);
  useEventoLocal('ocorrencia-salva', anunciarSalva);

  // "Funciona sem sinal" (Flávio, 04/12/2026): era a segunda frase da lista
  // vazia e virou aviso que passa por cima da busca, nas três primeiras vezes
  // que a lista abre neste aparelho, cheia ou vazia (a frase vale para quem já
  // registrou também). Conta na montagem, e não no foco: voltar do detalhe
  // foca a lista de novo, e três voltas gastariam o aviso numa tarde só.
  const [avisoSemSinal, setAvisoSemSinal] = useState(0);
  useEffect(() => {
    let vivo = true;
    contarAviso('sem-sinal')
      .then(async (vezes) => {
        if (!vivo || vezes >= VEZES_DO_AVISO_SEM_SINAL) return;
        await somarAviso('sem-sinal');
        if (vivo) setAvisoSemSinal((n) => n + 1);
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, []);

  const temSede = sedeLocalizada(sede);
  const filtrosAtivos =
    status !== 'Todos' ||
    tipo !== 'Todos' ||
    periodo !== 'Todos' ||
    distancia !== 'Todos' ||
    mostrarArquivadas ||
    !mostrarAtivas;

  const visiveis = useMemo(() => {
    const termo = busca;
    const corte =
      periodo === 'Todos' ? null : Date.now() - DIAS[periodo] * 24 * 60 * 60 * 1000;
    return ocorrencias.filter((o) => {
      // arquivada some da lista por padrão: ela saiu do trabalho do dia, não
      // do processo
      const arquivada = o.arquivada_em != null;
      if (arquivada && !mostrarArquivadas) return false;
      if (!arquivada && !mostrarAtivas) return false;
      if (status !== 'Todos' && o.sync_status !== status) return false;
      if (tipo !== 'Todos' && (fichas[o.id]?.tipo_dano ?? null) !== tipo) return false;
      if (corte !== null && new Date(o.criado_em).getTime() < corte) return false;
      if (distancia !== 'Todos' && sede?.lat != null && sede?.lon != null) {
        const ficha = fichas[o.id];
        // sem ponto marcado não dá para dizer se está dentro do raio, e
        // "não sei" nunca entra num filtro de "está perto"
        if (ficha?.lat == null || ficha?.lon == null) return false;
        const metros = distanciaMetros(sede.lat, sede.lon, ficha.lat, ficha.lon);
        if (metros > RAIO_METROS[distancia]) return false;
      }
      return combinaComBusca(termo, o, fichas[o.id], sede);
    });
  }, [
    ocorrencias,
    fichas,
    status,
    tipo,
    periodo,
    distancia,
    sede,
    busca,
    mostrarAtivas,
    mostrarArquivadas,
  ]);

  function limpar() {
    setStatus('Todos');
    setTipo('Todos');
    setPeriodo('Todos');
    setDistancia('Todos');
    setMostrarAtivas(true);
    setMostrarArquivadas(false);
  }

  function Cartao({ item }: { item: Ocorrencia }) {
    const ficha = fichas[item.id];
    const falhou = item.sync_status === 'falha';
    const { texto, area, semFicha } = tituloDoCartao(item, ficha);
    const lugar = descreverLugar(item, ficha, sede);
    const tipo = ficha?.tipo_dano ? APRESENTACAO_TIPO[ficha.tipo_dano] : null;

    return (
      <Pressable
        onPress={() => navigation.navigate('Detalhe', { id: item.id })}
        testID={`ocorrencia-${item.id}`}
        style={({ pressed }) => [
          estilos.cartao,
          falhou && estilos.cartaoFalhou,
          pressed && estilos.cartaoPressionado,
        ]}
      >
        <View style={estilos.topo}>
          <Text style={[estilos.titulo, semFicha && estilos.tituloVazio]} numberOfLines={2}>
            {texto}
            {area ? <Text style={estilos.area}> {area}</Text> : null}
          </Text>
          {/* o ícone do tipo fica na linha do título e no tamanho dele: assim
              não rouba largura da linha do lugar, que é a que quebra primeiro
              quando o fiscal aumenta a fonte do sistema */}
          {tipo ? (
            <Icone nome={tipo.icone} cor={tipo.cor} tamanho={TAMANHO_TITULO} preenchido />
          ) : null}
        </View>

        {item.arquivada_em ? (
          <View style={estilos.etiquetaArquivada} testID={`arquivada-${item.id}`}>
            <Icone nome="archive" cor={cores.sobreSuperficieVariante} tamanho={14} />
            <Text style={estilos.etiquetaTexto}>Arquivada</Text>
          </View>
        ) : null}

        <Text style={estilos.data}>{dataLonga(item.criado_em)}</Text>
        {lugar ? (
          <Text style={estilos.lugar} numberOfLines={1}>
            {lugar}
          </Text>
        ) : null}

        {/* Estado de envio à esquerda, quem abriu à direita (versão C, 03/12).
            O rodapé quebra linha: com a fonte do sistema no máximo, a pílula
            desce para baixo do estado em vez de espremê-lo. */}
        <View style={estilos.rodape}>
          <EtapasSync
            status={item.sync_status}
            texto={falhou ? 'Falhou: tocar para reenviar' : undefined}
          />
          <PilulaAutor nome={item.alheia_de} testID={`autor-${item.id}`} />
        </View>
      </Pressable>
    );
  }

  return (
    <View style={estilos.tela}>
      <View style={estilos.barraBusca}>
        <View style={estilos.busca}>
          <Icone nome="search" cor={cores.sobreSuperficieVariante} tamanho={21} />
          <TextInput
            style={estilos.buscaEntrada}
            // ⚠ Só "Buscar" (Flávio, 26/08): a lista do que ela varre não cabia
            // na caixa e era cortada no meio ("Buscar categoria, CAR ou"), que
            // é pior do que não dizer nada. O que ela procura está no
            // `combinaComBusca`, não na promessa do rótulo.
            placeholder="Buscar"
            placeholderTextColor={cores.sobreSuperficieSuave}
            value={busca}
            onChangeText={setBusca}
            testID="campo-busca"
          />
        </View>
        <Pressable
          onPress={() => setAberto(true)}
          accessibilityRole="button"
          accessibilityLabel="Filtrar ocorrências"
          testID="botao-filtro"
          style={({ pressed }) => [estilos.botaoFiltro, pressed && estilos.botaoFiltroPressionado]}
        >
          <Icone nome="tune" cor={cores.sobreSuperficieVariante} tamanho={22} />
          {filtrosAtivos ? <View style={estilos.pontoFiltro} /> : null}
        </Pressable>
      </View>

      <FlatList
        data={visiveis}
        keyExtractor={(o) => o.id}
        contentContainerStyle={[estilos.lista, { paddingBottom: espacoInferior }]}
        ListHeaderComponent={
          visiveis.length > 0 ? <Text style={estilos.secao}>Registros recentes</Text> : null
        }
        ListEmptyComponent={
          ocorrencias.length === 0 ? (
            <BoasVindas
              mostrarConviteDoMapa={temRecorte === false && !convite.dispensado}
              aoBaixarMapa={() => navigation.navigate('Mapa' as never)}
              aoDispensarConvite={convite.dispensar}
            />
          ) : (
            <Text style={estilos.vazio}>Nenhuma ocorrência com esse filtro.</Text>
          )
        }
        renderItem={({ item }) => <Cartao item={item} />}
      />

      <Modal
        visible={aberto}
        transparent
        animationType="slide"
        onRequestClose={() => setAberto(false)}
      >
        <View style={estilos.fundoModal}>
          <Pressable style={estilos.veu} onPress={() => setAberto(false)} />
          <View style={[estilos.folha, { paddingBottom: espacoNaFolha }]}>
            <View style={estilos.puxador} />
            <View style={estilos.folhaTopo}>
              <Text style={estilos.folhaTitulo}>Filtrar ocorrências</Text>
              <Pressable onPress={limpar} hitSlop={10} testID="botao-limpar-filtros">
                <Text style={estilos.limpar}>Limpar</Text>
              </Pressable>
            </View>

            <ScrollView contentContainerStyle={estilos.folhaConteudo}>
              <View style={estilos.grupo}>
                <Text style={estilos.grupoTitulo}>Mostrar</Text>
                <View style={estilos.chips}>
                  <Chip
                    rotulo="Ativas"
                    ativo={mostrarAtivas}
                    aoTocar={() => {
                      // nunca desligar as duas: lista vazia por filtro que o
                      // fiscal não lembra de ter marcado é o pior dos mundos
                      if (mostrarAtivas && !mostrarArquivadas) return;
                      setMostrarAtivas(!mostrarAtivas);
                    }}
                    testID="filtro-mostrar-ativas"
                  />
                  <Chip
                    rotulo="Arquivadas"
                    ativo={mostrarArquivadas}
                    aoTocar={() => {
                      if (mostrarArquivadas && !mostrarAtivas) return;
                      setMostrarArquivadas(!mostrarArquivadas);
                    }}
                    testID="filtro-mostrar-arquivadas"
                  />
                </View>
                <Text style={estilos.grupoApoio}>
                  Ocorrência arquivada sai da lista e continua no aparelho e no servidor.
                </Text>
              </View>

              <View style={estilos.grupo}>
                <Text style={estilos.grupoTitulo}>Tipo de dano</Text>
                <View style={estilos.chips}>
                  {TIPOS.map((t) => (
                    <Chip
                      key={t.chave}
                      rotulo={t.rotulo}
                      ativo={tipo === t.chave}
                      aoTocar={() => setTipo(t.chave)}
                      testID={`filtro-tipo-${t.chave}`}
                    />
                  ))}
                </View>
              </View>

              <View style={estilos.grupo}>
                <Text style={estilos.grupoTitulo}>Período</Text>
                <View style={estilos.chips}>
                  {PERIODOS.map((p) => (
                    <Chip
                      key={p}
                      rotulo={p}
                      ativo={periodo === p}
                      aoTocar={() => setPeriodo(p)}
                      testID={`filtro-periodo-${p}`}
                    />
                  ))}
                </View>
              </View>

              <View style={estilos.grupo}>
                <Text style={estilos.grupoTitulo}>Distância da sede</Text>
                <View style={estilos.chips}>
                  {DISTANCIAS.map((d) => (
                    <Chip
                      key={d}
                      rotulo={d}
                      ativo={distancia === d}
                      desabilitado={!temSede}
                      aoTocar={() => setDistancia(d)}
                      testID={`filtro-distancia-${d}`}
                    />
                  ))}
                </View>
                {!temSede ? (
                  <View style={estilos.explicacao} testID="sem-sede">
                    <Icone nome="info" cor={cores.sobreSecundariaContainerSuave} tamanho={18} />
                    <Text style={estilos.explicacaoTexto}>
                      A sede da secretaria é definida pela coordenação, no sistema web. Enquanto ela
                      não chegar a este aparelho, o filtro por distância fica indisponível.
                    </Text>
                  </View>
                ) : (
                  <Text style={estilos.grupoApoio}>
                    Em linha reta a partir de {sede!.endereco || 'a sede registrada'}. Ocorrência
                    sem ponto marcado não entra.
                  </Text>
                )}
              </View>

              <View style={estilos.grupo}>
                <Text style={estilos.grupoTitulo}>Estado de envio</Text>
                <View style={estilos.chips}>
                  {STATUS.map((s) => (
                    <Chip
                      key={s.chave}
                      rotulo={s.rotulo}
                      ativo={status === s.chave}
                      aoTocar={() => setStatus(s.chave)}
                      testID={`filtro-${s.chave}`}
                    />
                  ))}
                </View>
              </View>
            </ScrollView>

            <Pressable
              onPress={() => setAberto(false)}
              style={({ pressed }) => [estilos.aplicar, pressed && { opacity: 0.85 }]}
              testID="botao-aplicar-filtros"
            >
              <Text style={estilos.aplicarTexto}>
                Ver {visiveis.length} {visiveis.length === 1 ? 'ocorrência' : 'ocorrências'}
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Por último no JSX e sem toque, como na câmera: cai no meio da tela,
          por cima da lista, e some sozinho. Ver o cabeçalho de AvisoRapido. */}
      {/* Na altura da busca, sem toque: o dedo continua chegando nela. */}
      <View style={estilos.avisoTopo} pointerEvents="none">
        <AvisoRapido
          texto="Funciona sem sinal: fica salvo no aparelho e sobe quando houver internet."
          icone="cloud_off"
          gatilho={avisoSemSinal}
          esperaMs={3200}
          tom="limao"
          testID="aviso-sem-sinal"
        />
      </View>

      <View style={estilos.avisoCentral} pointerEvents="none">
        <AvisoRapido
          texto="Ocorrência salva"
          gatilho={confirmacoesDeSalva}
          testID="aviso-ocorrencia-salva"
        />
      </View>
    </View>
  );
}

// Quantas vezes o "Funciona sem sinal" aparece neste aparelho (a mesma conta do
// "Salvo automaticamente", em TelaOcorrencia).
const VEZES_DO_AVISO_SEM_SINAL = 3;

const estilos = StyleSheet.create({
  tela: { flex: 1, backgroundColor: cores.superficie },
  avisoTopo: {
    position: 'absolute',
    top: 12,
    left: espacamento.margemTela,
    right: espacamento.margemTela,
    alignItems: 'center',
    zIndex: 10,
  },
  // cobre a tela inteira só para centralizar o aviso; sem toque, e por isso a
  // lista continua rolando debaixo dele
  avisoCentral: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  barraBusca: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: espacamento.margemTela,
    paddingTop: 16,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: cores.contornoVariante,
  },
  busca: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 48,
    paddingHorizontal: 16,
    backgroundColor: cores.superficieBaixa,
    borderWidth: 1,
    borderColor: cores.contorno,
    borderRadius: raio.total,
  },
  buscaEntrada: { ...tipografia.corpoM, flex: 1, color: cores.sobreSuperficie, paddingVertical: 0 },
  botaoFiltro: {
    width: 48,
    height: 48,
    borderRadius: raio.total,
    backgroundColor: cores.superficieBaixa,
    borderWidth: 1,
    borderColor: cores.contorno,
    alignItems: 'center',
    justifyContent: 'center',
  },
  botaoFiltroPressionado: { backgroundColor: cores.superficieAlta },
  pontoFiltro: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 10,
    height: 10,
    borderRadius: raio.total,
    backgroundColor: cores.secundaria,
    borderWidth: 2,
    borderColor: cores.superficieBaixa,
  },
  lista: { padding: espacamento.margemTela, paddingBottom: 40, gap: 16 },
  secao: { ...tipografia.tituloSerifP, color: cores.sobreSuperficie, flex: 1 },
  vazio: {
    ...tipografia.corpoM,
    color: cores.sobreSuperficieVariante,
    textAlign: 'center',
    marginTop: espacamento.secao,
  },
  cartao: {
    backgroundColor: cores.superficieMinima,
    borderRadius: raio.grande,
    borderWidth: 1,
    borderColor: cores.contorno,
    padding: espacamento.pilha,
    ...elevacao.cartao,
  },
  cartaoFalhou: { backgroundColor: cores.erroContainerSuave, borderColor: cores.erroContainer },
  cartaoPressionado: { backgroundColor: cores.superficieBaixa },
  // alinhado pelo topo: o ícone acompanha a PRIMEIRA linha do título, mesmo
  // quando o título quebra em duas
  topo: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  titulo: { ...tipografia.tituloSerifP, flex: 1, color: cores.sobreSuperficie },
  tituloVazio: { color: cores.sobreSuperficieSuave },
  area: { color: cores.sobreSuperficieVariante },
  data: { ...tipografia.corpoP, fontSize: 14, color: cores.sobreSuperficieVariante, marginTop: 5 },
  etiquetaArquivada: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    marginTop: 7,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: raio.total,
    backgroundColor: cores.superficieAlta,
  },
  etiquetaTexto: { ...tipografia.apoio, color: cores.sobreSuperficieVariante },
  lugar: { ...tipografia.corpoP, fontSize: 14, color: cores.sobreSuperficieVariante, marginTop: 2 },
  rodape: {
    marginTop: 11,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },

  fundoModal: { flex: 1, justifyContent: 'flex-end' },
  veu: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(35,60,49,0.44)' },
  folha: {
    backgroundColor: cores.superficie,
    borderTopLeftRadius: raio.gaveta,
    borderTopRightRadius: raio.gaveta,
    maxHeight: '82%',
  },
  puxador: {
    width: 40,
    height: 4,
    borderRadius: raio.total,
    backgroundColor: cores.contorno,
    alignSelf: 'center',
    marginTop: 12,
    marginBottom: 4,
  },
  folhaTopo: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 14,
  },
  folhaTitulo: { ...tipografia.tituloSerifP, fontSize: 19, color: cores.sobreSuperficie },
  limpar: { ...tipografia.rotuloP, color: cores.primaria },
  folhaConteudo: { paddingHorizontal: 18, paddingBottom: 8, gap: 20 },
  grupo: { gap: 10 },
  grupoTitulo: { ...tipografia.secao, color: cores.sobreSuperficieSuave },
  grupoApoio: { ...tipografia.apoio, color: cores.sobreSuperficieSuave },
  explicacao: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: cores.secundariaContainer,
    borderRadius: raio.grande,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  explicacaoTexto: {
    ...tipografia.apoio,
    flex: 1,
    color: cores.sobreSecundariaContainer,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  aplicar: {
    height: 52,
    marginHorizontal: 18,
    marginTop: 16,
    borderRadius: raio.grande,
    backgroundColor: cores.primaria,
    alignItems: 'center',
    justifyContent: 'center',
  },
  aplicarTexto: { ...tipografia.rotulo, fontSize: 15, color: cores.sobrePrimaria },
});
