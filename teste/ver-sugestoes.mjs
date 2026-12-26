// Mostra os textos de aviso e quais pares ficam como sugestão nos exemplos (sem IA e com a IA simulada).
import { JSDOM } from 'jsdom';
import fs from 'node:fs';
import path from 'node:path';
const html = fs.readFileSync('index.html', 'utf8').replace(/<link[^>]+fonts[^>]*>/g, '');
const espera = (ms = 50) => new Promise((r) => setTimeout(r, ms));
const fetchLocal = async (url) => {
  const f = path.join(path.resolve('.'), decodeURIComponent(new URL(url, 'http://localhost/').pathname));
  if (!fs.existsSync(f)) return { ok: false, status: 404 };
  const buf = fs.readFileSync(f);
  return { ok: true, status: 200, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
};
const gab = JSON.parse(fs.readFileSync('exemplos/gabarito.json', 'utf8'));
for (const comIA of [false, true]) {
  const w = new JSDOM(html, { url: 'http://localhost/index.html', runScripts: 'outside-only', pretendToBeVisual: true }).window;
  Object.assign(w, { fetch: fetchLocal, TextDecoder, TextEncoder, DecompressionStream, Response, Blob });
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  if (comIA) w.claude = { use: async (n) => (n === 'sample' ? { json: async () => ({ sugestoes: gab.conciliados.filter((m) => m.resolvido_por === 'ia').map((m) => ({ banco: m.banco, contas: m.planilha, tipo: m.tipo, explicacao: m.motivo })), pendencias: [] }) } : null) };
  for (const s of ['util', 'xlsx-mini', 'leitura', 'conciliador', 'ia', 'app']) w.eval(fs.readFileSync(`js/${s}.js`, 'utf8'));
  await espera();
  w.document.querySelector('#btn-exemplos').click();
  for (let i = 0; i < 60 && !w.document.querySelectorAll('#conc-tabela tbody tr').length; i++) await espera();
  if (comIA) { w.document.querySelector('#btn-ia-pend').click(); for (let i = 0; i < 60 && !/casou/.test(w.document.querySelector('#modo-ia-texto').textContent); i++) await espera(); }
  console.log(comIA ? '--- com IA' : '--- sem IA');
  console.log('status:', w.document.querySelector('#modo-ia-texto').textContent);
  console.log('resumo:', w.document.querySelector('#conc-resumo').textContent.replace(/\s+/g, ' '));
  for (const tr of w.document.querySelectorAll('#rev-lista li')) console.log(' ', tr.querySelector('.m').textContent.replace(/\s+/g, ' '));
}
