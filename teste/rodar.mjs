// Rodada rápida: concilia os exemplos e mostra o resultado.
import { createRequire } from 'node:module'; import fs from 'node:fs';
const require = createRequire(import.meta.url);
const L = require('../js/leitura.js'), X = require('../js/xlsx-mini.js'), C = require('../js/conciliador.js'), U = require('../js/util.js');
const D = process.argv[2] || 'exemplos/';
const ex = L.lerOfx(fs.readFileSync(D + 'extrato-banco-exemplo-dez2026.ofx', 'latin1'));
const contas = L.lerPlanilha((await X.ler(fs.readFileSync(D + 'planilha-loja-dez2026.xlsx'))).abas);
const r = C.conciliar(ex, contas, { heuristicas: process.argv[3] !== 'sem' });
for (const m of r.conciliados) console.log(m.status.padEnd(10), m.tipo.padEnd(14), m.banco.join('+').padEnd(8), m.contas.join('+').padEnd(12), U.reais(m.diferenca).padStart(11), m.detalhe);
console.log('--- só no banco'); for (const p of r.soNoBanco) console.log(p.id, p.grupo, '|', p.motivo);
console.log('--- só na planilha'); for (const p of r.soNaPlanilha) console.log(p.id, p.situacao, '|', p.motivo);
console.log('--- parciais', JSON.stringify(r.parciais), '\n--- futuras', JSON.stringify(r.parcelasFuturas), '\n--- a vencer', JSON.stringify(r.aVencer));
console.log(JSON.stringify(r.resumo, null, 1));
