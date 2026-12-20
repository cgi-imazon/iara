// Menu lateral do canvas Orvalho da Mata: identidade do agente no topo, estado
// da fila logo abaixo (é a primeira pergunta de quem volta do campo) e os
// destinos que não são de uso constante.
//
// A gaveta NÃO repete Ocorrências nem Mapa: os dois já são abas na barra de
// baixo, ao alcance do polegar. Item duplicado em dois lugares ensina que os
// dois fazem coisas diferentes, e aí o fiscal para para pensar qual usar.
//
// A foto do agente vem dos Ajustes e vive só neste aparelho; sem ela, o círculo
// fica com as iniciais sobre verde.
import { useCallback, useState } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { DrawerContentScrollView, type DrawerContentComponentProps } from '@react-navigation/drawer';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { resolverUri } from '../arquivos';
import { listarFila } from '../bd/fila';
import { AJUDA } from '../links';
import { obterFotoAgente } from '../bd/preferencias';
import { useTemSinal } from '../rede';
import type { Sessao } from '../sessao';
import { cores, espacamento, raio, tipografia } from '../tema';
import AvisoBeta from './AvisoBeta';
import Icone, { NomeIcone } from './Icone';

interface Props extends DrawerContentComponentProps {
  sessao: Sessao;
  aoSair: () => void;
}

function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/);
  const primeira = partes[0]?.[0] ?? '?';
  const ultima = partes.length > 1 ? partes[partes.length - 1][0] : '';
  return (primeira + ultima).toUpperCase();
}

export default function MenuLateral({ sessao, aoSair, navigation, state }: Props) {
  const margens = useSafeAreaInsets();
  const [pendentes, setPendentes] = useState<number | null>(null);
  const [foto, setFoto] = useState<string | null>(null);
  const temSinal = useTemSinal();

  useFocusEffect(
    useCallback(() => {
      listarFila()
        .then((itens) => setPendentes(itens.length))
        .catch(() => setPendentes(null));
      obterFotoAgente()
        .then(setFoto)
        .catch(() => setFoto(null));
    }, [])
  );

  const rotaAtual = state.routeNames[state.index];

  function Item({
    nome,
    rotulo,
    icone,
    aoTocar,
    destrutivo = false,
    externo = false,
  }: {
    nome?: string;
    rotulo: string;
    icone: NomeIcone;
    aoTocar: () => void;
    destrutivo?: boolean;
    /** abre fora do aplicativo (navegador): ganha o ícone à direita */
    externo?: boolean;
  }) {
    const ativo = nome !== undefined && nome === rotaAtual;
    const cor = destrutivo
      ? cores.gavetaTextoSuave
      : ativo
        ? cores.gavetaAtivoTexto
        : cores.gavetaTexto;
    return (
      <Pressable
        accessibilityRole="button"
        onPress={aoTocar}
        style={({ pressed }) => [
          estilos.item,
          ativo && estilos.itemAtivo,
          pressed && !ativo && estilos.itemPressionado,
        ]}
      >
        <Icone nome={icone} cor={cor} tamanho={24} />
        <Text style={[estilos.itemTexto, { color: cor }]}>{rotulo}</Text>
        {externo ? (
          <View style={estilos.externo}>
            <Icone nome="open_in_new" cor={cores.gavetaTextoSuave} tamanho={18} />
          </View>
        ) : null}
      </Pressable>
    );
  }

  return (
    <View style={estilos.gaveta}>
      <DrawerContentScrollView contentContainerStyle={{ paddingTop: 0 }}>
        <View style={[estilos.perfil, { paddingTop: margens.top + 22 }]}>
          <View style={estilos.identidade}>
            {foto ? (
              <Image source={{ uri: resolverUri(foto) }} style={estilos.avatar} testID="foto-agente" />
            ) : (
              <View style={estilos.avatar}>
                <Text style={estilos.avatarTexto}>{iniciais(sessao.nome)}</Text>
              </View>
            )}
            <View style={estilos.nomes}>
              <Text style={estilos.nome} numberOfLines={1}>
                {sessao.nome}
              </Text>
              <Text style={estilos.papel} numberOfLines={1}>
                {sessao.papel}
                {sessao.orgaoNome ? ` · ${sessao.orgaoNome}` : ''}
              </Text>
            </View>
          </View>

          {pendentes === null ? null : pendentes === 0 ? (
            <View style={[estilos.emblema, estilos.emblemaVerde]}>
              <Icone nome="cloud_done" cor={cores.primariaProfunda} tamanho={18} />
              <Text style={[estilos.emblemaTexto, { color: cores.primariaProfunda }]}>
                Tudo No Servidor
              </Text>
            </View>
          ) : (
            <View style={estilos.emblema} testID="pilula-fila">
              <Icone nome="sd_card" cor={cores.sobreSecundariaContainerSuave} tamanho={18} />
              <Text style={estilos.emblemaTexto}>
                {pendentes} No Aparelho
                {temSinal ? ' · enviando...' : ''}
              </Text>
            </View>
          )}
        </View>

        <View style={estilos.lista}>
          <Item
            nome="Sincronizacao"
            rotulo="Fila de envio"
            icone="sync"
            aoTocar={() => navigation.navigate('Sincronizacao')}
          />
          {/* Equipe logo acima de Ajustes (Flávio, 03/12/2026: dentro de Ajustes
              ninguém achava). A coordenação gerencia; o fiscal só vê a lista. */}
          <Item
            nome="Equipe"
            rotulo={sessao.papel === 'coordenador' ? 'Gerenciar equipe' : 'Equipe'}
            icone="group"
            aoTocar={() => navigation.navigate('Equipe')}
          />
          <Item
            nome="Ajustes"
            rotulo="Ajustes"
            icone="settings"
            aoTocar={() => navigation.navigate('Ajustes')}
          />
          {/* Ajuda logo abaixo de Ajustes (Flávio, 04/12/2026): o manual de uso,
              no navegador. Por abrir fora, nunca fica aceso como item atual. */}
          <Item
            rotulo="Ajuda"
            icone="menu_book"
            externo
            aoTocar={() => Linking.openURL(AJUDA)}
          />
        </View>
      </DrawerContentScrollView>

      <View style={[estilos.rodape, { paddingBottom: margens.bottom + 22 }]}>
        {/* O aviso de beta mora aqui desde 24/08: é consulta, não notícia.
            Quem estranhar um comportamento em campo abre o menu e acha a
            versão e o que ela significa, sem perguntar para ninguém. */}
        <View style={estilos.beta}>
          <AvisoBeta variante="menu" />
        </View>
        <Item rotulo="Sair" icone="logout" aoTocar={aoSair} destrutivo />
      </View>
    </View>
  );
}

const estilos = StyleSheet.create({
  gaveta: { flex: 1, backgroundColor: cores.gavetaFundo },
  perfil: {
    paddingHorizontal: 20,
    paddingBottom: 18,
    gap: 16,
    borderBottomWidth: 1,
    borderBottomColor: cores.gavetaLinha,
  },
  identidade: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: raio.total,
    backgroundColor: cores.primariaContainer,
    borderWidth: 2,
    borderColor: cores.gavetaLinha,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarTexto: { ...tipografia.tituloSerifP, color: cores.sobrePrimariaContainer },
  nomes: { flex: 1 },
  nome: { ...tipografia.tituloSerifP, fontSize: 19, color: cores.gavetaTexto },
  papel: { ...tipografia.dadoP, color: cores.gavetaTextoSuave, marginTop: 3 },
  emblema: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: cores.superficieBaixa,
    borderRadius: raio.grande,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  emblemaVerde: { backgroundColor: cores.primariaContainer },
  emblemaTexto: { ...tipografia.rotuloP, fontSize: 12.5, color: cores.sobreSecundariaContainer },
  lista: { paddingTop: 16, paddingHorizontal: 12, gap: 6 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    minHeight: espacamento.alvoMinimo,
    borderRadius: raio.total,
    paddingHorizontal: 16,
    marginHorizontal: 8,
  },
  itemAtivo: { backgroundColor: cores.gavetaAtivoFundo },
  itemPressionado: { backgroundColor: cores.gavetaCaixa },
  itemTexto: { ...tipografia.rotulo, fontSize: 18 },
  externo: { marginLeft: 'auto' },
  // alinhado pela borda dos itens do menu (marginHorizontal 8 dentro do mesmo
  // paddingHorizontal 12 do rodapé), e não pelo texto: a caixa é um bloco
  beta: { marginHorizontal: 8, marginBottom: 14 },
  rodape: {
    paddingTop: 14,
    paddingHorizontal: 12,
    borderTopWidth: 1,
    borderTopColor: cores.gavetaLinha,
  },
});
