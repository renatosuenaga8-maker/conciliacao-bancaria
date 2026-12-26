// Mede a conciliação contra o gabarito, em todas as combinações de formato (extrato OFX, CSV e PDF x planilha XLSX e CSV)
// e nos dois modos: só regras (o que sobra iria para a IA) e regras + heurística de nomes (modo sem IA).
// Uso: node teste/avaliar.mjs <pasta-com-dados-e-gabarito> [prefixo-dos-arquivos]
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
const require = createRequire(import.meta.url);
const L = require('../js/leitura.js'), X = require('../js/xlsx-mini.js'), C = require('../js/conciliador.js');

const pasta = process.argv[2] || 'exemplos';
const arqs = fs.readdirSync(pasta);
const achar = (re) => { const a = arqs.find((n) => re.test(n)); if (!a) throw new Error(`Arquivo ${re} não encontrado em ${pasta}`); return path.join(pasta, a); };
const gab = JSON.parse(fs.readFileSync(path.join(pasta, 'gabarito.json'), 'utf8'));

async function lerPdf(arquivo) {
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(arquivo)), useSystemFonts: true }).promise;
  let linhas = [], desloc = 0;
  for (let p = 1; p <= pdf.numPages; p++) {
    const pg = await pdf.getPage(p), vp = pg.getViewport({ scale: 1 }), tc = await pg.getTextContent();
    linhas = linhas.concat(L.linhasDePdf(tc.items, vp.height, desloc)); desloc += vp.height;
  }
  return L.lerLinhasPdfExtrato(linhas);
}
const extratos = {
  OFX: () => L.lerOfx(fs.readFileSync(achar(/\.ofx$/i), 'latin1')),
  CSV: () => L.lerCsvExtrato(fs.readFileSync(achar(/^extrato.*\.csv$/i), 'utf8')),
  PDF: () => lerPdf(achar(/^extrato.*\.pdf$/i))
};
const planilhas = {
  XLSX: async () => L.lerPlanilha((await X.ler(fs.readFileSync(achar(/\.xlsx$/i)))).abas),
  CSV: () => L.lerPlanilha(arqs.filter((n) => /^planilha.*\.csv$/i.test(n)).sort().map((n) => ({ nome: n, linhas: L.lerCsv(fs.readFileSync(path.join(pasta, n), 'utf8')) })))
};

const chave = (m) => `${[...m.banco].sort().join('+')}=${[...(m.planilha || m.contas)].sort().join('+')}`;
const esperado = new Set(gab.conciliados.map(chave));
const viaIA = new Set(gab.conciliados.filter((m) => m.resolvido_por === 'ia').map(chave));
const pBanco = new Set(gab.so_no_banco.map((p) => p.banco)), pPlan = new Set(gab.so_na_planilha.map((p) => p.planilha));

const saida = []; let falhas = 0;
for (const [fe, le] of Object.entries(extratos)) for (const [fp, lp] of Object.entries(planilhas)) {
  const ex = await le(), contas = await lp();
  const ref = gab.extrato;
  const extratoOk = ex.lancamentos.length === ref.length && ex.lancamentos.every((l, i) => l.data === ref[i].data && l.valor === Math.round(Number(ref[i].valor) * 100));
  for (const modo of ['regras', 'regras+heuristica']) {
    const taxas = gab.loja && gab.loja.taxas && typeof gab.loja.taxas.debito === 'number' ? gab.loja.taxas : undefined;
    const r = C.conciliar(ex, contas, { heuristicas: modo !== 'regras', taxas });
    const feitos = new Set(r.conciliados.map(chave));
    const certos = [...feitos].filter((k) => esperado.has(k)), errados = [...feitos].filter((k) => !esperado.has(k));
    const faltando = [...esperado].filter((k) => !feitos.has(k));
    const sobraB = new Set(r.soNoBanco.map((p) => p.id)), sobraP = new Set(r.soNaPlanilha.map((p) => p.id));
    const pendCertas = [...pBanco].every((id) => sobraB.has(id)) && [...pPlan].every((id) => sobraP.has(id));
    // no modo só regras, o que falta deve ser exatamente o que o gabarito marca para a IA
    const faltaSoIA = faltando.every((k) => viaIA.has(k));
    const linha = { extrato: fe, planilha: fp, modo, extratoLidoCerto: extratoOk, saldoConfere: r.resumo.saldoConfere, ponteFecha: r.resumo.ponteFecha,
      paresCertos: `${certos.length}/${esperado.size}`, paresErrados: errados.length, pendenciasCertas: pendCertas,
      ...(modo === 'regras' ? { faltandoSaoDaIA: faltaSoIA } : {}), detalhesErrados: errados, detalhesFaltando: faltando };
    const ok = extratoOk && r.resumo.saldoConfere && r.resumo.ponteFecha && errados.length === 0 && (modo === 'regras' ? faltaSoIA : certos.length === esperado.size && pendCertas);
    if (!ok) falhas++;
    saida.push({ ok, ...linha });
  }
}
console.table(saida.map(({ detalhesErrados, detalhesFaltando, ...l }) => l));
for (const l of saida) if (!l.ok) console.log('FALHA', l.extrato, l.planilha, l.modo, 'errados:', l.detalhesErrados, 'faltando:', l.detalhesFaltando);
fs.writeFileSync(path.resolve('teste', process.env.SAIDA || `resultado-${path.basename(pasta)}.json`), JSON.stringify(saida, null, 1));
process.exitCode = falhas ? 1 : 0;
console.log(falhas ? `${falhas} combinações com problema` : 'Tudo certo em todas as combinações.');
