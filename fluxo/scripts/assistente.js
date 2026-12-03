// ════════════════════════════════════════════════════════════
// fluxo/scripts/assistente.js — ASSISTENTE (puro: sem DOM/DB)
//
// Revisão da semana (Carol, 02/12/2026): toda segunda, PF + PJ — o que
// mudou, o impacto e o que ajustar. Só conta o que é CERTO: recebido +
// agendado (Carol, 03/12/2026: nada de estimado). Nada muda sem aprovação;
// ajuste aprovado vale só no mês (orc.ajustes): o orçamento-base não muda.
//
// "Fecha o mês" = saldo no fim do mês (FX.quadroMes: conta hoje + o que é
// certo entrar − tudo o que ainda sai). Quando não fecha, nesta ordem:
//   1. acompanha os atendimentos (Reposição, Semanada PJ): sobe ou desce com
//      os atendimentos do mês — não é corte para cobrir falta
//   2. PJ: metas do ano que dá para recuperar (Cursos e investimentos)
//   3. pró-labore: o que a PJ não consegue pagar, nunca abaixo do piso da PF
//      (obrigações do mês: contas, semanada, dívidas, conta com data)
//   4. PF: a folga absorve; depois metas do ano (Sazonais); semanada PF por
//      último (vem desmarcada)
// Nunca entra como corte: contas (fixas, faxineira, cartão, MEI/DAS,
// dívidas), direto da conta (curso mensal), o já guardado ou gasto, semana
// que já começou, semanada PJ para cobrir falta.
// Quando sobra: devolve o que o assistente cortou (pró-labore primeiro).
// ════════════════════════════════════════════════════════════

const AS = (function () {
  'use strict';
  const r2 = FX.r2, num = FX.num, EPS = FX.EPS, sa = FX.semAcento;
  const clone = o => JSON.parse(JSON.stringify(o));
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const nomeMes = m => MESES[Number(String(m).slice(5, 7)) - 1] || String(m);
  const mesC = m => nomeMes(m).slice(0, 3);
  const brl = v => 'R$ ' + Math.abs(num(v)).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const r10 = v => Math.round(v / 10) * 10;
  const somaV = arr => r2(arr.reduce((t, e) => t + e.valor, 0));
  const vale = (l, mes) => l.ativo !== false && ORC.vigente(l, mes);
  const ehAnual = l => (l.freq || 'mensal') !== 'mensal';
  const vivo = i => !['dispensado', 'reprogramado'].includes(i._status);

  // segunda-feira da semana de `data`
  function segunda(data) {
    const d = new Date(data + 'T12:00:00');
    return FX.addDias(data, -((d.getDay() + 6) % 7));
  }

  // ── O mês com outro orçamento (simulação: nada é gravado) ──
  // Mesmo caminho do AC.sincronizarMes: gera do orçamento e casa com os itens
  // do mês (ids e vínculos preservados).
  function itensCom(E, orc, mes) {
    const cfg = Object.assign({}, E.cfg, { orcamento: orc });
    const existentes = E.itens.filter(i => i.mes === mes);
    const comMov = new Set(existentes.filter(i => FX.realizadoDoItem(i, E.movs).movs.length).map(i => i.id));
    const d = ORC.planejarSync(existentes, ORC.gerarItensMes(orc, mes, cfg, E.contas), comMov);
    const fora = new Set(d.remover.map(i => i.id)), mud = {};
    d.atualizar.forEach(a => { mud[a.item.id] = a.campos; });
    const planoId = existentes.length ? existentes[0].planoId : null;
    const novos = d.inserir.map((g, k) => Object.assign({ id: 'sim_' + k, planoId, mes, dispensado: false, reprogramadoPara: null,
      avulso: false, obs: '', origemItemId: 'orc:' + g.chave }, g));
    return E.itens.filter(i => i.mes !== mes)
      .concat(existentes.filter(i => !fora.has(i.id)).map(i => mud[i.id] ? Object.assign({}, i, mud[i.id]) : i), novos);
  }

  // Como o mês fecha na PJ e na PF (orc = null: o plano como está)
  function situacao(E, orc, mes) {
    const sim = !!(orc && E.ativo);
    const cfg = sim ? Object.assign({}, E.cfg, { orcamento: orc }) : E.cfg;
    const itens = sim ? itensCom(E, orc, mes) : E.itens;
    const ctx = { contas: E.contas, movs: E.movs, itens, mes, hoje: E.hoje, cfg };
    const todos = FX.itensDoMes(itens, mes, E.movs, E.hoje, cfg);
    const pj = FX.quadroMes('PJ', ctx, { itens: todos }), pf = FX.quadroMes('PF', ctx, { itens: todos });
    return { ctx, todos, pj, pf, pjFim: r2(num(pj.fimMes)), pfFim: r2(num(pf.fimMes)) };
  }
  // O que ainda sai da conta (o efeito de mexer num valor nunca passa disso)
  const saidas = (Q, f) => (Q.eventos || []).filter(e => e.lado === 'sai' && f(e));
  const capAporte = (Q, cx) => somaV(saidas(Q, e => e.tipo === 'aporte' && e.caixinha && e.caixinha.id === cx.id));
  const capPro = (Q, id) => somaV(saidas(Q, e => e.tipo === 'prolabore' && e.item && e.item.id === id));

  // Ajuste do mês na cópia do orçamento (igual ao valor-base = sem ajuste)
  function ajustar(orc, mes, id, valor, extra) {
    const l = ORC.linha(orc, id);
    if (!l) return;
    orc.ajustes = orc.ajustes || {};
    const a = orc.ajustes[mes] = orc.ajustes[mes] || {};
    if (Math.abs(num(valor) - ORC.mensal(l)) <= EPS) delete a[id];
    else a[id] = Object.assign({ valor: r2(num(valor)), origem: 'assistente', em: extra.em }, extra.regra ? { regra: extra.regra } : {});
    if (!Object.keys(a).length) delete orc.ajustes[mes];
  }
  function aplicar(orc0, mes, lista, hoje) {
    const orc = clone(orc0);
    lista.forEach(s => s.linhas.forEach(L => ajustar(orc, mes, L.id, L.valor != null ? L.valor : L.sugerido, { em: hoje, regra: s.regraAjuste || s.regra })));
    return orc;
  }
  // Reparte um total entre as linhas, na proporção do orçamento-base
  function repartir(orc, mes, ls, total) {
    const pesos = ls.map(l => ORC.mensal(l)), soma = pesos.reduce((t, p) => t + p, 0) || 1;
    let resto = r2(total);
    return ls.map((l, k) => {
      const v = k === ls.length - 1 ? resto : r2(total * pesos[k] / soma);
      resto = r2(resto - v);
      return { id: l.id, nome: l.nome, atual: ORC.valorNoMes(orc, l, mes), sugerido: Math.max(0, v) };
    });
  }
  const sug = o => Object.assign({ marcada: true, ultima: false, regraAjuste: o.regra }, o, { delta: r2(o.sugerido - o.atual) });
  const txtSemanas = ss => ss.length === 1 ? 'semana ' + ss[0].n : ss.length === 2 ? `semanas ${ss[0].n} e ${ss[1].n}` : `semanas ${ss[0].n} a ${ss[ss.length - 1].n}`;

  // Semanada: as semanas que ainda não começaram (as que começaram não mudam,
  // ver ORC.semanasDoTotal)
  function restoSemanada(E, orc, g, cx, mes, S) {
    const sems = FX.semanas(mes, E.cfg), n = sems.length;
    const fixas = sems.filter(s => s.ini <= E.hoje).length;
    if (!n || fixas >= n) return null;
    const ls = ORC.linhasDe(orc, g.id).filter(l => vale(l, mes) && ORC.mensal(l) > EPS);
    if (!ls.length) return null;
    const baseT = r2(ls.reduce((t, l) => t + ORC.mensal(l), 0));
    const fixo = r2(r2(baseT / n) * fixas), rest = sems.slice(fixas), nums = new Set(rest.map(s => s.n));
    const atualRest = r2(S.todos.filter(i => i.tipo === 'aporte' && i.caixinhaId === cx.id && nums.has(i._semana) && vivo(i)).reduce((t, i) => t + num(i.valor), 0));
    return { ls, rest, fixo, baseRest: r2(baseT - fixo), atualRest };
  }
  // Semanada PJ: custo por atendimento nos meses da média (só meses com gasto
  // e atendimento registrados; precisa de pelo menos 3)
  function custoSemanada(E, orc, g, cx, hist, porData) {
    const cats = new Set(ORC.linhasDe(orc, g.id).map(l => sa(l.categoria || l.nome)));
    let gasto = 0, atend = 0, n = 0;
    hist.forEach(M => {
      const gM = r2(E.movs.filter(m => m.entidade === 'PJ' && m.classe === 'despesa' && m.realizado && FX.mesDe(m.competencia || m.data) === M
        && (m.caixinhaId === cx.id || cats.has(sa(m.categoria)))).reduce((t, m) => t + m.valor, 0));
      const aM = Object.keys(porData).filter(d => FX.mesDe(d) === M).reduce((t, d) => t + porData[d], 0);
      if (gM > EPS && aM > 0) { gasto += gM; atend += aM; n++; }
    });
    return n >= 3 ? { custo: r2(gasto / atend), meses: n } : null;
  }

  // 1. Acompanha os atendimentos (pode subir ou descer)
  function acompanha(E, orc, mes, S, prev, out) {
    const hist = prev.mesesMedia, porData = FX.atendimentosPorData(E.movs);
    orc.grupos.filter(g => g.entidade === 'PJ').forEach(g => {
      const cx = ORC.caixinhaDoGrupo(g, E.contas);
      if (!cx) return;
      if (g.modo === 'reserva' && g.finalidade === 'reposicao') {
        const media = prev.mediaAtend, atend = prev.atual.atendimentos;
        if (hist.length < 3 || media < 3) return;
        const ls = ORC.linhasDe(orc, g.id).filter(l => vale(l, mes) && !ehAnual(l) && ORC.mensal(l) > EPS);
        if (!ls.length || !S.todos.some(i => i.tipo === 'aporte' && i.caixinhaId === cx.id && vivo(i))) return;
        const baseT = r2(ls.reduce((t, l) => t + ORC.mensal(l), 0));
        const atualT = r2(ls.reduce((t, l) => t + ORC.valorNoMes(orc, l, mes), 0));
        let alvo = Math.min(baseT * 1.5, Math.max(baseT * 0.5, r10(baseT * atend / media)));
        alvo = r2(Math.max(alvo, atualT - capAporte(S.pj, cx)));     // o que já foi guardado não volta
        if (Math.abs(alvo - atualT) < Math.max(50, baseT * 0.15)) return;
        const linhas = repartir(orc, mes, ls, alvo);
        out.push(sug({ id: 'atend:' + g.id, regra: 'atendimentos', ent: 'PJ', grupoId: g.id, titulo: g.nome, linhas, atual: atualT, sugerido: alvo,
          motivo: `${atend} atendimento${atend === 1 ? '' : 's'} (média ${media})`,
          detalhe: `Acompanha os atendimentos de ${nomeMes(mes)}: ${atend}, contra a média de ${media} por mês nos últimos ${hist.length} meses.
O que já foi guardado não volta.` }));
        linhas.forEach(L => ajustar(orc, mes, L.id, L.sugerido, { em: E.hoje, regra: 'atendimentos' }));
      } else if (g.modo === 'semanada') {
        const c = custoSemanada(E, orc, g, cx, hist, porData);
        const R = c && restoSemanada(E, orc, g, cx, mes, S);
        if (!R) return;
        const ini = R.rest[0].ini, fim = R.rest[R.rest.length - 1].fim;
        const atend = Object.keys(porData).filter(d => d >= ini && d <= fim).reduce((t, d) => t + porData[d], 0);
        const alvo = Math.min(R.baseRest * 1.5, Math.max(R.baseRest * 0.5, r10(c.custo * atend)));
        if (Math.abs(alvo - R.atualRest) < Math.max(50, R.baseRest * 0.15)) return;
        const linhas = repartir(orc, mes, R.ls, r2(R.fixo + alvo));
        out.push(sug({ id: 'atend:' + g.id, regra: 'atendimentos', ent: 'PJ', grupoId: g.id, titulo: 'Semanada PJ · ' + txtSemanas(R.rest), linhas,
          atual: R.atualRest, sugerido: r2(alvo), semanas: R.rest.length,
          motivo: `${atend} atendimento${atend === 1 ? '' : 's'} · ${brl(c.custo)} cada`,
          detalhe: `Deslocamento e alimentação: ${brl(c.custo)} por atendimento (média de ${c.meses} meses com gasto registrado).
${atend} atendimento${atend === 1 ? '' : 's'} agendado${atend === 1 ? '' : 's'} nas semanas que ainda não começaram.
A semanada PJ nunca é cortada para cobrir falta: só acompanha os atendimentos.` }));
        linhas.forEach(L => ajustar(orc, mes, L.id, L.sugerido, { em: E.hoje, regra: 'atendimentos' }));
      }
    });
  }

  // Metas do ano que dá para recuperar nos meses que faltam do ciclo.
  // Primeiro a que tem mais para gastar no ano (costuma sobrar).
  function anuais(E, orc, mes, ent) {
    const ciclo = FX.cicloAno(mes, E.cfg), restantes = FX.difMeses(ciclo.fim, mes);
    if (restantes < 1) return [];
    const usado = cat => r2(E.movs.filter(m => m.entidade === ent && m.classe === 'despesa' && m.realizado && sa(m.categoria) === sa(cat)
      && FX.mesDe(m.competencia || m.data) >= ciclo.inicio && FX.mesDe(m.competencia || m.data) <= mes).reduce((t, m) => t + m.valor, 0));
    const out = [];
    orc.grupos.filter(g => g.entidade === ent && g.modo === 'reserva').forEach(g => {
      const cx = ORC.caixinhaDoGrupo(g, E.contas);
      if (cx) ORC.linhasDe(orc, g.id).filter(l => vale(l, mes) && ehAnual(l) && !l.pagar && ORC.valorNoMes(orc, l, mes) > EPS)
        .forEach(l => out.push({ g, l, cx, resta: r2(ORC.anual(l) - usado(l.categoria || l.nome)), ate: ciclo.fim, restantes }));
    });
    return out.sort((a, b) => (b.resta - a.resta) || (ORC.valorNoMes(orc, b.l, mes) - ORC.valorNoMes(orc, a.l, mes)));
  }
  function cortarAnuais(E, orc, mes, ent, gap, S, out, tocadas) {
    const Q = ent === 'PJ' ? S.pj : S.pf, caps = {};
    for (const a of anuais(E, orc, mes, ent)) {
      if (gap < 0.5) break;
      if (caps[a.cx.id] == null) caps[a.cx.id] = capAporte(Q, a.cx);
      const v = ORC.valorNoMes(orc, a.l, mes), corte = Math.min(gap, v, caps[a.cx.id]);
      if (corte < 1) continue;
      const novo = Math.max(0, Math.floor(r2(v - corte))), real = r2(v - novo);
      ajustar(orc, mes, a.l.id, novo, { em: E.hoje, regra: 'anual' });
      tocadas.add(a.l.id);
      caps[a.cx.id] = r2(caps[a.cx.id] - real); gap = r2(gap - real);
      const porMes = r2(real / a.restantes);
      out.push(sug({ id: 'anual:' + a.l.id, regra: 'anual', ent, grupoId: a.g.id, titulo: `${a.g.nome} · ${a.l.nome}`,
        linhas: [{ id: a.l.id, nome: a.l.nome, atual: v, sugerido: novo }], atual: v, sugerido: novo, recupera: { porMes, ate: a.ate },
        motivo: `volta ${brl(porMes)}/mês até ${mesC(a.ate)}`,
        detalhe: `Meta do ano: o que deixar de guardar agora volta nos meses que faltam do ciclo (${brl(porMes)} por mês até ${nomeMes(a.ate)}).` }));
    }
    return gap;
  }

  // Piso do pró-labore no mês (Carol: dinâmico, obrigações daquele mês):
  // contas + semanada + direto da conta + contas com data das caixinhas − receitas PF
  function pisoPF(orc, mes) {
    let t = 0;
    orc.grupos.filter(g => g.entidade === 'PF').forEach(g => ORC.linhasDe(orc, g.id).forEach(l => {
      const v = ORC.valorNoMes(orc, l, mes);
      if (['contas', 'semanada', 'direto'].includes(g.modo)) t += v;
      else if (g.modo === 'receita') t -= v;
      if (l.pagar && l.ativo !== false && ORC.vigente(l.pagar, mes)) t += num(l.pagar.valor);
    }));
    return r2(Math.max(0, t));
  }
  // 3. Pró-labore: o que a PJ não consegue pagar (a última parcela primeiro)
  function cortarPro(E, orc, mes, gap, S, out, tocadas) {
    const g = orc.grupos.find(x => x.modo === 'prolabore');
    if (!g) return gap;
    const ls = ORC.linhasDe(orc, g.id).filter(l => ORC.valorNoMes(orc, l, mes) > EPS).sort((a, b) => num(b.dia) - num(a.dia));
    let total = r2(ls.reduce((t, l) => t + ORC.valorNoMes(orc, l, mes), 0));
    const piso = pisoPF(orc, mes);
    for (const l of ls) {
      if (gap < 0.5 || total - piso < 1) break;
      const it = S.todos.find(i => i.tipo === 'prolabore' && i.origemItemId === 'orc:l:' + l.id);
      if (!it) continue;
      const v = ORC.valorNoMes(orc, l, mes), corte = Math.min(gap, capPro(S.pj, it.id), r2(total - piso));
      if (corte < 1) continue;
      const novo = Math.max(0, Math.floor(r2(v - corte))), real = r2(v - novo);
      ajustar(orc, mes, l.id, novo, { em: E.hoje, regra: 'prolabore' });
      tocadas.add(l.id);
      total = r2(total - real); gap = r2(gap - real);
      out.push(sug({ id: 'pro:' + l.id, regra: 'prolabore', ent: 'PJ', grupoId: g.id, titulo: l.nome, piso,
        linhas: [{ id: l.id, nome: l.nome, atual: v, sugerido: novo }], atual: v, sugerido: novo,
        motivo: 'o que a PJ consegue pagar',
        detalhe: `A PJ não fecha ${nomeMes(mes)} com o que está na conta e o que está agendado.
Piso da PF em ${nomeMes(mes)}: ${brl(piso)} (contas, semanada, dívidas e contas com data do mês). O pró-labore nunca fica abaixo disso.` }));
    }
    return gap;
  }
  // 4b. Semanada PF: última opção (vem desmarcada), no máximo metade das semanas que faltam
  function cortarSemanadaPF(E, orc, mes, gap, S, out, tocadas) {
    const g = orc.grupos.find(x => x.entidade === 'PF' && x.modo === 'semanada');
    const cx = g && ORC.caixinhaDoGrupo(g, E.contas);
    const R = cx && restoSemanada(E, orc, g, cx, mes, S);
    if (!R) return gap;
    const minimo = r2(R.baseRest * 0.5), corte = Math.min(gap, r2(R.atualRest - minimo));
    if (corte < 1) return gap;
    const alvo = Math.max(minimo, Math.floor(r2(R.atualRest - corte))), real = r2(R.atualRest - alvo);
    const linhas = repartir(orc, mes, R.ls, r2(R.fixo + alvo));
    linhas.forEach(L => { ajustar(orc, mes, L.id, L.sugerido, { em: E.hoje, regra: 'semanada' }); tocadas.add(L.id); });
    out.push(sug({ id: 'sem:' + g.id, regra: 'semanada', ent: 'PF', grupoId: g.id, titulo: 'Semanada PF · ' + txtSemanas(R.rest), linhas,
      atual: R.atualRest, sugerido: alvo, semanas: R.rest.length, ultima: true, marcada: false,
      motivo: `${brl(alvo / R.rest.length)} por semana`,
      detalhe: 'Última opção: a folga e as metas do ano não cobrem a falta do pessoal. Vem desmarcada.' }));
    return r2(gap - real);
  }

  // Sobrou: devolve o que o assistente cortou neste mês (pró-labore primeiro,
  // depois metas do ano; na PF, semanada primeiro). O que acompanha os
  // atendimentos não entra aqui (é recalculado a cada revisão).
  function recompor(E, orc, mes, S, out, tocadas) {
    const aj = (orc.ajustes || {})[mes] || {};
    const cortes = Object.keys(aj).map(id => ({ id, a: aj[id], l: ORC.linha(orc, id) }))
      .filter(x => x.l && !tocadas.has(x.id) && x.a.origem === 'assistente' && x.a.regra !== 'atendimentos' && x.a.valor != null && x.a.valor < ORC.mensal(x.l) - EPS)
      .map(x => Object.assign(x, { g: ORC.grupo(orc, x.l.grupoId) })).filter(x => x.g);
    if (!cortes.length) return;
    const pri = x => x.g.modo === 'prolabore' ? 0 : x.g.modo === 'semanada' ? 1 : 2;
    const devolver = (lista, sobra, rot) => {
      lista.sort((a, b) => pri(a) - pri(b) || num(a.l.dia) - num(b.l.dia));
      // semanada: o grupo inteiro de uma vez (só volta inteira)
      const sem = lista.filter(x => x.g.modo === 'semanada'), resto = lista.filter(x => x.g.modo !== 'semanada');
      const grupos = {};
      sem.forEach(x => { (grupos[x.g.id] = grupos[x.g.id] || []).push(x); });
      const passos = resto.filter(x => x.g.modo === 'prolabore').map(x => [x])
        .concat(Object.values(grupos), resto.filter(x => x.g.modo !== 'prolabore').map(x => [x]));
      passos.forEach(xs => {
        if (sobra < 1) return;
        const falta = r2(xs.reduce((t, x) => t + ORC.mensal(x.l) - x.a.valor, 0));
        const add = xs.length > 1 || xs[0].g.modo === 'semanada' ? (sobra >= falta - EPS ? falta : 0) : Math.min(falta, Math.floor(sobra));
        if (add < 1) return;
        const linhas = xs.length > 1 || xs[0].g.modo === 'semanada'
          ? xs.map(x => ({ id: x.id, nome: x.l.nome, atual: x.a.valor, sugerido: ORC.mensal(x.l) }))
          : [{ id: xs[0].id, nome: xs[0].l.nome, atual: xs[0].a.valor, sugerido: r2(xs[0].a.valor + add) }];
        const atual = r2(linhas.reduce((t, L) => t + L.atual, 0)), novo = r2(linhas.reduce((t, L) => t + L.sugerido, 0));
        const volta = xs.every((x, k) => Math.abs(linhas[k].sugerido - ORC.mensal(x.l)) <= EPS);
        const g = xs[0].g;
        out.push(sug({ id: 'volta:' + xs[0].id, regra: 'recompor', regraAjuste: xs[0].a.regra || 'anual', ent: g.entidade === 'PF' ? 'PF' : 'PJ', grupoId: g.id,
          titulo: g.modo === 'semanada' ? `Semanada ${g.entidade}` : g.modo === 'prolabore' ? xs[0].l.nome : `${g.nome} · ${xs[0].l.nome}`,
          linhas, atual, sugerido: novo, motivo: volta ? `volta ao orçamento: ${rot}` : rot }));
        linhas.forEach(L => ajustar(orc, mes, L.id, L.sugerido, { em: E.hoje, regra: xs[0].a.regra }));
        sobra = r2(sobra - add);
      });
    };
    if (S.pjFim >= 1) devolver(cortes.filter(x => x.g.entidade === 'PJ'), S.pjFim, 'sobra na PJ');
    const S2 = situacao(E, orc, mes);
    if (S2.pfFim >= 1) devolver(cortes.filter(x => x.g.entidade === 'PF'), S2.pfFim, 'sobra no pessoal');
  }

  // ── Números da revisão (o que entra no "o que mudou") ────
  function numerosDe(S, prev, mes) {
    const p = S.pf.ponte || S.pj.ponte, a = prev.atual;
    return { mes, certo: a.certo, recebido: a.recebido, agendado: a.agendado, precisa: a.necessario, atend: a.atendimentos,
      mediaAtend: prev.mediaAtend, media: prev.media, pjFim: S.pjFim, pfFim: S.pfFim,
      proPrevisto: p ? p.previsto : 0, proSem: p ? r2(num(p.semDinheiro)) : 0,
      proCobre: p ? r2(Math.max(0, p.previsto - num(p.faltou) - num(p.semDinheiro))) : 0,
      guardar: r2(somaV(saidas(S.pj, e => e.tipo === 'aporte')) + somaV(saidas(S.pf, e => e.tipo === 'aporte'))),
      proximos: prev.meses.slice(1).map(m => ({ mes: m.mes, certo: m.certo, precisa: m.necessario, falta: m.falta, sobra: m.sobra })) };
  }
  const MUDOU = [['certo', 'Recebido + agendado na PJ'], ['atend', 'Atendimentos no mês', true], ['pjFim', 'PJ fecha o mês com'],
    ['proCobre', 'Pró-labore que a PJ paga'], ['pfFim', 'PF fecha o mês com'], ['guardar', 'Falta guardar']];
  function mudancas(n, ant) {
    if (!ant || !ant.numeros) return { desde: null, lista: [] };
    const a = ant.numeros;
    if (a.mes !== n.mes) return { desde: ant.em, mesNovo: true, lista: [] };
    return { desde: ant.em, lista: MUDOU.map(([k, rot, qtd]) => ({ k, rot, qtd: !!qtd, antes: num(a[k]), agora: num(n[k]), delta: r2(num(n[k]) - num(a[k])) }))
      .filter(x => Math.abs(x.delta) >= 1) };
  }
  // Revisão anterior = a mais recente gravada antes de hoje (lista: mais nova primeiro)
  const anterior = (lista, hoje) => (lista || []).find(r => r.em < hoje) || null;

  // Ajustes do mês que já estão no orçamento (assistente ou manual)
  function ajustesDoMes(orc, mes) {
    const aj = (orc && orc.ajustes && orc.ajustes[mes]) || {};
    return Object.keys(aj).map(id => {
      const l = ORC.linha(orc, id), g = l && ORC.grupo(orc, l.grupoId), a = aj[id];
      return l && g ? { id, nome: l.nome, grupo: g.nome, ent: g.modo === 'prolabore' ? 'PJ' : g.entidade, base: ORC.mensal(l),
        valor: a.pausado ? 0 : r2(num(a.valor)), pausado: !!a.pausado, origem: a.origem || 'manual', regra: a.regra || '', motivo: a.motivo || '', em: a.em || '' } : null;
    }).filter(Boolean).sort((a, b) => a.ent.localeCompare(b.ent) || a.grupo.localeCompare(b.grupo));
  }

  // ── A REVISÃO ────────────────────────────────────────────
  // E = { orc, ativo, cfg, contas, movs, itens, hoje } · opc.anterior = revisão gravada
  function revisao(E, opc) {
    opc = opc || {};
    const mes = FX.mesDe(E.hoje);
    const ativo = !!(E.ativo && E.orc && ORC.ativo(Object.assign({}, E.cfg, { orcamento: E.orc }), mes));
    E = Object.assign({}, E, { ativo });
    const orc0 = E.orc ? clone(E.orc) : null;
    const prev = FX.previsaoPJ({ movs: E.movs, hoje: E.hoje }, { meses: 4, necessario: m => orc0 ? ORC.resumo(orc0, m).PJ : null });
    const S0 = situacao(E, ativo ? orc0 : null, mes);
    const numeros = numerosDe(S0, prev, mes);
    const sugestoes = [];
    if (ativo) {
      const orc = clone(orc0), tocadas = new Set();
      acompanha(E, orc, mes, S0, prev, sugestoes);
      sugestoes.forEach(s => s.linhas.forEach(L => tocadas.add(L.id)));
      let S = situacao(E, orc, mes);
      if (S.pjFim <= -0.5) {
        cortarAnuais(E, orc, mes, 'PJ', -S.pjFim, S, sugestoes, tocadas);
        S = situacao(E, orc, mes);
        if (S.pjFim <= -0.5) { cortarPro(E, orc, mes, -S.pjFim, S, sugestoes, tocadas); S = situacao(E, orc, mes); }
      }
      if (S.pfFim <= -0.5) {
        cortarAnuais(E, orc, mes, 'PF', -S.pfFim, S, sugestoes, tocadas);
        S = situacao(E, orc, mes);
        if (S.pfFim <= -0.5) { cortarSemanadaPF(E, orc, mes, -S.pfFim, S, sugestoes, tocadas); S = situacao(E, orc, mes); }
      }
      if (S.pjFim >= 1 || S.pfFim >= 1) recompor(E, orc, mes, S, sugestoes, tocadas);
    }
    const D = depois(E, orc0, mes, sugestoes.filter(s => s.marcada));
    return {
      mes, hoje: E.hoje, ativo, numeros, prev, sugestoes,
      antes: { pj: S0.pjFim, pf: S0.pfFim }, depois: D,
      falta: { pj: r2(Math.max(0, -S0.pjFim)), pf: r2(Math.max(0, -S0.pfFim)) },
      restante: { pj: r2(Math.max(0, -D.pj)), pf: r2(Math.max(0, -D.pf)) },
      piso: orc0 ? pisoPF(orc0, mes) : 0,
      reservado: r2(Math.max(0, num(S0.pf.caixinhas)) + Math.max(0, num(S0.pj.caixinhas))),
      ajustes: ajustesDoMes(orc0, mes),
      mudou: mudancas(numeros, opc.anterior),
      ok: ativo && !sugestoes.length && S0.pjFim > -0.5 && S0.pfFim > -0.5,
    };
  }
  // Como o mês fecha com as sugestões escolhidas (lista = paraAplicar(...))
  function depois(E, orc0, mes, lista) {
    if (!E.ativo || !orc0 || !lista.length) { const S = situacao(E, null, mes); return { pj: S.pjFim, pf: S.pfFim }; }
    const S = situacao(E, aplicar(orc0, mes, lista, E.hoje), mes);
    return { pj: S.pjFim, pf: S.pfFim };
  }
  function simular(E, lista) {
    const mes = FX.mesDe(E.hoje);
    const ativo = !!(E.ativo && E.orc && ORC.ativo(Object.assign({}, E.cfg, { orcamento: E.orc }), mes));
    return depois(Object.assign({}, E, { ativo }), E.orc, mes, lista);
  }
  // Sugestão → o que gravar (valor editado só quando é uma linha)
  function paraAplicar(s, valor) {
    const linhas = s.linhas.map(L => ({ id: L.id, valor: L.sugerido }));
    if (valor != null && valor !== '' && linhas.length === 1) linhas[0].valor = r2(Math.max(0, num(valor)));
    return { id: s.id, regra: s.regra, regraAjuste: s.regraAjuste || s.regra, motivo: s.motivo, linhas };
  }
  // O que fica no histórico de revisões
  function registro(R) {
    return { mes: R.mes, ativo: R.ativo, ok: !!R.ok, numeros: R.numeros, falta: R.falta, depois: R.depois, restante: R.restante,
      sugestoes: R.sugestoes.map(s => ({ id: s.id, regra: s.regra, titulo: s.titulo, atual: s.atual, sugerido: s.sugerido })) };
  }

  return { segunda, situacao, itensCom, pisoPF, revisao, simular, paraAplicar, registro, anterior, mudancas, ajustesDoMes };
})();

if (typeof module !== 'undefined') module.exports = AS;
