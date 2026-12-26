// Tira as telas do vídeo na demonstração real (1280x720), com o Claude simulado pelo gabarito, e guarda onde ficam os botões tocados.
import fs from 'node:fs';
import { abrir } from './abrir.mjs';

const OUT = '/home/user/video/quadros';
fs.mkdirSync(OUT, { recursive: true });
const { pagina, fechar } = await abrir({ largura: 1280, altura: 720, escala: 1 });
const gab = JSON.parse(fs.readFileSync('/home/user/conc/exemplos/gabarito.json', 'utf8'));
const resposta = { sugestoes: gab.conciliados.filter((m) => m.resolvido_por === 'ia').map((m) => ({ banco: m.banco, contas: m.planilha, tipo: m.tipo, explicacao: m.motivo })),
  pendencias: gab.so_no_banco.map((p) => ({ id: p.banco, motivo: p.motivo, acao: p.acao })) };
await pagina.evaluateOnNewDocument((r) => {
  localStorage.setItem('conciliacao-guia-visto', '1');
  window.claude = { use: async (n) => (n === 'sample' ? { json: async () => { await new Promise((ok) => setTimeout(ok, 200)); return r; } } : null) };
}, resposta);
await pagina.reload({ waitUntil: 'networkidle0' });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const mapa = {};
const caixa = async (sel) => pagina.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }, sel);
const tela = async (nome) => { await espera(250); await pagina.screenshot({ path: `${OUT}/${nome}.png` }); mapa[nome] = { arquivo: `${OUT}/${nome}.png` }; };
const inteira = async (nome) => { await espera(250); await pagina.screenshot({ path: `${OUT}/${nome}.png`, fullPage: true }); mapa[nome] = { arquivo: `${OUT}/${nome}.png`, inteira: true }; };
const ir = async (aba) => { await pagina.evaluate((a) => { location.hash = a; window.scrollTo(0, 0); }, aba); await espera(250); };

await tela('a-inicio');
mapa['a-inicio'].toque = await caixa('#btn-exemplos');
await pagina.click('#btn-exemplos');
await pagina.waitForFunction(() => document.querySelectorAll('#conc-tabela tbody tr').length > 0);
await ir('#enviar');
await tela('b-carregado');
mapa['b-carregado'].toque = await caixa('#btn-ia');
await pagina.click('#btn-ia');
await pagina.waitForFunction(() => /casou/.test(document.querySelector('#modo-ia-texto').textContent));
await ir('#enviar'); await tela('c-ia-pronta');
await ir('#revisar');
await tela('d-revisar');
mapa['d-revisar'].toque = await caixa('#rev-lista li button[data-acao="confirmar"]');
await pagina.click('#rev-lista li button[data-acao="confirmar"]');
await tela('e-revisar-depois');
await ir('#conciliados'); await inteira('f-conciliados');
await ir('#pendencias'); await inteira('g-pendencias');
await ir('#painel'); await inteira('h-painel');
mapa['h-painel'].toque = await caixa('#btn-excel');
const ponte = await pagina.evaluate(() => { const r = document.querySelector('#ponte').closest('.bloco').getBoundingClientRect(); return r.y + window.scrollY; });
mapa['h-painel'].ponteY = ponte;
fs.writeFileSync(`${OUT}/mapa.json`, JSON.stringify(mapa, null, 1));
await fechar();
console.log(Object.keys(mapa).join(' '));
