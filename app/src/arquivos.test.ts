import { resolverUri } from './arquivos';

jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///var/mobile/Containers/Data/Application/NOVO/Documents/',
}));

describe('resolverUri', () => {
  it('troca o container antigo pelo atual', () => {
    expect(
      resolverUri('file:///var/mobile/Containers/Data/Application/VELHO/Documents/evidencias/a.jpg')
    ).toBe('file:///var/mobile/Containers/Data/Application/NOVO/Documents/evidencias/a.jpg');
  });
  it('deixa em paz o que não está em Documents', () => {
    expect(resolverUri('file:///tmp/x.jpg')).toBe('file:///tmp/x.jpg');
  });
});
