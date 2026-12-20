// Netinfo de teste: nunca dispara sozinho; os testes chamam sincronizar() direto.
type Ouvinte = (estado: { isConnected: boolean }) => void;

const ouvintes: Ouvinte[] = [];

export default {
  addEventListener(ouvinte: Ouvinte) {
    ouvintes.push(ouvinte);
    return () => {
      const posicao = ouvintes.indexOf(ouvinte);
      if (posicao >= 0) ouvintes.splice(posicao, 1);
    };
  },
  fetch: async () => ({ isConnected: false }),
};

export function __simularRede(conectada: boolean) {
  for (const ouvinte of ouvintes) ouvinte({ isConnected: conectada });
}
