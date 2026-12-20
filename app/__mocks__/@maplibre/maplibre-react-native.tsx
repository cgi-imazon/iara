// Substituto do MapLibre v11 para os testes: componentes viram Views vazias.
import { View } from 'react-native';
import type { ReactNode } from 'react';

function Vazio({ children }: { children?: ReactNode }) {
  return <View>{children}</View>;
}

export const Map = Vazio;
export const Camera = Vazio;
export const GeoJSONSource = Vazio;
export const RasterSource = Vazio;
export const Layer = Vazio;
export const UserLocation = Vazio;
export const Marker = Vazio;
