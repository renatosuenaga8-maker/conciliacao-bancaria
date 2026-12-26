// Testa o encanamento da IA sem gastar créditos:
// 1) o pedido leva só o que sobrou das regras; 2) o código aceita sugestões certas e recusa as erradas;
// 3) com respostas montadas a partir do gabarito, o fluxo completo chega ao resultado certo;
// 4) o servidor monta o pedido à API no formato certo (fetch simulado).
// A qualidade das respostas do modelo de verdade é medida na demonstração publicada.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import Anthropic from '@anthropic-ai/sdk';
import { sugerirComClaude } from '../servidor/servidor.mjs';
const require = createRequire(import.meta.url);
const L = require('../js/leitura.js'), X = require('../js/xlsx-mini.js'), C = require('../js/conciliador.js'), IA = require('../js/ia.js');

const ex = L.lerOfx(fs.readFileSync('exemplos/extrato-banco-exemplo-dez2026.ofx', 'latin1'));
const contas = L.lerPlanilha((await X.ler(fs.readFileSync('exemplos/planilha-loja-dez2026.xlsx'))).abas);
const gab = JSON.parse(fs.readFileSync('exemplos/gabarito.json', 'utf8'));
let ok = 0; const teste = (nome, f) => { f(); ok++; console.log('ok -', nome); };

const base = C.conciliar(ex, contas, { heuristicas: false });
const pedido = IA.montarPedido(base, ex, contas);
const sobras = [...base.soNoBanco.map((p) => p.id), ...base.soNaPlanilha.map((p) => p.id)];
teste('pedido leva só o que sobrou', () => {
  for (const id of sobras) assert.ok(pedido.includes(`${id} |`), id);
  for (const m of base.conciliados) for (const id of m.banco) assert.ok(!pedido.includes(`${id} |`), `${id} já conciliado não devia ir`);
});

const doGab = gab.conciliados.filter((m) => m.resolvido_por === 'ia' && m.banco.every((b) => sobras.includes(b)))
  .map((m) => ({ banco: m.banco, contas: m.planilha, tipo: m.tipo, explicacao: m.motivo }));
teste('sugestões certas são aceitas', () => {
  const v = IA.validar({ sugestoes: doGab, pendencias: [] }, base, ex, contas);
  assert.equal(v.aceitas.length, doGab.length, JSON.stringify(v.recusadas));
});
teste('sugestões erradas são recusadas', () => {
  const ruins = [
    { banco: ['B22'], contas: ['R13'], tipo: 'agrupado', explicacao: 'soma não fecha' },
    { banco: ['B19'], contas: ['R13', 'R14'], tipo: 'agrupado', explicacao: 'saída com contas a receber' },
    { banco: ['B02'], contas: ['R19'], tipo: 'exato', explicacao: 'B02 já está conciliado' },
    { banco: ['B99'], contas: ['R19'], tipo: 'exato', explicacao: 'id inventado' },
    { banco: ['B18'], contas: ['R19'], tipo: 'parcial', explicacao: 'pagou mais do que a conta' },
    { banco: ['B16'], contas: ['P11'], tipo: 'divergencia', explicacao: 'valores muito diferentes' },
    { banco: ['B01'], contas: ['P11'], tipo: 'desconto', explicacao: 'desconto acima do limite' }
  ];
  const v = IA.validar({ sugestoes: ruins, pendencias: [] }, base, ex, contas);
  assert.equal(v.aceitas.length, 0, JSON.stringify(v.aceitas));
  assert.equal(v.recusadas.length, ruins.length);
});
teste('agrupado com outro nome de tipo vira agrupado quando a soma fecha', () => {
  const v = IA.validar({ sugestoes: [{ banco: ['B22'], contas: ['R13', 'R14'], tipo: 'exato', explicacao: 'duas faturas' }], pendencias: [] }, base, ex, contas);
  assert.equal(v.aceitas.length, 1); assert.equal(v.aceitas[0].tipo, 'agrupado');
});
teste('o mesmo id não é usado duas vezes', () => {
  const v = IA.validar({ sugestoes: [doGab[0], { ...doGab[0] }], pendencias: [] }, base, ex, contas);
  assert.equal(v.aceitas.length, 1);
});

const explic = gab.so_no_banco.map((p) => ({ id: p.banco, motivo: p.motivo, acao: p.acao }));
const r = await IA.conciliarComIA(ex, contas, {}, async (p) => { assert.equal(p, pedido); return { sugestoes: doGab, pendencias: explic }; });
teste('fluxo completo com IA chega ao gabarito', () => {
  const chave = (m) => `${[...m.banco].sort().join('+')}=${[...(m.planilha || m.contas)].sort().join('+')}`;
  const feitos = new Set(r.resultado.conciliados.map(chave)), esperado = new Set(gab.conciliados.map(chave));
  assert.deepEqual([...feitos].sort(), [...esperado].sort());
  assert.ok(r.resultado.resumo.ponteFecha && r.resultado.resumo.saldoConfere);
  assert.ok(r.resultado.conciliados.filter((m) => m.origem === 'ia').every((m) => m.status === 'sugestao'), 'sugestão da IA precisa de confirmação');
  assert.ok(r.resultado.soNoBanco.every((p) => p.motivoIA), 'explicações da IA anexadas');
});

let enviado = null;
const falsa = { id: 'msg_teste', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason: 'end_turn', stop_sequence: null,
  usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify({ sugestoes: doGab, pendencias: explic }) }] };
const cliente = new Anthropic({ apiKey: 'sk-teste', fetch: async (url, init) => { enviado = { url: String(url), corpo: JSON.parse(init.body) }; return new Response(JSON.stringify(falsa), { status: 200, headers: { 'content-type': 'application/json' } }); } });
const resp = await sugerirComClaude(pedido, { cliente });
teste('servidor monta o pedido à API no formato certo', () => {
  assert.match(enviado.url, /\/v1\/messages/);
  assert.equal(enviado.corpo.output_config.format.type, 'json_schema');
  assert.equal(enviado.corpo.messages[0].content, pedido);
  assert.equal(resp.sugestoes.length, doGab.length);
});
console.log(`${ok} testes passaram.`);

// ---------- respostas da IA que erram de propósito: o resultado final tem de continuar 31 de 31, 0 erradas, 7 de 7 pendências ----------
{
  const chave = (m) => `${[...m.banco].sort().join('+')}=${[...(m.planilha || m.contas)].sort().join('+')}`;
  const certo = new Set(gab.conciliados.map(chave));
  const medir = (r) => {
    const feitos = r.conciliados.map(chave);
    const sobraB = new Set(r.soNoBanco.map((p) => p.id)), sobraP = new Set(r.soNaPlanilha.map((p) => p.id));
    return { certas: feitos.filter((k) => certo.has(k)).length, erradas: feitos.filter((k) => !certo.has(k)).length,
      pend: gab.so_no_banco.filter((p) => sobraB.has(p.banco)).length + gab.so_na_planilha.filter((p) => sobraP.has(p.planilha)).length };
  };
  const sem = (lista, b) => lista.filter((s) => s.banco[0] !== b);
  const cenarios = {
    'resposta perfeita': doGab,
    'esquece o agrupado da Embalagens': sem(doGab, 'B19'),
    'esquece o agrupado da Padaria e chama o da Embalagens de exato': [...sem(sem(doGab, 'B22'), 'B19'), { banco: ['B19'], contas: ['P04', 'P05'], tipo: 'exato', explicacao: 'duas notas' }],
    'tenta casar as pendências': [...doGab,
      { banco: ['B01'], contas: ['P11'], tipo: 'divergencia', explicacao: 'tarifa com a gráfica' },
      { banco: ['B35'], contas: ['R18'], tipo: 'parcial', explicacao: 'rendimento como parcial' },
      { banco: ['B33'], contas: ['R19'], tipo: 'exato', explicacao: 'estorno com o Roberto' },
      { banco: ['B21'], contas: ['R19'], tipo: 'parcial', explicacao: 'tarifa como parcial' }],
    'troca os nomes no empate': [...sem(sem(doGab, 'B05'), 'B06'), { banco: ['B05'], contas: ['R04'], tipo: 'empate_valor', explicacao: 'trocado' }, { banco: ['B06'], contas: ['R03'], tipo: 'empate_valor', explicacao: 'trocado' }],
    'junta todas as pendências num pagamento só': [...doGab, { banco: ['B01', 'B21', 'B33', 'B35'], contas: ['R18', 'R19', 'P11'], tipo: 'agrupado', explicacao: 'tudo junto' }],
    'escola paga a conta do Roberto': [...sem(doGab, 'B18'), { banco: ['B18'], contas: ['R19'], tipo: 'divergencia', explicacao: 'errado' }],
    'resposta vazia': [],
  };
  for (const [nome, sugestoes] of Object.entries(cenarios)) {
    const r = await IA.conciliarComIA(ex, contas, {}, async () => ({ sugestoes, pendencias: [] }));
    const m = medir(r.resultado);
    teste(`IA ${nome}: ${m.certas} de 31, ${m.erradas} erradas, ${m.pend} de 7 pendências`, () => {
      assert.deepEqual(m, { certas: 31, erradas: 0, pend: 7 });
      assert.ok(r.resultado.resumo.ponteFecha);
    });
  }
}
console.log(`${ok} testes passaram no total.`);
