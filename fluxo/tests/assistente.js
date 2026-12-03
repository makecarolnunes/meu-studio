// ════════════════════════════════════════════════════════════
// fluxo/tests/assistente.js — assistente + revisão da semana (etapa 5)
// Uso:  node fluxo/tests/assistente.js
//
// Regras (Carol, 02 e 03/12/2026): toda semana, PF + PJ — o que mudou, o
// impacto e o que ajustar. Só conta o que é CERTO (recebido + agendado).
// Nada muda sem aprovar; aprovado vale só no mês (o orçamento-base não muda).
// Ordem quando não fecha: acompanha atendimentos → metas do ano da PJ →
// pró-labore (nunca abaixo do piso da PF) → folga/metas do ano da PF →
// semanada PF por último (desmarcada). Sobrou: devolve o que foi cortado.
//
// Banco FALSO em memória (tests/fake-db.js). Cada cenário monta um mundo
// novo: orçamento-base ativo em dez/26, conta PJ e PF conferidas em 30/11,
// histórico de jun a nov (3 atendimentos e R$ 5.000 por mês) e N clientes
// agendados em dezembro. Hoje = 03/12/2026 (quinta; segunda = 30/11).
// ════════════════════════════════════════════════════════════
const fs = require('fs'), path = require('path'), vm = require('vm');
const raiz = path.join(__dirname, '..', 'scripts');
const { criarDB } = require('./fake-db.js');

let ok = 0, falhas = 0;
const igual = (nome, obtido, esperado) => {
  const passou = typeof esperado === 'number' ? Math.abs(obtido - esperado) < 0.005 : JSON.stringify(obtido) === JSON.stringify(esperado);
  if (passou) { ok++; console.log(`   ✓ ${nome}: ${JSON.stringify(obtido)}`); }
  else { falhas++; console.log(`   ✗ ${nome}: obtido ${JSON.stringify(obtido)} · esperado ${JSON.stringify(esperado)}`); }
};
const titulo = t => console.log('\n■ ' + t);
const DEZ = '2026-12', JAN = '2027-01', HOJE = '2026-12-03';
const AGENDA = [['2026-12-12', 2000, 'Ana'], ['2026-12-18', 1500, 'Bia'], ['2026-12-27', 500, 'Cris'], ['2026-12-29', 500, 'Duda'], ['2026-12-30', 500, 'Eva']];

async function mundo(o) {
  o = Object.assign({ pj: '7000', pf: '0', agendados: 3, ativo: true, gastoSemanadaPJ: 0, telas: false }, o);
  const store = {};
  const ctx = vm.createContext({
    console, Date, Math, JSON, Number, String, Object, Array, Set, Promise, isNaN, Error, URLSearchParams,
    localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    DB: criarDB(),
  });
  ['modelo.js', 'core.js', 'orcamento.js', 'assistente.js', 'store.js', 'acoes.js'].forEach(f =>
    vm.runInContext(fs.readFileSync(path.join(raiz, f), 'utf8').replace(/^if \(typeof module.*$/m, ''), ctx, { filename: f }));
  const run = code => vm.runInContext(code, ctx);
  const W = { ctx, run, store, FX: run('FX'), ST: run('ST'), AC: run('AC'), ORC: run('ORC'), AS: run('AS') };
  const { ST, AC, FX } = W;
  ST.pfLiberado = true; ST.usuario = 'teste'; ST.migracaoOk = true; ST.revisoesOk = true; ST.erroCarga = '';
  run(`stHoje = () => '2026-12-01'`);
  await AC.configurarInicial(DEZ);
  if (o.ativo) {
    const { orc, mapa } = AC.rascunhoOrcamento(DEZ);
    await AC.ativarOrcamento(DEZ, Object.assign({}, orc, { mapaModelo: mapa }));
  }
  await AC.conciliar(FX.contaPadrao(ST.contas, 'PF', 'corrente').id, { data: '2026-11-30', saldoBanco: o.pf });
  await AC.conciliar(FX.contaPadrao(ST.contas, 'PJ', 'corrente').id, { data: '2026-11-30', saldoBanco: o.pj });
  let seq = 0;
  W.entrada = (dataPag, valor, status, cliente) => { ST.entries.push({ id: 'e' + (++seq), dataPag, dataServ: dataPag, cliente, tipo: 'Pagamento',
    origem: 'Produção Social', valor: String(valor), status, createdAt: '', auto: false }); run('stInvalidar()'); };
  for (const H of ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']) {
    W.entrada(`${H}-20`, 3000, 'Realizado', `Noiva ${H}`);
    W.entrada(`${H}-05`, 500, 'Realizado', `Cedo ${H}`);
    W.entrada(`${H}-25`, 1500, 'Realizado', `Avulsa ${H}`);
    // deslocamento e alimentação: R$ 100 por atendimento
    if (o.gastoSemanadaPJ) ST.saidas.push({ id: 'sd' + H, dataPag: `${H}-26`, tipo: 'Deslocamento', valor: String(o.gastoSemanadaPJ * 3), forma: 'PIX', status: 'Pago', natureza: 'PROFISSIONAL' });
  }
  AGENDA.slice(0, o.agendados).forEach(([d, v, c]) => W.entrada(d, v, 'Previsto', c));
  run(`stHoje = () => '${HOJE}'`);
  W.R = () => AC.revisaoAgora();
  W.item = (desc, ent) => ST.itens.find(i => i.mes === DEZ && i.descricao === desc && (!ent || i.entidade === ent));
  W.ajuste = id => ((ST.cfg.orcamento.ajustes || {})[DEZ] || {})[id];
  if (o.telas) {
    const els = {};
    W.el = id => els[id] || (els[id] = { id, innerHTML: '', textContent: '', value: '', checked: false, style: {}, files: [],
      classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } }, focus() {} });
    ctx.document = { getElementById: W.el, querySelectorAll: () => [], querySelector: () => null,
      body: { classList: { add() {}, remove() {}, toggle() {} }, dataset: {} }, addEventListener() {} };
    ctx.window = { scrollTo() {}, location: {} }; ctx.setTimeout = () => 0; ctx.clearTimeout = () => {};
    ctx.confirm = () => true; ctx.prompt = () => null; ctx.location = { search: '' };
    ['extrato-parser.js', 'ui.js', 'telas.js', 'forms.js', 'ia-extrato.js'].forEach(f =>
      vm.runInContext(fs.readFileSync(path.join(raiz, f), 'utf8'), ctx, { filename: f }));
    run(`stHoje = () => '${HOJE}'`);
    W.ver = code => { run(code); return W.el('view').innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '); };
    W.html = () => W.el('view').innerHTML;
    W.brl = v => run(`brl(${v})`);
  }
  return W;
}
const ids = R => R.sugestoes.map(s => s.id);
const PROTEGIDAS = ['pf_gas', 'pf_telefone', 'pf_luz', 'pf_academia', 'pf_assin', 'pf_faxineira', 'pf_pole', 'pf_consult', 'pj_curso', 'pj_desloc', 'pj_alim', 'pj_canva', 'pj_ia', 'pj_das'];

(async () => {
  titulo('1. Tudo fecha: "planejamento continua adequado"');
  let W = await mundo({ pj: '7000' });
  let R = W.R();
  igual('orçamento ativo, sem sugestões, ok', [R.ativo, R.sugestoes.length, R.ok], [true, 0, true]);
  igual('PJ e PF fecham dezembro', [R.antes.pj, R.antes.pf], [3880.16, 353.17]);
  igual('só o certo: recebido 0 + agendado 4.000 (média 5.000 é só referência)', [R.numeros.recebido, R.numeros.agendado, R.numeros.certo, R.numeros.media], [0, 4000, 4000, 5000]);
  igual('atendimentos 3 × média 3 → Reposição não muda', [R.numeros.atend, R.numeros.mediaAtend], [3, 3]);
  igual('pró-labore: a PJ paga tudo', [R.numeros.proCobre, R.numeros.proPrevisto], [4755, 4755]);
  igual('próximos 3 meses com o que o orçamento precisa', R.numeros.proximos.map(p => [p.mes, p.certo, p.precisa > 0]), [['2027-01', 0, true], ['2027-02', 0, true], ['2027-03', 0, true]]);
  igual('piso da PF em dezembro (contas + semanada + dívidas + conta com data)', R.piso, 3406);

  titulo('2. Falta pequena na PJ: só as metas do ano da PJ');
  W = await mundo({ pj: '3000' });
  R = W.R();
  igual('PJ não fecha (−119,84), PF fecha', [R.antes.pj, R.antes.pf, R.falta.pj], [-119.84, 353.17, 119.84]);
  igual('uma sugestão: Investimentos (a meta do ano com mais para gastar)', ids(R), ['anual:pj_invest']);
  let s = R.sugestoes[0];
  igual('Investimentos 416,67 → 296 (corte em reais inteiros)', [s.atual, s.sugerido, s.delta, s.regra, s.marcada], [416.67, 296, -120.67, 'anual', true]);
  igual('volta nos 11 meses que faltam do ciclo', [s.recupera.porMes, s.recupera.ate, s.motivo], [10.97, '2027-11', 'volta R$ 10,97/mês até nov']);
  igual('pró-labore não é tocado', ids(R).some(i => i.startsWith('pro:')), false);
  igual('depois: PJ fecha (+0,83), PF igual, nada restante', [R.depois.pj, R.depois.pf, R.restante.pj, R.restante.pf], [0.83, 353.17, 0, 0]);
  igual('simulação não grava nada', [Object.keys(W.ST.cfg.orcamento.ajustes || {}).length, W.ST.itens.find(i => i.mes === DEZ && i.origemItemId === 'orc:g:pj_cursos').valor], [0, 541.67]);

  titulo('3. Aprovar: só em dezembro, o orçamento-base não muda');
  const cursosAntes = W.ST.itens.find(i => i.mes === DEZ && i.origemItemId === 'orc:g:pj_cursos').valor;
  await W.AC.aplicarAjustes(DEZ, R.sugestoes.map(x => W.AS.paraAplicar(x)));
  igual('ajuste do mês gravado pelo assistente', (a => [a.valor, a.origem, a.regra, a.em])(W.ajuste('pj_invest')), [296, 'assistente', 'anual', HOJE]);
  igual('orçamento-base igual (Investimentos 5.000/ano)', W.ORC.linha(W.ST.cfg.orcamento, 'pj_invest').valor, 5000);
  igual('janeiro continua 416,67', W.ORC.valorNoMes(W.ST.cfg.orcamento, W.ORC.linha(W.ST.cfg.orcamento, 'pj_invest'), JAN), 416.67);
  igual('plano de dezembro sincronizado: aporte de Cursos e investimentos 541,67 → 421', [cursosAntes, W.ST.itens.find(i => i.mes === DEZ && i.origemItemId === 'orc:g:pj_cursos').valor], [541.67, 421]);
  R = W.R();
  igual('nova análise: nada a sugerir, continua adequado', [R.sugestoes.length, R.ok, R.antes.pj], [0, true, 0.83]);
  igual('o ajuste aparece em "Ajustes de dezembro"', R.ajustes.map(a => [a.id, a.base, a.valor, a.origem]), [['pj_invest', 416.67, 296, 'assistente']]);

  titulo('4. Entrou mais dinheiro: devolve o que foi cortado');
  // mais um pagamento da Ana (mesmo atendimento: não muda a Reposição)
  W.entrada('2026-12-12', 50, 'Previsto', 'Ana');
  R = W.R();
  s = R.sugestoes[0];
  igual('sobra pequena: volta só uma parte (296 → 346)', [ids(R), s.atual, s.sugerido, s.regra, s.regraAjuste, s.motivo], [['volta:pj_invest'], 296, 346, 'recompor', 'anual', 'sobra na PJ']);
  W.entrada('2026-12-12', 1000, 'Previsto', 'Ana');
  R = W.R();
  s = R.sugestoes[0];
  igual('sobra grande: volta ao orçamento (296 → 416,67)', [ids(R), s.sugerido, s.motivo], [['volta:pj_invest'], 416.67, 'volta ao orçamento: sobra na PJ']);
  await W.AC.aplicarAjustes(DEZ, [W.AS.paraAplicar(s)]);
  igual('aprovado: o ajuste sai (igual ao orçamento-base)', [W.ajuste('pj_invest') || null, (W.ST.cfg.orcamento.ajustes || {})[DEZ] || null], [null, null]);
  W.entrada('2026-12-30', 400, 'Previsto', 'Iris');
  R = W.R();
  igual('cliente nova = mais um atendimento: a Reposição acompanha (4 × média 3: 400 → 530)', R.sugestoes.map(x => [x.id, x.atual, x.sugerido, x.motivo]), [['atend:pj_reposicao', 400, 530, '4 atendimentos (média 3)']]);
  igual('aporte de Cursos e investimentos volta a 541,67', W.ST.itens.find(i => i.mes === DEZ && i.origemItemId === 'orc:g:pj_cursos').valor, 541.67);

  titulo('5. Falta grande: pró-labore até o piso, depois a PF; semanada PF por último');
  W = await mundo({ pj: '0', pf: '0' });
  R = W.R();
  igual('PJ −3.119,84 e PF −1.244', [R.antes.pj, R.antes.pf], [-3119.84, -1244]);
  igual('ordem: metas da PJ → pró-labore → Sazonais → semanada PF',
    ids(R), ['anual:pj_invest', 'anual:pj_aperf', 'pro:pj_pro2', 'anual:pf_viagem', 'anual:pf_roupas', 'anual:pf_presentes', 'anual:pf_estetica', 'anual:pf_casa', 'sem:pf_variaveis']);
  const pro = R.sugestoes.find(x => x.id === 'pro:pj_pro2');
  igual('2ª parcela 2.755 → 1.406: pró-labore total = piso da PF (3.406)', [pro.atual, pro.sugerido, 2000 + pro.sugerido, pro.piso], [2755, 1406, 3406, 3406]);
  igual('1ª parcela não é tocada (a última parcela primeiro)', ids(R).includes('pro:pj_pro1'), false);
  const sem = R.sugestoes.find(x => x.id === 'sem:pf_variaveis');
  igual('semanada PF: última opção, desmarcada, só as semanas 2 a 4', [sem.ultima, sem.marcada, sem.titulo, sem.atual, sem.sugerido], [true, false, 'Semanada PF · semanas 2 a 4', 1125, 876]);
  igual('nada protegido entra como corte (contas, faxineira, dívidas, direto da conta, semanada PJ, cartão, DAS)',
    R.sugestoes.some(x => x.linhas.some(L => PROTEGIDAS.includes(L.id))), false);
  igual('ainda falta na PJ (só com mais clientes); PF sem a semanada', [R.restante.pj, R.depois.pf], [1229.17, -248.17]);
  igual('marcando a semanada, a PF fecha', W.AC.simularRevisao(R.sugestoes.map(x => W.AS.paraAplicar(x))).pf >= 0, true);
  igual('cada sugestão explica o motivo (i)', R.sugestoes.every(x => x.motivo && x.detalhe), true);
  await W.AC.aplicarAjustes(DEZ, R.sugestoes.map(x => W.AS.paraAplicar(x)));
  const semanas = [1, 2, 3, 4].map(n => W.item('Semanada — semana ' + n, 'PF').valor);
  igual('semana que já começou (S1, 01/12) fica 375; S2–S4 somam 876', [semanas[0], FX2(semanas[1] + semanas[2] + semanas[3])], [375, 876]);
  igual('pró-labore do plano: 2ª parcela 1.406', W.item('Pró-labore — 2ª parcela').valor, 1406);
  igual('valor editado vale para sugestão de uma linha', W.AS.paraAplicar(pro, '1500').linhas, [{ id: 'pj_pro2', valor: 1500 }]);
  igual('valor editado é ignorado quando a sugestão tem várias linhas', W.AS.paraAplicar(sem, '100').linhas.length, 5);

  titulo('6. Acompanha os atendimentos (sobe ou desce)');
  W = await mundo({ pj: '8000', agendados: 2 });
  R = W.R();
  s = R.sugestoes[0];
  igual('2 atendimentos (média 3): Reposição 400 → 270', [ids(R), s.atual, s.sugerido, s.regra, s.motivo], [['atend:pj_reposicao'], 400, 270, 'atendimentos', '2 atendimentos (média 3)']);
  W = await mundo({ pj: '8000', agendados: 5 });
  R = W.R();
  igual('5 atendimentos: Reposição 400 → 600 (no máximo 1,5×)', R.sugestoes.map(x => [x.id, x.sugerido]), [['atend:pj_reposicao', 600]]);
  W = await mundo({ pj: '8000', agendados: 3, gastoSemanadaPJ: 100 });
  R = W.R();
  s = R.sugestoes.find(x => x.id === 'atend:pj_semanada');
  igual('semanada PJ: R$ 100 por atendimento, 3 nas semanas 2 a 4 → 750 → 375 (mínimo metade)', s && [s.titulo, s.atual, s.sugerido, s.motivo], ['Semanada PJ · semanas 2 a 4', 750, 375, '3 atendimentos · R$ 100,00 cada']);

  titulo('7. Revisão gravada: uma por semana, "o que mudou", nova análise');
  W = await mundo({ pj: '3000', telas: true });
  let r = await W.AC.garantirRevisao();
  igual('quinta 03/12: grava a revisão da semana de 30/11', [r.semana, r.origem, r.em, r.sugestoes.length, r.decidida], ['2026-11-30', 'semanal', HOJE, 1, false]);
  igual('abrir de novo na mesma semana não grava outra', [await W.AC.garantirRevisao(), W.ST.revisoes.length], [null, 1]);
  igual('histórico salvo no banco (configuracoes.fluxo_revisoes)', JSON.parse(await W.run('DB').config.get('fluxo_revisoes')).length, 1);
  W.ST.revisoesOk = false;
  W.run(`stHoje = () => '2026-12-07'`);
  igual('sem o histórico carregado do banco, não grava (não apaga o que existe)', await W.AC.garantirRevisao(), null);
  W.ST.revisoesOk = true;
  W.entrada('2026-12-18', 300, 'Previsto', 'Bia');
  r = await W.AC.garantirRevisao();
  igual('segunda 07/12: nova revisão da semana', [r.semana, W.ST.revisoes.length], ['2026-12-07', 2]);
  R = W.R();
  igual('"o que mudou" desde 03/12: agendado +300 e a PJ fecha +300', [R.mudou.desde, R.mudou.lista.map(x => [x.k, x.delta])], [HOJE, [['certo', 300], ['pjFim', 300]]]);
  igual('com +300 a falta acabou: continua adequado', [R.ok, R.sugestoes.length], [true, 0]);
  r = await W.AC.novaRevisao();
  igual('"Nova análise" grava outra (manual), a mais nova primeiro', [r.origem, W.ST.revisoes.map(x => x.origem)], ['manual', ['manual', 'semanal', 'semanal']]);
  await W.AC.decidirRevisao({ aprovadas: ['x'] });
  igual('decidir marca a mais recente', [W.ST.revisoes[0].decidida, W.ST.revisoes[0].aprovadas, W.ST.revisoes[1].decidida], [true, ['x'], false]);
  igual('sem orçamento ativo, aprovar não grava', await W.AC.aplicarAjustes('2026-11', []).then(() => 'gravou', e => e.message), 'O orçamento-base não está em uso neste mês.');

  titulo('8. Sem orçamento-base ativo: só os números');
  W = await mundo({ pj: '3000', ativo: false });
  R = W.R();
  igual('sem sugestões, não diz "adequado"', [R.ativo, R.sugestoes.length, R.ok], [false, 0, false]);
  igual('mas mostra como o mês fecha', R.numeros.certo, 4000);

  titulo('9. Telas');
  W = await mundo({ pj: '1500', pf: '2000', telas: true });
  await W.AC.garantirRevisao();
  let txt = W.ver(`UI.tab='inicio';UI.ent='PF';UI.mes='${DEZ}';UI.aberto={};render()`);
  igual('Hoje: cartão da revisão com os ajustes sugeridos', txt.includes('Revisão da semana · 03/12') && txt.includes('3 ajustes sugeridos'), true);
  igual('cartão em destaque até ser visto (sem ser caixa de atenção)', W.html().includes('rv-card rv-nova'), true);
  igual('no máximo uma caixa de atenção', (W.html().match(/class="card atc /g) || []).length <= 1, true);
  igual('"pró-labore pode vir menor" leva aos ajustes', txt.includes('pode vir menor') && W.html().includes(`go('revisao')`) && txt.includes('Ver ajustes'), true);
  txt = W.ver(`UI.tab='revisao';render()`);
  if (process.env.TXT) console.log('REVISAO>>', txt);
  igual('Revisão: PJ não fecha dezembro + o valor', txt.includes('PJ não fecha dezembro') && txt.includes(W.brl(1619.84)), true);
  igual('Revisão: PJ e PF fecham com…', txt.includes(`PJ fecha com ${W.brl(-1619.84)}`) && txt.includes(`PF fecha com ${W.brl(2256)}`), true);
  igual('Revisão: atual → sugerido · motivo, para cada ajuste', ['Cursos e investimentos · Investimentos', 'R$ 416,67 → R$ 0', 'volta R$ 37,88/mês até nov', 'Pró-labore — 2ª parcela', 'R$ 2.755 → R$ 1.676', 'o que a PJ consegue pagar'].every(x => txt.includes(x)), true);
  igual('Revisão: só em dezembro, depois dos ajustes, protegido', ['só em dezembro', 'Depois dos ajustes', 'Protegido', 'Aprovar 3', 'Agora não'].every(x => txt.includes(x)), true);
  igual('Revisão: o mês em números, o que mudou, próximos meses', ['Dezembro em números', 'O que mudou', 'primeira revisão', 'Próximos meses', 'Revisões anteriores'].every(x => txt.includes(x)), true);
  igual('Revisão: nada "estimado"', /estimad/i.test(txt), false);
  igual('Revisão: nova análise', W.html().includes('rvNova()') && txt.includes('Nova análise'), true);
  igual('vista: o destaque sai do Hoje', W.ver(`UI.tab='inicio';render()`) && W.html().includes('rv-nova'), false);
  txt = W.ver(`UI.tab='revisao';rvMarcar('pro:pj_pro2', false)`);
  igual('desmarcar muda o "depois" e o botão', txt.includes('Aprovar 2') && txt.includes(`PJ fecha com ${W.brl(-1619.84)} → ${W.brl(-1078.17)}`), true);
  W.run(`formSugestao('anual:pj_aperf')`);
  igual('mudar o valor de uma sugestão abre o formulário', W.el('modal-box').innerHTML.includes('Valor só em dezembro'), true);
  W.el('rv-val').value = '60';
  txt = W.ver(`rvSalvarValor('anual:pj_aperf')`);
  igual('valor escolhido aparece na lista', txt.includes('R$ 125 → R$ 60 (seu valor)'), true);
  await W.run('rvAprovar()');
  igual('aprovar grava só as marcadas, com o valor escolhido', [W.ajuste('pj_invest').valor, W.ajuste('pj_aperf').valor, W.ajuste('pj_pro2') || null], [0, 60, null]);
  igual('revisão decidida com as aprovadas', [W.ST.revisoes[0].decidida, W.ST.revisoes[0].aprovadas], [true, ['anual:pj_invest', 'anual:pj_aperf']]);
  txt = W.ver(`UI.tab='inicio';render()`);
  igual('Hoje: "2 ajustes aprovados"', txt.includes('2 ajustes aprovados'), true);
  txt = W.ver(`UI.tab='revisao';UI.aberto={'rv-aj':true};render()`);
  igual('Revisão: ajustes de dez com desfazer', txt.includes('Ajustes de dezembro') && txt.includes('desfazer') && W.html().includes(`rvDesfazer('pj_aperf')`), true);
  await W.run(`rvDesfazer('pj_aperf')`);
  igual('desfazer volta ao orçamento', W.ajuste('pj_aperf') || null, null);
  W.ST.pfLiberado = false;
  txt = W.ver(`UI.tab='revisao';render()`);
  igual('PF bloqueada: revisão pede o login', txt.includes('PF protegida'), true);
  igual('PF bloqueada: sem cartão no Hoje', W.ver(`UI.tab='inicio';UI.ent='PJ';render()`).includes('Revisão da semana'), false);

  W = await mundo({ pj: '7000', telas: true });
  await W.AC.garantirRevisao();
  txt = W.ver(`UI.tab='revisao';UI.ent='PF';UI.mes='${DEZ}';render()`);
  igual('tudo fecha: "Planejamento continua adequado", sem lista de ajustes', txt.includes('✓ Planejamento continua adequado') && !txt.includes('Ajustes sugeridos'), true);
  igual('Hoje: "✓ planejamento continua adequado"', W.ver(`UI.tab='inicio';render()`).includes('✓ planejamento continua adequado'), true);
  txt = W.ver(`UI.tab='mais';render()`);
  igual('Mais: Revisão da semana', txt.includes('Revisão da semana'), true);

  W = await mundo({ pj: '3000', ativo: false, telas: true });
  txt = W.ver(`UI.tab='revisao';UI.ent='PF';UI.mes='${DEZ}';render()`);
  igual('sem orçamento ativo: "ainda não está em uso" + Ver orçamento', txt.includes('Orçamento-base ainda não está em uso') && txt.includes('Ver orçamento'), true);

  console.log(`\n${falhas ? '✗' : '✓'} ${ok} verificações ok, ${falhas} falha(s)`);
  process.exit(falhas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });

function FX2(v) { return Math.round(v * 100) / 100; }
