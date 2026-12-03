// ════════════════════════════════════════════════════════════
// fluxo/tests/previsao.js — Previsão da PJ (etapa 4)
// Uso:  node fluxo/tests/previsao.js
//
// Regra (Carol, 03/12/2026): só conta o que é CERTO — recebido + agendado —
// contra o que o orçamento precisa. A média dos últimos meses aparece ao
// lado, só como referência, e nunca soma no que vai entrar.
//
// Banco FALSO em memória (tests/fake-db.js). Hoje = 10/12/2026, orçamento-base
// ativo em dez/26. Histórico de jun a nov/26 (todo mês: 3.000 + 500 + U,
// U = 1.000 · 2.000 · 1.500 · 500 · 2.500 · 1.500) → média 5.000/mês, 3
// atendimentos/mês (nov tem 4).
// Dezembro: recebido 800 (05/12) · agendado 1.000 (20/12) + 300 (08/12, data
// passada) + 400 (25/11, data passada) = 1.700 → certo 2.500.
// Janeiro: agendado 1.200. Fevereiro e março: nada agendado.
// ════════════════════════════════════════════════════════════
const fs = require('fs'), path = require('path'), vm = require('vm');
const raiz = path.join(__dirname, '..', 'scripts');
const { criarDB } = require('./fake-db.js');

const store = {};
const ctx = vm.createContext({
  console, Date, Math, JSON, Number, String, Object, Array, Set, Promise, isNaN, Error, URLSearchParams,
  localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
  DB: criarDB(),
});
['modelo.js', 'core.js', 'orcamento.js', 'assistente.js', 'store.js', 'acoes.js'].forEach(f =>
  vm.runInContext(fs.readFileSync(path.join(raiz, f), 'utf8').replace(/^if \(typeof module.*$/m, ''), ctx, { filename: f }));
const run = code => vm.runInContext(code, ctx);
const { FX, ST, AC, ORC } = { FX: run('FX'), ST: run('ST'), AC: run('AC'), ORC: run('ORC') };

let ok = 0, falhas = 0;
const igual = (nome, obtido, esperado) => {
  const passou = typeof esperado === 'number' ? Math.abs(obtido - esperado) < 0.005 : JSON.stringify(obtido) === JSON.stringify(esperado);
  if (passou) { ok++; console.log(`   ✓ ${nome}: ${JSON.stringify(obtido)}`); }
  else { falhas++; console.log(`   ✗ ${nome}: obtido ${JSON.stringify(obtido)} · esperado ${JSON.stringify(esperado)}`); }
};
const titulo = t => console.log('\n■ ' + t);
const DEZ = '2026-12', HOJE = '2026-12-10';
const item = desc => ST.itens.find(i => i.mes === DEZ && i.descricao === desc);

// lançamento do Financeiro (formato de DB.entries.list)
let seq = 0;
const entrada = (dataPag, valor, status, cliente, dataServ) => ({ id: 'e' + (++seq), dataPag, dataServ: dataServ || dataPag, cliente, tipo: 'Pagamento',
  origem: 'Produção Social', valor: String(valor), status, createdAt: '', auto: false });
const U = { '2026-06': 1000, '2026-07': 2000, '2026-08': 1500, '2026-09': 500, '2026-10': 2500, '2026-11': 1500 };

(async () => {
  ST.pfLiberado = true; ST.usuario = 'teste'; ST.migracaoOk = true;
  run(`stHoje = () => '2026-12-01'`);
  await AC.configurarInicial(DEZ);
  const { orc, mapa } = AC.rascunhoOrcamento(DEZ);
  await AC.ativarOrcamento(DEZ, Object.assign({}, orc, { mapaModelo: mapa }));
  const pfCorr = FX.contaPadrao(ST.contas, 'PF', 'corrente'), pjCorr = FX.contaPadrao(ST.contas, 'PJ', 'corrente');
  await AC.conciliar(pfCorr.id, { data: '2026-11-30', saldoBanco: '0' });
  await AC.conciliar(pjCorr.id, { data: '2026-11-30', saldoBanco: '2000' });
  await AC.pagarProlabore(item('Pró-labore — 1ª parcela').id, { valor: '2000', data: '2026-12-01' });
  await AC.pagarItem(item('Gás').id, { valor: '150', data: '2026-12-02' });
  await AC.pagarItem(item('Telefone').id, { valor: '65', data: '2026-12-07' });

  for (const H of Object.keys(U)) {
    ST.entries.push(entrada(`${H}-20`, 3000, 'Realizado', `Noiva ${H}`));
    ST.entries.push(entrada(`${H}-05`, 500, 'Realizado', `Cedo ${H}`));
    ST.entries.push(entrada(`${H}-25`, U[H], 'Realizado', `Avulsa ${H}`));
  }
  ST.entries.push(entrada('2026-12-05', 800, 'Realizado', 'Ana', '2026-12-05'));       // sinal
  ST.entries.push(entrada('2026-12-08', 300, 'Previsto', 'Ana', '2026-12-05'));        // resto (data passada)
  ST.entries.push(entrada('2026-12-20', 1000, 'Previsto', 'Bia', '2026-12-20'));
  ST.entries.push(entrada('2026-11-25', 400, 'Previsto', 'Cris', '2026-11-25'));       // novembro, ainda não pago
  ST.entries.push(entrada('2026-10-01', 999, 'Previsto', 'Velha', '2026-10-01'));      // > 31 dias: fora
  ST.entries.push(entrada('2027-01-15', 1200, 'Previsto', 'Duda', '2027-01-15'));
  run('stInvalidar()');
  run(`stHoje = () => '${HOJE}'`);
  const necessario = m => ORC.resumo(ST.cfg.orcamento, m).PJ;
  const prev = () => FX.previsaoPJ(run(`stCtx('${DEZ}')`), { meses: 4, necessario });

  titulo('1. Só o certo (recebido + agendado) × o que precisa');
  const V = prev(), [d, j, f, m] = V.meses;
  const nec = necessario(DEZ).precisa;
  igual('quatro meses a partir de hoje', V.meses.map(x => x.mes), ['2026-12', '2027-01', '2027-02', '2027-03']);
  igual('dez: recebido 800', d.recebido, 800);
  igual('dez: agendado 1.700 (20/12 + 08/12 e 25/11 com a data passada; 01/10 fica fora)', [d.agendado, d.atrasado, d.agendados.length], [1700, 700, 3]);
  igual('dez: certo = recebido + agendado = 2.500', d.certo, 2500);
  igual('precisa = custos + pró-labore do orçamento-base', [d.necessario, FX.r2(d.custos + d.prolabore)], [nec, nec]);
  igual('dez: falta agendar = precisa − certo', [d.falta, d.sobra], [FX.r2(nec - 2500), 0]);
  igual('jan: só o agendado (1.200)', [j.recebido, j.agendado, j.certo], [0, 1200, 1200]);
  igual('fev e mar: nada agendado → nada conta', [f.certo, m.certo], [0, 0]);
  igual('nenhum valor estimado no que vai entrar', V.meses.every(x => x.estimado === undefined && x.previsto === undefined), true);
  igual('média dos últimos 6 meses (só referência) = 3.000 + 500 + 1.500', [V.media, V.mesesMedia], [5000, ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']]);
  igual('a média não muda o que falta agendar', d.falta, FX.r2(nec - d.recebido - d.agendado));
  igual('atendimentos pela data do atendimento: dez = Ana (sinal + resto) e Bia', d.atendimentos, 2);
  igual('média de atendimentos: 3 por mês', V.mediaAtend, 3);
  const V0 = FX.previsaoPJ({ movs: run('stMovs()').filter(x => x.data >= '2026-12-01'), hoje: HOJE }, { meses: 1 });
  igual('sem histórico: média 0, sem meses de referência', [V0.media, V0.mesesMedia.length], [0, 0]);

  titulo('2. Pró-labore continua só com o certo (conta PJ + agendado)');
  let P = FX.painelMes('PF', run(`stCtx('${DEZ}')`));
  const p = P.quadro.ponte;
  igual('ponte sem estimado', [p.estimadoPJ, p.podeComPrevisao, p.semDinheiroPrev], [undefined, undefined, undefined]);
  igual('o agendado não paga o 2º pró-labore inteiro', P.quadro.proSemDinheiro > 0, true);
  igual('Distribuir: 2º pró-labore "pode vir" menos', P.distribuicao.blocos[1].podeVir != null && P.distribuicao.blocos[1].podeVir < 2755, true);

  titulo('3. Telas');
  const els = {};
  const el = id => els[id] || (els[id] = { id, innerHTML: '', textContent: '', value: '', checked: false, style: {}, files: [],
    classList: { add() {}, remove() {}, toggle() {} }, focus() {} });
  ctx.document = { getElementById: el, querySelectorAll: () => [], querySelector: () => null,
    body: { classList: { add() {}, remove() {}, toggle() {} }, dataset: {} }, addEventListener() {} };
  ctx.window = { scrollTo() {}, location: {} }; ctx.setTimeout = () => 0; ctx.clearTimeout = () => {};
  ctx.confirm = () => false; ctx.prompt = () => null; ctx.location = { search: '' };
  ['extrato-parser.js', 'ui.js', 'telas.js', 'forms.js', 'ia-extrato.js'].forEach(f =>
    vm.runInContext(fs.readFileSync(path.join(raiz, f), 'utf8'), ctx, { filename: f }));
  run(`stHoje = () => '${HOJE}'`);
  const ver = code => { run(code); return el('view').innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '); };
  const brl = v => run(`brl(${v})`);

  // PF com saldo: a caixa mais urgente não é "Vai faltar dinheiro"
  await AC.conciliar(pfCorr.id, { data: '2026-12-09', saldoBanco: '3000', ajustar: true });
  P = FX.painelMes('PF', run(`stCtx('${DEZ}')`));
  let txt = ver(`UI.tab='inicio';UI.ent='PF';UI.mes='${DEZ}';UI.aberto={};render()`);
  igual('Hoje PF: caixa "pode vir menor" com o que o agendado não paga', txt.includes('pode vir menor') && txt.includes(brl(P.quadro.proSemDinheiro)), true);
  igual('caixa: "clientes agendados" + Ver previsão', txt.includes('clientes agendados') && txt.includes('Ver previsão') && el('view').innerHTML.includes(`go('previsao')`), true);
  igual('no máximo uma caixa de atenção', (el('view').innerHTML.match(/class="card atc /g) || []).length, 1);
  txt = ver(`UI.tab='distribuir';render()`);
  igual('Distribuir PF: "pode vir" + link para a previsão', txt.includes('pode vir') && txt.includes('previsão ›') && txt.includes('Previsão da PJ ›'), true);

  txt = ver(`UI.tab='previsao';UI.ent='PF';UI.aberto={};render()`);
  if (process.env.TXT) console.log('PREVISAO>>', txt.slice(0, 2500));
  igual('Previsão: número principal = falta agendar em dezembro', txt.includes('Falta agendar em dezembro') && txt.includes(brl(FX.r2(nec - 2500))), true);
  igual('Previsão: recebido + agendado e precisa', txt.includes(`recebido + agendado ${brl(2500)}`) && txt.includes(`precisa ${brl(nec)}`), true);
  igual('Previsão: média ao lado, separada', txt.includes(`média dos últimos 6 meses ${brl(5000)}`), true);
  igual('Previsão: nada "estimado" na tela', /estimad/i.test(txt), false);
  igual('Previsão: os quatro meses', ['dezembro', 'janeiro', 'fevereiro', 'março'].every(x => txt.includes(x)), true);
  igual('Previsão: legenda (recebido · agendado · precisa) + atendimentos', ['recebido', 'agendado', 'precisa', '3 atendimentos/mês'].every(x => txt.includes(x)), true);
  igual('i da média: só para comparar', el('view').innerHTML.includes('não entra na conta do que vai entrar'), true);
  txt = ver(`UI.aberto={'pv-2026-12':true};render()`);
  igual('mês aberto: recebido, agendado, precisa, falta agendar, média, atendimentos, agendados', ['Recebido até hoje', 'Agendado até 31/12', 'Precisa', 'Falta agendar', 'Média dos últimos meses', 'Atendimentos', 'Bia', 'Cris', 'data passada'].every(x => txt.includes(x)), true);
  igual('mês aberto: lançamento velho (> 31 dias) não aparece', txt.includes('Velha'), false);
  igual('Previsão é a mesma na PJ', ver(`UI.ent='PJ';render()`).includes('Falta agendar em dezembro'), true);

  txt = ver(`UI.tab='orcamento';UI.ent='PJ';UI.mes='${DEZ}';render()`);
  igual('Orçamento PJ: agendado do mês ao lado do "precisa entrar"', txt.includes('Precisa entrar no mês') && txt.includes(`agendado ${brl(2500)}`) && txt.includes('falta agendar'), true);
  igual('Orçamento PJ: não fala mais em "próxima etapa"', el('view').innerHTML.includes('próxima etapa'), false);
  txt = ver(`UI.tab='mais';render()`);
  igual('Mais: Previsão da PJ', txt.includes('Previsão da PJ'), true);

  console.log(`\n${falhas ? '✗' : '✓'} ${ok} verificações ok, ${falhas} falha(s)`);
  process.exit(falhas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
