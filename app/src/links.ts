// Endereços que o aplicativo abre no navegador do sistema.
// O domínio vem de `enderecos.ts` (EXPO_PUBLIC_SITE, ou o padrão de lá).
//
// ⚠ A política de privacidade precisa estar achável DENTRO do aplicativo, e
// não só no campo da ficha da Play. A política de dados do usuário do Google
// cobra os dois lugares de todo aplicativo que toca dado pessoal ou sensível,
// e este toca cinco: localização precisa, câmera, fotos, microfone e o e-mail
// de quem entra. Sem o link no aplicativo, a revisão da trilha de teste pode
// barrar, e o motivo chega dias depois.
//
// O endereço é o domínio próprio, não um apelido `*.vercel.app`: ele é o que
// sobrevive a troca de hospedagem, e o link vive dentro de aparelhos que podem
// passar meses sem atualizar. Se um dia o endereço mudar, o conserto é um
// redirect daqui para lá, do lado da web, e nenhum aparelho precisa atualizar.
// A página é servida por `web/public/privacidade.html`.
import { SITE } from './enderecos';

export const POLITICA_DE_PRIVACIDADE = `${SITE}/privacidade`;

// Os termos de uso seguem a mesma regra do endereço. Quem entra concorda com
// eles pela frase do login, e os relê no cartão "Sobre" dos Ajustes.
// A página é servida por `web/public/termos.html`.
export const TERMOS_DE_USO = `${SITE}/termos`;

// O manual de uso (Flávio, 04/12/2026): item "Ajuda" do menu lateral e o link
// "Veja como usar" da lista vazia. Mesma regra do endereço próprio.
// A página é servida por `web/public/ajuda.html` (regra `/ajuda` no vercel.json).
export const AJUDA = `${SITE}/ajuda`;
