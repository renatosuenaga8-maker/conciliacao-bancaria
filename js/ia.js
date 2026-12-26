/* Camada de IA da conciliação.
   O código casa tudo que é certeza matemática. O que sobra (nomes abreviados, empates de valor, pagamentos agrupados,
   parciais, TED sem nome, erros de digitação) vai para o Claude, que devolve sugestões em JSON.
   Cada sugestão passa pela conferência do código (validar): ids existentes e livres, mesmo sentido do dinheiro e
   diferença compatível com o tipo. Só então vira "sugestão" para a pessoa confirmar.
   Provedores, como no leitor de notas:
   - "claude": página aberta dentro do Claude (artifact), usa a conta Claude de quem está vendo, sem custo de API;
   - "servidor": instalação própria, chama servidor/servidor.mjs, que guarda a chave da API da Anthropic.
   Sem IA, o conciliador usa a heurística de nomes. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    let instrucoes = null;
    try { instrucoes = require('../config/instrucoes.js'); } catch (e) { /* usa as instruções genéricas */ }
    module.exports = factory(require('./util.js'), require('./conciliador.js'), instrucoes);
  } else root.IA = factory(root.Util, root.Conciliador, root.InstrucoesIA);
})(typeof self !== 'undefined' ? self : this, function (U, Conciliador, instrucoesProprias) {
  'use strict';

  const TIPOS = ['exato', 'data_diferente', 'empate_valor', 'sem_nome', 'agrupado', 'parcial', 'divergencia', 'multa_juros', 'desconto', 'lote_debito', 'credito_taxa', 'parcela'];

  // As instruções completas podem ficar em config/instrucoes.js (fora do repositório). Sem elas, usa estas.
  const INSTRUCOES = instrucoesProprias || `Você ajuda a conciliar o extrato bancário de uma pequena empresa brasileira com a planilha de contas a receber e a pagar.
Recebe os lançamentos do banco e as contas da planilha que as regras automáticas não conseguiram casar.
Proponha pares só quando houver evidência: nome parecido (abreviações e iniciais contam), mesmo valor ou soma exata,
data próxima do vencimento, número do documento no histórico. Use apenas os ids recebidos e cada id no máximo uma vez.
Tipos: empate_valor (dois valores iguais, o nome decide), sem_nome (banco sem nome, valor único), agrupado (um lançamento paga várias contas,
soma exata), parcial (pagou menos que a conta), divergencia (valor digitado diferente, como dígitos trocados), multa_juros, desconto,
data_diferente, exato, lote_debito, credito_taxa, parcela.
Para o que continuar sem par, explique em português simples o motivo provável e a ação para o dono da loja
(lançar tarifa, cobrar cliente, conferir duplicidade, verificar estorno). Não invente valores nem ids.`;

  const ESQUEMA = {
    type: 'object', additionalProperties: false, required: ['sugestoes', 'pendencias'],
    properties: {
      sugestoes: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['banco', 'contas', 'tipo', 'explicacao'],
        properties: { banco: { type: 'array', items: { type: 'string' } }, contas: { type: 'array', items: { type: 'string' } },
          tipo: { type: 'string', enum: TIPOS }, explicacao: { type: 'string' } } } },
      pendencias: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['id', 'motivo', 'acao'],
        properties: { id: { type: 'string' }, motivo: { type: 'string' }, acao: { type: 'string' } } } }
    }
  };

  const fmt = (c) => (c / 100).toFixed(2);
  /** Monta o pedido com o que sobrou depois das regras. Só vai o necessário: ids, datas, históricos, nomes e valores. */
  function montarPedido(resultado, extrato, contas) {
    const B = Object.fromEntries(extrato.lancamentos.map((l) => [l.id, l])), C = Object.fromEntries(contas.map((c) => [c.id, c]));
    const banco = resultado.soNoBanco.map((p) => B[p.id]).map((b) => `${b.id} | ${b.data} | ${b.historico} | ${fmt(b.valor)}`);
    const plan = resultado.soNaPlanilha.map((p) => C[p.id]).map((c) =>
      `${c.id} | ${c.tipo} | ${c.nome}${c.descricao ? ` (${c.descricao})` : ''} | ${c.forma}${c.parcelas > 1 ? ` ${c.parcelas}x` : ''} | venda ${c.dataVenda || '-'} | vencimento ${c.vencimento || '-'} | ${fmt(c.valor)} | ${c.documento || '-'} | ${c.status || '-'}`);
    const t = resultado.config.taxas;
    return `Período do extrato: ${resultado.periodo.inicio} a ${resultado.periodo.fim}.
Taxas da maquininha: débito ${t.debito}% (D+1, em lote por dia), crédito ${t.credito}% (D+30), parcelado ${t.parcelado}% por parcela.
Valores do banco: positivo entrou, negativo saiu. Valores da planilha sempre positivos; o tipo diz se é a receber ou a pagar.

Lançamentos do banco sem par (id | data | histórico | valor):
${banco.join('\n') || '(nenhum)'}

Contas da planilha sem par (id | tipo | nome | forma | datas | valor | documento | status):
${plan.join('\n') || '(nenhuma)'}

Responda só com o objeto JSON pedido: sugestoes (pares propostos) e pendencias (motivo e ação para cada id que continuar sem par).`;
  }

  /** Confere cada sugestão da IA com matemática. Devolve as aceitas (como pares fixos) e as recusadas com o motivo. */
  function validar(resposta, resultado, extrato, contas) {
    const cfg = resultado.config;
    const B = Object.fromEntries(extrato.lancamentos.map((l) => [l.id, l])), C = Object.fromEntries(contas.map((c) => [c.id, c]));
    const livresB = new Set(resultado.soNoBanco.map((p) => p.id)), livresC = new Set(resultado.soNaPlanilha.map((p) => p.id));
    const sim = Conciliador.criarComparador(contas);
    const aceitas = [], recusadas = [];
    for (const s of (resposta && Array.isArray(resposta.sugestoes) ? resposta.sugestoes : [])) {
      const recusar = (motivo) => recusadas.push({ sugestao: s, motivo });
      const bs = [...new Set(s.banco || [])], cs = [...new Set(s.contas || [])];
      if (!bs.length || !cs.length) { recusar('Sugestão sem lançamento do banco ou sem conta.'); continue; }
      if (!TIPOS.includes(s.tipo)) { recusar('Tipo desconhecido.'); continue; }
      if (bs.some((id) => !livresB.has(id)) || cs.some((id) => !livresC.has(id))) { recusar('Usa um id que não existe ou que já foi conciliado.'); continue; }
      const somaB = bs.reduce((a, id) => a + B[id].valor, 0);
      const sinais = new Set(cs.map((id) => (C[id].tipo === 'pagar' ? -1 : 1)));
      if (sinais.size > 1 || [...sinais][0] !== Math.sign(somaB)) { recusar('Mistura entrada com saída.'); continue; }
      const sinal = [...sinais][0];
      // tarifa, rendimento e estorno são do banco: não pagam conta da planilha, diga a IA o que disser
      if (bs.some((id) => Conciliador.ehDoBanco(B[id].historico))) { recusar('O código recusou: tarifa, rendimento ou estorno do banco não paga conta da planilha.'); continue; }
      // evidência de nome: a melhor semelhança entre algum lançamento e alguma conta, ou o número do documento no histórico
      const docOk = cs.some((id) => { const n = (C[id].documento || '').match(/\d{3,}/g); return n && bs.some((b) => n.some((x) => new RegExp(`\\b0*${x.replace(/^0+/, '')}\\b`).test(`${B[b].historico} ${B[b].documento || ''}`))); });
      const nome = Math.max(0, ...bs.flatMap((b) => cs.map((c) => sim(B[b].historico, C[c]))));
      const semNomeNoBanco = bs.every((b) => !U.temNome(B[b].historico));
      // valor que a planilha previa para essas contas (para cartão, o líquido da parcela mais próxima)
      let previsto = 0, previstoBruto = 0;
      for (const id of cs) {
        const es = resultado._esperados.filter((e) => e.contas.includes(id)).sort((x, y) => Math.abs(U.difDias(B[bs[0]].data, x.data)) - Math.abs(U.difDias(B[bs[0]].data, y.data)));
        const e = es[0]; previsto += e ? e.liquido : sinal * C[id].valor; previstoBruto += e ? e.bruto : sinal * C[id].valor;
      }
      const vb = Math.abs(somaB), vp = Math.abs(previsto), dif = vb - vp;
      const dias = U.difDias(B[bs[0]].data, C[cs[0]].vencimento || C[cs[0]].dataVenda || B[bs[0]].data);
      let ok = false, porque = '';
      switch (s.tipo) {
        case 'exato': case 'data_diferente': case 'empate_valor': case 'sem_nome': case 'agrupado':
        case 'lote_debito': case 'credito_taxa': case 'parcela':
          ok = Math.abs(dif) <= 1 || (['lote_debito', 'credito_taxa', 'parcela'].includes(s.tipo) && vb < Math.abs(previstoBruto) && Math.abs(previstoBruto) - vb <= Math.abs(previstoBruto) * 0.06);
          porque = 'a soma não fecha com o valor do banco'; break;
        case 'parcial': ok = vb < vp && vb > 0; porque = 'o valor do banco não é menor que o da conta'; break;
        case 'multa_juros': ok = dif > 0 && dif <= U.taxa(vp, cfg.multaMax) + Math.round(vp * cfg.jurosMesMax / 100 * Math.max(dias, 1) / 30) + 1; porque = 'a diferença passa do limite de multa e juros'; break;
        case 'desconto': ok = dif < 0 && -dif <= U.taxa(vp, cfg.descontoMax); porque = `o desconto passa de ${cfg.descontoMax}%`; break;
        case 'divergencia': ok = U.pareceDigitacao(vb, vp) || Math.abs(dif) <= vp * 0.1; porque = 'os valores são diferentes demais para ser erro de digitação'; break;
      }
      let tipo = s.tipo;
      // várias contas num lançamento só: se a soma fecha, é pagamento agrupado, seja qual for o nome que a IA deu
      if (cs.length > 1 && !['agrupado', 'lote_debito'].includes(tipo)) {
        if (Math.abs(dif) <= 1) { tipo = 'agrupado'; ok = true; porque = ''; } else { ok = false; porque = 'várias contas só em pagamento agrupado ou lote, com a soma fechando'; }
      }
      // valores que não fecham (parcial, divergência, multa, desconto) só com o nome ou o documento batendo;
      // valores que fecham, com algum sinal do nome, ou com banco sem nome e valor exato
      const fecha = ['exato', 'data_diferente', 'empate_valor', 'sem_nome', 'agrupado', 'lote_debito', 'credito_taxa', 'parcela'].includes(tipo);
      const ehCartao = cs.every((id) => /cr[eé]dito|d[eé]bito|cart[aã]o/i.test(C[id].forma) && !/autom/i.test(C[id].forma));
      if (ok && !docOk && !ehCartao) {
        if (!fecha && nome < cfg.nomeMinimo) { ok = false; porque = 'o nome no banco não bate com o da conta'; }
        else if (fecha && nome === 0 && !(semNomeNoBanco && Math.abs(dif) <= 1)) { ok = false; porque = 'o nome no banco não bate com o da conta'; }
      }
      if (!ok) { recusar(`O código recusou: ${porque}.`); continue; }
      bs.forEach((id) => livresB.delete(id)); cs.forEach((id) => livresC.delete(id));
      aceitas.push({ banco: bs, contas: cs, tipo, detalhe: String(s.explicacao || '').slice(0, 400), origem: 'ia', falta: tipo === 'parcial' ? vp - vb : undefined });
    }
    return { aceitas, recusadas };
  }

  /** Junta as explicações da IA às pendências que continuaram (o código mantém o grupo e a situação). */
  function anexarExplicacoes(resultado, resposta) {
    const porId = Object.fromEntries((resposta && resposta.pendencias || []).map((p) => [p.id, p]));
    for (const lista of [resultado.soNoBanco, resultado.soNaPlanilha]) for (const p of lista) {
      const x = porId[p.id]; if (x && x.motivo) { p.motivoIA = String(x.motivo).slice(0, 300); p.acaoIA = String(x.acao || '').slice(0, 200); }
    }
    return resultado;
  }

  /** Fluxo completo: regras -> IA para o que sobrou -> conferência -> resultado final.
      chamar(pedido) é a função que fala com a IA e devolve o objeto no formato do ESQUEMA. */
  async function conciliarComIA(extrato, contas, opcoes, chamar) {
    const base = Conciliador.conciliar(extrato, contas, { ...opcoes, heuristicas: false });
    if (!base.soNoBanco.length && !base.soNaPlanilha.length) return { resultado: base, ia: { usada: false } };
    const pedido = montarPedido(base, extrato, contas);
    const resposta = await chamar(pedido);
    const { aceitas, recusadas } = validar(resposta, base, extrato, contas);
    // a IA decide primeiro o que sugeriu; a semelhança de nomes só pega o que sobrou
    const final = Conciliador.conciliar(extrato, contas, { ...opcoes, heuristicas: true, fixos: [...(opcoes.fixos || []), ...aceitas] });
    anexarExplicacoes(final, resposta);
    return { resultado: final, ia: { usada: true, aceitas: aceitas.length, recusadas } };
  }

  // ---------- provedores ----------
  let sample = null, provedor = null;
  async function detectar() {
    try {
      if (typeof window !== 'undefined' && window.claude && typeof window.claude.use === 'function') {
        sample = await window.claude.use('sample');
        if (sample) { provedor = 'claude'; return provedor; }
      }
    } catch (e) { sample = null; }
    try {
      const r = await fetch('api/status', { method: 'GET' });
      if (r.ok && (await r.json()).ia) { provedor = 'servidor'; return provedor; }
    } catch (e) { /* sem servidor: só regras e heurística */ }
    provedor = null; return null;
  }
  async function chamarProvedor(pedido) {
    if (provedor === 'claude') {
      // dentro do Claude não há esquema: o formato vai descrito no próprio pedido, e o código confere a resposta
      const formato = `Formato da resposta, só o JSON, sem texto antes ou depois:
{"sugestoes":[{"banco":["B05"],"contas":["R03"],"tipo":"empate_valor","explicacao":"O nome MARIA S OLIVEIRA aponta para Maria Silva de Oliveira."}],
 "pendencias":[{"id":"B01","motivo":"Tarifa mensal do banco.","acao":"Lançar como despesa bancária."}]}
tipo é um destes: ${TIPOS.join(', ')}.`;
      const r = await sample.json(`${INSTRUCOES}\n\n${pedido}\n\n${formato}`, { modelTier: 'default' });
      return { sugestoes: Array.isArray(r && r.sugestoes) ? r.sugestoes : [], pendencias: Array.isArray(r && r.pendencias) ? r.pendencias : [] };
    }
    if (provedor === 'servidor') {
      const r = await fetch('api/sugerir', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pedido }) });
      if (!r.ok) throw Object.assign(new Error((await r.json().catch(() => ({}))).erro || 'Falha no servidor de IA'), { code: 'servidor' });
      return r.json();
    }
    throw Object.assign(new Error('IA indisponível'), { code: 'indisponivel' });
  }

  return { INSTRUCOES, ESQUEMA, TIPOS, montarPedido, validar, anexarExplicacoes, conciliarComIA, detectar, chamarProvedor, get provedor() { return provedor; } };
});
