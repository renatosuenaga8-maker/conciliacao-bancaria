# Conciliação bancária com IA

![Conciliação bancária com IA: a ponte do saldo previsto ao saldo do banco e a aba Revisar no celular](docs/capa.png)

O extrato do banco e a planilha da empresa, lado a lado. A conciliação casa os lançamentos sozinha, explica a diferença do saldo no centavo e mostra só o que precisa de atenção.

- **Demonstração:** https://renatosuenaga8-maker.github.io/conciliacao-bancaria/ (toque em "Testar com os exemplos")
- **Página do projeto:** https://renatosuenaga8-maker.github.io/conciliacao-bancaria/projeto/
- **Vídeo (100 s, narrado, com legendas):** [docs/demo.mp4](docs/demo.mp4)

Projeto de demonstração com dados fictícios: a loja, o banco, a maquininha e os clientes foram inventados.

## O que faz

- Lê o extrato em **OFX, CSV ou PDF** e a planilha da loja em **Excel ou CSV** (contas a receber e a pagar), com colunas de nomes variados.
- Casa automaticamente: valor e data iguais; pagamento no dia útil seguinte; **depósitos do débito em lote**;
  **crédito e parcelas** já com a taxa da maquininha; **multa e juros** de boleto atrasado; **desconto** de pagamento antecipado.
- Casos que dependem de entender nomes vão para a **IA (Claude)**: dois valores iguais no mesmo dia, nome abreviado,
  **pagamento agrupado**, **parcial**, TED sem nome e **erro de digitação**. O código confere a matemática de cada sugestão
  antes de aceitá-la. Sem IA, uma heurística de semelhança de nomes faz esse papel.
- Explica cada pendência (tarifa, estorno de cartão, rendimento, venda não paga, lançamento duplicado, pagamento que não saiu)
  e fecha a **ponte do saldo**: do saldo previsto pela planilha ao saldo do banco, item por item.
- Exporta tudo para Excel: resumo, conciliados, pendências e extrato.

## As telas, em 5 passos

1. **Enviar:** o extrato e a planilha, ou os exemplos com um toque.
2. **Revisar:** os pares com alguma dúvida, com o motivo e a pergunta "Este par está certo?". O que está certo vai para Conciliados; o que for desfeito vai para Pendências.
3. **Conciliados:** o que bateu, com o jeito como casou.
4. **Pendências:** o que sobrou, com o motivo e o que fazer.
5. **Painel:** os números do mês, a ponte do saldo e o botão do Excel.

## Onde a IA roda

- **Demonstração pública (GitHub Pages):** sem IA. Os casos difíceis usam a semelhança de nomes, e a página avisa isso.
- **Dentro do Claude** (página aberta como artifact): a IA usa a conta Claude de quem está vendo.
- **Instalação própria:** o `servidor/` chama a API da Anthropic com a sua credencial, que nunca vai para o navegador.

Em qualquer modo, a conciliação roda no navegador e os arquivos não saem do computador de quem usa.
Só o resumo das pendências vai para a IA, quando ela está ligada.

## Precisão

- **Com a IA real, nos exemplos:** 31 de 31 conciliações certas, nenhuma errada e as 7 pendências apontadas certo.
- **Teste cego:** 250 meses gerados ao acaso (outra loja, outro banco, outros nomes, valores e taxas), cada um visto pela primeira vez:
  247 perfeitos, e 53.382 de 53.400 conciliações certas (99,97%), com regras e semelhança de nomes, sem IA.
- As regras sozinhas resolvem cerca de 83%; o resto é o trabalho da IA ou da semelhança de nomes.
- Os meses do teste são gerados com os mesmos tipos de caso; extratos reais podem trazer formatos que pedem ajuste. Detalhes em `teste/medicao.md`.

## Estrutura

| Pasta | Conteúdo |
|---|---|
| `index.html`, `css/`, `js/app.js` | as 5 telas e a exportação para Excel |
| `js/` | `leitura.js` (OFX, CSV, PDF, planilha), `xlsx-mini.js` (lê e grava Excel sem bibliotecas), `conciliador.js` (regras), `ia.js` (IA e conferência), `util.js` |
| `exemplos/` | extrato e planilha fictícios de uma loja de utilidades, com 19 casos difíceis, e o `gabarito.json` |
| `projeto/` | a página do projeto (as imagens e o vídeo ficam em `docs/`) |
| `teste/` | `avaliar.mjs` (mede contra o gabarito em 6 combinações de formato), `teste-ia.mjs`, `teste-telas.mjs` (telas num DOM simulado), `teste-cego.mjs` |
| `servidor/` | servidor opcional que guarda a chave da API da Anthropic |
| `ferramentas/` | geradores dos dados de exemplo e do teste cego, e os roteiros que tiram os prints e montam o vídeo |
| `docs/` | capa, telas, vídeo e legendas |

## Rodar

```
npm install
npm test                           # exemplos + testes da camada de IA + telas
node teste/teste-cego.mjs 1000 50  # 50 meses novos (precisa de python3 com openpyxl e reportlab)
npm start                          # servidor com IA (ANTHROPIC_API_KEY)
```
