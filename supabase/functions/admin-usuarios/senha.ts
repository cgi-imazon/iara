// Senha PROVISÓRIA: a que a coordenação gera para conta nova ou "nova senha".
//
// Fácil de ditar ao telefone e de guardar por um dia: duas palavras curtas do
// português e um algarismo no meio, com a primeira letra maiúscula, 8
// caracteres no total (Flor7rio, Sol4caju). Ela é fraca de propósito, e só é
// aceitável porque vale UMA vez e por 24 horas: no primeiro acesso a pessoa
// cria a própria, e enquanto não cria, a 0128 não deixa a sessão ver nada.
//
// ⚠ ÓRGÃO PÚBLICO: nenhuma combinação pode virar gafe. Por isso as palavras
// vêm de uma lista FECHADA, escolhida à mão (natureza, objetos, cores, sem
// gíria de duplo sentido), e cada senha ainda passa pela lista de proibidas
// antes de sair. O algarismo no meio impede que o fim de uma palavra e o
// começo da outra formem uma terceira. Palavra nova entra nas listas com o
// teste (`senha.test.ts`) passando.
//
// Sem palavras com acento ou cedilha (teclado do celular, ditado) e sem
// começar por i, l ou o, que em maiúscula se confundem com l, 1 e 0. Os
// algarismos vão de 2 a 9 pelo mesmo motivo.

export const PALAVRAS_4 = [
  'alce', 'anil', 'aipo', 'azul', 'bege', 'bolo', 'bote', 'boto', 'bule', 'caju',
  'casa', 'cais', 'copo', 'cubo', 'cume', 'dado', 'data', 'doce', 'duna', 'figo',
  'flor', 'foca', 'gato', 'gelo', 'gota', 'guia', 'hora', 'jaca', 'jogo', 'mapa',
  'mata', 'mesa', 'muro', 'nave', 'neve', 'nota', 'pena', 'pera', 'pipa', 'raio',
  'raiz', 'rede', 'remo', 'rena', 'roda', 'rosa', 'rota', 'rumo', 'seta', 'selo',
  'sino', 'sopa', 'suco', 'tatu', 'tela', 'teto', 'toca', 'trem', 'urso', 'vale',
  'vela', 'vila',
] as const

export const PALAVRAS_3 = [
  'aro', 'asa', 'ave', 'bem', 'boi', 'cor', 'dia', 'dom', 'elo', 'ema',
  'fio', 'giz', 'gol', 'mar', 'mel', 'nau', 'paz', 'pia', 'rei', 'rio',
  'rua', 'sal', 'sim', 'sol', 'som', 'sul', 'tom', 'uva', 'voz',
] as const

// Conferida contra a senha inteira, em minúsculas e sem o algarismo, e contra
// cada palavra. Termo curto demais para procurar por dentro (cu, pt) vale só
// como palavra inteira.
export const PROIBIDAS_INTEIRAS = ['cu', 'pt', 'pau', 'cus', 'ku', 'pq', 'fdp', 'vtnc', 'gay', 'gey']

export const PROIBIDAS = [
  // palavrões e sexo
  'porra', 'caralh', 'buceta', 'boceta', 'xoxot', 'xota', 'xereca', 'piroc', 'pica', 'pinto',
  'rola', 'foda', 'fode', 'puta', 'puto', 'merda', 'bosta', 'cuzao', 'punhet', 'siriric',
  'gozo', 'goza', 'teta', 'peito', 'bunda', 'rabo', 'cona', 'chupa', 'mama', 'saco',
  'bago', 'culhao', 'escrot', 'broxa', 'corno', 'tesao', 'sexo', 'pelad', 'nabo', 'vaso',
  'coco', 'mijo', 'peido', 'cagar', 'caga', 'xixi',
  // insultos e preconceito
  'viado', 'veado', 'bicha', 'sapatao', 'traveco', 'otario', 'idiota', 'imbecil', 'burro', 'anta',
  'vaca', 'cadela', 'piranha', 'vagabund', 'macaco', 'crioul', 'nego', 'mulato', 'gorda', 'feio',
  'rato', 'pato', 'besta', 'lixo', 'verme', 'porco',
  // política, religião, crime, violência, drogas
  'lula', 'bolso', 'petista', 'golpe', 'nazi', 'hitler', 'deus', 'jesus', 'cristo', 'diabo',
  'capeta', 'satan', 'macumba', 'morte', 'morto', 'matar', 'mato', 'tiro', 'bala', 'arma',
  'faca', 'bomba', 'crack', 'droga', 'coca', 'maconha', 'erva', 'cana', 'pinga', 'vinho',
  'preso', 'roubo', 'propina', 'multa', 'fiscal',
] as const

export function contemProibida(senha: string): boolean {
  const texto = senha.toLowerCase()
  const palavras = texto.split(/[0-9]+/).filter(Boolean)
  if (palavras.some((p) => (PROIBIDAS_INTEIRAS as readonly string[]).includes(p))) return true
  const corrido = palavras.join('')
  return PROIBIDAS.some((t) => corrido.includes(t) || palavras.some((p) => p.includes(t)))
}

// `sorteio(n)` devolve um inteiro em [0, n). Em produção vem do
// crypto.getRandomValues; nos testes, de uma sequência fixa.
export function gerarSenhaProvisoria(sorteio: (n: number) => number = sortearSeguro): string {
  for (let tentativa = 0; tentativa < 50; tentativa++) {
    const quatroPrimeiro = sorteio(2) === 0
    const p4 = PALAVRAS_4[sorteio(PALAVRAS_4.length)]
    const p3 = PALAVRAS_3[sorteio(PALAVRAS_3.length)]
    const digito = String(2 + sorteio(8))
    const [a, b] = quatroPrimeiro ? [p4, p3] : [p3, p4]
    const senha = a[0].toUpperCase() + a.slice(1) + digito + b
    if (!contemProibida(senha)) return senha
  }
  throw new Error('não achou senha provisória sem palavra proibida')
}

function sortearSeguro(n: number): number {
  // Rejeição para não enviesar: descarta o resto que não divide 2^32.
  const limite = Math.floor(0x1_0000_0000 / n) * n
  const caixa = new Uint32Array(1)
  for (;;) {
    crypto.getRandomValues(caixa)
    if (caixa[0] < limite) return caixa[0] % n
  }
}

// Regra da senha DEFINITIVA, a que a pessoa cria: a mesma que a tela cobra.
export function senhaDefinitivaValida(senha: string): string | null {
  if (senha.length < 8) return 'a senha precisa ter pelo menos 8 caracteres'
  if (!/[a-z]/.test(senha) || !/[A-Z]/.test(senha) || !/[0-9]/.test(senha))
    return 'a senha precisa ter letra maiúscula, letra minúscula e número'
  return null
}

export const VALIDADE_PROVISORIA_HORAS = 24
