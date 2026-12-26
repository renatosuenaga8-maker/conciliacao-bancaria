// Percorre a demonstração como a pessoa faz (exemplos, análise com o Claude simulado pelo gabarito) e tira prints de cada aba.
// Uso: node fluxo.mjs <pasta> [celular|computador]
import fs from 'node:fs';
import { abrir } from './abrir.mjs';

const pasta = process.argv[2] || '/home/user/navegador/prints';
const modo = process.argv[3] || 'celular';
fs.mkdirSync(pasta, { recursive: true });
const tam = modo === 'celular' ? { largura: 390, altura: 844, escala: 2, celular: true } : { largura: 1280, altura: 800, escala: 1 };
const { pagina, fechar } = await abrir(tam);
const gab = JSON.parse(fs.readFileSync('/home/user/conc/exemplos/gabarito.json', 'utf8'));
const resposta = { sugestoes: gab.conciliados.filter((m) => m.resolvido_por === 'ia').map((m) => ({ banco: m.banco, contas: m.planilha, tipo: m.tipo, explicacao: m.motivo })),
  pendencias: gab.so_no_banco.map((p) => ({ id: p.banco, motivo: p.motivo, acao: p.acao })) };
await pagina.evaluateOnNewDocument((r) => { window.claude = { use: async (n) => (n === 'sample' ? { json: async () => { await new Promise((ok) => setTimeout(ok, 300)); return r; } } : null) }; }, resposta);
await pagina.reload({ waitUntil: 'networkidle0' });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const print = async (nome, inteiro = false) => { await espera(250); await pagina.screenshot({ path: `${pasta}/${nome}.png`, fullPage: inteiro }); };
const ir = async (aba) => { await pagina.evaluate((a) => { location.hash = a; window.scrollTo(0, 0); }, aba); await espera(200); };

await print('01-abertura');
await pagina.click('#btn-exemplos');
await pagina.waitForFunction(() => document.querySelectorAll('#conc-tabela tbody tr').length > 0);
await ir('#revisar'); await print('02-revisar-sem-ia', true);
await ir('#enviar'); await pagina.evaluate(() => window.scrollTo(0, 0)); await print('03-enviar-carregado');
await pagina.click('#btn-ia');
await pagina.waitForFunction(() => /casou/.test(document.querySelector('#modo-ia-texto').textContent));
await espera(300);
await print('04-revisar-com-ia');
await print('04b-revisar-com-ia-inteiro', true);
await ir('#conciliados'); await print('05-conciliados', true);
await ir('#pendencias'); await print('06-pendencias', true);
await ir('#painel'); await print('07-painel', true);
await ir('#revisar'); await pagina.click('#rev-lista button[data-acao="confirmar"]'); await print('08-revisar-um-confirmado');
await pagina.click('#btn-todos-certos'); await print('09-revisar-tudo');
await ir('#painel'); await print('10-painel-depois', true);
await fechar();
console.log('prints em', pasta);
