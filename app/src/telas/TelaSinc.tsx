// Fila de envio (canvas Orvalho da Mata). Vive no menu lateral e no atalho do
// cabeçalho, não numa aba.
//
// Cada salvamento em campo vira uma mutação na fila (é assim que a sync
// garante que nada se perde). Para o fiscal, porém, o que importa é a
// ocorrência: agrupamos as mutações dela num cartão só, com "No aparelho" em
// cima e "No servidor" embaixo, como no mockup.
import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';

import { bytesGuardados } from '../bd/evidencias';
import { ItemFila, listarFila } from '../bd/fila';
import { listarOcorrencias, obterOcorrencia } from '../bd/ocorrencias';
import { useEventoLocal } from '../eventos';
import { useTemSinal } from '../rede';
import { ResumoSync, sincronizar } from '../sync';
import { useEspacoInferior } from '../margens';
import { cores, elevacao, espacamento, raio, tipografia } from '../tema';
import Botao from '../componentes/Botao';
import Icone, { NomeIcone } from '../componentes/Icone';

interface GrupoFila {
  ocorrenciaId: string;
  titulo: string;
  itens: ItemFila[];
  erro: string | null;
  tentativas: number;
}

const NOME_ENTIDADE: Record<ItemFila['entidade'], [string, string]> = {
  ocorrencia: ['alteração da ocorrência', 'alterações da ocorrência'],
  constatacao: ['ficha', 'fichas'],
  evidencia: ['evidência', 'evidências'],
  autuado: ['autuado', 'autuados'],
};

const ICONE_ENTIDADE: Record<ItemFila['entidade'], NomeIcone> = {
  ocorrencia: 'folder',
  constatacao: 'edit_note',
  evidencia: 'photo_camera',
  autuado: 'badge',
};

function emMegabytes(bytes: number): string {
  if (bytes <= 0) return '0 MB';
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function resumoGrupo(grupo: GrupoFila): string {
  const contagens = new Map<ItemFila['entidade'], number>();
  for (const item of grupo.itens) {
    contagens.set(item.entidade, (contagens.get(item.entidade) ?? 0) + 1);
  }
  const partes = [...contagens.entries()].map(([entidade, n]) => {
    const [singular, plural] = NOME_ENTIDADE[entidade];
    return `${n} ${n === 1 ? singular : plural}`;
  });
  return partes.join(', ');
}

// O ícone do grupo é o da coisa mais "pesada" que ele carrega: evidência antes
// de ficha, ficha antes de alteração solta.
function iconeGrupo(grupo: GrupoFila): NomeIcone {
  const ordem: ItemFila['entidade'][] = ['evidencia', 'constatacao', 'ocorrencia'];
  const achado = ordem.find((e) => grupo.itens.some((i) => i.entidade === e));
  return ICONE_ENTIDADE[achado ?? 'ocorrencia'];
}

async function agruparFila(fila: ItemFila[]): Promise<GrupoFila[]> {
  const grupos = new Map<string, GrupoFila>();
  for (const item of fila) {
    const dados = JSON.parse(item.dados) as Record<string, unknown>;
    const ocorrenciaId =
      item.entidade === 'ocorrencia'
        ? item.entidade_id
        : String(dados.ocorrencia_id ?? item.entidade_id);
    let grupo = grupos.get(ocorrenciaId);
    if (!grupo) {
      grupo = { ocorrenciaId, titulo: '', itens: [], erro: null, tentativas: 0 };
      grupos.set(ocorrenciaId, grupo);
    }
    if (item.entidade === 'ocorrencia' && dados.titulo) grupo.titulo = String(dados.titulo);
    if (item.ultimo_erro && item.tentativas > grupo.tentativas) {
      grupo.erro = item.ultimo_erro;
      grupo.tentativas = item.tentativas;
    }
    grupo.itens.push(item);
  }
  // ocorrência já sincronizada antes: o título sai do banco local
  for (const grupo of grupos.values()) {
    if (!grupo.titulo) {
      const ocorrencia = await obterOcorrencia(grupo.ocorrenciaId).catch(() => null);
      grupo.titulo = ocorrencia?.titulo ?? 'Ocorrência';
    }
  }
  return [...grupos.values()];
}

export default function TelaSinc({ aoSair }: { aoSair?: () => void }) {
  const espacoInferior = useEspacoInferior({ sobBarraDeAbas: false, extra: 26 });
  const [grupos, setGrupos] = useState<GrupoFila[]>([]);
  const [enviadas, setEnviadas] = useState<{ id: string; titulo: string }[]>([]);
  const [bytes, setBytes] = useState(0);
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [rodando, setRodando] = useState(false);
  // sessão vencida: a fila não tem defeito nenhum, só falta autorização
  const [precisaEntrar, setPrecisaEntrar] = useState(false);
  const temSinal = useTemSinal();

  const recarregar = useCallback(() => {
    listarFila().then(async (itens) => {
      setGrupos(await agruparFila(itens));
    });
    bytesGuardados()
      .then(setBytes)
      .catch(() => setBytes(0));
    listarOcorrencias()
      .then((lista) =>
        setEnviadas(
          lista
            .filter((o) => o.sync_status === 'sincronizado')
            .slice(0, 5)
            .map((o) => ({ id: o.id, titulo: o.titulo }))
        )
      )
      .catch(() => setEnviadas([]));
  }, []);

  useFocusEffect(recarregar);
  useEventoLocal('sync-mudou', recarregar);
  useEventoLocal('fila-mudou', recarregar);

  function descreverResumo(resumo: ResumoSync): string {
    if (resumo.precisaEntrar) {
      return 'Sua sessão expirou. Entre de novo para a fila subir; nada se perde.';
    }
    if (resumo.semRede) return 'Sem rede agora. Tudo segue No Aparelho; nada se perde.';
    const partes: string[] = [];
    if (resumo.enviadas > 0) partes.push(`${resumo.enviadas} para o servidor`);
    if (resumo.midias > 0) partes.push(`${resumo.midias} mídias armazenadas`);
    if (resumo.apagadas > 0) {
      partes.push(`${resumo.apagadas} ${resumo.apagadas === 1 ? 'apagada' : 'apagadas'} lá também`);
    }
    if (resumo.duplicadas > 0) partes.push(`${resumo.duplicadas} já estavam lá`);
    if (resumo.conflitos > 0) partes.push(`${resumo.conflitos} resolvidas por versão mais nova`);
    if (resumo.falhas > 0) partes.push(`${resumo.falhas} falharam`);
    return partes.length > 0 ? `Sincronização: ${partes.join(', ')}.` : 'Tudo No Servidor.';
  }

  async function agora() {
    setRodando(true);
    setMensagem(null);
    try {
      const resumo = await sincronizar();
      if (resumo) {
        setMensagem(descreverResumo(resumo));
        setPrecisaEntrar(resumo.precisaEntrar);
      }
    } finally {
      setRodando(false);
      recarregar();
    }
  }

  const pendentes = grupos.reduce((total, g) => total + g.itens.length, 0);

  return (
    <ScrollView style={estilos.tela} contentContainerStyle={[estilos.conteudo, { paddingBottom: espacoInferior }]}>
      <View style={estilos.painel}>
        <Text style={estilos.painelTitulo}>Fila de envio</Text>

        {precisaEntrar ? (
          <View style={estilos.sessao} testID="sessao-expirada">
            <Icone nome="lock" cor={cores.erro} tamanho={24} />
            <View style={estilos.estadoTextos}>
              <Text style={estilos.sessaoTitulo}>Sua sessão expirou</Text>
              <Text style={estilos.sessaoSub}>
                A fila continua inteira no aparelho. Entre de novo e ela sobe sozinha; nada do que
                você registrou se perde.
              </Text>
              {aoSair ? (
                <Botao
                  titulo="Entrar de novo"
                  icone="logout"
                  variante="fantasma"
                  aoTocar={aoSair}
                  testID="botao-entrar-de-novo"
                />
              ) : null}
            </View>
          </View>
        ) : null}

        <View style={estilos.estado}>
          <Icone
            nome={temSinal ? 'cloud_done' : 'cloud_off'}
            cor={temSinal ? cores.primariaProfunda : cores.secundariaEscura}
            tamanho={26}
          />
          <View style={estilos.estadoTextos}>
            <Text style={estilos.estadoTitulo}>
              {pendentes === 0
                ? 'Tudo No Servidor'
                : precisaEntrar
                  ? 'Esperando você entrar'
                  : temSinal
                    ? 'Enviando agora'
                    : 'Guardado no aparelho'}
            </Text>
            <Text style={estilos.estadoSub}>
              {pendentes === 0
                ? 'Nada aguardando. Pode ir a campo tranquilo.'
                : precisaEntrar
                  ? 'Nada sobe enquanto a sessão não voltar'
                  : temSinal
                    ? 'A fila sobe sozinha, pode fechar o aplicativo'
                    : 'Sem sinal aqui. A fila sobe sozinha quando encontrar'}
            </Text>
          </View>
        </View>

        <View style={estilos.armazenamento}>
          <Icone nome="storage" cor={cores.sobreSuperficieVariante} tamanho={22} />
          <Text style={estilos.armazenamentoTexto}>Guardado no aparelho</Text>
          <View style={estilos.emblema}>
            <Text style={estilos.emblemaTexto}>{emMegabytes(bytes)}</Text>
          </View>
        </View>

        <Botao
          titulo={rodando ? 'Tentando...' : 'Tentar agora'}
          icone="sync"
          variante="pilula"
          carregando={rodando}
          aoTocar={agora}
          testID="botao-sincronizar"
        />
        {mensagem ? (
          <Text style={estilos.mensagem}>{mensagem}</Text>
        ) : (
          <Text style={estilos.nota}>
            Sobe sozinho quando encontrar sinal. O botão só adianta a tentativa.
          </Text>
        )}
      </View>

      {grupos.length > 0 ? (
        <>
          <View style={estilos.cabecalhoSecao}>
            <Icone nome="pending_actions" cor={cores.secundariaEscura} tamanho={24} preenchido />
            <Text style={estilos.tituloSecao}>No Aparelho</Text>
            <View style={estilos.contagem} testID="pilula-fila">
              <Text style={estilos.contagemTexto}>
                {pendentes} {pendentes === 1 ? 'item' : 'itens'}
              </Text>
            </View>
          </View>

          <View style={estilos.itens}>
            {grupos.map((grupo) => {
              const falhou = grupo.erro !== null;
              return (
                <View
                  key={grupo.ocorrenciaId}
                  style={[estilos.item, falhou && estilos.itemFalhou]}
                  testID={`grupo-${grupo.ocorrenciaId}`}
                >
                  <View style={[estilos.itemIcone, falhou && estilos.itemIconeFalhou]}>
                    <Icone
                      nome={falhou ? 'refresh' : iconeGrupo(grupo)}
                      cor={falhou ? cores.sobreErro : cores.sobreSuperficieVariante}
                      tamanho={24}
                    />
                  </View>
                  <View style={estilos.itemTextos}>
                    <Text style={estilos.itemTitulo} numberOfLines={1}>
                      {grupo.titulo}
                    </Text>
                    <Text style={[estilos.itemSub, falhou && estilos.itemSubFalhou]}>
                      {falhou
                        ? `Falhou: ${grupo.erro} (${grupo.tentativas}x). Tocar em "Tentar agora"`
                        : resumoGrupo(grupo)}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>
        </>
      ) : null}

      {enviadas.length > 0 ? (
        <>
          <View style={estilos.cabecalhoSecao}>
            <Icone nome="check_circle" cor={cores.primariaProfunda} tamanho={24} />
            <Text style={estilos.tituloSecao}>No Servidor</Text>
          </View>
          <View style={estilos.itens}>
            {enviadas.map((o) => (
              <View key={o.id} style={[estilos.item, estilos.itemEnviado]}>
                <View style={estilos.itemIcone}>
                  <Icone nome="done" cor={cores.primariaProfunda} tamanho={24} preenchido />
                </View>
                <View style={estilos.itemTextos}>
                  <Text style={estilos.itemTituloEnviado} numberOfLines={1}>
                    {o.titulo}
                  </Text>
                  <Text style={estilos.itemSub}>confirmado no servidor</Text>
                </View>
              </View>
            ))}
          </View>
        </>
      ) : null}
    </ScrollView>
  );
}

const estilos = StyleSheet.create({
  sessao: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: cores.erroContainer,
    borderRadius: raio.grande,
    padding: 14,
    marginBottom: 14,
  },
  sessaoTitulo: { ...tipografia.rotulo, color: cores.erro },
  sessaoSub: {
    ...tipografia.apoio,
    color: cores.sobreSuperficie,
    marginTop: 4,
    marginBottom: 10,
  },
  tela: { flex: 1, backgroundColor: cores.superficie },
  conteudo: { padding: espacamento.margemTela, paddingBottom: espacamento.secao },
  painel: {
    backgroundColor: cores.superficieMinima,
    borderWidth: 1,
    borderColor: cores.contorno,
    borderRadius: raio.grande,
    padding: 20,
    gap: 16,
    ...elevacao.cartao,
  },
  painelTitulo: { ...tipografia.tituloSerifG, fontSize: 24, color: cores.sobreSuperficie },
  estado: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: cores.superficieBaixa,
    borderWidth: 1,
    borderColor: cores.contornoVariante,
    borderRadius: raio.grande,
    padding: 14,
  },
  estadoTextos: { flex: 1 },
  estadoTitulo: { ...tipografia.rotulo, color: cores.sobreSuperficie },
  estadoSub: { ...tipografia.corpoP, color: cores.sobreSuperficieVariante, marginTop: 2 },
  armazenamento: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  armazenamentoTexto: { ...tipografia.corpoM, flex: 1, color: cores.sobreSuperficieVariante },
  emblema: {
    backgroundColor: cores.superficieMedia,
    borderRadius: raio.mini,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  emblemaTexto: { ...tipografia.dadoP, color: cores.sobreSuperficie },
  mensagem: { ...tipografia.corpoP, color: cores.primaria, textAlign: 'center' },
  nota: { ...tipografia.apoio, color: cores.sobreSuperficieSuave, textAlign: 'center' },

  cabecalhoSecao: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 26, marginBottom: 12 },
  tituloSecao: { ...tipografia.tituloSerifM, flex: 1, color: cores.sobreSuperficie },
  contagem: {
    backgroundColor: cores.secundariaContainer,
    borderRadius: raio.total,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  contagemTexto: { ...tipografia.rotuloP, fontSize: 12.5, color: cores.sobreSecundariaContainer },
  itens: { gap: 10 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    backgroundColor: cores.superficieMinima,
    borderWidth: 1,
    borderColor: cores.contorno,
    borderRadius: raio.grande,
    padding: 13,
  },
  itemFalhou: { backgroundColor: cores.erroContainer, borderColor: cores.erro },
  itemEnviado: { opacity: 0.82 },
  itemIcone: {
    width: 48,
    height: 48,
    borderRadius: raio.grande,
    backgroundColor: cores.superficieMedia,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemIconeFalhou: { backgroundColor: cores.erro },
  itemTextos: { flex: 1 },
  itemTitulo: { ...tipografia.rotulo, color: cores.sobreSuperficie },
  itemTituloEnviado: {
    ...tipografia.rotulo,
    color: cores.sobreSuperficieVariante,
    textDecorationLine: 'line-through',
  },
  itemSub: { ...tipografia.corpoP, color: cores.sobreSuperficieVariante, marginTop: 2 },
  itemSubFalhou: { ...tipografia.rotuloP, fontSize: 13.5, color: cores.sobreErroContainer },
});
