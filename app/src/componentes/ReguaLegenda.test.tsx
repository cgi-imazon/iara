// A legenda do mapa nasce recolhida (a régua com as cores) e só mostra os nomes
// quando aberta. Seção de camada desligada não aparece: cor que não está no
// mapa não precisa de legenda.
import { fireEvent, render, screen } from '@testing-library/react-native';

import ReguaLegenda, { type SecaoLegenda } from './ReguaLegenda';

const SECOES: SecaoLegenda[] = [
  { titulo: 'Alertas', itens: [{ rotulo: 'alerta', cor: '#FFFFFF', forma: 'contorno' }] },
  { titulo: 'Embargos', itens: [] },
  { titulo: 'Município', itens: [{ rotulo: 'limite do município', cor: '#FFFFFF', forma: 'linha' }] },
];

describe('ReguaLegenda', () => {
  it('abre recolhida, sem os nomes, e abre e fecha com um toque', async () => {
    await render(<ReguaLegenda secoes={SECOES} baixo={0} />);

    expect(screen.getByTestId('regua-legenda')).toBeTruthy();
    expect(screen.queryByText('limite do município')).toBeNull();

    await fireEvent.press(screen.getByTestId('regua-legenda'));
    expect(screen.getByTestId('folha-legenda')).toBeTruthy();
    expect(screen.getByText('limite do município')).toBeTruthy();
    expect(screen.getByText('Alertas')).toBeTruthy();
    // camada desligada: sem seção
    expect(screen.queryByText('Embargos')).toBeNull();

    await fireEvent.press(screen.getByTestId('fechar-legenda'));
    expect(screen.getByTestId('regua-legenda')).toBeTruthy();
  });

  it('sem nada a explicar, não desenha nada', async () => {
    await render(<ReguaLegenda secoes={[{ titulo: 'Embargos', itens: [] }]} baixo={0} />);
    expect(screen.queryByTestId('regua-legenda')).toBeNull();
  });
});
