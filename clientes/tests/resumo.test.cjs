const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const code = fs.readFileSync(__dirname + '/../scripts/clientes.js','utf8');
const element = () => ({
  children: [], value:'', append(child){this.children.push(child)},
  replaceChildren(){this.children=[]}, setAttribute(){}
});
const nodes = {};
const ctx = vm.createContext({
  localStorage:{getItem(){return null}},
  document:{getElementById:id=>nodes[id] ||= element(), createElement:element}
});
const run = script => vm.runInContext(script,ctx);
run(code.slice(0,code.lastIndexOf('checkAuth();')));
const dia = '2026-12-03';
const ana = {cliente:'Ana', dataServ:dia, equipe:'Equipe Sol', servico:'Maquiagem'};
ctx.fin = [
  {...ana,id:'1',tipo:'Sinal',status:'Realizado',dataPag:'2026-11-15'},
  {...ana,id:'2',cliente:' ANA ',tipo:'Pagamento',servico:'Penteado',equipe:''},
  {...ana,id:'3',dataServ:'2026-12-05',equipe:'',responsavel:'Lu'},
  {id:'4',cliente:'Bia',dataServ:dia,obs:'Sinal — Orçamento 9',servico:'Make e cabelo'},
  {id:'5',cliente:'Lia',dataPag:dia,servico:'Curso de automaquiagem'}
];
ctx.orcs = [{Status:'Fechado',ID:'9',Cliente:'Bia',DataEvento:dia,
  Obs:'__SLOTS__='+JSON.stringify([{data:dia,servico:'Cabelo',horario:'09:00'},{data:'2027-01-05',servico:'Make'}])},
  {Status:'Fechado',ID:'10',Cliente:'Jo',DataEvento:dia,Servico:'Make'},
  {Status:'Novo Pedido',ID:'11',Cliente:'Lu',DataEvento:dia}];
run('entries=fin; orcamentos=orcs; selMonth=11;selYear=2026;render()');
assert.equal(run('visiveis.length'),5);
assert.equal(run('new Set(visiveis.map(e=>e.nome)).size'),4);
assert.equal(run('visiveis.find(e=>e.nome==="bia").grupo'),'Só cabelo');
assert.match(nodes.content.innerHTML,/09:00/);
assert.equal(run('visiveis.filter(e=>e.grupo==="Outros").length'),1);
nodes.painel.children[1].children[0].onclick();
assert.equal(run('visiveis.length'),1);
assert.equal(run('visiveis[0].grupo'),'Maq + cabelo');
ctx.window={}; run('chm(1)');
assert.equal(run('visiveis.length'),1);
assert.equal(run('visiveis[0].grupo'),'Só maquiagem');
