// ════════════════════════════════════════════════════════════
// fluxo/tests/orcamento.js — orçamento-base (etapa 1 da reorganização)
// Uso:  node fluxo/tests/orcamento.js
//
// Banco FALSO em memória (tests/fake-db.js). Parte da estrutura inicial da
// planilha (modelo antigo, como está no banco hoje), cria dezembro pelo
// modelo, registra um pagamento e então ativa o orçamento-base em dez/2026
// com as decisões da Carol de 02/12/2026.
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
const DEZ = '2026-12', JAN = '2027-01';
const itensMes = mes => ST.itens.filter(i => i.mes === mes);
const item = (mes, desc, ent) => itensMes(mes).find(i => i.descricao === desc && (!ent || i.entidade === ent));
const soma = arr => FX.r2(arr.reduce((t, i) => t + FX.num(i.valor), 0));
const movs = () => run('stMovs()');

(async () => {
  ST.pfLiberado = true; ST.usuario = 'teste'; ST.migracaoOk = true;
  run(`stHoje = () => '2026-12-02'`);
  await AC.configurarInicial(DEZ);
  const idLuz = item(DEZ, 'Luz').id, idFixas = item(DEZ, 'Despesas fixas').id, idPro1 = item(DEZ, 'Pró-labore — 1ª parcela').id;
  // um pagamento já ligado em dezembro (o vínculo tem que sobreviver à ativação)
  await AC.pagarItem(item(DEZ, 'Gás').id, { valor: '150', data: '2026-12-02' });
  const idGas = item(DEZ, 'Gás').id;
  // item só de dezembro (criado à mão, fora do modelo) não pode sumir
  await AC.salvarItem({ mes: DEZ, entidade: 'PF', tipo: 'pagamento', dia: 20, descricao: 'Conserto do celular', valor: '180' });

  // DOM falso para renderizar telas e formulários (mesmo esquema do cenarios.js)
  const els = {};
  const el = id => els[id] || (els[id] = { id, innerHTML: '', textContent: '', value: '', checked: false, style: {}, files: [],
    classList: { add() {}, remove() {}, toggle() {} }, focus() {} });
  ctx.document = { getElementById: el, querySelectorAll: () => [], querySelector: () => null,
    body: { classList: { add() {}, remove() {}, toggle() {} }, dataset: {} }, addEventListener() {} };
  ctx.window = { scrollTo() {}, location: {} }; ctx.setTimeout = () => 0; ctx.clearTimeout = () => {};
  ctx.confirm = () => true; ctx.prompt = () => null; ctx.location = { search: '' };
  ['extrato-parser.js', 'ui.js', 'telas.js', 'forms.js'].forEach(f =>
    vm.runInContext(fs.readFileSync(path.join(raiz, f), 'utf8'), ctx, { filename: f }));
  let erros = 0;
  const ver = code => { try { run(code); } catch (e) { erros++; console.log('   ! erro: ' + e.message); } return el('view').innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '); };
  const modal = () => el('modal-box').innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  run(`UI.mes = '${DEZ}'; UI.ent = 'PF'`);

  titulo('0. Tela Orçamento antes de usar (rascunho, nada gravado)');
  let txt = ver(`UI.tab='orcamento';render()`);
  igual('mostra "ainda não está em uso" e a sobra 353,17', ['Ainda não está em uso', 'Sobra no mês', 'R$ 353,17', 'Fixas', 'Sazonais', 'Variáveis'].every(k => txt.includes(k)), true);
  igual('rascunho não gravou nada', !!ST.cfg.orcamento, false);
  run(`formAtivarOrcamento()`);
  txt = modal();
  igual('prévia da ativação lista o que muda', ['Muda o valor', 'Despesas fixas', 'R$ 1.245,00 → R$ 945,00', 'Sai', 'Médico', 'Muda a data'].every(k => txt.includes(k)), true);
  txt = ver(`UI.ent='PJ';render()`);
  igual('PJ: "precisa entrar" 7.119,84', txt.includes('Precisa entrar no mês') && txt.includes('R$ 7.119,84'), true);
  run(`UI.ent='PF'`);

  titulo('1. Rascunho: semente (decisões de 02/12) + modelo que já está no banco');
  const { orc, mapa } = AC.rascunhoOrcamento(DEZ);
  const R = ORC.resumo(orc, DEZ);
  const g = id => R.grupos.find(x => x.grupo.id === id);
  igual('Fixas sem Médico = R$ 945', g('pf_fixas').total, 945);
  igual('Médico saiu das Fixas', g('pf_fixas').linhas.some(x => /m[eé]dico/i.test(x.linha.nome)), false);
  igual('Médicos nas Sazonais: R$ 300/trimestre = 1.200/ano = 100/mês', (x => [x.linha.freq, x.anual, x.valor])(g('pf_sazonais').linhas.find(x => x.linha.nome === 'Médicos')), ['trimestral', 1200, 100]);
  igual('Sazonais = 16.150/ano = 1.345,83/mês', [g('pf_sazonais').anual, g('pf_sazonais').total], [16150, 1345.83]);
  igual('Variáveis = 1.500/mês (semanada 375)', g('pf_variaveis').total, 1500);
  igual('Faxineira 250 no dia 15', (x => [x.total, x.linhas[0].linha.dia])(g('pf_faxineira')), [250, 15]);
  igual('Renda PF = pró-labore 4.755', R.PF.renda, 4755);
  igual('Folga PF do orçamento-base = 353,17', R.PF.folga, 353.17);
  igual('Referência de 20% (só referência)', R.PF.ref, 951);
  igual('PJ: precisa entrar 7.119,84 (custos + pró-labore)', R.PJ.precisa, 7119.84);
  igual('PJ: folga sobre a média do Raio-X (7.120,25)', R.PJ.folga, 0.41);
  const pole = orc.linhas.find(l => /pole/i.test(l.nome));
  igual('Pole Dance: 12 parcelas de nov/26 a out/27', [pole.mesInicio, pole.parcelas, ORC.fimDe(pole)], ['2026-11', 12, '2027-10']);
  igual('Pole Dance ligado à dívida', !!pole.dividaId && ST.dividas.some(d => d.id === pole.dividaId), true);
  igual('Pole Dance em out/27 (12/12) e fora em nov/27', [ORC.valorNoMes(orc, pole, '2027-10'), ORC.valorNoMes(orc, pole, '2027-11')], [361, 0]);
  igual('mapa: Médico do modelo sai do plano', mapa[ST.itens.find(i => i.mes === 'modelo' && i.descricao === 'Médico').id], null);

  titulo('2. Gerador: dezembro pelo orçamento');
  const cfgO = Object.assign({}, ST.cfg, { orcamento: Object.assign({}, orc, { ativoDesde: DEZ }) });
  const ger = ORC.gerarItensMes(cfgO.orcamento, DEZ, cfgO, ST.contas);
  const gk = k => ger.find(x => x.chave === k);
  igual('aporte Despesas fixas = soma das linhas', gk('g:pf_fixas').valor, 945);
  igual('semanada PF: 4 × 375', ger.filter(x => x.chave.startsWith('g:pf_variaveis:s')).map(x => x.valor), [375, 375, 375, 375]);
  igual('semanada PJ: 4 × 250 (600 deslocamento + 400 alimentação)', ger.filter(x => x.chave.startsWith('g:pj_semanada:s')).map(x => x.valor), [250, 250, 250, 250]);
  igual('Sazonais d15 = 1.345,83', [gk('g:pf_sazonais').dia, gk('g:pf_sazonais').valor], [15, 1345.83]);
  igual('Consultoria 350 pela Sazonais (2/5 em dez)', (x => [x.valor, FX.nomeItem(Object.assign({ mes: DEZ }, x))])(ger.find(x => x.chave.startsWith('p:'))), [350, 'Consultoria financeira (2/5)']);
  igual('Pole Dance (2/12) em dez', FX.nomeItem(Object.assign({ mes: DEZ }, ger.find(x => /pole/i.test(x.descricao) && x.tipo === 'pagamento'))), 'Pole Dance — parcela (2/12)');
  igual('Assinaturas no cartão = 290/12 + 221', gk('g:pj_assinaturas').valor, 245.17);
  igual('Cursos e investimentos = (1.500 + 5.000)/12', gk('g:pj_cursos').valor, 541.67);
  igual('nenhum campo fora da tabela vai para o banco', AC.diferencasMes(DEZ, cfgO.orcamento, mapa).inserir.every(x => x.chave), true);

  titulo('3. Prévia da ativação em dezembro (o que muda)');
  const dif = AC.diferencasMes(DEZ, cfgO.orcamento, mapa);
  const mud = (desc, ent) => dif.atualizar.find(a => a.item.descricao === desc && (!ent || a.item.entidade === ent));
  igual('Despesas fixas 1.245 → 945', mud('Despesas fixas').campos.valor, 945);
  igual('Semanada PF 350 → 375', mud('Semanada — semana 1', 'PF').campos.valor, 375);
  igual('Sazonais 1.245 → 1.345,83', mud('Sazonais').campos.valor, 1345.83);
  igual('Pole Dance passa a terminar em out/27', mud('Pole Dance — parcela').campos.mesFim, '2027-10');
  igual('Médico sai de dezembro', dif.remover.map(i => i.descricao), ['Médico']);
  igual('item só de dezembro não é tocado', [...dif.atualizar.map(a => a.item.descricao), ...dif.remover.map(i => i.descricao)].includes('Conserto do celular'), false);

  titulo('4. Ativar em dezembro');
  const at = await AC.ativarOrcamento(DEZ, Object.assign({}, orc, { mapaModelo: mapa }));
  igual('orçamento gravado na config, ativo desde dez', [ST.cfg.orcamento.ativoDesde, !!ST.cfg.orcamento.mapaModelo], [DEZ, false]);
  igual('ids preservados (Luz, Despesas fixas, pró-labore)', [!!ST.itens.find(i => i.id === idLuz), !!ST.itens.find(i => i.id === idFixas), !!ST.itens.find(i => i.id === idPro1)], [true, true, true]);
  igual('Gás pago continua ligado ao mesmo item', (x => [x.id, FX.realizadoDoItem(x, movs()).valor])(item(DEZ, 'Gás')), [idGas, 150]);
  igual('Despesas fixas de dezembro = 945', item(DEZ, 'Despesas fixas').valor, 945);
  igual('Médico não está mais em dezembro', !!item(DEZ, 'Médico'), false);
  igual('Conserto do celular continua em dezembro', !!item(DEZ, 'Conserto do celular'), true);
  igual('itens do orçamento marcados orc:', itensMes(DEZ).filter(i => !String(i.origemItemId || '').startsWith('orc:')).map(i => i.descricao), ['Conserto do celular']);
  igual('nenhum campo extra gravado', run('DB').fluxoT.fin_plano_itens.some(i => 'chave' in i || 'grupoId' in i), false);
  igual('Sazonais da config = orçamento (meta do ano 16.150)', FX.r2(ST.cfg.sazonais.reduce((t, s) => t + s.anual, 0)), 16150);
  igual('categoria Médico → Médicos (Sazonais) e alias', [ST.cfg.categorias.PF.find(c => c.nome === 'Médicos').grupo, ST.cfg.aliasCategorias.PF['Médico']], ['Sazonais', 'Médicos']);
  let im = FX.itensDoMes(ST.itens, DEZ, movs(), '2026-12-02', ST.cfg);
  let dist = FX.distribuicoesPF(im, movs());
  igual('dia 01: 2.000 → semanada 375 + fixas 945 + semanada 375', [dist[0].planejado, dist[0].sobraPlanejada], [1695, 305]);
  igual('dia 15: 2.755 → faxineira + sazonais + Pole + 2 semanadas (+ conserto 180)', [dist[1].planejado, dist[1].sobraPlanejada], [2886.83, -131.83]);
  igual('sobra do mês = folga do orçamento (353,17) − conserto (180)', FX.r2(dist[0].sobraPlanejada + dist[1].sobraPlanejada), 173.17);
  igual('semanadas nos dias 1, 9, 16 e 23', itensMes(DEZ).filter(i => i.entidade === 'PF' && /^Semanada/.test(i.descricao)).map(i => i.dia).sort((a, b) => a - b), [1, 9, 16, 23]);
  igual('sincronizar de novo não muda nada', (await AC.sincronizarMes(DEZ)).mudou, false);

  titulo('5. Só neste mês: pausar Delivery em dezembro');
  const lDel = ST.cfg.orcamento.linhas.find(l => l.nome === 'Delivery');
  await AC.ajustarLinhaMes(DEZ, lDel.id, { pausado: true, motivo: 'viagem' });
  // semana que já começou (S1, 01/12) não muda; o resto (1.150 − 375) vai para as semanas que faltam
  igual('semanada PF de dezembro: S1 fica 375, S2–S4 = 775 / 3', [1, 2, 3, 4].map(n => item(DEZ, 'Semanada — semana ' + n, 'PF').valor), [375, 258.33, 258.33, 258.34]);
  igual('semanada PF de dezembro soma 1.150', soma(itensMes(DEZ).filter(i => i.entidade === 'PF' && /^Semanada/.test(i.descricao))), 1150);
  igual('orçamento-base não mudou (Delivery 350)', ST.cfg.orcamento.linhas.find(l => l.id === lDel.id).valor, 350);
  igual('folga de dezembro sobe 350; a do orçamento-base fica 353,17', (x => [x.PF.folga, x.PF.folgaBase])(ORC.resumo(ST.cfg.orcamento, DEZ)), [703.17, 353.17]);
  await AC.criarMes(JAN, 'modelo');
  igual('janeiro nasce do orçamento (semanada 375, origem orcamento)', [item(JAN, 'Semanada — semana 1', 'PF').valor, ST.planos.find(p => p.mes === JAN).origem], [375, 'orcamento']);
  igual('janeiro: Pole Dance (3/12), Consultoria (3/5)', [FX.nomeItem(item(JAN, 'Pole Dance — parcela')), FX.nomeItem(item(JAN, 'Consultoria financeira'))], ['Pole Dance — parcela (3/12)', 'Consultoria financeira (3/5)']);
  igual('janeiro sem Conserto do celular (era só de dezembro)', !!item(JAN, 'Conserto do celular'), false);
  await AC.ajustarLinhaMes(DEZ, lDel.id, null);
  igual('voltar ao orçamento: semanada 375 de novo', item(DEZ, 'Semanada — semana 1', 'PF').valor, 375);

  titulo('6. Alterar de vez: Luz 280');
  const lLuz = ST.cfg.orcamento.linhas.find(l => l.nome === 'Luz');
  await AC.salvarLinha(Object.assign({}, lLuz, { valor: '280' }));
  igual('Luz 280 em dezembro e janeiro (mesmo id em dez)', [item(DEZ, 'Luz').valor, item(DEZ, 'Luz').id === idLuz, item(JAN, 'Luz').valor], [280, true, 280]);
  igual('Despesas fixas recalculadas (975) nos dois meses', [item(DEZ, 'Despesas fixas').valor, item(JAN, 'Despesas fixas').valor], [975, 975]);

  titulo('6b. Interface com o orçamento em uso');
  txt = ver(`UI.tab='orcamento';UI.mes='${DEZ}';UI.aberto={'orc-pf_fixas':true};render()`);
  igual('tela: sobra 323,17, grupos e linhas, sem "ainda não está em uso"', ['Sobra no mês', 'R$ 323,17', 'Luz', 'dia 10', '+ Adicionar em Fixas'].every(k => txt.includes(k)) && !txt.includes('Ainda não está em uso'), true);
  run(`formLinha('${lLuz.id}')`);
  txt = modal();
  igual('formulário da linha: de vez, só em dez, pausar, desativar, excluir', ['Mudar de vez', 'Só em dez/26', 'Pausar em dez/26', 'Desativar', 'Excluir'].every(k => txt.includes(k)), true);
  el('ol-valor').value = '330'; run('olEfeito()');
  igual('efeito na sobra antes de salvar (280 → 330: −50)', el('ol-efeito').innerHTML.replace(/<[^>]+>/g, ''), 'Sobra PF em dez/26: R$ 323,17 → R$ 273,17');
  el('ol-valor').value = '200';
  await run(`acLinha('mes')`);
  igual('"Só em dez" pela tela: Luz 200 em dez, base 280, janeiro 280', [item(DEZ, 'Luz').valor, ST.cfg.orcamento.linhas.find(l => l.id === lLuz.id).valor, item(JAN, 'Luz').valor], [200, 280, 280]);
  txt = ver(`render()`);
  igual('tela mostra "só em dez/26" e a base da linha', txt.includes('só em dez/26') && txt.includes('base R$ 280,00'), true);
  await AC.ajustarLinhaMes(DEZ, lLuz.id, null);
  run(`formItem('${idLuz}')`);
  igual('item do plano que vem do orçamento abre "Mudar no orçamento"', modal().includes('Vem do orçamento') && modal().includes('Mudar no orçamento'), true);
  txt = ver(`UI.tab='plano';UI.aberto={'q-itens':true};render()`);
  igual('Plano: origem "orçamento" e botão Orçamento (no lugar de Modelo)', el('view').innerHTML.includes(`go('orcamento')`) && txt.includes('Origem: orçamento'), true);
  for (const t of ['inicio', 'distribuir', 'gastos', 'reservas', 'previsao', 'orcamento', 'plano', 'caixinhas', 'movs', 'calendario', 'mais', 'analises', 'dividas']) ver(`UI.tab='${t}';render()`);
  ver(`UI.tab='orcamento';UI.ent='PJ';render()`); run(`UI.ent='PF'`);
  igual('nenhum erro de renderização', erros, 0);

  titulo('7. Excluir e desativar');
  const lTel = ST.cfg.orcamento.linhas.find(l => l.nome === 'Telefone');
  await AC.removerLinha(lTel.id);
  igual('Telefone sai de dez e jan; fixas 910', [!!item(DEZ, 'Telefone'), !!item(JAN, 'Telefone'), item(DEZ, 'Despesas fixas').valor], [false, false, 910]);
  const lGas = ST.cfg.orcamento.linhas.find(l => l.nome === 'Gás');
  await AC.removerLinha(lGas.id);
  igual('Gás já pago fica em dezembro (histórico); sai de janeiro', [!!item(DEZ, 'Gás'), !!item(JAN, 'Gás')], [true, false]);
  const lAc = ST.cfg.orcamento.linhas.find(l => l.nome === 'Academia e Jiu');
  await AC.ativarLinha(lAc.id, false);
  igual('Academia desativada: fora dos meses, continua na lista', [!!item(JAN, 'Academia e Jiu'), !!ST.cfg.orcamento.linhas.find(l => l.id === lAc.id)], [false, true]);
  await AC.ativarLinha(lAc.id, true);
  igual('Academia reativada volta para janeiro', item(JAN, 'Academia e Jiu').valor, 380);

  titulo('8. Linha nova e mês fechado');
  await AC.salvarLinha({ grupoId: 'pf_fixas', nome: 'Cuidados pessoais', categoria: 'Cuidados pessoais', valor: '120', freq: 'mensal', dia: 12 });
  igual('linha nova entra em dez e jan', [item(DEZ, 'Cuidados pessoais').valor, item(JAN, 'Cuidados pessoais').valor], [120, 120]);
  await AC.fecharMes(DEZ);
  await AC.salvarLinha(Object.assign({}, ST.cfg.orcamento.linhas.find(l => l.nome === 'Cuidados pessoais'), { valor: '150' }));
  igual('mês fechado não muda; janeiro muda', [item(DEZ, 'Cuidados pessoais').valor, item(JAN, 'Cuidados pessoais').valor], [120, 150]);
  let erro = '';
  try { await AC.ajustarLinhaMes(DEZ, lDel.id, { pausado: true }); } catch (e) { erro = e.message; }
  igual('ajuste em mês fechado é bloqueado', /fechado/.test(erro), true);

  titulo('9. Mês sem plano: prévia pelo orçamento (calendário, ano das caixinhas)');
  const prev = FX.previaItens(ST.itens, '2027-03', ST.cfg, ST.contas);
  igual('março: prévia gerada do orçamento, nada gravado', [prev.length > 0, ST.planos.some(p => p.mes === '2027-03')], [true, false]);
  igual('março: Consultoria 5/5; abril sem Consultoria', [FX.nomeItem(prev.find(i => i.descricao === 'Consultoria financeira')),
    !!FX.previaItens(ST.itens, '2027-04', ST.cfg, ST.contas).find(i => i.descricao === 'Consultoria financeira')], ['Consultoria financeira (5/5)', false]);
  const saz = ST.contas.find(c => c.finalidade === 'sazonais' && c.entidade === 'PF');
  const ano = FX.anoCaixinha(saz, run(`stCtx('2027-01', '2027-01-05')`));
  igual('Sazonais: meta do ano = 16.150 (config sincronizada)', ano.metaAnual, 16150);

  titulo('10. Abrir o app (garantirMeses) com orçamento ativo');
  run(`stHoje = () => '2027-01-21'`);
  const f = await AC.garantirMeses('2027-01-21');
  igual('fevereiro criado sozinho pelo orçamento', [f.some(x => x.acao === 'criado' && x.mes === '2027-02'), ST.planos.find(p => p.mes === '2027-02').origem], [true, 'orcamento']);
  igual('fevereiro: Pole Dance (4/12)', FX.nomeItem(item('2027-02', 'Pole Dance — parcela')), 'Pole Dance — parcela (4/12)');
  titulo('Mesma agenda em dezembro, janeiro e fevereiro');
  run("stHoje = () => '2026-12-14'");
  for (const mes of [DEZ, JAN, '2027-02']) {
    for (const ent of ['PJ', 'PF']) {
      run(`UI.mes='${mes}';UI.ent='${ent}';UI.tab='plano';UI.modelo=false;render()`);
      const html = el('view').innerHTML;
      igual(mes + ' ' + ent + ' mantém cartões por dia e resumo', ['plano-acao','plano-saldo','q-cam','q-dia','plano-destino','plano-extra','q-itens'].every(cl => html.includes(cl)), true);
      const confere = html.split('<aside class="plano-confere">')[1].split('</aside>')[0];
      igual(mes + ' ' + ent + ' conferência sem ações', !/<button|onclick=/.test(confere) && confere.includes('Saídas'), true);
      igual(mes + ' ' + ent + ' ações na lista principal', /O que fazer agora[\s\S]*plano-destino[\s\S]*formExecutar/.test(html.split('<aside class="plano-confere">')[0]), ST.planos.find(p => p.mes === mes).status !== 'fechado');
      if (mes === DEZ) continue;
      igual(mes + ' ' + ent + ' abre as datas sem usar saldo de hoje', !html.includes('plano-proximos') && !html.includes('formSaldoPlano()') && html.includes('plano-editar'), true);
      const linha = itensMes(mes).find(i => i.entidade === ent && i.tipo === 'pagamento' && !i.dispensado);
      run(`formExecutar('${linha.id}', null, true)`);
      igual('Formulário usa o mês escolhido', el('modal-box').innerHTML.includes('value="' + mes + '-'), true);
    }
  }


  titulo('11. Editar valores no Plano do mês');
  run(`stHoje = () => '2027-01-02'`);
  const pro = item(JAN, 'Pró-labore — 1ª parcela', 'PJ');
  const reserva = itensMes(JAN).find(i => i.entidade === 'PJ' && i.tipo === 'aporte' &&
    ST.contas.find(c => c.id === i.caixinhaId)?.finalidade !== 'semanada');
  const semana1 = item(JAN, 'Semanada — semana 1', 'PF');
  const semana2 = item(JAN, 'Semanada — semana 2', 'PF');
  const semana2Antes = semana2.valor;
  for (const [ent, i, v] of [['PJ', pro, 1250], ['PJ', reserva, 321.45], ['PF', semana1, 410]]) {
    ver(`UI.mes='${JAN}';UI.ent='${ent}';UI.tab='plano';render()`);
    igual(`Plano ${ent}: valor abre edição para ${i.descricao}`, el('view').innerHTML.includes(`formValorPlano('${i.id}')`), true);
    await AC.editarValorPlano(i.id, String(v));
    igual(`Valor salvo no item ${i.descricao}`, itensMes(JAN).find(j => j.id === i.id).valor, v);
  }
  igual('Outra semana da PF mantém o valor', itensMes(JAN).find(i => i.id === semana2.id).valor, semana2Antes);
  igual('Sincronizar janeiro preserva as três edições', (await AC.sincronizarMes(JAN)).mudou, false);
  for (const nome of ['Reposição', 'Cursos e investimentos']) {
    const atual = item(JAN, nome, 'PJ');
    const valor = atual.valor;
    await AC.editarDiaReserva(atual.id, '15');
    igual(nome + ' no dia 15 sem alterar valor', [item(JAN, nome, 'PJ').dia, item(JAN, nome, 'PJ').valor], [15, valor]);
    igual(nome + ' em fevereiro', item('2027-02', nome, 'PJ').dia, 15);
  }

  const base = ORC.gerarItensMes(ST.cfg.orcamento, '2027-02', ST.cfg, ST.contas);
  igual('A edição não se propaga para fevereiro', base.find(i => i.chave === semana1.origemItemId.slice(4)).valor === 410, false);

  titulo('12. Zerar despesas e reservas apenas neste mês');
  const antes = run('stMovs().length');
  const contaZero = itensMes(JAN).find(i => i.tipo === 'pagamento' && /^orc:l:/.test(i.origemItemId) &&
    !FX.realizadoDoItem(i, run('stMovs()')).movs.length && !i.dispensado);
  for (const v of ['', '-5', 'abc']) {
    let recusado = false;
    try { await AC.editarValorPlano(reserva.id, v); } catch (e) { recusado = !!e.usuario; }
    igual('Recusa valor inválido ' + JSON.stringify(v), recusado, true);
  }
  for (const [i, v] of [[item(JAN, 'Assinaturas no cartão', 'PJ'), '0'], [reserva, '0'], [contaZero, '0,00']]) {
    await AC.editarValorPlano(i.id, v);
    igual('Sai do plano do mês: ' + i.descricao, itensMes(JAN).some(j => j.id === i.id), false);
  }
  igual('Zero persiste após sincronizar', (await AC.sincronizarMes(JAN)).mudou, false);
  igual('Nenhum movimento criado', run('stMovs().length'), antes);
  igual('Fevereiro continua igual', JSON.stringify(ORC.gerarItensMes(ST.cfg.orcamento, '2027-02', ST.cfg, ST.contas)) === JSON.stringify(base), true);

  titulo('13. Pró-labore anterior no plano PJ');
  run("stHoje = () => '2027-01-20'; UI.ent='PJ'; render()");
  const parcela = () => FX.itensDoMes(ST.itens, JAN, movs(), '2027-01-20', ST.cfg).find(i => i.id === pro.id);
  igual('Parcela anterior encerrada', parcela()._status, 'encerrado');
  const tela = el('view').innerHTML;
  igual('Dia anterior visível e editável', !tela.includes('plano-anteriores') && tela.includes("formValorPlano('" + pro.id + "')"), true);
  await AC.editarValorPlano(pro.id, '1500');
  const repasse = await AC.pagarProlabore(pro.id, { valor:500, data:'2027-01-03' });
  igual('Parcial sugere só a diferença', parcela()._faltou, 1000);
  await AC.pagarProlabore(pro.id, { valor:1000, data:'2027-01-04' });
  igual('Parcela paga', parcela()._status, 'feito');
  run('render()');
  igual('Pode desmarcar', el('view').innerHTML.includes("formDesmarcarPagamento('" + pro.id + "')"), true);
  const quantidade = movs().length;
  await AC.desmarcarPagamento(pro.id);
  igual('Desmarcar preserva movimentos', [parcela()._realizado, movs().length], [0, quantidade]);
  run("formExecutar('" + pro.id + "')");
  igual('Oferece repasse existente', el('modal-box').innerHTML.includes(repasse.saidaId), true);
  await AC.editarValorPlano(pro.id, '0,00');
  igual('Zerar não gera transferência', [!!parcela(), movs().length], [false, quantidade]);
  igual('Próximo mês intacto', item('2027-02', pro.descricao, 'PJ').valor, 2000);
  console.log(`\n${falhas ? '✗' : '✓'} ${ok} verificações ok, ${falhas} falha(s)`);
  process.exit(falhas ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
