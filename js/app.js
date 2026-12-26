/* Telas da conciliação: envio, conciliados, pendências e painel, mais a exportação para Excel.
   Tudo fica no navegador (localStorage); nada é enviado a servidor, exceto o resumo das pendências para a IA, quando ela está ativa. */
(function () {
  'use strict';
  const U = window.Util, L = window.Leitura, C = window.Conciliador, IA = window.IA, X = window.XlsxMini;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const R = (c) => U.reais(c), BR = (d) => U.br(d);
  const CHAVE = 'conciliacao-v1';
  // muda a cada versão publicada: o estado guardado por uma versão antiga não vale mais (confirmações e conciliações à mão somem)
  const VERSAO = '2026-12-26h';
  const TIPOS = { exato: 'Valor e data iguais', data_diferente: 'Data diferente', empate_valor: 'Valor repetido', sem_nome: 'Sem nome no banco',
    lote_debito: 'Lote do débito', credito_taxa: 'Crédito com taxa', parcela: 'Parcela do crédito', multa_juros: 'Multa e juros', desconto: 'Desconto',
    agrupado: 'Pagamento agrupado', parcial: 'Pagamento parcial', divergencia: 'Valor diferente', manual: 'Conciliado à mão' };
  const CAMPOS = { id: 'Código', nome: 'Cliente ou fornecedor', descricao: 'Descrição', forma: 'Forma de pagamento', parcelas: 'Parcelas', valor: 'Valor',
    vencimento: 'Vencimento', data: 'Data da venda', documento: 'Documento', obs: 'Observação', status: 'Situação (pago)', tipo: 'Receber ou pagar' };

  const estado = { extrato: null, extratoNome: '', abas: null, planilhaNome: '', ajustes: {}, opcoes: { taxas: { ...C.CONFIG_PADRAO.taxas }, fixos: [], recusados: [] },
    explicacoesIA: [], resultado: null, contas: [], infoAbas: [], selB: new Set(), selC: new Set(), iaStatus: '', iaRodou: false, avisoVersao: '', revisadas: new Set(), modoJuntar: false };

  // ---------- guardar no navegador ----------
  function salvar() {
    try { localStorage.setItem(CHAVE, JSON.stringify({ versao: VERSAO, iaRodou: estado.iaRodou, ehExemplo: estado.ehExemplo, gabarito: estado.ehExemplo ? estado.gabarito : null, extrato: estado.extrato, extratoNome: estado.extratoNome, abas: estado.abas, planilhaNome: estado.planilhaNome,
      ajustes: estado.ajustes, opcoes: estado.opcoes, explicacoesIA: estado.explicacoesIA, revisadas: [...estado.revisadas] })); } catch (e) { /* sem espaço: segue sem guardar */ }
  }
  function restaurar() {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(CHAVE) || 'null'); } catch (e) { /* ignora */ }
    if (!s) return;
    if (s.versao !== VERSAO) {
      // versão nova da página: nada de decisões antigas. Os exemplos recomeçam do zero; arquivos da pessoa ficam, sem as confirmações.
      try { localStorage.removeItem(CHAVE); } catch (e) { /* ignora */ }
      if (s.ehExemplo || !s.extrato) { estado.avisoVersao = 'Página atualizada: a conta anterior foi apagada. Toque em "Testar com os exemplos" para começar de novo.'; return; }
      delete s.opcoes; delete s.explicacoesIA; delete s.iaRodou; delete s.revisadas;
      estado.avisoVersao = 'Página atualizada: seus arquivos continuam aqui, mas as confirmações e conciliações à mão da versão anterior foram apagadas.';
    }
    delete s.versao; s.revisadas = new Set(Array.isArray(s.revisadas) ? s.revisadas : []); Object.assign(estado, s);
  }

  // ---------- navegação ----------
  function irPara(aba) {
    const v = ['enviar', 'revisar', 'conciliados', 'pendencias', 'painel'].includes(aba) ? aba : 'enviar';
    document.querySelectorAll('.vista').forEach((s) => { s.hidden = s.dataset.vista !== v; });
    document.querySelectorAll('.abas a').forEach((a) => { if (a.dataset.aba === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    // no celular as cinco abas não cabem lado a lado: a aba aberta rola para o meio da faixa
    const ativa = document.querySelector(`.abas a[data-aba="${v}"]`), nav = document.querySelector('.abas');
    if (ativa && nav && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = ativa.offsetLeft - (nav.clientWidth - ativa.offsetWidth) / 2;
  }
  window.addEventListener('hashchange', () => irPara(location.hash.slice(1)));

  // ---------- leitura dos arquivos ----------
  const decodificar = (buf) => { try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { return new TextDecoder('windows-1252').decode(buf); } };
  let pdfjs = null;
  async function carregarPdfjs() {
    if (pdfjs) return pdfjs;
    const local = !!window.CONCILIACAO_LOCAL, base = (p) => new URL(p, document.baseURI).href;
    pdfjs = await import(local ? base('vendor/pdfjs/pdf.min.mjs') : 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = local ? base('vendor/pdfjs/pdf.worker.min.mjs') : 'https://cdn.jsdelivr.net/npm/pdfjs-dist@6.5.438/build/pdf.worker.min.mjs';
    return pdfjs;
  }
  async function lerExtrato(nome, buf) {
    const ext = nome.toLowerCase().split('.').pop();
    if (ext === 'pdf') {
      const p = await carregarPdfjs();
      const pdf = await p.getDocument({ data: new Uint8Array(buf) }).promise;
      let linhas = [], desloc = 0;
      for (let i = 1; i <= pdf.numPages; i++) {
        const pg = await pdf.getPage(i), vp = pg.getViewport({ scale: 1 }), tc = await pg.getTextContent();
        linhas = linhas.concat(L.linhasDePdf(tc.items, vp.height, desloc)); desloc += vp.height;
      }
      if (linhas.map((l) => l.texto).join('').length < 40) throw new Error('Este PDF não tem texto (parece digitalizado). Exporte o extrato em OFX ou CSV no banco.');
      return L.lerLinhasPdfExtrato(linhas);
    }
    const texto = decodificar(buf);
    if (ext === 'ofx' || /<OFX>/i.test(texto)) return L.lerOfx(texto);
    return L.lerCsvExtrato(texto);
  }
  async function lerPlanilhaArquivos(arquivos) {
    let abas = [];
    for (const a of arquivos) {
      if (/\.xlsx$/i.test(a.nome)) abas = abas.concat((await X.ler(a.buf)).abas.map((x) => ({ nome: x.nome, linhas: x.linhas.map((l) => l.map((c) => (c instanceof Date ? U.data(c) : c))) })));
      else abas.push({ nome: a.nome.replace(/\.[^.]+$/, ''), linhas: L.lerCsv(decodificar(a.buf)) });
    }
    return abas;
  }

  async function receberExtrato(nome, buf) {
    try {
      const ex = await lerExtrato(nome, buf);
      if (!ex.lancamentos.length) throw new Error('Não encontrei lançamentos no extrato.');
      Object.assign(estado, { ehExemplo: false, extrato: ex, extratoNome: nome, opcoes: { ...estado.opcoes, fixos: [], recusados: [] }, explicacoesIA: [], iaRodou: false, revisadas: new Set(), modoJuntar: false });
      await depoisDeCarregar();
    } catch (e) { mostrarErro('#est-extrato', e); }
  }
  async function receberPlanilha(arquivos) {
    try {
      const abas = await lerPlanilhaArquivos(arquivos);
      Object.assign(estado, { ehExemplo: false, abas, planilhaNome: arquivos.map((a) => a.nome).join(', '), ajustes: {}, opcoes: { ...estado.opcoes, fixos: [], recusados: [] }, explicacoesIA: [], iaRodou: false, revisadas: new Set(), modoJuntar: false });
      await depoisDeCarregar();
    } catch (e) { mostrarErro('#est-planilha', e); }
  }
  function mostrarErro(sel, e) { const el = $(sel); el.textContent = e.message || String(e); el.classList.add('erro'); }

  async function depoisDeCarregar() {
    estado.iaStatus = ''; estado.iaFalhou = false;
    recalcular();
    salvar();
    if (estado.resultado && IA.provedor === 'servidor') await analisarComIA(); // dentro do Claude, a pessoa pede pelo botão (o Claude pede licença no primeiro uso)
  }

  // ---------- conciliar ----------
  function recalcular() {
    if (estado.abas) {
      const r = L.lerPlanilhaDetalhada(estado.abas, estado.ajustes);
      estado.contas = r.contas; estado.infoAbas = r.abas;
    }
    estado.resultado = null;
    if (estado.extrato && estado.contas.length) {
      // a IA decide primeiro o que ela sugeriu (pares fixos); a semelhança de nomes só pega o que ainda sobrou
      estado.resultado = C.conciliar(estado.extrato, estado.contas, { ...estado.opcoes, heuristicas: true });
      IA.anexarExplicacoes(estado.resultado, { pendencias: estado.explicacoesIA });
    }
    estado.selB.clear(); estado.selC.clear();
    desenhar();
  }

  async function analisarComIA() {
    // com os exemplos, cada análise é uma medição: começa do zero, sem confirmações nem conciliações à mão de antes
    if (estado.ehExemplo) { estado.opcoes.fixos = []; estado.opcoes.recusados = []; estado.explicacoesIA = []; estado.iaRodou = false; }
    estado.avisoVersao = '';
    const base = C.conciliar(estado.extrato, estado.contas, { ...estado.opcoes, heuristicas: false });
    if (!base.soNoBanco.length && !base.soNaPlanilha.length) {
      const manuais = estado.opcoes.fixos.filter((f) => f.tipo === 'manual').length;
      estado.iaStatus = 'Não sobrou pendência para o Claude analisar: tudo já está conciliado' +
        (manuais ? `, incluindo ${manuais} ${manuais === 1 ? 'conciliação feita' : 'conciliações feitas'} à mão. Desfaça em Conciliados para analisar de novo.` : '.');
      recalcular(); salvar(); return;
    }
    estado.iaStatus = 'O Claude está analisando as pendências…'; estado.iaOcupada = true; desenharModo();
    try {
      const resposta = await IA.chamarProvedor(IA.montarPedido(base, estado.extrato, estado.contas));
      const { aceitas, recusadas } = IA.validar(resposta, base, estado.extrato, estado.contas);
      estado.opcoes.fixos = [...estado.opcoes.fixos, ...aceitas];
      estado.iaRodou = true;
      estado.explicacoesIA = resposta.pendencias || [];
      estado.irParaSugestoes = true;
      // repetir um par que as regras já tinham casado não é erro; só conta como recusado o que não passou na conferência
      const jaCasados = recusadas.filter((x) => /já foi conciliado/.test(x.motivo)).length;
      const deVerdade = recusadas.filter((x) => !/já foi conciliado/.test(x.motivo));
      estado.iaStatus = `O Claude analisou os casos difíceis e casou ${aceitas.length} ${aceitas.length === 1 ? 'par' : 'pares'}, que estão na aba Revisar.` +
        (jaCasados ? ` ${jaCasados === 1 ? 'Outro ele repetiu de um par' : `Outros ${jaCasados} ele repetiu de pares`} que as regras já tinham casado.` : '') +
        (deVerdade.length ? ` O código recusou ${deVerdade.length === 1 ? '1 sugestão que não fechava' : `${deVerdade.length} sugestões que não fechavam`}: ${deVerdade.map((x) => `${(x.sugestao.banco || []).join('+')} com ${(x.sugestao.contas || []).join('+')}`).join('; ')}.` : '');
    } catch (e) {
      const negou = e && ['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'].includes(e.code);
      estado.iaStatus = negou ? 'A IA não foi liberada nesta página. Os casos difíceis ficaram com a semelhança de nomes.'
        : e && e.code === 'rate_limited' ? 'O Claude está com limite de uso agora. Tente de novo mais tarde.'
        : 'A IA não respondeu agora. Tente de novo em instantes.';
      if (negou) estado.iaFalhou = true;
    }
    estado.iaOcupada = false;
    recalcular(); salvar();
    if (estado.irParaSugestoes) { estado.irParaSugestoes = false; location.hash = estado.resultado && estado.resultado.conciliados.some(ehParaRevisar) ? '#revisar' : '#conciliados'; }
  }

  // ---------- desenho ----------
  function desenhar() { desenharEnviar(); desenharModo(); desenharContadores(); desenharRevisar(); desenharConciliados(); desenharPendencias(); desenharPainel(); }

  function desenharModo() {
    const el = $('#modo-ia'), t = $('#modo-ia-texto');
    const pend = estado.resultado ? estado.resultado.soNoBanco.length + estado.resultado.soNaPlanilha.length : 0;
    const podeRefazer = estado.ehExemplo && estado.resultado && estado.opcoes.fixos.length > 0; // nos exemplos, analisar recomeça do zero
    for (const b of [$('#btn-ia'), $('#btn-ia-pend')]) { b.hidden = !IA.provedor || (!pend && !podeRefazer) || !!estado.iaFalhou; b.disabled = estado.iaOcupada; }
    el.classList.toggle('ia', !!IA.provedor && !estado.iaFalhou); el.classList.toggle('regras', !IA.provedor || !!estado.iaFalhou);
    t.textContent = estado.iaStatus || estado.avisoVersao || (IA.provedor ? (IA.provedor === 'claude' ? 'IA ativa: o Claude analisa os casos difíceis com a sua conta Claude.' : 'IA ativa pelo servidor desta instalação.')
      : 'Sem IA nesta página: os casos difíceis usam semelhança de nomes. Com a IA ligada, o Claude analisa esses casos.');
  }

  function desenharEnviar() {
    const ex = estado.extrato, r = estado.resultado;
    $('#soltar-extrato').classList.toggle('feito', !!ex);
    const ponte = r ? r.resumo.ponte.reduce((a, p) => a + p.valor, 0) : 0;
    $('#leitura-escala').textContent = r ? `diferença sem explicação: ${R(r.resumo.saldoFinal - r.resumo.saldoPrevistoPlanilha - ponte)}` : 'diferença sem explicação: —';
    const e1 = $('#est-extrato'); e1.classList.remove('erro');
    e1.textContent = ex ? `${estado.extratoNome}: ${ex.lancamentos.length} lançamentos (${ex.origem})${ex.saldoFinal != null ? `, saldo final ${R(ex.saldoFinal)}` : ''}` : '';
    $('#soltar-planilha').classList.toggle('feito', estado.contas.length > 0);
    const e2 = $('#est-planilha'); e2.classList.remove('erro');
    const nr = estado.contas.filter((c) => c.tipo === 'receber').length, np = estado.contas.length - nr;
    e2.textContent = estado.abas ? `${estado.planilhaNome}: ${nr} a receber e ${np} a pagar` : '';
    $('#ajustes').hidden = !estado.abas && !ex;
    $('#tx-debito').value = String(estado.opcoes.taxas.debito).replace('.', ',');
    $('#tx-credito').value = String(estado.opcoes.taxas.credito).replace('.', ',');
    $('#tx-parcelado').value = String(estado.opcoes.taxas.parcelado).replace('.', ',');
    // colunas
    const box = $('#colunas'); box.innerHTML = '';
    for (const a of estado.infoAbas || []) {
      if (a.erro) { box.insertAdjacentHTML('beforeend', `<div class="aba-colunas"><h4>${esc(a.nome)}</h4><p class="nota">${esc(a.erro)}</p></div>`); continue; }
      const opc = (sel) => `<option value="">(nenhuma)</option>${a.cabecalho.map((h, i) => `<option value="${i}" ${sel === i ? 'selected' : ''}>${esc(h || `Coluna ${i + 1}`)}</option>`).join('')}`;
      const div = document.createElement('div'); div.className = 'aba-colunas';
      div.innerHTML = `<h4>${esc(a.nome)} · ${a.quantidade} linhas</h4><div class="mapa">
        <label>Esta aba é<select data-aba="${esc(a.nome)}" data-campo="__tipo"><option value="receber" ${a.tipo === 'receber' ? 'selected' : ''}>Contas a receber</option><option value="pagar" ${a.tipo === 'pagar' ? 'selected' : ''}>Contas a pagar</option></select></label>
        ${['nome', 'valor', 'vencimento', 'data', 'forma', 'parcelas', 'documento', 'status', 'descricao', 'id'].map((k) => `<label>${CAMPOS[k]}<select data-aba="${esc(a.nome)}" data-campo="${k}">${opc(a.mapa[k])}</select></label>`).join('')}</div>`;
      box.appendChild(div);
    }
  }
  $('#colunas').addEventListener('change', (ev) => {
    const s = ev.target.closest('select'); if (!s) return;
    const aba = s.dataset.aba, info = estado.infoAbas.find((a) => a.nome === aba);
    const aj = estado.ajustes[aba] = estado.ajustes[aba] || { tipo: info.tipo !== 'automático' ? info.tipo : undefined, mapa: { ...info.mapa } };
    if (s.dataset.campo === '__tipo') aj.tipo = s.value;
    else { if (s.value === '') delete aj.mapa[s.dataset.campo]; else aj.mapa[s.dataset.campo] = Number(s.value); }
    estado.opcoes.fixos = []; estado.opcoes.recusados = [];
    recalcular(); salvar();
    $('#msg-enviar').textContent = 'Colunas atualizadas e conciliação refeita.';
  });

  const QUEM = { regras: 'Bateu pelas regras', ia: 'Achado pela IA, a revisar', nome: 'Achado pelo sistema, a revisar', pessoa: 'Revisado por você', mao: 'Juntado à mão' };
  const quemCasou = (m) => (m.status === 'sugestao' ? (m.origem === 'ia' ? 'ia' : 'nome') : m.status === 'confirmado' ? (m.tipo === 'manual' ? 'mao' : 'pessoa') : 'regras');
  const nomesContas = (ids) => ids.map((id) => estado.contas.find((c) => c.id === id)).filter(Boolean);
  const valorConta = (c) => (c.tipo === 'pagar' ? -c.valor : c.valor);

  // Revisar: só os pares com dúvida ainda sem resposta. Conciliados: o que bateu, o que foi revisado e o que foi juntado à mão.
  const ehParaRevisar = (m) => m.status === 'sugestao';
  const veioDaRevisao = (m) => m.status === 'confirmado' && m.tipo !== 'manual';
  function desenharContadores() {
    const r = estado.resultado;
    const nRev = r ? r.conciliados.filter(ehParaRevisar).length : 0, nConc = r ? r.conciliados.length - nRev : 0;
    const nPend = r ? r.soNoBanco.length + r.soNaPlanilha.length : 0;
    for (const [id, n] of [['#cont-revisar', nRev], ['#cont-conciliados', nConc], ['#cont-pendencias', nPend]]) { const el = $(id); el.hidden = !r || !n; el.textContent = n; }
    return { nRev, nConc, nPend };
  }
  function desenharRevisar() {
    const r = estado.resultado;
    $('#rev-vazio').hidden = !!r; $('#rev-corpo').hidden = !r;
    if (!r) return;
    const B = Object.fromEntries(estado.extrato.lancamentos.map((l) => [l.id, l]));
    const porData = (a, b) => (B[a.banco[0]].data < B[b.banco[0]].data ? -1 : B[a.banco[0]].data > B[b.banco[0]].data ? 1 : 0);
    const lista = r.conciliados.filter(ehParaRevisar).sort(porData);
    const feitos = r.conciliados.filter(veioDaRevisao).length, total = lista.length + feitos;
    $('#rev-conta').textContent = !total ? '' : !lista.length ? `${total === 1 ? 'Revisado' : `Todos os ${total} revisados`}.` : `${feitos} de ${total} revisados.`;
    $('.aviso-rev').hidden = !lista.length; $('#btn-todos-certos').hidden = !lista.length; $('#rev-conta').parentElement.hidden = !total;
    const fim = $('#rev-fim'); fim.hidden = !!lista.length;
    fim.innerHTML = total ? `Tudo revisado. Os pares certos estão em <a href="#conciliados">Conciliados</a>; o que você desfez está em <a href="#pendencias">Pendências</a>.` : 'Nenhum par com dúvida: tudo o que casou bateu pelas regras.';
    $('#rev-lista').innerHTML = lista.map((m) => {
      const idx = r.conciliados.indexOf(m), bs = m.banco.map((id) => B[id]), cs2 = nomesContas(m.contas);
      const vb = bs.reduce((a, b) => a + b.valor, 0), vc = cs2.reduce((a, c) => a + valorConta(c), 0);
      const selo = m.origem === 'ia' ? '<span class="tag ia">Achado pela IA</span>' : '<span class="tag sug">Achado pelo sistema</span>';
      return `<li class="a-revisar"><span></span>
        <span class="t">${bs.map((b) => esc(b.historico)).join(' + ')}<span class="sub nota">No banco · ${bs.map((b) => BR(b.data)).join(', ')}</span></span><span class="v ${vb < 0 ? 'neg' : ''}">${R(vb)}</span>
        <span class="t planilha">${cs2.map((c) => `${esc(c.nome || c.descricao)} (${esc(c.id)})`).join(' + ')}<span class="sub nota">Na planilha${cs2[0] && cs2[0].vencimento ? ` · vence ${cs2.map((c) => BR(c.vencimento)).join(', ')}` : ''}</span></span><span class="v">${R(vc)}</span>
        <span class="m">${selo} <b>Por que revisar:</b> ${esc(TIPOS[m.tipo] || m.tipo)}. ${esc(m.detalhe || '')}</span>
        <span class="a pergunta"><b>Este par está certo?</b> <span class="par-acoes"><button class="botao mini principal" data-acao="confirmar" data-i="${idx}" type="button">Sim, está certo</button><button class="botao mini" data-acao="desfazer" data-i="${idx}" type="button">Não, desfazer</button></span></span></li>`;
    }).join('');
  }
  function desenharConciliados() {
    const r = estado.resultado;
    $('#conc-vazio').hidden = !!r; $('#conc-corpo').hidden = !r; $('#conc-resumo').hidden = !r;
    if (!r) return;
    const B = Object.fromEntries(estado.extrato.lancamentos.map((l) => [l.id, l]));
    const porData = (a, b) => (B[a.banco[0]].data < B[b.banco[0]].data ? -1 : B[a.banco[0]].data > B[b.banco[0]].data ? 1 : 0);
    const lista = r.conciliados.filter((m) => !ehParaRevisar(m)).sort(porData);
    const nRegras = lista.filter((m) => m.status === 'automatico').length, nRev = lista.filter(veioDaRevisao).length, nMao = lista.length - nRegras - nRev;
    const falta = r.conciliados.length - lista.length;
    $('#conc-resumo').innerHTML = `<span><b>${lista.length}</b> ${lista.length === 1 ? 'par' : 'pares'}</span><span><b>${nRegras}</b> pelas regras</span>` +
      (nRev ? `<span><b>${nRev}</b> revisados por você</span>` : '') + (nMao ? `<span><b>${nMao}</b> juntados à mão</span>` : '') +
      (falta ? `<span><a href="#revisar"><b>${falta}</b> ainda para revisar</a></span>` : '');
    $('#conc-tabela tbody').innerHTML = lista.map((m) => {
      const bs = m.banco.map((id) => B[id]), cs2 = nomesContas(m.contas);
      const vb = bs.reduce((a, b) => a + b.valor, 0), vc = cs2.reduce((a, c) => a + valorConta(c), 0);
      const q = quemCasou(m), selo = `<span class="tag ${q === 'regras' ? 'ok' : 'pes'}">${esc(QUEM[q])}</span>`;
      const idx = r.conciliados.indexOf(m);
      return `<tr>
        <td class="name">${bs.map((b) => `${esc(b.historico)}<span class="sub">${BR(b.data)}</span>`).join('')}</td>
        <td class="num ${vb < 0 ? 'neg' : ''}">${R(vb)}</td>
        <td>${cs2.map((c) => `${esc(c.nome || c.descricao)}<span class="sub">${esc(c.id)} · ${esc(c.forma || c.tipo)}${c.parcelas > 1 ? ` ${c.parcelas}x` : ''}${m.parcela ? ` · parcela ${m.parcela}` : ''}${c.vencimento ? ` · vence ${BR(c.vencimento)}` : c.dataVenda ? ` · venda ${BR(c.dataVenda)}` : ''}</span>`).join('')}</td>
        <td class="num">${R(vc)}</td>
        <td class="como">${selo} <span class="tag">${esc(TIPOS[m.tipo] || m.tipo)}</span><span class="sub">${esc(m.detalhe || '')}</span></td>
        <td class="num ${m.diferenca < 0 ? 'neg' : m.diferenca > 0 ? 'pos' : ''}">${m.diferenca ? R(m.diferenca) : '—'}</td>
        <td><div class="par-acoes"><button class="botao mini" data-acao="desfazer" data-i="${idx}" type="button" aria-label="Desfazer este par">Desfazer</button></div></td></tr>`;
    }).join('') || '<tr><td colspan="7" class="nota">Nenhum par ainda.</td></tr>';
  }
  $('#btn-todos-certos').addEventListener('click', () => {
    for (const m of estado.resultado.conciliados.filter((x) => x.status === 'sugestao')) {
      estado.opcoes.fixos = estado.opcoes.fixos.filter((f) => !(f.banco.join() === m.banco.join() && f.contas.join() === m.contas.join()));
      estado.opcoes.fixos.push({ banco: m.banco, contas: m.contas, tipo: m.tipo, detalhe: m.detalhe, origem: 'pessoa', falta: m.falta, revisado: true });
    }
    recalcular(); salvar();
  });
  const aoClicarPar = (ev) => {
    const b = ev.target.closest('button[data-acao]'); if (!b) return;
    const m = estado.resultado.conciliados[Number(b.dataset.i)];
    const mesmo = (f) => f.banco.slice().sort().join() === m.banco.slice().sort().join() && f.contas.slice().sort().join() === m.contas.slice().sort().join();
    estado.opcoes.fixos = estado.opcoes.fixos.filter((f) => !mesmo(f));
    if (b.dataset.acao === 'confirmar') estado.opcoes.fixos.push({ banco: m.banco, contas: m.contas, tipo: m.tipo, detalhe: m.detalhe, origem: 'pessoa', falta: m.falta, revisado: true });
    else estado.opcoes.recusados.push({ banco: m.banco, contas: m.contas });
    recalcular(); salvar();
  };
  $('#conc-corpo').addEventListener('click', aoClicarPar); $('#rev-corpo').addEventListener('click', aoClicarPar);

  function desenharPendencias() {
    const r = estado.resultado;
    $('#pend-vazio').hidden = !!r; $('#pend-corpo').hidden = !r;
    if (!r) return;
    const B = Object.fromEntries(estado.extrato.lancamentos.map((l) => [l.id, l])), Cc = Object.fromEntries(estado.contas.map((c) => [c.id, c]));
    const ia = (p) => (p.motivoIA ? `<span class="ia-txt"><b>Claude:</b> ${esc(p.motivoIA)}${p.acaoIA ? ` ${esc(p.acaoIA)}` : ''}</span>` : '');
    $('#n-banco').textContent = `${r.soNoBanco.length} ${r.soNoBanco.length === 1 ? 'lançamento' : 'lançamentos'}`;
    const juntar = estado.modoJuntar;
    // fora do modo "Juntar à mão", cada item tem só o botão de revisado: marcar não concilia nada
    const marca = (chave, rotulo, sel, attr) => (juntar
      ? `<input type="checkbox" ${attr} aria-label="Marcar ${esc(rotulo)} para juntar" ${sel ? 'checked' : ''}>`
      : `<button type="button" class="rev${estado.revisadas.has(chave) ? ' feito' : ''}" data-rev="${esc(chave)}" aria-pressed="${estado.revisadas.has(chave)}" aria-label="${estado.revisadas.has(chave) ? 'Revisado' : 'Marcar como revisado'}: ${esc(rotulo)}">${estado.revisadas.has(chave) ? '✓' : ''}</button>`);
    const cls = (base, chave) => `${base}${!juntar && estado.revisadas.has(chave) ? ' revisada' : ''}`;
    $('#pend-banco').innerHTML = r.soNoBanco.map((p) => { const b = B[p.id], k = `b:${b.id}`; return `<li class="${cls(/Rendimento/.test(p.grupo) ? 'neutro' : /Estorno/.test(p.grupo) ? 'ruim' : '', k)}">
      ${marca(k, b.historico, estado.selB.has(b.id), `data-b="${esc(b.id)}"`)}
      <span class="t">${esc(b.historico)}<span class="sub nota">${BR(b.data)} · ${esc(p.grupo)}</span></span><span class="v ${b.valor < 0 ? 'neg' : ''}">${R(b.valor)}</span>
      <span class="m">${esc(p.motivo)}</span><span class="a"><b>O que fazer:</b> ${esc(p.acao)}</span>${ia(p)}</li>`; }).join('') || '<li class="neutro"><span></span><span class="t">Nada sobrou no banco.</span></li>';
    $('#n-planilha').textContent = `${r.soNaPlanilha.length} ${r.soNaPlanilha.length === 1 ? 'conta' : 'contas'}`;
    $('#pend-planilha').innerHTML = r.soNaPlanilha.map((p) => { const c = Cc[p.id], k = `c:${c.id}`; return `<li class="${cls(p.situacao === 'duplicado' ? '' : 'ruim', k)}">
      ${marca(k, c.nome || c.descricao, estado.selC.has(c.id), `data-c="${esc(c.id)}"`)}
      <span class="t">${esc(c.nome || c.descricao)}<span class="sub nota">${esc(c.id)} · ${c.tipo === 'pagar' ? 'a pagar' : 'a receber'}${c.vencimento ? ` · vence ${BR(c.vencimento)}` : ''}</span></span><span class="v">${R(valorConta(c))}</span>
      <span class="m">${esc(p.motivo)}</span><span class="a"><b>O que fazer:</b> ${esc(p.acao)}</span>${ia(p)}</li>`; }).join('') || '<li class="neutro"><span></span><span class="t">Nada sobrou na planilha.</span></li>';
    const val = r.conciliados.filter((m) => ['parcial', 'divergencia'].includes(m.tipo));
    $('#pend-valores').innerHTML = val.map((m) => { const c = Cc[m.contas[0]], b = B[m.banco[0]], k = `v:${m.banco.join('+')}=${m.contas.join('+')}`; return `<li class="${cls(m.tipo === 'parcial' ? 'ruim' : '', k)}">${juntar ? '<span></span>' : marca(k, c.nome, false, '')}
      <span class="t">${esc(c.nome)} <span class="tag">${esc(TIPOS[m.tipo])}</span><span class="sub nota">${esc(b.historico)} · ${BR(b.data)}</span></span><span class="v neg">${R(m.diferenca)}</span>
      <span class="m">${esc(m.detalhe)}</span><span class="a"><b>O que fazer:</b> ${m.tipo === 'parcial' ? 'Cobrar o restante.' : 'Corrigir o valor na planilha.'}</span></li>`; }).join('') || '<li class="neutro"><span></span><span class="t">Nenhuma diferença de valor sem explicação.</span></li>';
    const fut = [...r.parcelasFuturas.flatMap((f) => f.proximas.map((p) => ({ txt: `${Cc[f.conta].nome} · parcela ${p.parcela} (${f.conta})`, data: p.data, v: p.liquido }))),
      ...r.aVencer.map((a) => ({ txt: `${Cc[a.conta].nome} (${a.conta})`, data: a.data, v: a.valor }))].sort((a, b) => (a.data < b.data ? -1 : 1));
    $('#pend-futuro').innerHTML = fut.map((f) => `<li><span class="t">${esc(f.txt)}<span class="sub nota">previsto para ${BR(f.data)}</span></span><span class="v">${R(f.v)}</span></li>`).join('') || '<li><span class="t nota">Nada previsto para depois do período.</span></li>';
    desenharBarra(chavesPendentes(r));
    desenharManual();
  }
  function chavesPendentes(r) {
    return [...r.soNoBanco.map((p) => `b:${p.id}`), ...r.soNaPlanilha.map((p) => `c:${p.id}`),
      ...r.conciliados.filter((m) => ['parcial', 'divergencia'].includes(m.tipo)).map((m) => `v:${m.banco.join('+')}=${m.contas.join('+')}`)];
  }
  function desenharBarra(chaves) {
    const feitas = chaves.filter((k) => estado.revisadas.has(k)).length, juntar = estado.modoJuntar;
    $('#pend-barra').hidden = juntar || !chaves.length;
    $('#rev-texto').textContent = feitas === chaves.length ? `Tudo revisado: ${chaves.length} ${chaves.length === 1 ? 'item' : 'itens'}.` : `${feitas} de ${chaves.length} revisados.`;
    const b = $('#btn-revisar-todas'); b.textContent = feitas === chaves.length ? 'Desmarcar todas' : 'Marcar todas como revisadas';
    b.classList.toggle('principal', feitas !== chaves.length);
  }
  $('#pend-corpo').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-rev]'); if (!b) return;
    const k = b.dataset.rev; estado.revisadas.has(k) ? estado.revisadas.delete(k) : estado.revisadas.add(k);
    salvar(); desenharPendencias();
  });
  $('#btn-revisar-todas').addEventListener('click', () => {
    const chaves = chavesPendentes(estado.resultado), todas = chaves.every((k) => estado.revisadas.has(k));
    for (const k of chaves) (todas ? estado.revisadas.delete(k) : estado.revisadas.add(k));
    salvar(); desenharPendencias();
  });
  $('#btn-modo-juntar').addEventListener('click', () => { estado.modoJuntar = true; estado.selB.clear(); estado.selC.clear(); desenharPendencias(); });
  $('#pend-corpo').addEventListener('change', (ev) => {
    const cb = ev.target; if (cb.type !== 'checkbox') return;
    if (cb.dataset.b) (cb.checked ? estado.selB.add(cb.dataset.b) : estado.selB.delete(cb.dataset.b));
    if (cb.dataset.c) (cb.checked ? estado.selC.add(cb.dataset.c) : estado.selC.delete(cb.dataset.c));
    desenharManual();
  });
  function desenharManual() {
    const nb = estado.selB.size, nc = estado.selC.size;
    $('#manual').hidden = !estado.modoJuntar;
    if (!estado.modoJuntar) return;
    if (!nb && !nc) { $('#manual-texto').textContent = 'Juntar à mão: marque o item do banco e as contas da planilha que ele paga. Use só quando você sabe que eles são o mesmo pagamento.'; $('#btn-manual').disabled = true; return; }
    const B = Object.fromEntries(estado.extrato.lancamentos.map((l) => [l.id, l]));
    const vb = [...estado.selB].reduce((a, id) => a + B[id].valor, 0), vc = nomesContas([...estado.selC]).reduce((a, c) => a + valorConta(c), 0);
    $('#manual-texto').textContent = `Banco ${R(vb)} · planilha ${R(vc)}${nb && nc ? ` · diferença ${R(vb - vc)}` : ''}`;
    $('#btn-manual').disabled = !nb || !nc;
  }
  $('#btn-manual').addEventListener('click', () => {
    const banco = [...estado.selB], contas = [...estado.selC];
    const B = Object.fromEntries(estado.extrato.lancamentos.map((l) => [l.id, l]));
    const vb = banco.reduce((a, id) => a + B[id].valor, 0), vc = nomesContas(contas).reduce((a, c) => a + valorConta(c), 0);
    const aplicar = () => {
      estado.opcoes.fixos.push({ banco, contas, tipo: 'manual', origem: 'pessoa', detalhe: vb === vc ? 'Conciliado à mão; os valores batem.' : `Conciliado à mão com diferença de ${R(vb - vc)}.` });
      estado.modoJuntar = false;
      recalcular(); salvar();
    };
    if (vb === vc) return aplicar();
    // valores diferentes: juntar itens que não têm relação esconde pendências de verdade, então pede confirmação
    const d = $('#dialogo');
    $('#dialogo-texto').textContent = `Os valores não batem: o banco soma ${R(vb)} e a planilha ${R(vc)} (diferença de ${R(vb - vc)}). Esses itens ${banco.length + contas.length > 3 ? 'parecem não ter relação entre si e ' : ''}deixariam de aparecer como pendência. Conciliar à mão mesmo assim?`;
    $('#dialogo-sim').textContent = 'Conciliar mesmo assim';
    d.onclose = () => { if (d.returnValue === 'sim') aplicar(); };
    d.showModal();
  });
  $('#btn-manual-limpar').addEventListener('click', () => { estado.selB.clear(); estado.selC.clear(); estado.modoJuntar = false; desenharPendencias(); });

  function desenharPainel() {
    const r = estado.resultado;
    $('#painel-vazio').hidden = !!r; $('#painel-corpo').hidden = !r; $('#btn-excel').hidden = !r;
    if (!r) return;
    const s = r.resumo, p = r.periodo;
    $('#painel-titulo').textContent = `Painel · ${BR(p.inicio)} a ${BR(p.fim)}`;
    const dif = s.saldoFinal - s.saldoPrevistoPlanilha;
    const num = (v, t, cls = '') => `<div class="numero ${cls}"><b class="${typeof v === 'number' && v < 0 ? 'neg' : ''}">${typeof v === 'number' ? R(v) : esc(v)}</b><span>${esc(t)}</span></div>`;
    const c = desenharContadores();
    const atalho = (aba, n, t, sub) => `<a class="atalho ${n && aba !== 'conciliados' ? 'trabalho' : ''}" href="#${aba}"><b>${n}</b><span>${esc(t)}</span><small>${esc(sub)}</small></a>`;
    $('#painel-atalhos').innerHTML = atalho('revisar', c.nRev, 'para revisar', c.nRev ? 'pares com dúvida' : 'nada com dúvida') +
      atalho('conciliados', c.nConc, 'conciliados', 'bateram') + atalho('pendencias', c.nPend, 'pendências', c.nPend ? 'para resolver' : 'nada sobrou');
    $('#painel-numeros').innerHTML = num(s.saldoFinal, 'Saldo final no banco') + num(s.saldoPrevistoPlanilha, 'Saldo previsto pela planilha') +
      num(dif, s.ponteFecha ? 'Diferença, toda explicada abaixo' : 'Diferença (parte sem explicação)', 'destaque') +
      num(`${String(s.percentual).replace('.', ',')}%`, `${s.conciliadosBanco} de ${s.lancamentosBanco} lançamentos casados`) +
      num(-s.taxasMaquininha, 'Taxas da maquininha no período') + num(s.faltaReceber, 'Falta receber dos clientes');
    $('#ponte-nota').textContent = `Saldo inicial de ${R(s.saldoInicial)} mais o que a planilha previa para o período, item por item até o saldo do banco.${s.saldoConfere === false ? ' Atenção: os lançamentos do extrato não fecham com o saldo informado pelo banco.' : ''}`;
    // os dois saldos como linhas de total; no meio, cada item como barra a partir do centro (vermelho tira, verde soma),
    // na escala do maior item, para que os pequenos também apareçam
    const maior = Math.max(...s.ponte.map((x) => Math.abs(x.valor)), 1);
    const linhaTotal = (t, v, cls) => `<div class="degrau total ${cls}"><span>${esc(t)}</span><span></span><span class="v">${R(v)}</span></div>`;
    $('#ponte').innerHTML = linhaTotal('Saldo previsto pela planilha', s.saldoPrevistoPlanilha, 'inicio') + s.ponte.map((x) => {
      const w = Math.max(1.5, (Math.abs(x.valor) / maior) * 50);
      return `<div class="degrau ${x.valor >= 0 ? 'mais' : 'menos'}"><span>${esc(x.item)}</span><span class="trilho"><i style="${x.valor >= 0 ? 'left:50%' : 'right:50%'};width:${w}%"></i></span><span class="v ${x.valor < 0 ? 'neg' : ''}">${x.valor > 0 ? '+' : ''}${R(x.valor)}</span></div>`;
    }).join('') + linhaTotal('Saldo final no banco', s.saldoFinal, 'fim');
    desenharPrecisao(r);
    const cont = {}; r.conciliados.forEach((m) => { cont[m.tipo] = (cont[m.tipo] || 0) + 1; });
    const maxc = Math.max(...Object.values(cont), 1);
    $('#painel-tipos').innerHTML = Object.entries(cont).sort((a, b) => b[1] - a[1]).map(([t, n]) =>
      `<div class="barra"><span>${esc(TIPOS[t] || t)}</span><span class="trilho"><i style="width:${(n / maxc) * 100}%"></i></span><span class="v">${n}</span></div>`).join('');
  }

  /** Só com os exemplos: compara o resultado com o gabarito guardado junto com os dados fictícios. */
  function desenharPrecisao(r) {
    const g = estado.gabarito, bloco = $('#bloco-precisao');
    bloco.hidden = !(estado.ehExemplo && g && g.conciliados);
    if (bloco.hidden) return;
    const chave = (m) => `${[...m.banco].sort().join('+')}=${[...(m.planilha || m.contas)].sort().join('+')}`;
    const certo = new Set(g.conciliados.map(chave)), dificeis = new Set(g.conciliados.filter((m) => m.resolvido_por === 'ia').map(chave));
    const feitos = r.conciliados.map(chave);
    const acertos = feitos.filter((k) => certo.has(k)).length, errados = feitos.filter((k) => !certo.has(k)).length;
    const difOk = feitos.filter((k) => dificeis.has(k)).length;
    const sobraB = new Set(r.soNoBanco.map((p) => p.id)), sobraP = new Set(r.soNaPlanilha.map((p) => p.id));
    const pendOk = g.so_no_banco.filter((p) => sobraB.has(p.banco)).length + g.so_na_planilha.filter((p) => sobraP.has(p.planilha)).length;
    const pendTotal = g.so_no_banco.length + g.so_na_planilha.length;
    const daIA = r.conciliados.filter((m) => m.origem === 'ia' && dificeis.has(chave(m))).length;
    const manuais = r.conciliados.filter((m) => m.origem === 'pessoa' && m.tipo === 'manual').length;
    const usouIA = r.conciliados.some((m) => m.origem === 'ia');
    const porque = !IA.provedor ? 'a IA não está disponível nesta página (ela funciona quando a página é aberta dentro do Claude)'
      : estado.iaFalhou ? 'a IA não foi liberada nesta página'
      : estado.iaRodou ? 'o Claude respondeu, mas nenhuma sugestão dele passou na conferência do código'
      : 'ainda não houve toque em "Analisar com o Claude" nesta conta';
    const quem = usouIA
      ? `IA ligada. A IA acertou ${daIA} de ${dificeis.size} casos difíceis${daIA < dificeis.size ? ' e a semelhança de nomes cobriu o que sobrou' : ''}`
      : `sem IA, porque ${porque}. Os casos difíceis ficaram com a semelhança de nomes`;
    const aviso = manuais ? `Atenção: esta conta inclui ${manuais} ${manuais === 1 ? 'conciliação feita' : 'conciliações feitas'} à mão, que ${manuais === 1 ? 'entra' : 'entram'} na conta acima.` : '';
    const cel = (v, t, ok) => `<div><b class="${ok === true ? 'ok' : ok === false ? 'neg' : ''}">${esc(v)}</b><span>${esc(t)}</span></div>`;
    $('#precisao').innerHTML = cel(`${acertos} de ${certo.size}`, 'conciliações certas', acertos === certo.size) + cel(String(errados), 'conciliações erradas', errados === 0) +
      cel(`${difOk} de ${dificeis.size}`, 'casos difíceis (nomes, agrupados, parciais)', difOk === dificeis.size) + cel(`${pendOk} de ${pendTotal}`, 'pendências apontadas certo', pendOk === pendTotal) +
      `<p class="${usouIA ? '' : 'sem-ia'}"><strong>${usouIA ? 'Com IA' : 'IA não rodou'}:</strong> ${esc(quem)}.</p>` +
      (aviso ? `<p class="sem-ia">${esc(aviso)}</p>` : '') +
      ((manuais || !usouIA) ? `<p><button class="botao${usouIA ? '' : ' principal'}" id="btn-medir" type="button">${IA.provedor && !estado.iaFalhou ? 'Medir de novo do zero, com o Claude' : 'Medir de novo do zero'}</button></p>` : '');
  }

  // ---------- Excel ----------
  function baixarExcel() {
    const r = estado.resultado; if (!r) return;
    const B = Object.fromEntries(estado.extrato.lancamentos.map((l) => [l.id, l])), Cc = Object.fromEntries(estado.contas.map((c) => [c.id, c]));

    const s = r.resumo;
    const resumo = [['Período', `${BR(r.periodo.inicio)} a ${BR(r.periodo.fim)}`], ['Saldo inicial', s.saldoInicial], ['Saldo previsto pela planilha', s.saldoPrevistoPlanilha],
      ...s.ponte.map((p) => [`  ${p.item}`, p.valor]), ['Saldo final no banco', s.saldoFinal], ['', null],
      ['Lançamentos do banco casados', `${s.conciliadosBanco} de ${s.lancamentosBanco} (${String(s.percentual).replace('.', ',')}%)`], ['Taxas da maquininha', -s.taxasMaquininha], ['Falta receber', s.faltaReceber]];
    const conc = r.conciliados.slice().sort((a, b) => (B[a.banco[0]].data < B[b.banco[0]].data ? -1 : B[a.banco[0]].data > B[b.banco[0]].data ? 1 : 0)).map((m) => {
      const bs = m.banco.map((id) => B[id]), cs = m.contas.map((id) => Cc[id]);
      return [bs[0].data, bs.map((b) => b.historico).join(' + '), bs.reduce((a, b) => a + b.valor, 0), m.contas.join(' + '), cs.map((c) => c.nome || c.descricao).join(' + '),
        cs.reduce((a, c) => a + valorConta(c), 0), m.diferenca, TIPOS[m.tipo] || m.tipo, QUEM[quemCasou(m)], m.detalhe || ''];
    });
    const rev = (k) => (estado.revisadas.has(k) ? 'Sim' : 'Não');
    const pend = [...r.soNoBanco.map((p) => { const b = B[p.id]; return ['Banco', p.id, b.data, b.historico, b.valor, p.grupo, p.motivoIA || p.motivo, p.acaoIA || p.acao, rev(`b:${p.id}`)]; }),
      ...r.soNaPlanilha.map((p) => { const c = Cc[p.id]; return ['Planilha', p.id, c.vencimento || c.dataVenda, c.nome || c.descricao, valorConta(c), { duplicado: 'Lançamento duplicado', nao_recebido: 'Não recebido', pagamento_nao_encontrado: 'Pagamento não encontrado', em_aberto: 'Em aberto' }[p.situacao], p.motivoIA || p.motivo, p.acaoIA || p.acao, rev(`c:${p.id}`)]; }),
      ...r.conciliados.filter((m) => ['parcial', 'divergencia'].includes(m.tipo)).map((m) => ['Valor', m.contas.join(' + '), B[m.banco[0]].data, Cc[m.contas[0]].nome, m.diferenca, TIPOS[m.tipo], m.detalhe, m.tipo === 'parcial' ? 'Cobrar o restante.' : 'Corrigir o valor na planilha.', rev(`v:${m.banco.join('+')}=${m.contas.join('+')}`)])];
    const parDe = {}; r.conciliados.forEach((m) => m.banco.forEach((id) => { parDe[id] = m; }));
    const ext = estado.extrato.lancamentos.map((b) => [b.data, b.historico, b.documento || '', b.valor, parDe[b.id] ? 'Conciliado' : 'Pendente', parDe[b.id] ? parDe[b.id].contas.join(' + ') : '']);
    const bytes = X.gravar([
      { nome: 'Resumo', colunas: [{ titulo: 'Item', largura: 38 }, { titulo: 'Valor', largura: 22, tipo: 'reais' }], linhas: resumo.map(([a, b]) => [a, typeof b === 'number' ? b : null]).map((l, i) => (typeof resumo[i][1] === 'string' ? [l[0] + ': ' + resumo[i][1], null] : l)) },
      { nome: 'Conciliados', colunas: [{ titulo: 'Data no banco', tipo: 'data', largura: 13 }, { titulo: 'Histórico do banco', largura: 40 }, { titulo: 'Valor no banco', tipo: 'reais', largura: 15 },
        { titulo: 'Contas', largura: 12 }, { titulo: 'Cliente ou fornecedor', largura: 30 }, { titulo: 'Valor na planilha', tipo: 'reais', largura: 16 }, { titulo: 'Diferença', tipo: 'reais', largura: 13 },
        { titulo: 'Como casou', largura: 20 }, { titulo: 'Situação', largura: 20 }, { titulo: 'Explicação', largura: 80 }], linhas: conc },
      { nome: 'Pendências', colunas: [{ titulo: 'Onde', largura: 10 }, { titulo: 'ID', largura: 10 }, { titulo: 'Data', tipo: 'data', largura: 12 }, { titulo: 'Descrição', largura: 36 },
        { titulo: 'Valor', tipo: 'reais', largura: 14 }, { titulo: 'Tipo', largura: 26 }, { titulo: 'Motivo', largura: 70 }, { titulo: 'O que fazer', largura: 50 }, { titulo: 'Revisado', largura: 10 }], linhas: pend },
      { nome: 'Extrato', colunas: [{ titulo: 'Data', tipo: 'data', largura: 12 }, { titulo: 'Histórico', largura: 40 }, { titulo: 'Documento', largura: 20 }, { titulo: 'Valor', tipo: 'reais', largura: 14 },
        { titulo: 'Situação', largura: 12 }, { titulo: 'Contas', largura: 14 }], linhas: ext }
    ]);
    const nome = `conciliacao-${r.periodo.inicio.slice(0, 7)}.xlsx`;
    const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    if (downloads) { // dentro do Claude, a página não baixa arquivos sozinha: pede ao Claude
      downloads.save({ filename: nome, data: blob }).catch((e) => { if (e && e.code !== 'declined') $('#msg-painel').textContent = 'Não consegui oferecer o arquivo agora.'; });
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = nome; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  let downloads = null;
  if (window.claude && typeof window.claude.use === 'function') window.claude.use('downloads').then((d) => { downloads = d; }).catch(() => {});
  $('#btn-excel').addEventListener('click', baixarExcel);
  for (const b of ['#btn-ia', '#btn-ia-pend']) $(b).addEventListener('click', () => { if (!estado.iaOcupada) analisarComIA(); });

  // ---------- entradas ----------
  const lerArquivo = (f) => f.arrayBuffer().then((buf) => ({ nome: f.name, buf }));
  $('#arq-extrato').addEventListener('change', async (ev) => { const f = ev.target.files[0]; if (f) await receberExtrato(f.name, await f.arrayBuffer()); ev.target.value = ''; });
  $('#arq-planilha').addEventListener('change', async (ev) => { const fs = [...ev.target.files]; if (fs.length) await receberPlanilha(await Promise.all(fs.map(lerArquivo))); ev.target.value = ''; });
  for (const [sel, f] of [['#soltar-extrato', async (fs) => receberExtrato(fs[0].name, await fs[0].arrayBuffer())], ['#soltar-planilha', async (fs) => receberPlanilha(await Promise.all(fs.map(lerArquivo)))]]) {
    const z = $(sel);
    z.addEventListener('dragover', (e) => { e.preventDefault(); z.classList.add('sobre'); });
    z.addEventListener('dragleave', () => z.classList.remove('sobre'));
    z.addEventListener('drop', async (e) => { e.preventDefault(); z.classList.remove('sobre'); const fs = [...e.dataTransfer.files]; if (fs.length) await f(fs); });
  }
  $('#btn-exemplos').addEventListener('click', async () => {
    const b = $('#btn-exemplos'); b.disabled = true; b.textContent = 'Carregando os exemplos…';
    try {
      const pegar = async (n) => { const r = await fetch(`exemplos/${n}`); if (!r.ok) throw new Error(`Não carreguei ${n}`); return r.arrayBuffer(); };
      const ofx = await pegar('extrato-banco-exemplo-dez2026.ofx');
      estado.extrato = await lerExtrato('extrato-banco-exemplo-dez2026.ofx', ofx); estado.extratoNome = 'extrato-banco-exemplo-dez2026.ofx';
      try { // o Excel de exemplo; onde ele não puder ser baixado, a mesma planilha em CSV
        estado.abas = await lerPlanilhaArquivos([{ nome: 'planilha-loja-dez2026.xlsx', buf: await pegar('planilha-loja-dez2026.xlsx') }]); estado.planilhaNome = 'planilha-loja-dez2026.xlsx';
      } catch (e) {
        const nomes = ['planilha-loja-dez2026-a-receber.csv', 'planilha-loja-dez2026-a-pagar.csv'];
        estado.abas = await lerPlanilhaArquivos(await Promise.all(nomes.map(async (n) => ({ nome: n, buf: await pegar(n) })))); estado.planilhaNome = nomes.join(', ');
      }
      try { estado.gabarito = JSON.parse(decodificar(await pegar('gabarito.json'))); } catch (e) { estado.gabarito = null; }
      estado.ehExemplo = true;
      Object.assign(estado, { ajustes: {}, explicacoesIA: [], iaRodou: false, avisoVersao: '', revisadas: new Set(), modoJuntar: false, opcoes: { taxas: { ...C.CONFIG_PADRAO.taxas }, fixos: [], recusados: [] } });
      await depoisDeCarregar();
      location.hash = estado.resultado && estado.resultado.conciliados.some(ehParaRevisar) ? '#revisar' : '#conciliados';
    } catch (e) { $('#msg-enviar').textContent = e.message; $('#ajustes').hidden = false; }
    b.disabled = false; b.textContent = 'Testar com os exemplos';
  });
  $('#btn-taxas').addEventListener('click', () => {
    const n = (sel) => Number(String($(sel).value).replace(',', '.'));
    const t = { debito: n('#tx-debito'), credito: n('#tx-credito'), parcelado: n('#tx-parcelado') };
    if (Object.values(t).some((v) => !isFinite(v) || v < 0 || v > 20)) { $('#msg-enviar').textContent = 'Confira as taxas: use números entre 0 e 20.'; return; }
    estado.opcoes.taxas = t; estado.opcoes.fixos = estado.opcoes.fixos.filter((f) => f.origem === 'pessoa');
    recalcular(); salvar(); $('#msg-enviar').textContent = 'Taxas aplicadas e conciliação refeita.';
  });
  $('#btn-limpar').addEventListener('click', () => {
    const d = $('#dialogo'); $('#dialogo-texto').textContent = 'Apagar o extrato, a planilha e as confirmações guardadas neste navegador?'; $('#dialogo-sim').textContent = 'Apagar';
    d.onclose = () => { if (d.returnValue !== 'sim') return; localStorage.removeItem(CHAVE);
      Object.assign(estado, { extrato: null, abas: null, contas: [], infoAbas: [], resultado: null, ajustes: {}, explicacoesIA: [], iaStatus: '', iaRodou: false, avisoVersao: '', revisadas: new Set(), modoJuntar: false, opcoes: { taxas: { ...C.CONFIG_PADRAO.taxas }, fixos: [], recusados: [] } });
      desenhar(); };
    d.showModal();
  });

  $('#precisao').addEventListener('click', async (ev) => {
    if (!ev.target.closest('#btn-medir')) return;
    estado.opcoes.fixos = []; estado.opcoes.recusados = []; estado.explicacoesIA = []; estado.iaRodou = false; estado.iaStatus = '';
    recalcular(); salvar();
    if (IA.provedor && !estado.iaFalhou) await analisarComIA();
  });

  // ---------- guia da primeira visita ----------
  const CHAVE_GUIA = 'conciliacao-guia-visto';
  function desenharGuia() {
    let visto = false; try { visto = localStorage.getItem(CHAVE_GUIA) === '1'; } catch (e) { /* sem armazenamento: mostra o guia */ }
    $('#guia').hidden = visto;
    $('#guia-ia').textContent = IA.provedor ? 'A IA (Claude) está ligada nesta página: ela analisa os casos difíceis quando você toca em "Analisar as pendências com o Claude".'
      : 'Nesta página a IA não está ligada: os casos difíceis usam semelhança de nomes. A IA (Claude) funciona quando a página é aberta dentro do Claude ou numa instalação com servidor.';
  }
  $('#btn-guia-ok').addEventListener('click', () => { try { localStorage.setItem(CHAVE_GUIA, '1'); } catch (e) { /* ignora */ } $('#guia').hidden = true; });

  // ---------- início ----------
  restaurar();
  irPara(location.hash.slice(1));
  recalcular();
  desenharGuia();
  IA.detectar().then(() => { recalcular(); desenharGuia(); });
})();
