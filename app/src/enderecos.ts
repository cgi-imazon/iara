// Endereço da web pública deste aplicativo: as páginas de privacidade, termos
// e ajuda (`links.ts`) e os brasões dos órgãos (`mapa/recorte.ts`) moram nele.
//
// Defina EXPO_PUBLIC_SITE (ver app/.env.exemplo) com o endereço onde a sua
// web está publicada, sem barra no fim. Ela é embutida no build.
// ⚠ A Google Play exige o link da política de privacidade dentro do
// aplicativo: sem EXPO_PUBLIC_SITE, os links abrem o endereço de exemplo
// abaixo, que não é seu. Defina antes de publicar.
export const SITE = (process.env.EXPO_PUBLIC_SITE || 'https://example.org').replace(/\/+$/, '');
