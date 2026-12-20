// Ponto (0,0) é campo de localização vazio, não lugar. Até a correção do app
// (galeria.ts), a foto importada da galeria do Android sem GPS subia com 0,0 e
// procedência `exif`: seis fotos de Paragominas de 01/09 estão assim no banco.
// O registro fica intocado, por ser evidência; a web não desenha, não enquadra
// e não leva esse ponto para o relatório.
export type Geo = { type?: string; coordinates?: [number, number] } | null | undefined

export function ehPontoNulo(g: Geo): boolean {
  return g?.type === 'Point' && !!g.coordinates && g.coordinates[0] === 0 && g.coordinates[1] === 0
}

export function pontoDe(g: Geo): [number, number] | null {
  return g?.type === 'Point' && g.coordinates && !ehPontoNulo(g) ? g.coordinates : null
}
