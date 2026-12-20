// Carregamento das fontes do design system B3: Mulish no texto,
// Roboto Slab nos títulos (a do kit de marca da Iara), Geist Mono em coordenada, horário e código, e
// Material Symbols Outlined nos ícones.
//
// De propósito NÃO bloqueia a interface: se a fonte ainda não chegou (ou
// falhou), o aplicativo abre na fonte do sistema e troca depois. Um fiscal
// com o carro parado na vicinal não pode ficar olhando tela branca por causa
// de tipografia.
import { useFonts } from 'expo-font';
import {
  Mulish_400Regular,
  Mulish_500Medium,
  Mulish_600SemiBold,
  Mulish_700Bold,
  Mulish_800ExtraBold,
} from '@expo-google-fonts/mulish';
import {
  RobotoSlab_500Medium,
  RobotoSlab_600SemiBold,
  RobotoSlab_700Bold,
} from '@expo-google-fonts/roboto-slab';
import { GeistMono_500Medium } from '@expo-google-fonts/geist-mono';
// Quicksand: só o descritor da marca na entrada, como no kit e na web
import { Quicksand_500Medium } from '@expo-google-fonts/quicksand';
// Fonte dos ícones. É a mesma do canvas do Claude Design, e por isso vive aqui
// junto das fontes de texto, e não escondida no @expo/vector-icons.
import { MaterialSymbolsOutlined_400Regular } from '@expo-google-fonts/material-symbols-outlined';

export function useFontesSumauma(): boolean {
  const [carregadas] = useFonts({
    Mulish_400Regular,
    Mulish_500Medium,
    Mulish_600SemiBold,
    Mulish_700Bold,
    Mulish_800ExtraBold,
    RobotoSlab_500Medium,
    RobotoSlab_600SemiBold,
    RobotoSlab_700Bold,
    GeistMono_500Medium,
    Quicksand_500Medium,
    MaterialSymbolsOutlined_400Regular,
  });
  return carregadas;
}
