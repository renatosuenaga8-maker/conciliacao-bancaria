// Teste das telas num DOM simulado (jsdom): carrega os exemplos, confere as quatro telas, confirma uma sugestão,
// concilia à mão, desfaz um par e baixa o Excel, lendo o arquivo de volta.
import { JSDOM } from 'jsdom';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const X = require('../js/xlsx-mini.js');

const raiz = path.resolve('.');
const html = fs.readFileSync('index.html', 'utf8').replace(/<link[^>]+fonts[^>]*>/g, '');
const dom = new JSDOM(html, { url: 'http://localhost/index.html', runScripts: 'outside-only', pretendToBeVisual: true });
const w = dom.window;
let baixado = null;
w.fetch = async (url) => {
  const u = new URL(url, 'http://localhost/');
  const f = path.join(raiz, decodeURIComponent(u.pathname));
  if (!fs.existsSync(f)) return { ok: false, status: 404, json: async () => ({}) };
  const buf = fs.readFileSync(f);
  return { ok: true, status: 200, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), json: async () => JSON.parse(buf) };
};
w.TextDecoder = TextDecoder; w.TextEncoder = TextEncoder; w.DecompressionStream = DecompressionStream; w.Response = Response; w.Blob = Blob;
w.URL.createObjectURL = (b) => { baixado = b; return 'blob:teste'; }; w.URL.revokeObjectURL = () => {};
w.HTMLAnchorElement.prototype.click = function () {}; // download simulado
w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
for (const s of ['util', 'xlsx-mini', 'leitura', 'conciliador', 'ia', 'app']) w.eval(fs.readFileSync(`js/${s}.js`, 'utf8'));
const $ = (s) => w.document.querySelector(s), $$ = (s) => [...w.document.querySelectorAll(s)];
const espera = (ms = 50) => new Promise((r) => setTimeout(r, ms));
let ok = 0; const teste = async (nome, f) => { await f(); ok++; console.log('ok -', nome); };

await espera();
await teste('modo sem IA anunciado', () => assert.match($('#modo-ia-texto').textContent, /Sem IA/));
$('#btn-exemplos').click();
for (let i = 0; i < 60 && !$$('#conc-tabela tbody tr').length; i++) await espera();
await teste('exemplos carregados', () => {
  assert.match($('#est-extrato').textContent, /35 lançamentos/);
  assert.match($('#est-planilha').textContent, /30 a receber e 11 a pagar/);
});
await teste('tela de conciliados com 31 pares e sugestões', () => {
  assert.equal($$('#conc-tabela tbody tr').length, 24); // bateram
  assert.equal($$('#rev-lista li').length, 7); // para revisar
  assert.match($('#painel-numeros').textContent, /31 de 35/);
  assert.match($('#conc-resumo').textContent, /24 pares/); assert.match($('#conc-resumo').textContent, /7 ainda para revisar/);
  assert.equal($('#cont-revisar').textContent, '7'); assert.equal($('#cont-conciliados').textContent, '24'); assert.equal($('#cont-pendencias').textContent, '7');
  assert.equal(w.location.hash, '#revisar'); // depois de carregar, a tela abre onde tem trabalho
  assert.equal($$('#painel-atalhos a').length, 3); assert.match($('#painel-atalhos').textContent, /7para revisar/);
  assert.match($('.aviso-rev').textContent, /provavelmente estão certos/);
  assert.match($('#rev-conta').textContent, /0 de 7 revisados/);
  assert.equal($$('#rev-lista button[data-acao="confirmar"]').length, 7);
  assert.match($('#rev-lista').textContent, /Este par está certo\?/); assert.match($('#rev-lista').textContent, /Por que revisar/);
});
await teste('pendências: 4 no banco, 3 na planilha, 2 valores, parcelas futuras', () => {
  assert.equal($$('#pend-banco li').length, 4); assert.equal($$('#pend-planilha li').length, 3);
  assert.equal($$('#pend-valores li').length, 2); assert.ok($$('#pend-futuro li').length >= 3);
});
await teste('painel: saldo, diferença explicada e ponte', () => {
  assert.match($('#painel-numeros').textContent, /R\$ 5\.187,75/);
  assert.match($('#painel-numeros').textContent, /toda explicada/);
  assert.ok($$('#ponte .degrau').length >= 8);
  assert.equal($('#bloco-precisao').hidden, false);
  assert.match($('#precisao').textContent, /31 de 31conciliações certas/);
  assert.match($('#precisao').textContent, /semelhança de nomes/);
});
await teste('título de pendências diz o que fazer', () => assert.match($('#v-pendencias h2').textContent, /o que resolver/));
$('#rev-lista button[data-acao="confirmar"]').click(); await espera();
await teste('Sim, está certo: conta como revisado e continua na lista', () => {
  assert.match($('#rev-conta').textContent, /1 de 7 revisados/);
  assert.equal($$('#rev-lista li').length, 6); assert.equal($$('#conc-tabela tbody tr').length, 25); // o par foi para Conciliados
  assert.equal($('#cont-revisar').textContent, '6'); assert.equal($('#cont-conciliados').textContent, '25');
  assert.ok($('#conc-tabela').textContent.includes('Revisado por você'));
  assert.match($('#precisao').textContent, /31 de 31conciliações certas/);
});
$('#btn-todos-certos').click(); await espera();
await teste('Todos estão certos: tudo revisado, precisão igual', () => {
  assert.match($('#rev-conta').textContent, /Todos os 7 revisados/); assert.equal($('#btn-todos-certos').hidden, true);
  assert.match($('#conc-resumo').textContent, /7 revisados por você/); assert.match($('#precisao').textContent, /31 de 31conciliações certas/);
  assert.equal($('#cont-revisar').hidden, true); assert.equal($('#rev-fim').hidden, false); assert.match($('#rev-fim').textContent, /Tudo revisado/);
});
await teste('pendências sem caixas de seleção: cada item tem o botão de revisado', () => {
  assert.equal($$('#pend-corpo input[type=checkbox]').length, 0);
  assert.equal($$('#pend-corpo button[data-rev]').length, 9);
  assert.equal($('#manual').hidden, true); assert.equal($('#pend-barra').hidden, false);
  assert.match($('#rev-texto').textContent, /0 de 9 revisados/);
});
$('#pend-banco button[data-rev="b:B01"]').click(); await espera();
await teste('marcar um item como revisado', () => { assert.match($('#rev-texto').textContent, /1 de 9/); assert.equal($$('#pend-corpo li.revisada').length, 1); });
$('#btn-revisar-todas').click(); await espera();
await teste('marcar todas como revisadas não concilia nada e não muda a precisão', () => {
  assert.match($('#rev-texto').textContent, /Tudo revisado: 9 itens/);
  assert.equal($$('#pend-corpo li.revisada').length, 9);
  assert.equal($$('#pend-banco li').length, 4); assert.equal($$('#pend-planilha li').length, 3);
  assert.match($('#precisao').textContent, /31 de 31conciliações certas/); assert.match($('#precisao').textContent, /7 de 7pendências/);
  assert.match($('#precisao').textContent, /0conciliações erradas/);
});
$('#btn-revisar-todas').click(); await espera();
await teste('desmarcar todas', () => assert.match($('#rev-texto').textContent, /0 de 9/));
$('#btn-revisar-todas').click(); await espera();
// conciliar à mão (tarifa com a conta não paga, só para testar o fluxo): só no modo separado
$('#btn-modo-juntar').click(); await espera();
await teste('Juntar à mão mostra as caixas e a explicação', () => {
  assert.ok($$('#pend-corpo input[type=checkbox]').length >= 7); assert.equal($('#manual').hidden, false);
  assert.equal($('#pend-barra').hidden, true); assert.match($('#manual-texto').textContent, /mesmo pagamento/); assert.equal($('#btn-manual').disabled, true);
});
const cbB = $('#pend-banco input[data-b="B01"]'), cbC = $('#pend-planilha input[data-c="P11"]');
cbB.checked = true; cbB.dispatchEvent(new w.Event('change', { bubbles: true }));
cbC.checked = true; cbC.dispatchEvent(new w.Event('change', { bubbles: true }));
await teste('barra de conciliação manual mostra a diferença', () => { assert.equal($('#manual').hidden, false); assert.match($('#manual-texto').textContent, /diferença/); });
$('#btn-manual').click(); await espera();
await teste('valores diferentes pedem confirmação antes de conciliar à mão', () => { assert.equal($('#dialogo').open, true); assert.match($('#dialogo-texto').textContent, /não batem/); });
$('#dialogo').returnValue = 'sim'; $('#dialogo').onclose(); await espera();
await teste('conciliação manual entra na lista', () => {
  assert.equal($$('#pend-banco li').length, 3); assert.ok($('#conc-tabela').textContent.includes('Conciliado à mão'));
});
const linhaManual = $$('#conc-tabela tbody tr').find((tr) => tr.textContent.includes('Conciliado à mão'));
linhaManual.querySelector('button[data-acao="desfazer"]').click(); await espera();
await teste('desfazer devolve às pendências e sai do modo Juntar', () => { assert.equal($$('#pend-banco li').length, 4); assert.equal($('#manual').hidden, true); assert.equal($$('#pend-corpo input[type=checkbox]').length, 0); });
$('#btn-excel').click(); await espera(100);
await teste('Excel baixado com 4 abas e números certos', async () => {
  assert.ok(baixado);
  const planilha = await X.ler(new Uint8Array(await baixado.arrayBuffer()));
  assert.deepEqual(planilha.abas.map((a) => a.nome), ['Resumo', 'Conciliados', 'Pendências', 'Extrato']);
  assert.equal(planilha.abas[1].linhas.length, 1 + 31);
  assert.equal(planilha.abas[3].linhas.length, 1 + 35);
  assert.equal(planilha.abas[2].linhas[0].at(-1), 'Revisado'); assert.equal(planilha.abas[2].linhas[1].at(-1), 'Sim');
  const fim = planilha.abas[0].linhas.find((l) => l[0] === 'Saldo final no banco'); assert.equal(fim[1], 5187.75);
  fs.writeFileSync('teste/exemplo-exportado.xlsx', new Uint8Array(await baixado.arrayBuffer()));
});
console.log(`${ok} testes de tela passaram.`);

// ---------- com IA (Claude simulado com respostas do gabarito): botão, conferência e explicações ----------
{
  const dom2 = new JSDOM(html, { url: 'http://localhost/index.html', runScripts: 'outside-only', pretendToBeVisual: true });
  const w2 = dom2.window;
  Object.assign(w2, { fetch: w.fetch, TextDecoder, TextEncoder, DecompressionStream, Response, Blob });
  w2.HTMLAnchorElement.prototype.click = function () {}; w2.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  const gab = JSON.parse(fs.readFileSync('exemplos/gabarito.json', 'utf8'));
  let pedidoRecebido = '';
  const sample = { json: async (texto) => { pedidoRecebido = texto; return {
    sugestoes: gab.conciliados.filter((m) => m.resolvido_por === 'ia').map((m) => ({ banco: m.banco, contas: m.planilha, tipo: m.tipo, explicacao: m.motivo })),
    pendencias: gab.so_no_banco.map((p) => ({ id: p.banco, motivo: p.motivo, acao: p.acao })) }; } };
  w2.claude = { use: async (n) => (n === 'sample' ? sample : null) };
  for (const s of ['util', 'xlsx-mini', 'leitura', 'conciliador', 'ia', 'app']) w2.eval(fs.readFileSync(`js/${s}.js`, 'utf8'));
  const q = (s) => w2.document.querySelector(s), qq = (s) => [...w2.document.querySelectorAll(s)];
  await espera();
  q('#btn-exemplos').click();
  for (let i = 0; i < 60 && !qq('#conc-tabela tbody tr').length; i++) await espera();
  await teste('com IA: antes do botão, a semelhança de nomes já cobre os casos; o botão aparece', () => {
    assert.match(q('#modo-ia-texto').textContent, /IA ativa/);
    assert.equal(q('#btn-ia-pend').hidden, false);
    assert.equal(qq('#pend-banco li').length, 4);
  });
  // o caso do celular: alguém juntou TODAS as pendências à mão numa rodada antiga
  q('#btn-modo-juntar').click(); await espera();
  for (const cb of qq('#pend-corpo input[type=checkbox]')) { cb.checked = true; cb.dispatchEvent(new w2.Event('change', { bubbles: true })); }
  q('#btn-manual').click(); await espera(); q('#dialogo').returnValue = 'sim'; q('#dialogo').onclose(); await espera();
  await teste('com IA: tudo juntado à mão; a precisão avisa que a IA não rodou e por quê, e o botão continua lá', () => {
    assert.equal(qq('#pend-banco li').length, 1); // "Nada sobrou no banco."
    assert.match(q('#precisao').textContent, /IA não rodou/); assert.match(q('#precisao').textContent, /ainda não houve toque/);
    assert.match(q('#precisao').textContent, /1 conciliação feita à mão/);
    assert.ok(q('#btn-medir')); assert.equal(q('#btn-ia-pend').hidden, false);
  });
  globalThis.estadoAntigo = JSON.parse(w2.localStorage.getItem('conciliacao-v1'));
  q('#btn-ia-pend').click();
  for (let i = 0; i < 60 && !/casou/.test(q('#modo-ia-texto').textContent); i++) await espera();
  await teste('com IA: sugestões aceitas pelo código, explicações anexadas', () => {
    assert.ok(pedidoRecebido.includes('"sugestoes"') && pedidoRecebido.includes('B19 |'));
    assert.match(q('#painel-numeros').textContent, /31 de 35/);
    assert.ok(q('#rev-lista').textContent.includes('Achado pela IA'));
    assert.equal(qq('#rev-lista li').filter((li) => li.textContent.includes('Achado pela IA')).length, 6);
    assert.match(q('#modo-ia-texto').textContent, /casou 6 pares/); assert.match(q('#modo-ia-texto').textContent, /Outro ele repetiu/); // a TED já tinha sido casada pelas regras: o código recusa repetir
    assert.match(q('#precisao').textContent, /A IA acertou 6 de 7 casos difíceis/);
    assert.ok(!/feita à mão/.test(q('#precisao').textContent)); // a análise dos exemplos recomeçou do zero
    assert.match(q('#precisao').textContent, /0conciliações erradas/);
    assert.ok(q('#pend-banco').textContent.includes('Claude:'));
    assert.match(q('#precisao').textContent, /31 de 31conciliações certas/);
    assert.match(q('#precisao').textContent, /Com IA/);
    assert.equal(w2.location.hash, '#revisar');
    assert.match(q('#modo-ia-texto').textContent, /aba Revisar/);
    assert.match(q('#precisao').textContent, /7 de 7pendências/);
  });
  // desfazer um par da IA devolve os itens às pendências
  const linhaIA = qq('#rev-lista li').find((li) => li.textContent.includes('Achado pela IA') && li.textContent.includes('ESCOLA'));
  linhaIA.querySelector('button[data-acao="desfazer"]').click(); await espera();
  await teste('com IA: Não, desfazer devolve o par às pendências', () => {
    assert.match(q('#painel-numeros').textContent, /30 de 35/);
    assert.ok(q('#pend-banco').textContent.includes('ESCOLA'));
  });
}
console.log(`${ok} testes de tela no total.`);

// ---------- visitante sem acesso ao Excel de exemplo: a página usa a mesma planilha em CSV ----------
{
  const dom3 = new JSDOM(html, { url: 'http://localhost/index.html', runScripts: 'outside-only', pretendToBeVisual: true });
  const w3 = dom3.window;
  Object.assign(w3, { TextDecoder, TextEncoder, DecompressionStream, Response, Blob });
  w3.fetch = async (url) => (String(url).endsWith('.xlsx') ? { ok: false, status: 403 } : w.fetch(url));
  for (const s of ['util', 'xlsx-mini', 'leitura', 'conciliador', 'ia', 'app']) w3.eval(fs.readFileSync(`js/${s}.js`, 'utf8'));
  await espera();
  w3.document.querySelector('#btn-exemplos').click();
  for (let i = 0; i < 60 && !w3.document.querySelectorAll('#conc-tabela tbody tr').length; i++) await espera();
  await teste('sem o Excel, os exemplos entram em CSV com o mesmo resultado', () => {
    assert.match(w3.document.querySelector('#est-planilha').textContent, /a-receber\.csv.*30 a receber e 11 a pagar/);
    assert.match(w3.document.querySelector('#precisao').textContent, /31 de 31conciliações certas/);
  });
}
console.log(`${ok} testes de tela no total.`);

// ---------- estado guardado por uma versão antiga da página (o caso visto num celular durante os testes): some sozinho ----------
{
  const velho = { ...globalThis.estadoAntigo, versao: 'antiga' };
  const abrir = async (guardado, comClaude) => {
    const d = new JSDOM(html, { url: 'http://localhost/index.html', runScripts: 'outside-only', pretendToBeVisual: true });
    const ww = d.window;
    Object.assign(ww, { fetch: w.fetch, TextDecoder, TextEncoder, DecompressionStream, Response, Blob });
    ww.localStorage.setItem('conciliacao-v1', JSON.stringify(guardado));
    if (comClaude) ww.claude = { use: async (n) => (n === 'sample' ? { json: async () => ({ sugestoes: [], pendencias: [] }) } : null) };
    for (const s of ['util', 'xlsx-mini', 'leitura', 'conciliador', 'ia', 'app']) ww.eval(fs.readFileSync(`js/${s}.js`, 'utf8'));
    await espera(100);
    return ww;
  };
  const w4 = await abrir(velho, true);
  await teste('versão nova: a conta antiga com a conciliação à mão é apagada e a tela diz por quê', () => {
    assert.equal(w4.localStorage.getItem('conciliacao-v1'), null);
    assert.equal(w4.document.querySelector('#conc-vazio').hidden, false);
    assert.match(w4.document.querySelector('#modo-ia-texto').textContent, /Página atualizada/);
  });
  const w5 = await abrir({ ...velho, ehExemplo: false, gabarito: null }, false);
  await teste('versão nova com arquivos próprios: os arquivos ficam, as conciliações à mão somem', () => {
    assert.equal(w5.document.querySelectorAll('#pend-banco li').length, 4);
    assert.ok(!w5.document.querySelector('#conc-tabela').textContent.includes('Conciliado à mão'));
    assert.match(w5.document.querySelector('#modo-ia-texto').textContent, /seus arquivos continuam/);
  });
}
console.log(`${ok} testes de tela no total.`);
