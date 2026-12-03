// ════════════════════════════════════════════════════════════
// fluxo/tests/distribuir.js — Hoje + Distribuir (etapa 2) e Gastos + Reservas (etapa 3)
// Uso:  node fluxo/tests/distribuir.js
//
// Banco FALSO em memória (tests/fake-db.js). Orçamento-base ativo em
// dez/2026 e o dia 09/12 da proposta: 1º pró-labore recebido (2.000),
// Gás e Telefone pagos, semana 1 com R$ 80 acima (455 de 375) e
// R$ 895,83 guardados nas Sazonais.
//   Hoje      → os cinco dinheiros: reservado 895,83 · comprometido 730 ·
//               semanada 375 · livre 225 (na conta 1.330)
//   Distribuir → 1º pró-labore: distribuído 670 · pendente 1.105 · folga 225
//               2º pró-labore: destino 2.706,83 · folga 48,17
//               folga do mês 273,17 (planejada 353,17 − 80 da semana 1)
//   Gastos    → 670 de 4.401,83 · Mercado 455/300 (vermelho) · Fixas 215 de 945
//   Reservas  → falta guardar 2.686,83 até 15/12 · reservado hoje 895,83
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
const { FX, ST, AC } = { FX: run('FX'), ST: run('ST'), AC: run('AC') };

let ok = 0, falhas = 0;
const igual = (nome, obtido, esperado) => {
  const passou = typeof esperado === 'number' ? Math.abs(obtido - esperado) < 0.005 : JSON.stringify(obtido) === JSON.stringify(esperado);
  if (passou) { ok++; console.log(`   ✓ ${nome}: ${JSON.stringify(obtido)}`); }
  else { falhas++; console.log(`   ✗ ${nome}: obtido ${JSON.stringify(obtido)} · esperado ${JSON.stringify(esperado)}`); }
};
const titulo = t => console.log('\n■ ' + t);
const DEZ = '2026-12';
const item = (desc, ent) => ST.itens.find(i => i.mes === DEZ && i.descricao === desc && (!ent || i.entidade === ent));
const painel = ent => FX.painelMes(ent, run(`stCtx('${DEZ}')`));

(async () => {
  ST.pfLiberado = true; ST.usuario = 'teste'; ST.migracaoOk = true;
  run(`stHoje = () => '2026-12-01'`);
  await AC.configurarInicial(DEZ);
  const { orc, mapa } = AC.rascunhoOrcamento(DEZ);
  await AC.ativarOrcamento(DEZ, Object.assign({}, orc, { mapaModelo: mapa }));

  const pfCorr = FX.contaPadrao(ST.contas, 'PF', 'corrente'), pjCorr = FX.contaPadrao(ST.contas, 'PJ', 'corrente');
  const saz = FX.caixinhaPorFinalidade(ST.contas, 'PF', 'sazonais');
  await AC.conciliar(pfCorr.id, { data: '2026-11-30', saldoBanco: '0' });
  await AC.conciliar(pjCorr.id, { data: '2026-11-30', saldoBanco: '8000' });
  await AC.conciliar(saz.id, { data: '2026-11-30', saldoBanco: '895,83' });
  await AC.pagarProlabore(item('Pró-labore — 1ª parcela').id, { valor: '2000', data: '2026-12-01' });
  await AC.pagarItem(item('Gás').id, { valor: '150', data: '2026-12-02' });
  await AC.registrarGasto({ entidade: 'PF', valor: '455', data: '2026-12-03', categoria: 'Mercado', descricao: 'Mercado do mês' });
  await AC.pagarItem(item('Telefone').id, { valor: '65', data: '2026-12-07' });
  run(`stHoje = () => '2026-12-09'`);

  titulo('1. Hoje · PF — os cinco dinheiros em 09/12');
  let P = painel('PF');
  const D = P.dinheiros;
  igual('próximo recebimento: 2º pró-labore em 15/12', [P.proxEntrada && P.proxEntrada.data, P.proxEntrada && P.proxEntrada.valor], ['2026-12-15', 2755]);
  igual('na conta 1.330', D.naConta, 1330);
  igual('reservado 895,83 (Sazonais)', D.reservado, 895.83);
  igual('comprometido 730 (Luz, Academia e Jiu, Assinaturas)', D.comprometido, 730);
  igual('semanada 375 (semana 2)', D.semanada, 375);
  igual('livre 225', D.livre, 225);
  igual('na conta = comprometido + semanada + livre', FX.r2(D.comprometido + D.semanada + D.livre), D.naConta);
  igual('a pagar até 15/12 = 3 contas · 730', [D.pagar.length, D.totalPagar], [3, 730]);
  igual('a guardar até 15/12 = nada (Sazonais é no dia 15)', [D.guardar.length, D.totalGuardar], [0, 0]);
  igual('nada a segurar para depois do dia 15', D.depois, 0);

  titulo('2. Distribuir · PF — cada pró-labore com os quatro estados');
  const T = P.distribuicao, [b1, b2] = T.blocos;
  igual('dois recebimentos', T.blocos.map(b => b.titulo), ['Pró-labore — 1ª parcela', 'Pró-labore — 2ª parcela']);
  igual('1º: recebido 2.000', [b1.estado, b1.recebido], ['recebido', 2000]);
  igual('1º: distribuído 670 · pendente 1.105 · folga 225', [b1.distribuido, b1.pendente, b1.folga], [670, 1105, 225]);
  const s1 = b1.destinos.find(d => d.semana && d.semana.semana.n === 1);
  igual('semana 1: 455 de 375 · +80 · sem pendente', [s1.distribuido, s1.planejado, s1.acima, s1.pendente], [455, 375, 80, 0]);
  const fx = b1.destinos.find(d => d.caixinha && d.caixinha.finalidade === 'fixas');
  igual('Fixas: pago 215 · falta 730 · 3 a pagar', [fx.pago, fx.distribuido, fx.pendente, fx.aPagar.length], [215, 215, 730, 3]);
  igual('2º: previsto 2.755 · destino 2.706,83 · folga 48,17', [b2.estado, b2.previsto, b2.planejado, b2.folga], ['previsto', 2755, 2706.83, 48.17]);
  igual('2º: destinos (faxineira, Sazonais, dívidas, semanas 3 e 4)', b2.destinos.length, 5);
  igual('PJ cobre o 2º inteiro (sem "pode vir")', b2.podeVir, null);
  igual('folga do mês 273,17 · planejada 353,17 · acima 80', [T.folga, T.folgaPlanejada, T.acima], [273.17, 353.17, 80]);
  igual('referência 20% da renda (4.755)', T.ref, 951);
  igual('próximo a receber = 2º', T.proximo && T.proximo.titulo, 'Pró-labore — 2ª parcela');

  titulo('2b. Gastos · PF — gasto do mês × planejado, por grupo e categoria');
  const ORC = run('ORC'), ctxD = () => run(`stCtx('${DEZ}')`);
  let G = ORC.gastos(ST.cfg.orcamento, 'PF', ctxD());
  const gp = n => G.grupos.find(g => g.nome.startsWith(n)), cat = (g, n) => g.categorias.find(c => c.nome === n);
  igual('gasto em dezembro 670 de 4.401,83 planejado', [G.gasto, G.planejado], [670, 4401.83]);
  const gv = gp('Variáveis'), gf = gp('Fixas'), gz = gp('Sazonais');
  igual('Variáveis: 455 de 1.500 · Mercado 455/300 vermelho', [gv.gasto, gv.planejado, cat(gv, 'Mercado').gasto, cat(gv, 'Mercado').limite, cat(gv, 'Mercado').nivel, gv.acima], [455, 1500, 455, 300, 'erro', 1]);
  igual('Fixas: 215 de 945 · Gás e Telefone pagos (sem âmbar) · 3 a pagar', [gf.gasto, gf.planejado, cat(gf, 'Gás').nivel, gf.aPagar.length, gf.perto], [215, 945, 'ok', 3, 0]);
  igual('Sazonais no ano: de 16.150 (14.950 + Médicos 1.200), Consultoria a pagar', [gz.anual, gz.planejado, gz.gasto, cat(gz, 'Consultoria financeira').aPagar.length], [true, 16150, 0, 1]);
  igual('ordem das categorias de contas = dia de vencimento', gf.categorias.map(c => c.nome), ['Gás', 'Telefone', 'Academia e Jiu', 'Assinaturas', 'Luz']);
  igual('âmbar a partir de 85% do limite', [ORC.nivelGasto(254, 300), ORC.nivelGasto(256, 300), ORC.nivelGasto(301, 300), ORC.nivelGasto(10, 0)], ['ok', 'alerta', 'erro', 'neutro']);

  titulo('2c. Reservas · PF — falta guardar = pendente do Distribuir');
  let Rv = ORC.reservas(ST.cfg.orcamento, P, ctxD());
  const rv = n => Rv.linhas.find(r => r.caixinha.nome === n);
  igual('falta guardar 2.686,83 até 15/12 · reservado hoje 895,83', [Rv.falta, Rv.ate, Rv.reservado], [2686.83, '2026-12-15', 895.83]);
  igual('sem a semanada (fica em Gastos)', Rv.linhas.some(r => r.modo === 'semana'), false);
  const rf = rv('Despesas fixas'), rz = rv('Sazonais');
  igual('Fixas: meta 945 · pago 215 · falta 730 · 3 contas a pagar', [rf.meta, rf.destinado, rf.falta, rf.aPagar.length], [945, 215, 730, 3]);
  igual('Sazonais: os seis números', [rz.meta, rz.guardado, rz.falta, rz.usado, rz.anteriores, rz.saldo], [1345.83, 0, 1345.83, 0, 895.83, 895.83]);
  igual('Sazonais: ano 16.150 com 8 categorias do orçamento', [rz.metaAno, rz.categorias.length], [16150, 8]);
  igual('Reservas = Distribuir (mesmo pendente das caixinhas)', Rv.falta,
    FX.r2(T.blocos.reduce((t, b) => t + b.destinos.filter(d => d.tipo === 'aporte' && d.caixinha && d.modo !== 'semana').reduce((s, d) => s + d.pendente, 0), 0)));

  titulo('3. Gasto direto da conta (sem caixinha) sai da folga do recebimento');
  await AC.registrarGasto({ entidade: 'PF', valor: '40', data: '2026-12-09', categoria: 'Outros', caixinhaId: '-', planoItemId: '-', descricao: 'Presente avulso' });
  P = painel('PF');
  const dir = P.distribuicao.blocos[0].destinos.find(d => d.tipo === 'direto');
  igual('"Direto da conta" no 1º pró-labore: 40', dir && dir.distribuido, 40);
  igual('folga do 1º: 225 → 185', P.distribuicao.blocos[0].folga, 185);
  igual('livre: 225 → 185', P.dinheiros.livre, 185);
  G = ORC.gastos(ST.cfg.orcamento, 'PF', ctxD());
  igual('Gastos: "Outros" sem linha no orçamento vai para "Fora do orçamento"', [gp('Fora').gasto, G.gasto], [40, 710]);

  titulo('4. PJ sem dinheiro para o 2º pró-labore → "pode vir menor"');
  await AC.registrarGasto({ entidade: 'PJ', valor: '4200', data: '2026-12-09', categoria: 'Equipamentos', caixinhaId: '-', planoItemId: '-', descricao: 'Compra grande' });
  P = painel('PF');
  const b2b = P.distribuicao.blocos[1];
  igual('2º pró-labore: PJ cobre menos que 2.755', b2b.podeVir != null && b2b.podeVir < 2755, true);
  igual('livre cai junto (o que a PJ não paga não entra)', P.dinheiros.livre < 185, true);
  igual('pró-labore sem dinheiro aparece no quadro', P.quadro.proSemDinheiro > 0, true);

  titulo('5. Distribuir · PJ — clientes do mês × tudo o que sai da PJ');
  const PJ = painel('PJ').distribuicao;
  igual('um bloco: Clientes', PJ.blocos.map(b => b.titulo), ['Clientes']);
  igual('pró-labores entram como destino', PJ.blocos[0].destinos.filter(d => d.tipo === 'prolabore').length, 2);
  igual('1º pró-labore transferido', PJ.blocos[0].destinos.find(d => d.tipo === 'prolabore').distribuido, 2000);
  igual('compra direto da conta PJ conta como distribuído', PJ.blocos[0].destinos.find(d => d.tipo === 'direto').distribuido, 4200);
  const GJ = ORC.gastos(ST.cfg.orcamento, 'PJ', ctxD()), gc = GJ.grupos.find(g => g.nome === 'Cursos e investimentos');
  igual('Gastos PJ: compra de equipamento → Investimentos (pela categoria, mesmo direto da conta)', [gc.anual, gc.planejado, gc.categorias.find(c => c.nome === 'Investimentos').gasto], [true, 6500, 4200]);
  igual('Gastos PJ: pró-labore não é gasto', GJ.grupos.some(g => g.modo === 'prolabore'), false);
  const RJ = ORC.reservas(ST.cfg.orcamento, painel('PJ'), ctxD());
  igual('Reservas PJ: Assinaturas 245,17 · Cursos 541,67 · MEI 81 · Reposição 400', RJ.linhas.map(r => [r.caixinha.nome, r.falta]),
    [['Assinaturas no cartão', 245.17], ['Cursos e investimentos', 541.67], ['MEI', 81], ['Reposição', 400]]);
  igual('Reservas PJ: MEI com o DAS a pagar em 20/12', RJ.linhas.find(r => r.caixinha.nome === 'MEI').aPagar.map(i => i._data), ['2026-12-20']);
  const PJd = painel('PJ').dinheiros;
  igual('Hoje PJ: até o fim do mês (sem data de recebimento)', PJd.ate, null);
  igual('Hoje PJ: na conta = comprometido + semanada + livre (ou falta)', FX.r2(PJd.comprometido + PJd.semanada + PJd.livre) <= Math.max(0, PJd.naConta) + 0.005, true);

  console.log(`\n${falhas ? '✗' : '✓'} ${ok} verificações ok, ${falhas} falha(s)`);
  process.exit(falhas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
