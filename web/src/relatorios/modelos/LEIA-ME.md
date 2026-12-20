# Modelos fixos de relatório, um por secretaria

Cada secretaria tem o seu papel, **recriado à mão e fiel** ao documento oficial, e o que a tela
mostra é idêntico em estrutura ao papel. O molde é o papel SEM o caso: texto fixo verbatim, o que
muda de caso para caso vira slot.

Onde mora cada coisa:

- `exemplo.ts`: o papel de uma secretaria fictícia. É o ponto de partida para recriar o seu.
- `municipios/`: os papéis das secretarias desta instalação e o registro deles
  (`municipios/index.ts`: quais modelos existem e qual código IBGE usa qual). É a única pasta que
  muda de uma instalação para outra.
- o resto desta pasta: o formato, igual para todo modelo.

## O formato

| Arquivo | O que é |
|---|---|
| `tipos.ts` | a forma de um modelo: página, estilos, cabeçalho, rodapé, corpo em blocos, slots |
| `construir.ts` | atalhos (`p`, `n`, `t`, `slot`, `celula`, `linha`, `twips`, `emu`) |
| `exemplo.ts` | o modelo de exemplo, de uma secretaria fictícia |
| `municipios/` | os modelos das secretarias desta instalação, os dados fictícios e os testes deles |
| `recursos.ts` | demonstração dos recursos do formato: forma, moldura de página, caixa que atravessa página, lista repetida, hachura, grade de fotos com borda e recorte, índice em texto fixo, cabeçalho em tabela com "Página X de Y" |
| `dados.ts` | o que o aplicativo sabe (`CHAVES_APP`), com a origem, e a regra fixa de várias ocorrências |
| `formatos.ts` | como cada papel escreve o dado ("09h:15min", `03° 12' 40.93"`, "RFA-025/2026") |
| `resolver.ts` | decide UMA vez o texto de cada slot (manual, aplicativo, padrão, IA, lacuna) |
| `leiaute.ts` | modelo + slots resolvidos = lista de itens; é o que a tela e o .docx desenham |
| `Papel.tsx` | a tela: páginas A4 em pt, paginação medida, lacuna clicável |
| `gerar-docx.ts` | o .docx (JSZip + XML), com cabeçalho e rodapé reais |
| `prompt.ts` | o pedido de redação de cada seção de prosa, com o guia do redator |
| `modelos.test.ts` | gera o .docx de todo modelo e confere estrutura e concordância com a tela |
| `Previa.tsx` + `web/previa-modelos.html` | prévia sem banco: `npm run dev` e `/previa-modelos.html?modelo=exemplo&dados=vazio` |

**Unidade única: pt.** Twip (Word) é pt x 20, EMU é pt x 12700. Medida tirada do XML se converte
com `twips()` e `emu()` e fica comentada ao lado com o valor original. Medida tirada de
digitalização (PDF), em mm: `mm * 72 / 25,4`.

**Os cinco tipos de slot:** `campo_app` (código preenche, sem IA, a partir de `CHAVES_APP`),
`prosa` (IA redige com o guia do redator e cita os fatos), `fotos`, `escritorio` (lacuna visível,
pode ter `sugestoes` de um clique e ser `lista` de itens) e `fixo` (texto padrão editável).
`emBranco` é para campo que o papel original deixa vazio.

## Como acrescentar um município

1. Junte o documento oficial da secretaria (o .docx, de preferência; se for só papel, a
   digitalização) e a autorização para usar o brasão e o logo no relatório.
2. Copie os logos para `web/public/modelos/<municipio>/` (PNG; marca d'água já desbotada, porque
   o LibreOffice ignora a transparência `alphaModFix` que o Word respeita).
3. Copie `exemplo.ts` para `municipios/<municipio>.ts` e recrie nele o papel: página, estilos,
   cabeçalho, rodapé, corpo, slots. Texto fixo VERBATIM, inclusive com os erros de grafia do
   original; defeito de digitalização não se copia.
4. Formato novo de data, hora ou coordenada vai em `formatos.ts`; dado novo do aplicativo vai em
   `CHAVES_APP` (`tipos.ts`), em `dados.ts`, com a origem, e em `COMO_FATO` (`prompt.ts`).
5. Prosa: `guia` com exemplos do original **anonimizados por substituição** (nomes, CPF, lugares,
   datas e números trocados por fictícios plausíveis; nunca tarja).
6. Registre em `municipios/index.ts` (o modelo e o código IBGE do município). O teste passa a
   gerar o .docx dele sozinho.
7. Confira: `npx tsc -b`, `npm test` e a prévia (`/previa-modelos.html?modelo=<municipio>`).

Recursos do formato e o papel que os pediu (os papéis do piloto, que ficam fora da cópia pública):

| Papel | Recurso |
|---|---|
| Paragominas: cabeçalho em tabela 3x2 com bordas 1,5/0,5 e "Página X de Y" | `cabecalho` com `tabela`, `mesclarV`, bordas por lado, `{ campo: 'pagina' }` (no .docx, campo complexo `fldChar`: no `fldSimple` o LibreOffice ignora o formato do trecho) |
| Paragominas: seções em caixa que atravessa página | bloco `caixa` (borda de parágrafo do Word; na tela, moldura aberta na quebra), com `afastamentoV` (a caixa do Word tem 4 pt dos lados e 1 pt em cima e embaixo) |
| Paragominas: quadro de Resultados que não se parte | `tabela` com `span`, duas linhas de texto por célula e `inteira` (Word: manter com o próximo; tela: vai inteira para a página seguinte) |
| Paragominas: textos que só valem sem vistoria em campo (validação remota, "informações remotas") | `condicao: { slot, quando: 'tem_texto' \| 'em_branco' }` no bloco de parágrafo ou no slot; o slot `vistoria` (`vistoria_em_campo`, `emBranco`) diz se houve foto de campo |
| Paragominas: "Figura 1. Mapa de localização" EM CIMA do mapa | `Figura.legendaAcima` |
| Paragominas: um membro da equipe por linha, nome em negrito | pedaço com `quebra` (vira `<w:br/>`) |
| Paragominas: área e imóvel em negrito, citação em itálico dentro do texto redigido | marcas `**negrito**` e `*itálico*` na prosa (`marcasDaProsa` em `leiaute.ts`); o guia pede as marcas |
| Paragominas: número, série e valor do auto e do termo | lidos da foto do papel: `Contexto.leituras` (as `Leituras` da razão) alimenta `auto_serie`, `auto_valor`, `termo_serie`, `area_autuada`, `area_embargada`, `data_autuacao` e o número em `autos_de_infracao`; sem leitura, série e valor ficam lacuna (nada se calcula) |
| Ulianópolis: moldura arredondada, faixa azul e vermelha no rodapé | `forma` com `raio`, `fundo: { faixas }` e `paragrafos` dentro |
| Ulianópolis: barras de título sombreadas, índice fixo | `fundo` e `bordas` no parágrafo; `tabs` com `guia: 'pontos'` |
| Ulianópolis: multa (parágrafos e tabela) | slot com `lista`, bloco `repetir` e `LinhaTabela.repetir`; `cor` nos trechos |
| Ulianópolis: grades 2 x 3 de paisagem e 3 x 3 de retrato | dois blocos `fotos` do mesmo slot com `orientacao` |
| Ulianópolis: a 1ª tipificação na linha da abertura, as outras em parágrafo próprio | `Repetir.primeiro`: blocos só do primeiro item |
| Ulianópolis: artigo, tipificação e valor por hectare pelo artigo; valor = por hectare x área; extenso; TOTAL e "Art. 66 e Art. 52 do Decreto ..., e ..." | campo de lista com `catalogo` e com `calculado: { campos, formato, de }`; slot com `calculado: { lista, campo, formato, de }` (resolvido em `resolver()`, depois dos outros). O que a pessoa escreve ganha da conta; item em lacuna deixa a conta em lacuna |
| Ulianópolis: o mapa da análise temporal numa página sem título nem legenda | `Figura` sem `legenda` (e sem `numero`) |
| Ulianópolis: "manhã", "9:30hr", `03°41'12,07" S`, "01 (uma) propriedade, sendo ela", "[ X ]" | chave `turnos` (do 1º ao último registro) e os formatadores `turnos`, `hora_hr`, `latitude_gms_virgula`, `qtd_propriedades`, `caixas_sim_nao`, `reais`, `soma_reais`, `produto_reais`, `extenso_reais`, `artigos_por_decreto` |
| Ulianópolis: moldura vazia ou com o brasão | o modelo é `modeloUlianopolis({ brasaoNaMoldura })`; o registro leva a vazia, a prévia mostra as duas (`?modelo=ulianopolis-brasao`) |
| Altamira: marca d'água, filete em degradê | `marcaDagua`; `forma` com `fundo: { degrade }` |
| Altamira: grade 2 x 3 com borda, foto recortada, Figura a partir de 2 | `fotos` com `grade`, `alturaLinha`, `ajuste: 'cobrir'`, `numeroInicial`; a grade centrada e mais larga que a área útil sai com `x` negativo (avança igual sobre as duas margens) |
| Altamira: nome em negrito e cargo regular na equipe, dia e mês em negrito no fecho, autos em negrito com "e" regular | formatador que devolve **pedaços** (`Pedaco[]` em `formatos.ts`: `b` liga ou desliga o negrito, `lacuna` marca o que falta dentro do valor, como "[cargo]") |
| Altamira: "Art. **241**, Inciso **I**, da Lei ..., e disposto no Art. **240** ..." | trecho `{ lista, trechos, separador, ultimo, ordenar }`: lista do escritório repetida DENTRO da linha |
| Altamira: citação da lei em ordem crescente, texto verbatim por artigo | `repetir` com `ordenar` (número e romano em ordem numérica) e campo de lista com `catalogo` (chave fora do catálogo vira lacuna, nunca redação) |
| Altamira: legenda fixa "Área da propriedade objeto de infração." | `Legenda.padrao`: foto sem descrição usa a fórmula do papel |

O carimbo desenhado sobre a foto (Altamira) é passo ANTES do modelo: a foto entra já carimbada em
`FotoEntrada`.

## A régua de fidelidade

- **Medida do original, não estimada.** Do XML quando há .docx; da spec quando é digitalização.
- **Tela e arquivo dizem o mesmo:** o teste compara o texto, parágrafo a parágrafo, do .docx com o
  de `leiaute.ts`. Ninguém decide conteúdo no desenho.
- **Comparar imagem com imagem**, na mesma escala (90 ppp): o original, a tela (Chrome sem janela
  na prévia) e o .docx (LibreOffice, depois `pdftoppm`). A quebra declarada é a mesma nos três; a
  automática pode cair uma linha antes ou depois conforme a fonte instalada.
- **Detalhes que já custaram:** o Word encolhe o espaço entre palavras até 20% na linha
  justificada (a tela imita); o fio de tabela não pode arredondar para 1 pixel (a tela usa sombra);
  o espaço antes some no topo de página aberta por quebra automática; linha vazia antes de uma
  quebra de página pode abrir página em branco; borda declarada na própria célula sai inteira na
  tela mesmo no meio da tabela (a amostra vazada da legenda de Ulianópolis); o pontilhado da
  tabulação na tela é traço de 1 px (o ponto de 0,6 px sumia em metade das linhas do índice).
