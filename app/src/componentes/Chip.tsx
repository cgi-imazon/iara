// Chip de escolha: filtro da lista e camada do mapa. Ligado é verde sólido;
// desligado é branco com contorno. Alvo de 40px, que é o mínimo em que o
// polegar acerta um chip encostado no outro.
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { cores, raio, tipografia } from '../tema';
import Icone, { NomeIcone } from './Icone';

interface Props {
  rotulo: string;
  ativo: boolean;
  aoTocar: () => void;
  icone?: NomeIcone;
  // ponto colorido à esquerda: identifica a camada pela cor com que ela é
  // desenhada no mapa, não por um ícone genérico
  ponto?: string;
  // esmaecido e sem toque: a escolha existe, mas depende de algo que falta
  desabilitado?: boolean;
  // ⚠ Sobre o satélite as cores se INVERTEM (Flávio, 19/10): o verde sólido do
  // ligado sumia no verde da mata e o branco do desligado parecia o escolhido.
  // Aqui o ligado é papel claro translúcido e o desligado, verde translúcido;
  // e o chip é menor (34) para deixar mais mapa à vista. A lista não muda.
  sobreMapa?: boolean;
  testID?: string;
}

export default function Chip({
  rotulo,
  ativo,
  aoTocar,
  icone,
  ponto,
  desabilitado = false,
  sobreMapa = false,
  testID,
}: Props) {
  const cor = sobreMapa
    ? ativo
      ? cores.sobreSuperficie
      : 'rgba(255,255,255,0.82)'
    : ativo
      ? cores.sobrePrimaria
      : cores.sobreSuperficieVariante;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected: ativo, disabled: desabilitado }}
      disabled={desabilitado}
      onPress={aoTocar}
      // 34 de desenho e 40 de alvo: a folga é o que o polegar ganha
      hitSlop={sobreMapa ? 3 : undefined}
      style={({ pressed }) => [
        estilos.chip,
        sobreMapa ? (ativo ? estilos.mapaLigado : estilos.mapaDesligado) : ativo && estilos.ativo,
        desabilitado && estilos.desabilitado,
        pressed && !desabilitado && estilos.pressionado,
      ]}
    >
      {ponto ? (
        <View
          style={[
            estilos.ponto,
            sobreMapa
              ? { backgroundColor: ponto, opacity: ativo ? 1 : 0.45 }
              : { backgroundColor: ativo ? ponto : cores.contorno },
          ]}
        />
      ) : null}
      {icone ? <Icone nome={icone} cor={cor} tamanho={16} /> : null}
      <Text style={[estilos.texto, { color: cor }]}>{rotulo}</Text>
    </Pressable>
  );
}

const estilos = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: raio.total,
    borderWidth: 1,
    borderColor: cores.contorno,
    backgroundColor: cores.superficieMinima,
  },
  ativo: { backgroundColor: cores.primaria, borderColor: cores.primaria },
  mapaLigado: {
    minHeight: 34,
    paddingHorizontal: 13,
    backgroundColor: 'rgba(250,248,242,0.80)',
    borderColor: 'rgba(255,255,255,0.55)',
  },
  mapaDesligado: {
    minHeight: 34,
    paddingHorizontal: 13,
    backgroundColor: 'rgba(35,60,49,0.50)',
    borderColor: 'rgba(255,255,255,0.18)',
  },
  desabilitado: { opacity: 0.4 },
  pressionado: { opacity: 0.85 },
  ponto: { width: 9, height: 9, borderRadius: raio.total },
  texto: { ...tipografia.rotuloP },
});
