# Medição da precisão (26/12/2026)

## Exemplos da loja (dezembro de 2026)

35 lançamentos no banco, 41 contas na planilha, 31 conciliações e 7 pendências no gabarito.

| Leitura | Só regras | Regras + semelhança de nomes |
|---|---|---|
| Extrato OFX, CSV ou PDF x planilha Excel ou CSV (6 combinações) | 25 de 31 em todas; as 6 que faltam são exatamente os casos marcados para a IA | 31 de 31 em todas, nenhuma errada, 7 de 7 pendências |

Saldo do extrato e ponte do saldo fecham no centavo nas 6 combinações.

## Teste cego: meses novos, gerados ao acaso

Cada mês tem outra loja, outro banco (outro jeito de escrever o histórico, nomes abreviados ou cortados), outros valores e outras taxas,
com os mesmos tipos de caso difícil. Cada mês é lido nas 6 combinações de formato.

| Lote (sementes) | Situação | Meses perfeitos na primeira vez | Conciliações certas | Erradas |
|---|---|---|---|---|
| 1 a 20 | usados para ajustar as regras | não conta | não conta | não conta |
| 21 a 70 | primeira vez | 49 de 50 (1 pendência errada: conta vencendo depois do último lançamento; corrigido) | 100% | 0 |
| 71 a 120 | primeira vez | 50 de 50 | 100% | 0 |
| 1000 a 1049 | primeira vez | 50 de 50 | 100% | 0 |
| 2000 a 2049 | primeira vez | 48 de 50 (empresas de nomes parecidos casadas como multa ou desconto; corrigido) | 99,8% | 2 por formato |
| 3000 a 3049 | primeira vez, depois das correções | 50 de 50 | 100% | 0 |

Somando os 250 meses vistos pela primeira vez: 247 perfeitos, e 53.382 de 53.400 conciliações certas (99,97%).
As regras sozinhas resolvem cerca de 83% das conciliações; o resto são os casos de nomes, que vão para a IA ou, sem IA, para a semelhança de nomes.

Limite honesto: os meses do teste são gerados com os mesmos tipos de caso. Extratos reais podem trazer formatos e situações que pedem ajuste.

## IA

- O encaixe da IA é testado com respostas simuladas (teste/teste-ia.mjs e teste/teste-telas.mjs): o código aceita as sugestões certas,
  recusa as erradas (soma que não fecha, id inventado ou já usado, entrada misturada com saída, parcial maior que a conta, desconto acima do limite).
- O modelo de verdade roda dentro do Claude (botão "Analisar com o Claude"); a própria página compara o resultado com o gabarito no painel
  "Precisão nos exemplos".

Para refazer: `npm test` e `node teste/teste-cego.mjs <semente> 50`.

## IA real (Claude), rodada real na prévia em 26/12/2026

31 de 31 conciliações certas, 0 erradas, 7 de 7 casos difíceis, 7 de 7 pendências apontadas certo.
A IA acertou 6 dos 7 casos difíceis; o sétimo (TED sem nome, achada pelo número do documento) as regras já tinham casado.
