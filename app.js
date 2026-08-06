const TIPOS = {
  adulto:{label:'Adulto'}, adolescente:{label:'Adolescente'}, crianca:{label:'Criança'}
};

const CATEGORIAS_BASE = [
  {nome:'Carnes', itens:[
    {nome:'Carne bovina', unidade:'kg', porAdulto:0.3, porCrianca:0.15},
    {nome:'Frango', unidade:'kg', porAdulto:0.2, porCrianca:0.1},
    {nome:'Linguiça', unidade:'kg', porAdulto:0.15, porCrianca:0.08},
  ]},
  {nome:'Acompanhamentos', itens:[
    {nome:'Pão de alho', unidade:'un', porAdulto:0.6, porCrianca:0.3, arred:true},
    {nome:'Queijo coalho', unidade:'kg', porAdulto:0.05, porCrianca:0},
    {nome:'Arroz branco', unidade:'kg', porAdulto:0.1, porCrianca:0.06},
    {nome:'Farofa', unidade:'kg', porAdulto:0.05, porCrianca:0.03},
    {nome:'Vinagrete', unidade:'kg', porAdulto:0.05, porCrianca:0},
  ]},
  {nome:'Bebidas', itens:[
    {nome:'Refrigerante', unidade:'L', porAdulto:0.5, porCrianca:0.4},
    {nome:'Suco', unidade:'L', porAdulto:0.1, porCrianca:0.3},
    {nome:'Cerveja', unidade:'latas', porAdulto:3, porCrianca:0, arred:true},
    {nome:'Gelo', unidade:'kg', porAdulto:0.4, porCrianca:0.2},
  ]},
  {nome:'Suprimentos', itens:[
    {nome:'Carvão', unidade:'kg', porAdulto:0.3, porCrianca:0.15},
    {nome:'Pratos descartáveis', unidade:'un', porAdulto:1, porCrianca:1, arred:true},
    {nome:'Copos descartáveis', unidade:'un', porAdulto:1.5, porCrianca:1.5, arred:true},
    {nome:'Talheres', unidade:'un', porAdulto:1, porCrianca:1, arred:true},
  ]},
];

let state = {
  nomeInput:'', tipoInput:'adulto',
  convidados: [],
  calculado:false,
  contributions:{}, // itemNome -> [{id,guestId,qtd}]
  draft:{},
  customItems:[], // {nome, unidade, necessario}
  customForm:{nome:'', unidade:'kg', qtd:''}
};

function fmt(v,u){ const casas = (u==='un'||u==='latas')?0:1; return v.toFixed(casas).replace('.',','); }

function calcNecessario(it, adultosEq, criancas){
  if(it.necessario !== undefined) return it.necessario; // custom item: fixed value
  const bruto = it.porAdulto*adultosEq + it.porCrianca*criancas;
  return it.arred ? Math.ceil(bruto) : Math.round(bruto*10)/10;
}

function statusDe(atrib, nec){
  if(nec>0 && atrib>=nec) return 'completo';
  if(atrib>0) return 'parcial';
  return 'faltante';
}
const STATUS = {
  completo:{color:'#8fa876', label:'Completo'},
  parcial:{color:'#f2a93b', label:'Faltando'},
  faltante:{color:'#c9594a', label:'Ninguém trouxe'}
};

function categoriasCompletas(){
  const cats = CATEGORIAS_BASE.map(c=>({nome:c.nome, itens:c.itens}));
  if(state.customItems.length){
    cats.push({nome:'Outros itens', itens: state.customItems});
  }
  return cats;
}

function adicionarConvidado(){
  const n = state.nomeInput.trim();
  if(!n) return;
  state.convidados.push({id:Date.now(), nome:n, tipo:state.tipoInput});
  state.nomeInput=''; state.calculado=false;
  render();
}
function removerConvidado(id){
  state.convidados = state.convidados.filter(c=>c.id!==id);
  Object.keys(state.contributions).forEach(k=>{
    state.contributions[k] = state.contributions[k].filter(c=>c.guestId!==id);
  });
  render();
}
function calcular(){ state.calculado = true; render(); }

function adicionarItemCustom(){
  const f = state.customForm;
  const n = f.nome.trim();
  const qtd = Number(f.qtd);
  if(!n || !qtd || qtd<=0) return;
  state.customItems.push({nome:n, unidade:f.unidade, necessario:qtd});
  state.customForm = {nome:'', unidade:'kg', qtd:''};
  render();
}
function removerItemCustom(nome){
  state.customItems = state.customItems.filter(i=>i.nome!==nome);
  delete state.contributions[nome];
  render();
}

function adicionarContribuicao(itemNome, restante){
  const d = state.draft[itemNome];
  if(!d || !d.guestId || !d.qtd) return;
  const qtd = Math.min(Number(d.qtd), restante);
  if(qtd<=0) return;
  const id = itemNome+'-'+Date.now();
  if(!state.contributions[itemNome]) state.contributions[itemNome]=[];
  state.contributions[itemNome].push({id, guestId:Number(d.guestId), qtd});
  state.draft[itemNome] = {guestId:'', qtd:''};
  render();
}
function removerContribuicao(itemNome, id){
  state.contributions[itemNome] = (state.contributions[itemNome]||[]).filter(c=>c.id!==id);
  render();
}

function setDraft(itemNome, field, value){
  if(!state.draft[itemNome]) state.draft[itemNome] = {guestId:'', qtd:''};
  state.draft[itemNome][field] = value;
}

function esc(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function render(){
  const adultosEq = state.convidados.filter(c=>c.tipo!=='crianca').length;
  const adultos = state.convidados.filter(c=>c.tipo==='adulto').length;
  const adolescentes = state.convidados.filter(c=>c.tipo==='adolescente').length;
  const criancas = state.convidados.filter(c=>c.tipo==='crianca').length;
  const colaboradores = state.convidados.filter(c=>c.tipo!=='crianca');

  let itensCalc = null, resumo={completo:0,parcial:0,faltante:0};
  if(state.calculado){
    itensCalc = categoriasCompletas().map(cat=>({
      nome:cat.nome,
      itens: cat.itens.map(it=>{
        const nec = calcNecessario(it, adultosEq, criancas);
        const lista = state.contributions[it.nome] || [];
        const atrib = lista.reduce((s,c)=>s+c.qtd,0);
        const st = statusDe(atrib, nec);
        resumo[st] = (resumo[st]||0)+1;
        return {...it, necessario:nec, atribuido:atrib, restante: Math.max(0, Math.round((nec-atrib)*10)/10), status:st, lista, isCustom: it.necessario!==undefined};
      })
    }));
  }

  const guestChips = state.convidados.map(c=>`
    <span class="chip">${esc(c.nome)}
      <span style="color:${c.tipo==='crianca'?'#8fa876':'#f2a93b'};font-size:11px;text-transform:uppercase;">${TIPOS[c.tipo].label}</span>
      <button class="no-print" onclick="removerConvidado(${c.id})">✕</button>
    </span>`).join('');

  const dashHTML = itensCalc ? `
    <section class="card">
      <div class="sec-title" style="justify-content:space-between;display:flex;">
        <span class="disp">DASHBOARD</span>
        <span style="font-size:12px;color:var(--muted);display:flex;gap:10px;">
          <span style="color:#8fa876">● ${resumo.completo} completos</span>
          <span style="color:#f2a93b">● ${resumo.parcial} parciais</span>
          <span style="color:#c9594a">● ${resumo.faltante} faltando</span>
        </span>
      </div>
      <div class="dash-grid">
        ${itensCalc.flatMap(c=>c.itens).map(it=>{
          const s = STATUS[it.status];
          const pct = it.necessario>0 ? Math.min(100,(it.atribuido/it.necessario)*100) : 0;
          return `<div class="dash-item">
            <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:600;">${esc(it.nome)}</div>
            <div class="bar"><div style="width:${pct}%;background:${s.color}"></div></div>
            <div style="font-size:11px;color:var(--muted)">${fmt(it.atribuido,it.unidade)} / ${fmt(it.necessario,it.unidade)} ${it.unidade}</div>
          </div>`;
        }).join('')}
      </div>
    </section>` : '';

  const listaHTML = itensCalc ? itensCalc.map(cat=>`
    <div class="cat-title disp">${esc(cat.nome.toUpperCase())}</div>
    <section class="card" style="margin-top:0;">
      ${cat.itens.map(it=>{
        const s = STATUS[it.status];
        const d = state.draft[it.nome] || {guestId:'', qtd:''};
        const step = (it.unidade==='un'||it.unidade==='latas') ? 1 : 0.1;
        return `<div class="item-row" style="border-left:3px solid ${s.color};padding-left:10px;">
          <div class="item-head">
            <div>
              <div style="font-weight:600;font-size:14px;">${esc(it.nome)} ${it.isCustom?`<button class="no-print btn-ghost" style="padding:2px 6px;font-size:10px;margin-left:6px;" onclick="removerItemCustom('${esc(it.nome)}')">remover</button>`:''}</div>
              <div style="font-size:12px;color:var(--muted);">${fmt(it.atribuido,it.unidade)} de ${fmt(it.necessario,it.unidade)} ${it.unidade}</div>
            </div>
            <span class="status-tag" style="color:${s.color}">${it.status==='parcial' ? 'Faltam '+fmt(it.restante,it.unidade)+' '+it.unidade : s.label}</span>
          </div>
          ${it.lista.length? `<div class="no-print" style="margin-top:8px;">${it.lista.map(c=>{
            const g = colaboradores.find(x=>x.id===c.guestId);
            return `<span class="chip">${esc(g?g.nome:'?')} <span style="color:#8fa876">${fmt(c.qtd,it.unidade)} ${it.unidade}</span> <button onclick="removerContribuicao('${esc(it.nome)}','${c.id}')">✕</button></span>`;
          }).join('')}</div>` : ''}
          <div class="print-only" style="font-size:12px;color:#444;margin-top:4px;">
            ${it.lista.length ? it.lista.map(c=>{ const g=colaboradores.find(x=>x.id===c.guestId); return (g?g.nome:'?')+': '+fmt(c.qtd,it.unidade)+' '+it.unidade; }).join(' · ') : '—'}
          </div>
          ${it.restante>0 ? `<div class="contrib-form no-print">
            <select onchange="setDraft('${esc(it.nome)}','guestId',this.value)">
              <option value="">Quem traz?</option>
              ${colaboradores.map(c=>`<option value="${c.id}" ${d.guestId==c.id?'selected':''}>${esc(c.nome)}</option>`).join('')}
            </select>
            <input type="number" min="0" max="${it.restante}" step="${step}" value="${d.qtd}" placeholder="até ${fmt(it.restante,it.unidade)}"
              onchange="setDraft('${esc(it.nome)}','qtd',this.value)">
            <button class="btn-primary" onclick="adicionarContribuicao('${esc(it.nome)}', ${it.restante})">+</button>
          </div>` : ''}
        </div>`;
      }).join('')}
    </section>
  `).join('') : '';

  const addItemHTML = itensCalc ? `
    <section class="card no-print">
      <div class="sec-title disp">ACRESCENTAR ITEM</div>
      <p style="font-size:13px;color:var(--muted);margin-top:-6px;">Ex: vinho, salada — algo que não está na lista padrão. Você define a quantidade total necessária.</p>
      <div class="row">
        <input type="text" placeholder="Nome do item" value="${esc(state.customForm.nome)}" oninput="state.customForm.nome=this.value">
        <select onchange="state.customForm.unidade=this.value">
          ${['kg','L','un','latas'].map(u=>`<option value="${u}" ${state.customForm.unidade===u?'selected':''}>${u}</option>`).join('')}
        </select>
        <input type="number" min="0" step="0.1" placeholder="Qtd. necessária" style="width:110px;" value="${esc(state.customForm.qtd)}" oninput="state.customForm.qtd=this.value">
        <button class="btn-primary" onclick="adicionarItemCustom()">Adicionar</button>
      </div>
    </section>` : '';

  const printBtn = itensCalc ? `
    <button class="btn-ghost no-print" style="margin-top:20px;width:100%;padding:12px;" onclick="window.print()">🖨 Imprimir / Exportar PDF</button>
  ` : '';

  document.getElementById('app').innerHTML = `
    <div class="hero">
      <div class="eyebrow disp">🔥 OFFLINE · CHURRASCO COLETIVO</div>
      <h1 class="disp">QUEM VEM, TRAZ.</h1>
      <p>Liste os convidados, feche a lista e divida cada item entre quem quiser colaborar. Funciona sem internet.</p>
    </div>
    <div class="wrap">
      <section class="card no-print">
        <div class="sec-title disp">👥 CONVIDADOS</div>
        <div class="row">
          <input type="text" placeholder="Nome do convidado" value="${esc(state.nomeInput)}"
            oninput="state.nomeInput=this.value" onkeydown="if(event.key==='Enter')adicionarConvidado()">
          <select onchange="state.tipoInput=this.value">
            ${Object.entries(TIPOS).map(([k,v])=>`<option value="${k}" ${state.tipoInput===k?'selected':''}>${v.label}</option>`).join('')}
          </select>
          <button class="btn-primary" onclick="adicionarConvidado()">+ Adicionar</button>
        </div>
        <div>${guestChips}</div>
        <div class="counts">
          <span><b>${adultos}</b> adultos</span>
          <span><b>${adolescentes}</b> adolescentes</span>
          <span><b>${criancas}</b> crianças</span>
          <span style="opacity:.7;">(${adultosEq} contam como adulto p/ porções)</span>
        </div>
        <button class="btn-flame" ${state.convidados.length===0?'disabled':''} onclick="calcular()">Fechar lista e calcular</button>
      </section>

      <div class="print-only" style="margin-top:16px;font-size:13px;">
        <b>${adultos} adultos · ${adolescentes} adolescentes · ${criancas} crianças</b>
      </div>

      ${dashHTML}
      ${addItemHTML}
      ${listaHTML}
      ${printBtn}
    </div>
  `;
}

render();
