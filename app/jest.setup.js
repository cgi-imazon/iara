// Variáveis do Supabase para os testes. O guard no topo de src/supabase.ts é
// proposital e não deve ser afrouxado: a lição do projeto é que variável de
// ambiente ausente vira bug silencioso no bundle. Aqui damos valores falsos.
process.env.EXPO_PUBLIC_SUPABASE_URL = 'https://teste.supabase.co';
process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = 'chave-anon-de-teste';

// O menu lateral trouxe gesture-handler e reanimated. O reanimated 4 carrega
// react-native-worklets, que exige o módulo nativo e não roda no Jest (nem o
// mock oficial escapa disso: ele importa o inicializador real).
//
// Por isso a gaveta entra nos testes como pilha comum. O que os testes
// verificam é o fluxo entre telas, não a animação de abrir o menu; essa parte
// só se valida no aparelho.
require('react-native-gesture-handler/jestSetup');
jest.mock('@react-navigation/drawer', () => {
  const { createNativeStackNavigator } = require('@react-navigation/native-stack');
  const { ScrollView } = require('react-native');
  return {
    createDrawerNavigator: createNativeStackNavigator,
    DrawerContentScrollView: ScrollView,
  };
});

// `react-native-view-shot` é módulo nativo: no Jest ele não existe. O falso
// devolve um caminho previsível, que é o que os testes precisam saber (que a
// cópia carimbada foi pedida e qual arquivo saiu dela).
jest.mock('react-native-view-shot', () => ({
  captureRef: jest.fn(async () => '/tmp/carimbada.jpg'),
}));

// `react-native-share` é módulo nativo (TurboModule 'RNShare'): no Jest ele
// não existe e o import derruba a suíte inteira. O falso registra a chamada,
// que é o que os testes precisam saber: o que foi entregue ao menu do sistema.
jest.mock('react-native-share', () => ({
  __esModule: true,
  default: { open: jest.fn(async () => ({ success: true })) },
}));
