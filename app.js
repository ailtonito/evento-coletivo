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
  contributions:{}, // itemNome -> [{id,guestId,qtd,obs}]
  draft:{}, // itemNome -> {guestId, qtd, obs}
  customItems:[], // {nome, unidade, necessario, categoria}
  itensRemovidos:[], // nomes de itens PADRÃO (não custom) que o dono escondeu deste evento
  customForm:{nome:'', unidade:'kg', qtd:'', categoria:'Carnes'},
  proporcao: 1, // multiplicador global aplicado aos itens calculados por fórmula
  bulkText:'', bulkCategoria:'adulto',
  bulkMode:'whatsapp', // 'whatsapp' (Nomes + Itens) | 'nomes' (Só lista de nomes)
  pendingImport:null, // {entries:[{nome,tipo}], duplicates:[nome,...]}
  pendingWhatsApp:null, // [{convidados:[...], itens:[{nome,qtd,unidade,categoria}]}]
  tema: localStorage.getItem('churrasco-tema') || 'brasa',
  fontScale: Number(localStorage.getItem('churrasco-fonte')) || 1,
  settingsOpen: false,
  savedAt: null,
  // ---- Colaboração online (Firebase) ----
  eventoId: null,        // id do evento compartilhado (null = ainda só local neste aparelho)
  eventoMeta: null,      // {donoUid, donoEmail, nomeEvento, dataEvento, criadoEm}
  somenteLeitura: false, // true quando entrou por um link de visualização
  syncStatus: 'local',   // 'local' | 'conectando' | 'online' | 'offline'
  menuAberto: false,     // menu "⋮ Mais opções" (backup/evento)
  linkEdicaoId: null,        // id do link atual de colaborar (só quem gerencia o evento vê)
  linkVisualizacaoId: null,  // id do link atual de visualizar
  modoDemo: false            // true = demonstração local, sem Firebase, sem conta
};

function toggleSettings(){
  state.settingsOpen = !state.settingsOpen;
  rerenderizarTelaAtual();
}

// ---- Persistência local (até 48h) ----
const STORAGE_KEY = 'churrasco-dados-v1';
const EXPIRA_MS = 48 * 60 * 60 * 1000; // 48 horas

function persistir(){
  if(state.modoDemo) return; // demonstração é só na memória, nunca grava nada
  try{
    const snapshot = {
      convidados: state.convidados,
      calculado: state.calculado,
      contributions: state.contributions,
      customItems: state.customItems,
      itensRemovidos: state.itensRemovidos,
      proporcao: state.proporcao,
      savedAt: Date.now()
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  }catch(e){
    // localStorage indisponível (ex: navegação privada) — segue sem salvar
  }
  enviarEstadoParaFirebase();
}

function restaurarEstado(){
  try{
    const raw = localStorage.getItem(STORAGE_KEY);
    if(!raw) return;
    const dados = JSON.parse(raw);
    if(!dados || !dados.savedAt) return;
    if(Date.now() - dados.savedAt > EXPIRA_MS){
      localStorage.removeItem(STORAGE_KEY);
      return;
    }
    state.convidados = dados.convidados || [];
    state.calculado = !!dados.calculado;
    state.contributions = dados.contributions || {};
    state.customItems = dados.customItems || [];
    state.itensRemovidos = dados.itensRemovidos || [];
    state.proporcao = dados.proporcao || 1;
    state.savedAt = dados.savedAt;
  }catch(e){
    // dados corrompidos ou storage indisponível — segue com estado vazio
  }
}

// ---- Colaboração online (Firebase Realtime Database) ----
// Criação de evento acontece no portal.js (login → aprovação → "Criar evento").
// Cada evento tem DOIS links independentes: um pra colaborar e outro só pra
// visualizar. Cada link é um "apelido" secreto (/links/{id}) que aponta pro
// evento real — assim dá pra renovar um sem mexer no outro.
let firebaseAuthPronto = false;
let syncRef = null;
let syncTimer = null;
let ultimoEnviadoJSON = null; // usado p/ ignorar o "eco" do nosso próprio envio
let ultimoConteudoEnviado = null; // snapshot (sem timestamp) do último envio — evita reenviar dado igual
let linkInvalido = false;

function lerParamsURL(){
  const p = new URLSearchParams(location.search);
  const rawEvento = p.get('evento') || '';
  const rawL = p.get('l') || '';
  if (typeof EventoSecurity !== 'undefined') {
    return {
      evento: EventoSecurity.sanitizeFirebaseId(rawEvento) || null,
      l: EventoSecurity.sanitizeFirebaseId(rawL) || null
    };
  }
  return { evento: rawEvento || null, l: rawL || null };
}

function iniciarDemonstracao(){
  state.modoDemo = true;
  state.eventoId = null;
  state.eventoMeta = { nomeEvento: 'Demonstração', dataEvento: null, donoUid: null };
  state.convidados = [
    {id:1, nome:'Ana', tipo:'adulto'},
    {id:2, nome:'Bruno', tipo:'adulto'},
    {id:3, nome:'Carla', tipo:'adulto'},
    {id:4, nome:'Davi', tipo:'adolescente'},
    {id:5, nome:'Elis', tipo:'crianca'}
  ];
  state.calculado = true;
  state.contributions = {
    'Carne bovina': [{id:'demo1', guestId:1, qtd:1.5, obs:'picanha'}],
    'Refrigerante': [{id:'demo2', guestId:2, qtd:2, obs:''}]
  };
  state.customItems = [];
  // Mostra só 1 item de cada categoria (o resto fica escondido, como se tivesse sido removido) —
  // é só pra dar uma ideia do funcionamento, sem sobrecarregar quem tá conhecendo o app.
  const manterNaDemo = ['Carne bovina', 'Pão de alho', 'Refrigerante', 'Carvão'];
  state.itensRemovidos = CATEGORIAS_BASE.flatMap(c=>c.itens.map(i=>i.nome)).filter(n=>!manterNaDemo.includes(n));
  state.proporcao = 1;
  render();
}
function sairDaDemonstracao(){
  location.href = location.pathname;
}

function iniciarFirebase(){
  const { evento, l } = lerParamsURL();
  if(!evento && !l) return; // nem link nem evento direto: quem cuida da tela é o portal.js
  if(typeof firebase === 'undefined' || typeof db === 'undefined'){
    console.warn('Firebase não carregado — o app segue funcionando 100% offline neste aparelho.');
    return;
  }
  firebase.auth().onAuthStateChanged(user=>{
    if(!user){
      firebase.auth().signInAnonymously().catch(err=>{
        console.warn('Login anônimo do Firebase falhou — seguindo offline.', err);
      });
      return;
    }
    firebaseAuthPronto = true;
    if(state.eventoId) { render(); return; } // já conectado, não repete
    if(l) resolverLinkCompartilhado(l);
    else conectarEvento(evento, {somenteLeitura:false});
  });
}

// Resolve um link de convite (?l=ID) descobrindo a qual evento e em qual modo ele dá acesso.
function resolverLinkCompartilhado(linkId){
  db.ref('links/' + linkId).get().then(snap=>{
    const info = snap.val();
    if(!info || !info.eventoId){
      linkInvalido = true;
      render();
      return;
    }
    conectarEvento(info.eventoId, {somenteLeitura: info.modo === 'ver'});
  }).catch(()=>{
    linkInvalido = true;
    render();
  });
}

function snapshotAtual(){
  return {
    convidados: state.convidados,
    calculado: state.calculado,
    contributions: state.contributions,
    customItems: state.customItems,
    itensRemovidos: state.itensRemovidos,
    proporcao: state.proporcao
  };
}

function conectarEvento(id, opts){
  opts = opts || {};
  state.eventoId = id;
  state.somenteLeitura = !!opts.somenteLeitura;
  state.syncStatus = 'conectando';
  if(syncRef) syncRef.off();
  syncRef = db.ref('eventos/' + id + '/dados');

  // Busca os metadados (nome, data, dono) uma vez — quem cria isso é o portal.js.
  db.ref('eventos/' + id + '/meta').get().then(snap=>{
    state.eventoMeta = snap.val() || null;
    if(!state.eventoMeta){
      state.syncStatus = 'offline';
      render();
      return;
    }
    carregarLinksDoEvento();
    render();
  }).catch(()=>{});

  syncRef.on('value', (snap)=>{
    state.syncStatus = 'online';
    const dados = snap.val();
    if(dados){
      const chegouJSON = JSON.stringify(dados);
      if(chegouJSON !== ultimoEnviadoJSON){
        state.convidados = dados.convidados || [];
        state.calculado = !!dados.calculado;
        state.contributions = dados.contributions || {};
        state.customItems = dados.customItems || [];
        state.itensRemovidos = dados.itensRemovidos || [];
        state.proporcao = dados.proporcao || 1;
      }
    }
    render();
  }, (err)=>{
    console.warn('Erro de sincronização com o Firebase (confira as regras do banco).', err);
    state.syncStatus = 'offline';
    render();
  });

  render();
}

// Busca os IDs dos links (colaborar/visualizar) pra quem tem permissão de gerenciar o evento.
// Ficam guardados em meusEventos (dono) ou todosEventos (admin) — nunca dentro de "meta",
// que é lido por qualquer colaborador; assim quem não é dono/admin não descobre os links atuais.
function carregarLinksDoEvento(){
  const user = firebase.auth().currentUser;
  if(!user || !state.eventoMeta) return;
  const caminho = souDonoDoEvento() ? ('meusEventos/' + state.eventoMeta.donoUid + '/' + state.eventoId)
    : (user.email === ORGANIZADOR_EMAIL ? ('todosEventos/' + state.eventoId) : null);
  if(!caminho) return;
  db.ref(caminho).get().then(snap=>{
    const info = snap.val();
    if(info && info.linkEdicaoId && info.linkVisualizacaoId){
      state.linkEdicaoId = info.linkEdicaoId;
      state.linkVisualizacaoId = info.linkVisualizacaoId;
      render();
    } else if(podeExcluirEvento()){
      // Evento criado antes dos links independentes existirem — gera agora.
      criarLinksParaEventoExistente();
    }
  }).catch(()=>{});
}

function criarLinksParaEventoExistente(){
  const donoUid = state.eventoMeta && state.eventoMeta.donoUid;
  const linkEdicaoId = gerarIdEvento();
  const linkVisualizacaoId = gerarIdEvento();
  const updates = {};
  updates['links/' + linkEdicaoId] = { eventoId: state.eventoId, modo: 'editar' };
  updates['links/' + linkVisualizacaoId] = { eventoId: state.eventoId, modo: 'ver' };
  if(donoUid) updates['meusEventos/' + donoUid + '/' + state.eventoId + '/linkEdicaoId'] = linkEdicaoId;
  if(donoUid) updates['meusEventos/' + donoUid + '/' + state.eventoId + '/linkVisualizacaoId'] = linkVisualizacaoId;
  updates['todosEventos/' + state.eventoId + '/linkEdicaoId'] = linkEdicaoId;
  updates['todosEventos/' + state.eventoId + '/linkVisualizacaoId'] = linkVisualizacaoId;
  db.ref().update(updates).then(()=>{
    state.linkEdicaoId = linkEdicaoId;
    state.linkVisualizacaoId = linkVisualizacaoId;
    render();
  }).catch(()=>{});
}

function gerarIdEvento(){
  return Math.random().toString(36).slice(2,8) + Date.now().toString(36).slice(-4);
}

function souDonoDoEvento(){
  const user = firebase.auth().currentUser;
  return !!(user && state.eventoMeta && state.eventoMeta.donoUid === user.uid);
}
function podeExcluirEvento(){
  const user = firebase.auth().currentUser;
  return souDonoDoEvento() || !!(user && user.email === ORGANIZADOR_EMAIL);
}

function voltarParaMeusEventos(){
  location.href = location.pathname;
}

function alterarDataEvento(novaData){
  if(!podeExcluirEvento()) return;
  if (typeof EventoSecurity !== 'undefined') {
    const checkData = EventoSecurity.sanitizeDateISO(novaData);
    if (!checkData.valid) { alert(checkData.error); return; }
    novaData = checkData.value;
  } else if(!novaData) {
    alert('Escolha uma data válida.'); return;
  }
  const donoUid = state.eventoMeta && state.eventoMeta.donoUid;
  const updates = {};
  updates['eventos/' + state.eventoId + '/meta/dataEvento'] = novaData;
  if(donoUid) updates['meusEventos/' + donoUid + '/' + state.eventoId + '/dataEvento'] = novaData;
  updates['todosEventos/' + state.eventoId + '/dataEvento'] = novaData;
  db.ref().update(updates).then(()=>{
    state.eventoMeta.dataEvento = novaData;
    alert('Data atualizada! O evento agora some 1 dia depois de ' + novaData + '.');
    render();
  }).catch(err=>{
    alert('Não foi possível salvar a nova data: ' + err.message);
  });
}

function excluirEventoAtual(){
  if(!podeExcluirEvento()) return;
  if(!confirm('Excluir este evento agora pra todo mundo? Não dá pra desfazer.')) return;
  const donoUid = state.eventoMeta && state.eventoMeta.donoUid;
  const passo1 = {};
  passo1['eventos/' + state.eventoId + '/dados'] = null;
  passo1['todosEventos/' + state.eventoId] = null;
  if(donoUid) passo1['meusEventos/' + donoUid + '/' + state.eventoId] = null;
  if(state.linkEdicaoId) passo1['links/' + state.linkEdicaoId] = null;
  if(state.linkVisualizacaoId) passo1['links/' + state.linkVisualizacaoId] = null;
  db.ref().update(passo1).then(()=>{
    return db.ref('eventos/' + state.eventoId + '/meta').remove();
  }).then(()=>{
    voltarParaMeusEventos();
  }).catch(err=>{
    alert('Não foi possível excluir o evento: ' + err.message + '\n\nConfira se as regras do Realtime Database publicadas são as mais recentes.');
  });
}

// Cria um novo link (colaborar ou visualizar) e desativa o anterior, sem mexer no outro tipo.
function renovarLink(tipo){
  if(!podeExcluirEvento()) return;
  const rotulo = tipo === 'editar' ? 'colaborar' : 'visualizar';
  if(!confirm(`Isso cria um link novo de ${rotulo} e desativa o antigo — quem só tinha o link anterior perde o acesso. Continuar?`)) return;
  const donoUid = state.eventoMeta && state.eventoMeta.donoUid;
  const antigoId = tipo === 'editar' ? state.linkEdicaoId : state.linkVisualizacaoId;
  const novoId = gerarIdEvento();
  const campo = tipo === 'editar' ? 'linkEdicaoId' : 'linkVisualizacaoId';
  const updates = {};
  updates['links/' + novoId] = { eventoId: state.eventoId, modo: tipo };
  if(antigoId) updates['links/' + antigoId] = null;
  if(donoUid) updates['meusEventos/' + donoUid + '/' + state.eventoId + '/' + campo] = novoId;
  updates['todosEventos/' + state.eventoId + '/' + campo] = novoId;
  db.ref().update(updates).then(()=>{
    if(tipo==='editar') state.linkEdicaoId = novoId; else state.linkVisualizacaoId = novoId;
    render();
    copiarTexto(linkColaborar_ouVisualizar(tipo), `Link de ${rotulo} renovado e copiado! O antigo parou de funcionar.`);
  }).catch(err=>{
    alert('Não foi possível renovar o link: ' + err.message);
  });
}
function linkColaborar_ouVisualizar(tipo){
  return tipo==='editar' ? linkColaborar() : linkVisualizar();
}

function enviarEstadoParaFirebase(){
  if(!syncRef || state.somenteLeitura) return;
  const conteudoJSON = JSON.stringify(snapshotAtual());
  if(conteudoJSON === ultimoConteudoEnviado) return; // nada mudou de verdade, não faz nada
  clearTimeout(syncTimer);
  syncTimer = setTimeout(()=>{
    ultimoConteudoEnviado = conteudoJSON;
    const snap = { ...JSON.parse(conteudoJSON), atualizadoEm: Date.now() };
    ultimoEnviadoJSON = JSON.stringify(snap);
    syncRef.set(snap).catch(err=> console.warn('Falha ao sincronizar com o Firebase', err));
  }, 400);
}

function linkColaborar(){
  return state.linkEdicaoId ? (location.origin + location.pathname + '?l=' + state.linkEdicaoId) : '';
}
function linkVisualizar(){
  return state.linkVisualizacaoId ? (location.origin + location.pathname + '?l=' + state.linkVisualizacaoId) : '';
}

function copiarTexto(texto, mensagem){
  navigator.clipboard.writeText(texto).then(()=>{
    alert(mensagem);
  }).catch(()=>{
    prompt('Copie o link abaixo:', texto);
  });
}
function copiarLink(){ copiarTexto(linkColaborar(), 'Link copiado! Quem abrir pode editar junto com você.'); }
function copiarLinkVisualizacao(){ copiarTexto(linkVisualizar(), 'Link de visualização copiado!'); }

function alternarMenuOpcoes(){
  state.menuAberto = !state.menuAberto;
  render();
}

function textoRelatorioWhatsApp(){
  const ctx = window.__RELATORIO_CTX || {itensCalc:[], adultos:0, adolescentes:0, criancas:0};
  let txt = `🔥 *EVENTO COLABORATIVO*\n${ctx.adultos} adultos · ${ctx.adolescentes} adolescentes · ${ctx.criancas} crianças\n\n`;
  (ctx.itensCalc || []).forEach(cat=>{
    txt += `*${cat.nome.toUpperCase()}*\n`;
    cat.itens.forEach(it=>{
      const emoji = it.status==='completo' ? '✅' : (it.status==='parcial' ? '🟠' : '⚪');
      txt += `${emoji} ${it.nome}: ${fmt(it.atribuido,it.unidade)}/${fmt(it.necessario,it.unidade)} ${it.unidade}\n`;
    });
    txt += `\n`;
  });
  if(state.linkVisualizacaoId) txt += `Acompanhe e colabore aqui: ${linkVisualizar()}\n`;
  txt += `Organizado por ${ORGANIZADOR.nome} · ${ORGANIZADOR.telefone}`;
  return txt;
}
function enviarRelatorioWhatsApp(){
  window.open('https://wa.me/?text=' + encodeURIComponent(textoRelatorioWhatsApp()), '_blank');
}
function enviarLinkVisualizacaoWhatsApp(){
  const nome = state.eventoMeta && state.eventoMeta.nomeEvento ? state.eventoMeta.nomeEvento : 'Evento Colaborativo';
  const txt = `🔥 *${nome}*\nAcompanhe em tempo real quem já trouxe o quê:\n${linkVisualizar()}`;
  window.open('https://wa.me/?text=' + encodeURIComponent(txt), '_blank');
}

function tempoRelativo(ms){
  const diffMin = Math.round((Date.now()-ms)/60000);
  if(diffMin < 1) return 'agora mesmo';
  if(diffMin < 60) return `há ${diffMin} min`;
  const diffH = Math.round(diffMin/60);
  if(diffH < 24) return `há ${diffH}h`;
  const diffD = Math.round(diffH/24);
  return `há ${diffD}d`;
}

function expiraEm(ms){
  const restanteMs = EXPIRA_MS - (Date.now()-ms);
  if(restanteMs <= 0) return 'expira a qualquer momento';
  const restanteH = restanteMs / 3600000;
  if(restanteH < 6) return `⚠️ expira em ${Math.max(1,Math.round(restanteH))}h — finalize logo`;
  if(restanteH < 24) return `expira em ${Math.round(restanteH)}h`;
  return `expira em ${Math.round(restanteH/24)}d`;
}

function convidadosSemColaboracao(){
  const idsComContribuicao = new Set();
  Object.values(state.contributions).forEach(lista=>{
    (lista||[]).forEach(c=> idsComContribuicao.add(c.guestId));
  });
  return state.convidados.filter(c=> !idsComContribuicao.has(c.id));
}

function construirRelatorioImpressao(filtro){
  const ctx = window.__RELATORIO_CTX || {itensCalc:[], adultos:0, adolescentes:0, criancas:0};
  const titulos = {
    tudo: 'Relatório completo',
    completos: 'Itens completos',
    faltando: 'Itens faltando',
    naocolab: 'Quem ainda não colaborou'
  };
  const dataGeracao = new Date().toLocaleDateString('pt-BR', {day:'2-digit', month:'2-digit', year:'numeric'});
  let corpo = '';

  if(filtro === 'naocolab'){
    const semColab = convidadosSemColaboracao();
    corpo = semColab.length
      ? `<ul class="ri-lista">${semColab.map(c=>
          `<li>${esc(c.nome)} <span class="ri-tipo">(${TIPOS[c.tipo].label})</span></li>`
        ).join('')}</ul>
        <p class="ri-nota">${semColab.length} de ${state.convidados.length} convidados sem contribuição registrada.</p>`
      : `<p class="ri-nota">🎉 Todo mundo já colaborou com pelo menos um item!</p>`;
  } else {
    (ctx.itensCalc || []).forEach(cat=>{
      const itensFiltrados = cat.itens.filter(it=>{
        if(filtro==='completos') return it.status==='completo';
        if(filtro==='faltando') return it.status!=='completo';
        return true;
      });
      if(!itensFiltrados.length) return;
      corpo += `<div class="ri-categoria">${esc(cat.nome.toUpperCase())}</div>`;

      const linhaItem = (it) => {
        const statusTxt = it.status==='completo' ? 'Completo' : (it.lista.length ? `Faltam ${fmt(it.restante,it.unidade)} ${it.unidade}` : 'Ninguém trouxe');
        const contribs = it.lista.length
          ? it.lista.map(c=>{
              const g = state.convidados.find(x=>x.id===c.guestId);
              return `${esc(g?g.nome:'?')}: ${fmt(c.qtd,it.unidade)} ${it.unidade}`;
            }).join(' · ')
          : '—';
        return `<div class="ri-item">
          <div class="ri-item-linha">
            <b>${esc(it.nome)}</b>
            <span class="ri-status ${it.status}">${statusTxt}</span>
          </div>
          <div class="ri-sub">${fmt(it.atribuido,it.unidade)} de ${fmt(it.necessario,it.unidade)} ${it.unidade} · ${contribs}</div>
        </div>`;
      };

      if(filtro === 'faltando'){
        const parciais = itensFiltrados.filter(it=>it.status==='parcial');
        const semNada = itensFiltrados.filter(it=>it.status==='faltante');
        if(parciais.length){
          corpo += `<div class="ri-subgrupo">🟠 Parcialmente cobertos</div>`;
          parciais.forEach(it=> corpo += linhaItem(it));
        }
        if(semNada.length){
          corpo += `<div class="ri-subgrupo">⚪ Ninguém trouxe ainda</div>`;
          semNada.forEach(it=> corpo += linhaItem(it));
        }
      } else {
        itensFiltrados.forEach(it=> corpo += linhaItem(it));
      }
    });
    if(!corpo) corpo = `<p class="ri-nota">Nenhum item nessa condição no momento.</p>`;
  }

  return `
    <div class="ri-header">
      <div class="ri-eyebrow">🔥 EVENTO COLABORATIVO</div>
      <h1 class="ri-titulo">${titulos[filtro] || 'Relatório'}</h1>
      <div class="ri-meta">${ctx.adultos} adultos · ${ctx.adolescentes} adolescentes · ${ctx.criancas} crianças · gerado em ${dataGeracao}</div>
    </div>
    ${corpo}
    <div class="ri-rodape">Organizado por ${esc(ORGANIZADOR.nome)} · ${esc(ORGANIZADOR.telefone)}<br>Evento Colaborativo · ${APP_VERSION}</div>
  `;
}

function construirListaConvidadosImpressao(){
  const dataGeracao = new Date().toLocaleDateString('pt-BR', {day:'2-digit', month:'2-digit', year:'numeric'});
  const porTipo = (tipo) => state.convidados.filter(c=>c.tipo===tipo);
  const grupo = (tipo, titulo) => {
    const lista = porTipo(tipo);
    if(!lista.length) return '';
    return `<div class="ri-subgrupo">${titulo} (${lista.length})</div>
      <ul class="ri-lista">${lista.map(c=>`<li>${esc(c.nome)}</li>`).join('')}</ul>`;
  };
  return `
    <div class="ri-header">
      <div class="ri-eyebrow">🔥 EVENTO COLABORATIVO</div>
      <h1 class="ri-titulo">Lista de convidados</h1>
      <div class="ri-meta">${state.convidados.length} convidados no total · gerado em ${dataGeracao}</div>
    </div>
    ${grupo('adulto','Adultos')}
    ${grupo('adolescente','Adolescentes')}
    ${grupo('crianca','Crianças')}
    ${state.convidados.length===0 ? `<p class="ri-nota">Nenhum convidado adicionado ainda.</p>` : ''}
    <div class="ri-rodape">Organizado por ${esc(ORGANIZADOR.nome)} · ${esc(ORGANIZADOR.telefone)}<br>Evento Colaborativo · ${APP_VERSION}</div>
  `;
}
function imprimirConvidados(){
  document.getElementById('area-impressao').innerHTML = construirListaConvidadosImpressao();
  requestAnimationFrame(()=>{
    requestAnimationFrame(()=>{
      window.print();
    });
  });
}

function imprimir(filtro){
  document.getElementById('area-impressao').innerHTML = construirRelatorioImpressao(filtro);
  // Espera dois frames de desenho antes de chamar o print — em vários navegadores
  // (principalmente no celular), window.print() logo em seguida à troca de conteúdo
  // captura a tela como estava ANTES da troca. Esse pequeno atraso resolve isso.
  requestAnimationFrame(()=>{
    requestAnimationFrame(()=>{
      window.print();
    });
  });
}
window.addEventListener('afterprint', ()=>{
  const area = document.getElementById('area-impressao');
  if(area) area.innerHTML = '';
});

function recomecar(){
  if(!confirm('Isso vai apagar convidados, contribuições e itens adicionados neste aparelho. Continuar?')) return;
  localStorage.removeItem(STORAGE_KEY);
  state.convidados = [];
  state.calculado = false;
  state.contributions = {};
  state.customItems = [];
  state.itensRemovidos = [];
  state.proporcao = 1;
  state.savedAt = null;
  persistir();
  render();
}

function baixarBackup(){
  const snapshot = {
    convidados: state.convidados,
    calculado: state.calculado,
    contributions: state.contributions,
    customItems: state.customItems,
    itensRemovidos: state.itensRemovidos,
    proporcao: state.proporcao,
    savedAt: Date.now()
  };
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], {type:'application/json'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dataHoje = new Date().toISOString().slice(0,10);
  a.href = url;
  a.download = `churrasco-backup-${dataHoje}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function abrirRestaurarBackup(){
  document.getElementById('input-backup').click();
}

function restaurarBackup(input){
  const arquivo = input.files[0];
  if(!arquivo) return;
  const leitor = new FileReader();
  leitor.onload = (e)=>{
    try{
      const dados = JSON.parse(e.target.result);
      if(!dados || !Array.isArray(dados.convidados)) throw new Error('formato inválido');
      if(state.convidados.length && !confirm('Isso vai substituir os dados atuais deste aparelho pelo conteúdo do arquivo de backup. Continuar?')) return;
      state.convidados = dados.convidados || [];
      state.calculado = !!dados.calculado;
      state.contributions = dados.contributions || {};
      state.customItems = dados.customItems || [];
      state.itensRemovidos = dados.itensRemovidos || [];
      state.proporcao = dados.proporcao || 1;
      state.savedAt = Date.now();
      persistir();
      render();
      alert('Backup restaurado com sucesso!');
    }catch(err){
      alert('Não foi possível ler esse arquivo. Confira se é um backup exportado por esta ferramenta.');
    }
  };
  leitor.readAsText(arquivo);
  input.value = '';
}

const FONT_STEPS = [0.875, 1, 1.125, 1.25, 1.375];

function temaPickerHTML(){
  const temas = [
    ['brasa','Brasa'], ['oliva','Oliva'], ['noite','Noite'],
    ['ceu','Céu'], ['menta','Menta'], ['areia','Areia']
  ];
  return `
    <button class="settings-toggle no-print ${state.settingsOpen?'open':''}" onclick="toggleSettings()">
      🎨 Tema e fonte <span class="chev">▾</span>
    </button>
    <div class="settings-bar no-print ${state.settingsOpen?'open':''}">
      <div class="settings-group">
        <span class="settings-label">Tema</span>
        ${temas.map(([id,nome])=>`<button class="swatch swatch-${id} ${state.tema===id?'active':''}" title="${nome}" onclick="setTema('${id}')"></button>`).join('')}
      </div>
      <div class="settings-group">
        <span class="settings-label">Fonte</span>
        <div class="font-ctrl">
          <button class="font-btn" onclick="ajustarFonte(-1)" title="Diminuir fonte">A−</button>
          <span class="font-pct">${Math.round(state.fontScale*100)}%</span>
          <button class="font-btn" onclick="ajustarFonte(1)" title="Aumentar fonte">A+</button>
        </div>
      </div>
    </div>
  `;
}

function aplicarTema(){
  document.documentElement.setAttribute('data-theme', state.tema);
}
function aplicarFonte(){
  document.documentElement.style.fontSize = (16*state.fontScale)+'px';
}
function rerenderizarTelaAtual(){
  if(typeof portalState !== 'undefined' && !state.eventoId && !state.modoDemo && typeof renderPortal === 'function') renderPortal();
  else render();
}
function setTema(nome){
  state.tema = nome;
  localStorage.setItem('churrasco-tema', nome);
  aplicarTema();
  rerenderizarTelaAtual();
}
function ajustarFonte(dir){
  const idx = FONT_STEPS.indexOf(state.fontScale);
  const novoIdx = Math.min(FONT_STEPS.length-1, Math.max(0, (idx===-1?1:idx) + dir));
  state.fontScale = FONT_STEPS[novoIdx];
  localStorage.setItem('churrasco-fonte', state.fontScale);
  aplicarFonte();
  rerenderizarTelaAtual();
}

const ORGANIZADOR = { nome:'Ailton Oliveira', telefone:'(11) 91531-4650' };
const APP_VERSION = 'v0.25';
const APP_NOVIDADE_TEXTO = 'Novidade na v0.25: agora você pode colar listas direto do WhatsApp (com nomes, itens e quantidades) e revisar tudo antes de importar!';
let novidadeDispensada = (localStorage.getItem('evento-versao-vista') === APP_VERSION);

function dispensarNovidade(){
  novidadeDispensada = true;
  try { localStorage.setItem('evento-versao-vista', APP_VERSION); } catch(e) {}
  render();
}

function compartilharNovidadeWhatsApp(){
  const urlApp = window.location.origin + window.location.pathname;
  const texto = encodeURIComponent('🔥 *Evento Colaborativo (' + APP_VERSION + ')*\n\n' + APP_NOVIDADE_TEXTO + '\n\nAcesse: ' + urlApp);
  window.open('https://wa.me/?text=' + texto, '_blank');
}

function fmt(v,u){ const casas = (u==='un'||u==='latas')?0:1; return v.toFixed(casas).replace('.',','); }

function calcNecessario(it, adultosEq, criancas, proporcao){
  if(it.necessario !== undefined) return it.necessario; // custom item: fixed value, não sofre ajuste
  const bruto = (it.porAdulto*adultosEq + it.porCrianca*criancas) * proporcao;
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
  const removidos = state.itensRemovidos || [];
  const cats = CATEGORIAS_BASE.map(c=>({
    nome:c.nome,
    itens:[...c.itens.filter(i=>!removidos.includes(i.nome)), ...state.customItems.filter(i=>i.categoria===c.nome)]
  })).filter(c=>c.itens.length>0);
  const outros = state.customItems.filter(i=>!CATEGORIAS_BASE.some(c=>c.nome===i.categoria));
  if(outros.length) cats.push({nome:'Outros itens', itens: outros});
  return cats;
}

function removerItemPadrao(nome){
  if(!state.itensRemovidos.includes(nome)) state.itensRemovidos.push(nome);
  delete state.contributions[nome];
  persistir();
  render();
}
function restaurarItemPadrao(nome){
  state.itensRemovidos = state.itensRemovidos.filter(n=>n!==nome);
  persistir();
  render();
}
function removerTodosItensPadrao(){
  if(!confirm('Isso remove TODOS os itens padrão (carnes, bebidas, etc.) deste evento, deixando só os itens que você adicionar manualmente. Continuar?')) return;
  const todosNomes = CATEGORIAS_BASE.flatMap(c=>c.itens.map(i=>i.nome));
  state.itensRemovidos = todosNomes;
  todosNomes.forEach(n=> delete state.contributions[n]);
  persistir();
  render();
}
function restaurarTodosItensPadrao(){
  state.itensRemovidos = [];
  persistir();
  render();
}

function adicionarConvidado(){
  let n = state.nomeInput.trim();
  let tipo = state.tipoInput;
  if (typeof EventoSecurity !== 'undefined') {
    const check = EventoSecurity.validateConvidado({ nome: n, tipo: tipo });
    if (!check.valid) return;
    n = check.sanitized.nome;
    tipo = check.sanitized.tipo;
  }
  if(!n) return;
  state.convidados.push({id:Date.now(), nome:n, tipo:tipo});
  state.nomeInput=''; state.calculado=false;
  persistir();
  render();
}
function removerConvidado(id){
  state.convidados = state.convidados.filter(c=>c.id!==id);
  Object.keys(state.contributions).forEach(k=>{
    state.contributions[k] = state.contributions[k].filter(c=>c.guestId!==id);
  });
  persistir();
  render();
}

function normalizar(s){
  return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
}

function detectarCabecalho(linha){
  const n = normalizar(linha).replace(/[:.\s]/g,'');
  if(['adulto','adultos'].includes(n)) return 'adulto';
  if(['adolescente','adolescentes'].includes(n)) return 'adolescente';
  if(['crianca','criancas'].includes(n)) return 'crianca';
  return null;
}

function parseListaColada(texto, categoriaPadrao){
  const linhas = texto.split('\n');
  let atual = categoriaPadrao;
  const entradas = [];
  linhas.forEach(raw=>{
    let linha = raw.trim();
    if(!linha) return;
    const cab = detectarCabecalho(linha);
    if(cab){ atual = cab; return; }
    linha = linha.replace(/^\d+[\.\)]\s*/, '').trim();
    if(!linha) return;
    if(linha.includes(',')){
      linha.split(',').forEach(parte=>{
        const nomeParte = parte.trim();
        if(nomeParte) entradas.push({nome:nomeParte, tipo:atual});
      });
    } else {
      entradas.push({nome:linha, tipo:atual});
    }
  });
  return entradas;
}

function processarListaColada(){
  if (state.bulkMode === 'whatsapp') {
    if (typeof EventoSecurity === 'undefined' || typeof EventoSecurity.parseWhatsAppList !== 'function') {
      alert('Módulo de leitura do WhatsApp não carregado. Recarregue a página.');
      return;
    }
    const grupos = EventoSecurity.parseWhatsAppList(state.bulkText);
    if (!grupos.length) {
      alert('Não encontrei nomes ou itens válidos no texto colado.');
      return;
    }
    state.pendingWhatsApp = grupos.map(g => ({
      convidados: [...g.convidados],
      itens: (g.itens || []).map(it => ({
        nome: it.nome,
        qtd: it.qtd || 1,
        unidade: it.unidade || 'un',
        categoria: 'Outros'
      }))
    }));
    render();
    return;
  }
  const brutas = parseListaColada(state.bulkText, state.bulkCategoria);
  const entradas = (typeof EventoSecurity !== 'undefined')
    ? brutas.map(e => EventoSecurity.validateConvidado(e)).filter(r => r.valid).map(r => r.sanitized)
    : brutas;
  if(!entradas.length) return;

  // detecta nomes repetidos (dentro do lote e contra a lista já existente)
  const contagem = {};
  entradas.forEach(e=>{
    const k = normalizar(e.nome);
    contagem[k] = (contagem[k]||0)+1;
  });
  state.convidados.forEach(c=>{
    const k = normalizar(c.nome);
    contagem[k] = (contagem[k]||0)+1;
  });
  const duplicados = Object.keys(contagem).filter(k=>contagem[k]>1);

  if(duplicados.length){
    state.pendingImport = { entries: entradas.map(e=>({...e})), duplicates: duplicados };
  } else {
    entradas.forEach((e,i)=> state.convidados.push({id:Date.now()+i, nome:e.nome, tipo:e.tipo}) );
    state.bulkText=''; state.calculado=false;
  }
  render();
}

function setPendingNome(idx, valor){
  state.pendingImport.entries[idx].nome = valor;
}
function setPendingTipo(idx, valor){
  state.pendingImport.entries[idx].tipo = valor;
}
function confirmarImportacao(){
  const entradas = state.pendingImport.entries
    .map(e => (typeof EventoSecurity !== 'undefined') ? EventoSecurity.validateConvidado(e) : { valid: !!e.nome.trim(), sanitized: { nome: e.nome.trim(), tipo: e.tipo } })
    .filter(r => r.valid)
    .map(r => r.sanitized);
  entradas.forEach((e,i)=> state.convidados.push({id:Date.now()+i, nome:e.nome, tipo:e.tipo}) );
  state.pendingImport = null;
  state.bulkText=''; state.calculado=false;
  persistir();
  render();
}
function cancelarImportacao(){
  state.pendingImport = null;
  render();
}

function setWhatsAppConvidados(gIdx, valor){
  if (!state.pendingWhatsApp || !state.pendingWhatsApp[gIdx]) return;
  state.pendingWhatsApp[gIdx].convidados = valor.split(',').map(s => s.trim()).filter(Boolean);
}
function setWhatsAppItemCampo(gIdx, iIdx, campo, valor){
  if (!state.pendingWhatsApp || !state.pendingWhatsApp[gIdx] || !state.pendingWhatsApp[gIdx].itens[iIdx]) return;
  state.pendingWhatsApp[gIdx].itens[iIdx][campo] = valor;
}
function removerWhatsAppItem(gIdx, iIdx){
  if (!state.pendingWhatsApp || !state.pendingWhatsApp[gIdx]) return;
  state.pendingWhatsApp[gIdx].itens.splice(iIdx, 1);
  render();
}
function cancelarImportacaoWhatsApp(){
  state.pendingWhatsApp = null;
  render();
}
function confirmarImportacaoWhatsApp(){
  if (!state.pendingWhatsApp || !state.pendingWhatsApp.length) return;
  const baseTs = Date.now();
  let seq = 0;
  const nomesItensExistentes = new Set([
    ...CATALOGO.flatMap(c => c.itens.map(i => normalizar(i.nome))),
    ...state.customItems.map(i => normalizar(i.nome))
  ]);

  state.pendingWhatsApp.forEach(grupo => {
    const nomesValidos = (grupo.convidados || [])
      .map(n => (typeof EventoSecurity !== 'undefined') ? EventoSecurity.sanitizeText(n, 80) : n.trim())
      .filter(Boolean);
    if (!nomesValidos.length) return;

    const idsCriados = [];
    nomesValidos.forEach(nome => {
      const novoId = baseTs + (++seq);
      state.convidados.push({ id: novoId, nome, tipo: 'adulto' });
      idsCriados.push(novoId);
    });

    const responsavelId = idsCriados[0];
    const obsGrupo = nomesValidos.length > 1 ? ('com ' + nomesValidos.slice(1).join(', ')) : '';

    (grupo.itens || []).forEach(it => {
      const itemLimpo = (typeof EventoSecurity !== 'undefined')
        ? EventoSecurity.validateCustomItem({
            nome: it.nome,
            unidade: it.unidade || 'un',
            qtd: it.qtd || 1,
            categoria: it.categoria || 'Outros'
          })
        : { valid: !!it.nome.trim(), sanitized: { nome: it.nome.trim(), unidade: it.unidade || 'un', necessario: Number(it.qtd) || 1, categoria: it.categoria || 'Outros' } };

      if (!itemLimpo.valid) return;
      const s = itemLimpo.sanitized;
      const chaveNorm = normalizar(s.nome);

      if (!nomesItensExistentes.has(chaveNorm)) {
        state.customItems.push({
          nome: s.nome,
          unidade: s.unidade,
          necessario: s.necessario,
          categoria: s.categoria
        });
        nomesItensExistentes.add(chaveNorm);
      }

      if (!state.contributions[s.nome]) state.contributions[s.nome] = [];
      state.contributions[s.nome].push({
        id: s.nome + '-' + (baseTs + (++seq)),
        guestId: responsavelId,
        qtd: s.necessario,
        obs: obsGrupo
      });
    });
  });

  state.pendingWhatsApp = null;
  state.bulkText = '';
  state.calculado = true;
  persistir();
  render();
}
function calcular(){ state.calculado = true; persistir(); render(); }

function ajustarProporcao(delta){
  state.proporcao = Math.max(0.1, Math.round((state.proporcao + delta)*10)/10);
  persistir();
  render();
}

function adicionarItemCustom(){
  const f = state.customForm;
  if (typeof EventoSecurity !== 'undefined') {
    const check = EventoSecurity.validateCustomItem(f);
    if (!check.valid) { alert(check.errors.join('\n')); return; }
    state.customItems.push(check.sanitized);
  } else {
    const n = f.nome.trim();
    const qtd = Number(f.qtd);
    if(!n || !qtd || qtd<=0) return;
    state.customItems.push({nome:n, unidade:f.unidade, necessario:qtd, categoria:f.categoria});
  }
  state.customForm = {nome:'', unidade:'kg', qtd:'', categoria:f.categoria};
  persistir();
  render();
}
function removerItemCustom(nome){
  state.customItems = state.customItems.filter(i=>i.nome!==nome);
  delete state.contributions[nome];
  persistir();
  render();
}

function adicionarContribuicao(itemNome){
  const d = state.draft[itemNome];
  if(!d || !d.guestId || !d.qtd) return;
  let guestId = Number(d.guestId);
  let qtd = Number(d.qtd);
  let obs = (d.obs||'').trim();
  if (typeof EventoSecurity !== 'undefined') {
    const check = EventoSecurity.validateContribution({ guestId: d.guestId, qtd: d.qtd, obs: d.obs });
    if (!check.valid) { alert(check.errors.join('\n')); return; }
    guestId = check.sanitized.guestId;
    qtd = check.sanitized.qtd;
    obs = check.sanitized.obs;
  } else if(!qtd || qtd<=0) {
    return;
  }
  const id = itemNome+'-'+Date.now();
  if(!state.contributions[itemNome]) state.contributions[itemNome]=[];
  state.contributions[itemNome].push({id, guestId, qtd, obs});
  state.draft[itemNome] = {guestId:'', qtd:'', obs:''};
  persistir();
  render();
}
function removerContribuicao(itemNome, id){
  state.contributions[itemNome] = (state.contributions[itemNome]||[]).filter(c=>c.id!==id);
  persistir();
  render();
}

function setDraft(itemNome, field, value){
  if(!state.draft[itemNome]) state.draft[itemNome] = {guestId:'', qtd:'', obs:''};
  state.draft[itemNome][field] = value;
}

function selecionarContribuidorPorNome(itemNome, nomeDigitado){
  if(!state.draft[itemNome]) state.draft[itemNome] = {guestId:'', qtd:'', obs:''};
  const alvo = normalizar(nomeDigitado);
  const encontrado = state.convidados.find(c=> normalizar(c.nome) === alvo);
  state.draft[itemNome].guestId = encontrado ? encontrado.id : '';
  state.draft[itemNome].nomeDigitado = nomeDigitado;
}

function esc(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function render(){
  if(linkInvalido){
    document.getElementById('app').innerHTML = `
      <div class="hero"><div class="hero-inner">
        <div class="eyebrow disp">🔥 EVENTO COLABORATIVO</div>
        <h1 class="disp">Link inválido</h1>
      </div></div>
      <div class="wrap">
        <section class="card">
          <p>Esse link não existe mais — pode ter sido renovado ou o evento já foi excluído.</p>
          <p style="font-size:0.8125rem;color:var(--muted);">Peça um link novo pra quem organizou o evento.</p>
          <button class="btn-flame" style="width:100%;margin-top:10px;" onclick="location.href=location.pathname">🏠 Ir para o início</button>
        </section>
      </div>
    `;
    return;
  }
  const adultosEq = state.convidados.filter(c=>c.tipo!=='crianca').length;
  const adultos = state.convidados.filter(c=>c.tipo==='adulto').length;
  const adolescentes = state.convidados.filter(c=>c.tipo==='adolescente').length;
  const criancas = state.convidados.filter(c=>c.tipo==='crianca').length;
  const colaboradores = state.convidados.filter(c=>c.tipo!=='crianca')
    .slice().sort((a,b)=>a.nome.localeCompare(b.nome,'pt-BR'));

  let itensCalc = null, resumo={completo:0,parcial:0,faltante:0};
  if(state.calculado){
    itensCalc = categoriasCompletas().map(cat=>({
      nome:cat.nome,
      itens: cat.itens.map(it=>{
        const nec = calcNecessario(it, adultosEq, criancas, state.proporcao);
        const lista = (state.contributions[it.nome] || []).slice().sort((a,b)=>{
          const ga = colaboradores.find(g=>g.id===a.guestId);
          const gb = colaboradores.find(g=>g.id===b.guestId);
          return (ga?ga.nome:'').localeCompare(gb?gb.nome:'', 'pt-BR');
        });
        const atrib = lista.reduce((s,c)=>s+c.qtd,0);
        const st = statusDe(atrib, nec);
        resumo[st] = (resumo[st]||0)+1;
        return {...it, necessario:nec, atribuido:atrib, restante: Math.max(0, Math.round((nec-atrib)*10)/10), excedente: Math.max(0, Math.round((atrib-nec)*10)/10), status:st, lista, isCustom: it.necessario!==undefined};
      })
    }));
  }
  window.__RELATORIO_CTX = {itensCalc, adultos, adolescentes, criancas};

  const guestChips = state.convidados.map(c=>`
    <span class="chip">${esc(c.nome)}
      <span style="color:${c.tipo==='crianca'?'#8fa876':'#f2a93b'};font-size:0.6875rem;text-transform:uppercase;">${TIPOS[c.tipo].label}</span>
      ${state.somenteLeitura ? '' : `<button class="no-print" onclick="removerConvidado(${c.id})">✕</button>`}
    </span>`).join('');

  const dashHTML = itensCalc ? `
    <section class="card">
      <div class="sec-title" style="justify-content:space-between;display:flex;">
        <span class="disp">DASHBOARD <span style="font-size:0.75rem;color:var(--flame);">· ${Math.round(state.proporcao*100)}% da porção padrão</span></span>
        <span style="font-size:0.75rem;color:var(--muted);display:flex;gap:10px;">
          <span style="color:#8fa876">● ${resumo.completo} completos</span>
          <span style="color:#f2a93b">● ${resumo.parcial} parciais</span>
          <span style="color:#c9594a">● ${resumo.faltante} faltando</span>
        </span>
      </div>
      <div style="font-size:0.75rem;color:var(--muted);margin:-6px 0 14px;display:flex;flex-wrap:wrap;gap:10px;padding-bottom:10px;border-bottom:1px solid var(--line);">
        <span>👥 <b style="color:var(--text)">${adultos}</b> adultos</span>
        <span><b style="color:var(--text)">${adolescentes}</b> adolescentes</span>
        <span><b style="color:var(--text)">${criancas}</b> crianças</span>
        <span style="opacity:.8;">(${adultosEq} contam como adulto p/ porções)</span>
        <span><b style="color:var(--text)">${state.convidados.length}</b> no total</span>
      </div>
      <div class="dash-grid">
        ${itensCalc.flatMap(c=>c.itens).map(it=>{
          const s = STATUS[it.status];
          const pct = it.necessario>0 ? Math.min(100,(it.atribuido/it.necessario)*100) : 0;
          const ratioTxt = it.isCustom ? 'manual'
            : `${fmt(it.porAdulto*state.proporcao,it.unidade)}/adulto · ${fmt(it.porCrianca*state.proporcao,it.unidade)}/criança`;
          return `<div class="dash-item status-${it.status}">
            <div style="display:flex;justify-content:space-between;font-size:0.75rem;font-weight:600;">${esc(it.nome)}</div>
            <div class="bar"><div style="width:${pct}%;background:${s.color}"></div></div>
            <div style="font-size:0.6875rem;color:var(--muted)">${fmt(it.atribuido,it.unidade)} / ${fmt(it.necessario,it.unidade)} ${it.unidade}</div>
            <div style="font-size:0.625rem;color:#7a6d60;margin-top:2px;">${ratioTxt}</div>
          </div>`;
        }).join('')}
      </div>
    </section>` : '';

  const listaHTML = itensCalc ? itensCalc.map(cat=>`
    <div class="cat-title disp">${esc(cat.nome.toUpperCase())}</div>
    <section class="card" style="margin-top:0;">
      ${cat.itens.map(it=>{
        const s = STATUS[it.status];
        const d = state.draft[it.nome] || {guestId:'', qtd:'', obs:''};
        const step = (it.unidade==='un'||it.unidade==='latas') ? 1 : 0.1;
        return `<div class="item-row status-${it.status}" style="border-left:3px solid ${s.color};padding-left:10px;">
          <div class="item-head">
            <div>
              <div style="font-weight:600;font-size:0.875rem;">${esc(it.nome)} ${!state.somenteLeitura ? `<button class="no-print btn-ghost" style="padding:2px 6px;font-size:0.625rem;margin-left:6px;" onclick="${it.isCustom?`removerItemCustom('${esc(it.nome)}')`:`removerItemPadrao('${esc(it.nome)}')`}">remover</button>` : ''}</div>
              <div style="font-size:0.75rem;color:var(--muted);">${fmt(it.atribuido,it.unidade)} de ${fmt(it.necessario,it.unidade)} ${it.unidade}</div>
            </div>
            <span class="status-tag" style="color:${s.color}">${it.status==='parcial' ? 'Faltam '+fmt(it.restante,it.unidade)+' '+it.unidade : (it.excedente>0 ? s.label+' (+'+fmt(it.excedente,it.unidade)+' '+it.unidade+' extra)' : s.label)}</span>
          </div>
          ${it.lista.length? `<div class="no-print" style="margin-top:8px;">${it.lista.map(c=>{
            const g = colaboradores.find(x=>x.id===c.guestId);
            return `<span class="chip">${esc(g?g.nome:'?')} <span style="color:#8fa876">${fmt(c.qtd,it.unidade)} ${it.unidade}</span>${c.obs?` <span style="color:var(--muted);font-style:italic;">"${esc(c.obs)}"</span>`:''}${state.somenteLeitura?'':` <button onclick="removerContribuicao('${esc(it.nome)}','${c.id}')">✕</button>`}</span>`;
          }).join('')}</div>` : ''}
          ${!state.somenteLeitura ? `<div class="contrib-form no-print">
            <input type="text" list="lista-colaboradores" placeholder="Quem traz? (digite pra buscar)" style="flex:1 1 140px;"
              value="${esc(d.nomeDigitado != null ? d.nomeDigitado : (colaboradores.find(c=>c.id==d.guestId)?.nome || ''))}"
              oninput="selecionarContribuidorPorNome('${esc(it.nome)}', this.value)">
            <input type="number" min="0" step="${step}" value="${d.qtd}" placeholder="${it.restante>0 ? 'até '+fmt(it.restante,it.unidade) : 'quantidade extra'}"
              onchange="setDraft('${esc(it.nome)}','qtd',this.value)">
            <input type="text" placeholder="obs (ex: picanha)" style="width:110px;" value="${esc(d.obs||'')}"
              oninput="setDraft('${esc(it.nome)}','obs',this.value)">
            <button class="btn-primary" onclick="adicionarContribuicao('${esc(it.nome)}')">+</button>
          </div>` : ''}
        </div>`;
      }).join('')}
    </section>
  `).join('') : '';
  const datalistColaboradoresHTML = itensCalc ? `<datalist id="lista-colaboradores">${colaboradores.map(c=>`<option value="${esc(c.nome)}">`).join('')}</datalist>` : '';

  const addItemHTML = (itensCalc && !state.somenteLeitura) ? `
    <section class="card no-print">
      <div class="sec-title disp">ACRESCENTAR ITEM</div>
      <p style="font-size:0.8125rem;color:var(--muted);margin-top:-6px;">Ex: vinho, salada, ou "Outros" dentro de Carnes (costela, maminha...). Você define a quantidade total necessária.</p>
      <div class="row">
        <select onchange="state.customForm.categoria=this.value">
          ${['Carnes','Acompanhamentos','Bebidas','Suprimentos','Outros'].map(c=>`<option value="${c}" ${state.customForm.categoria===c?'selected':''}>${c}</option>`).join('')}
        </select>
        <input type="text" placeholder="Nome do item" value="${esc(state.customForm.nome)}" oninput="state.customForm.nome=this.value">
        <select onchange="state.customForm.unidade=this.value">
          ${['kg','L','un','latas'].map(u=>`<option value="${u}" ${state.customForm.unidade===u?'selected':''}>${u}</option>`).join('')}
        </select>
        <input type="number" min="0" step="0.1" placeholder="Qtd. necessária" style="width:110px;" value="${esc(state.customForm.qtd)}" oninput="state.customForm.qtd=this.value">
        <button class="btn-primary" onclick="adicionarItemCustom()">Adicionar</button>
      </div>
      ${state.itensRemovidos && state.itensRemovidos.length ? `
        <div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--line);">
          <p style="font-size:0.75rem;color:var(--muted);margin:0 0 6px;">Itens padrão removidos deste evento:</p>
          <div>${state.itensRemovidos.map(n=>`<span class="chip">${esc(n)} <button onclick="restaurarItemPadrao('${esc(n)}')">↺</button></span>`).join('')}</div>
          <button class="btn-ghost" style="width:100%;margin-top:8px;font-size:0.75rem;" onclick="restaurarTodosItensPadrao()">↺ Restaurar todos os itens padrão</button>
        </div>
      ` : `
        <button class="btn-ghost" style="width:100%;margin-top:12px;font-size:0.75rem;color:var(--bad);" onclick="removerTodosItensPadrao()">🗑 Remover todos os itens padrão (carnes, bebidas...)</button>
      `}
    </section>` : '';

  const printBtn = (itensCalc && !state.modoDemo) ? `
    <div class="no-print" style="margin-top:20px;display:flex;flex-wrap:wrap;gap:8px;">
      <button class="btn-ghost" style="flex:1 1 auto;padding:12px;" onclick="imprimir('tudo')">🖨 Imprimir tudo</button>
      <button class="btn-ghost" style="flex:1 1 auto;padding:12px;" onclick="imprimir('completos')">✅ Só completos</button>
      <button class="btn-ghost" style="flex:1 1 auto;padding:12px;" onclick="imprimir('faltando')">🕓 Só faltando</button>
      <button class="btn-ghost" style="flex:1 1 auto;padding:12px;" onclick="imprimir('naocolab')">🙅 Quem não trouxe</button>
    </div>
  ` : '';

  const statusLabel = {
    conectando: '🟡 conectando…',
    online: '🟢 sincronizado ao vivo',
    offline: '🔴 sem conexão (mudanças ficam só neste aparelho por enquanto)',
    local: null
  }[state.syncStatus];

  const souDono = souDonoDoEvento();
  const podeExcluir = podeExcluirEvento();
  const papelLabel = state.somenteLeitura ? '👁 Visualizador (só leitura)'
    : souDono ? '👑 Você é o dono deste evento'
    : podeExcluir ? '🛠 Você é admin (não é o dono, mas pode gerenciar)'
    : '✏️ Colaborador (edita este evento)';

  const meta = state.eventoMeta;
  const infoEventoHTML = meta ? `
    <p style="font-size:0.8125rem;color:var(--muted);margin-top:-4px;">
      ${meta.nomeEvento ? `<b style="color:var(--text)">${esc(meta.nomeEvento)}</b> · ` : ''}
      ${meta.dataEvento ? `📅 ${esc(meta.dataEvento)} (some 1 dia depois)` : ''}
    </p>
  ` : '';

  // Só quem gerencia o evento (dono/admin) vê os links de verdade — cada um em seu próprio cartão,
  // com um botão de ação e outro de renovar (que invalida só aquele link, sem afetar o outro).
  const cardLinkHTML = (titulo, icone, descricao, link, corBtn, temAcao, onCopiar, onWhats, tipoRenovar) => `
    <div style="background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:14px;margin-top:10px;">
      <div style="display:flex;align-items:center;gap:8px;font-weight:700;font-size:0.9375rem;">${icone} ${titulo}</div>
      <p style="font-size:0.75rem;color:var(--muted);margin:4px 0 10px;">${descricao}</p>
      ${link ? `
        <input type="text" readonly value="${esc(link)}" style="width:100%;margin-bottom:8px;" onclick="this.select()">
        <div class="row">
          <button class="btn-primary" style="flex:1 1 auto;" onclick="${onCopiar}">📋 Copiar</button>
          <button class="btn-ghost" style="flex:1 1 auto;" onclick="${onWhats}">📲 WhatsApp</button>
        </div>
        ${podeExcluir ? `<button class="btn-ghost" style="width:100%;margin-top:8px;font-size:0.75rem;" onclick="renovarLink('${tipoRenovar}')">🔄 Renovar (desativa o link atual)</button>` : ''}
      ` : `<p style="font-size:0.75rem;color:#7a6d60;">Carregando link…</p>`}
    </div>
  `;

  const shareHTML = `
    <section class="card no-print">
      <div class="sec-title disp">🔗 COLABORAR ONLINE</div>
      <p style="font-size:0.75rem;color:var(--flame);margin-top:-6px;font-weight:700;">${papelLabel}</p>
      ${infoEventoHTML}
      ${statusLabel ? `<p style="font-size:0.8125rem;color:var(--muted);margin-top:-4px;">${statusLabel}</p>` : ''}

      ${(podeExcluir && !state.somenteLeitura) ? `
        ${cardLinkHTML('Link para colaborar', '✏️', 'Quem abre este link edita o evento junto com você: adiciona convidados, itens e contribuições.', linkColaborar(), 'primary', true, 'copiarLink()', 'enviarRelatorioWhatsApp()', 'editar')}
        ${cardLinkHTML('Link para visualizar', '👁️', 'Quem abre este link só acompanha em tempo real, sem poder mexer em nada. Bom pra compartilhar mais largamente.', linkVisualizar(), 'ghost', true, 'copiarLinkVisualizacao()', 'enviarLinkVisualizacaoWhatsApp()', 'ver')}
      ` : ''}

      <button class="settings-toggle no-print ${state.menuAberto?'open':''}" style="margin-top:14px;padding:8px 0 2px;" onclick="alternarMenuOpcoes()">
        ⋮ Mais opções <span class="chev">▾</span>
      </button>

      <div class="settings-bar no-print ${state.menuAberto?'open':''}" style="flex-direction:column;align-items:stretch;gap:14px;">
        ${souDono ? `
        <div>
          <span class="settings-label">Backup neste aparelho (só o dono vê)</span>
          <div class="row" style="margin-top:6px;">
            <button class="btn-ghost" style="flex:1 1 auto;" onclick="baixarBackup()" ${state.convidados.length===0?'disabled':''}>⬇️ Baixar backup</button>
            <button class="btn-ghost" style="flex:1 1 auto;" onclick="abrirRestaurarBackup()">⬆️ Restaurar backup</button>
            <input type="file" id="input-backup" accept="application/json" style="display:none;" onchange="restaurarBackup(this)">
          </div>
        </div>
        ` : ''}
        ${podeExcluir ? `
        <div>
          <span class="settings-label">Este evento</span>
          ${meta && meta.dataEvento ? `
          <div class="row" style="margin-top:6px;align-items:center;">
            <input type="date" id="input-nova-data" value="${esc(meta.dataEvento)}" style="flex:1 1 auto;">
            <button class="btn-primary" onclick="alterarDataEvento(document.getElementById('input-nova-data').value)">💾 Salvar nova data</button>
          </div>
          ` : ''}
          <div class="row" style="margin-top:6px;">
            ${souDono ? `<button class="btn-ghost" style="flex:1 1 auto;" onclick="voltarParaMeusEventos()">◀ Meus eventos</button>` : ''}
            <button class="btn-ghost" style="flex:1 1 auto;color:var(--bad);" onclick="excluirEventoAtual()">🗑 Excluir agora</button>
          </div>
        </div>` : ''}
        ${state.somenteLeitura ? `<p style="font-size:0.75rem;color:#7a6d60;margin:0;">Você está no modo visualização — dá pra ver tudo em tempo real, mas não editar.</p>` : ''}
      </div>
    </section>
  `;

  document.getElementById('app').innerHTML = `
    <div class="hero">
      <div class="hero-inner">
        <div class="eyebrow disp">🔥 ${state.modoDemo ? 'DEMONSTRAÇÃO' : (state.eventoId ? (state.somenteLeitura?'VISUALIZANDO':'ONLINE') : 'OFFLINE')} · EVENTO COLABORATIVO</div>
        <h1 class="disp">QUEM VEM, TRAZ.</h1>
        <p>Liste os convidados, feche a lista e divida cada item entre quem quiser colaborar. Funciona sem internet.</p>
        ${temaPickerHTML()}
      </div>
    </div>
    <div class="wrap">
      ${state.modoDemo ? `
      <div class="no-print" style="background:var(--flame);color:var(--bg);text-align:center;padding:10px 14px;border-radius:10px;margin:14px 0 0;font-weight:700;font-size:0.8125rem;">
        🎬 Isso é uma demonstração — nada aqui é salvo de verdade.
        <button class="link-btn" style="color:var(--bg);text-decoration:underline;font-weight:700;" onclick="sairDaDemonstracao()">Criar minha conta →</button>
      </div>
      <section class="card no-print">
        <div class="sec-title disp">🔗 COLABORAR ONLINE</div>
        <p style="font-size:0.8125rem;color:var(--muted);">Num evento de verdade, aqui aparecem os links de colaborar e visualizar, prontos pra você compartilhar no WhatsApp.</p>
      </section>
      ` : `
      <button class="link-btn no-print" style="margin:14px 0 0;font-size:0.8125rem;" onclick="voltarParaMeusEventos()">🏠 Início</button>
      ${shareHTML}
      `}
      ${!state.somenteLeitura ? `
      <section class="card no-print">
        <div class="sec-title disp" style="justify-content:space-between;display:flex;align-items:center;">
          <span>👥 CONVIDADOS</span>
          ${!state.modoDemo ? `<button class="btn-ghost no-print" style="font-size:0.6875rem;padding:6px 10px;" onclick="imprimirConvidados()">🖨 Imprimir lista</button>` : ''}
        </div>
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
          <span><b>${state.convidados.length}</b> no total</span>
        </div>
        <div class="row no-print" style="align-items:center;margin-top:12px;">
          <span style="font-size:0.8125rem;color:var(--muted);">Ajustar porção:</span>
          <button class="btn-ghost" onclick="ajustarProporcao(-0.1)">−10%</button>
          <span style="font-weight:700;min-width:44px;text-align:center;">${Math.round(state.proporcao*100)}%</span>
          <button class="btn-ghost" onclick="ajustarProporcao(0.1)">+10%</button>
        </div>
        <button class="btn-flame" ${state.convidados.length===0?'disabled':''} onclick="calcular()">Fechar lista e calcular</button>
      </section>

      ${!novidadeDispensada ? `
        <section class="card no-print" style="border:1px solid rgba(242,169,59,.45);background:linear-gradient(135deg,rgba(242,169,59,.12),rgba(255,255,255,.02));">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">
            <div>
              <div style="font-size:0.75rem;font-weight:700;color:#f2a93b;letter-spacing:.04em;">✨ NOVIDADE DA VERSÃO ${APP_VERSION}</div>
              <p style="margin:6px 0 10px;font-size:0.85rem;line-height:1.45;">${esc(APP_NOVIDADE_TEXTO)}</p>
            </div>
          </div>
          <div class="row" style="gap:8px;">
            <button type="button" class="btn-primary" style="font-size:0.8rem;padding:6px 12px;" onclick="dispensarNovidade()">Entendi</button>
            <button type="button" class="btn-ghost" style="font-size:0.8rem;padding:6px 12px;" onclick="compartilharNovidadeWhatsApp()">📲 Compartilhar no WhatsApp</button>
          </div>
        </section>
      ` : ''}

      <section class="card no-print">
        <div class="sec-title disp">📋 ADICIONAR VÁRIOS DE UMA VEZ</div>
        <div class="row" style="gap:6px;margin:6px 0 10px;">
          <button type="button" class="${state.bulkMode==='whatsapp'?'btn-primary':'btn-ghost'}" style="font-size:0.78rem;padding:6px 10px;" onclick="state.bulkMode='whatsapp';state.pendingImport=null;render()">📱 Lista do WhatsApp (Nomes + Itens)</button>
          <button type="button" class="${state.bulkMode==='nomes'?'btn-primary':'btn-ghost'}" style="font-size:0.78rem;padding:6px 10px;" onclick="state.bulkMode='nomes';state.pendingWhatsApp=null;render()">👥 Só lista de nomes</button>
        </div>
        <p style="font-size:0.8125rem;color:var(--muted);margin-top:0;">
          ${state.bulkMode==='whatsapp'
            ? 'Cole a mensagem do WhatsApp com nomes e o que cada um vai levar (ex.: "Jessica - Sobremesa" ou "Keli - 12 refrigerante").'
            : 'Cole uma lista numerada com seções "Adultos / Adolescentes / Crianças", ou uma lista simples separada por vírgula.'}
        </p>
        <textarea rows="6" placeholder="${state.bulkMode==='whatsapp'?'Cole aqui a mensagem do WhatsApp...':'Cole aqui a lista...'}" style="width:100%;background:var(--bg);border:1px solid rgba(245,237,228,.15);border-radius:8px;color:var(--text);padding:10px;font-size:0.8125rem;"
          oninput="state.bulkText=this.value">${esc(state.bulkText)}</textarea>
        <div class="row" style="margin-top:8px;">
          ${state.bulkMode==='nomes' ? `
            <span style="font-size:0.8125rem;color:var(--muted);align-self:center;">Categoria padrão (se não houver seção no texto):</span>
            <select onchange="state.bulkCategoria=this.value">
              ${Object.entries(TIPOS).map(([k,v])=>`<option value="${k}" ${state.bulkCategoria===k?'selected':''}>${v.label}</option>`).join('')}
            </select>
          ` : '<span style="font-size:0.78rem;color:var(--muted);align-self:center;">Convidados e itens serão revisados antes de salvar.</span>'}
          <button class="btn-primary" onclick="processarListaColada()">Processar lista</button>
        </div>

        ${state.pendingWhatsApp ? `
          <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--line);">
            <p style="font-size:0.8125rem;color:#4cd964;margin:0 0 10px;font-weight:600;">✔ Confira os convidados e itens identificados antes de importar:</p>
            ${state.pendingWhatsApp.map((g, gIdx) => `
              <div style="background:rgba(255,255,255,.03);border:1px solid var(--line);border-radius:8px;padding:10px;margin-bottom:10px;">
                <div style="font-size:0.75rem;color:var(--muted);margin-bottom:4px;">Convidado(s) (separe por vírgula se houver mais de um):</div>
                <input type="text" value="${esc(g.convidados.join(', '))}" oninput="setWhatsAppConvidados(${gIdx}, this.value)" style="width:100%;margin-bottom:8px;font-weight:600;">
                ${g.itens.length ? g.itens.map((it, iIdx) => `
                  <div class="row" style="gap:6px;margin-bottom:6px;align-items:center;">
                    <input type="text" value="${esc(it.nome)}" oninput="setWhatsAppItemCampo(${gIdx},${iIdx},'nome',this.value)" style="flex:2;min-width:120px;" placeholder="Item">
                    <input type="number" step="0.5" min="0.1" value="${it.qtd}" oninput="setWhatsAppItemCampo(${gIdx},${iIdx},'qtd',Number(this.value))" style="width:68px;" title="Quantidade">
                    <select onchange="setWhatsAppItemCampo(${gIdx},${iIdx},'unidade',this.value)" style="width:68px;">
                      ${['un','kg','L','latas'].map(u => `<option value="${u}" ${it.unidade===u?'selected':''}>${u}</option>`).join('')}
                    </select>
                    <select onchange="setWhatsAppItemCampo(${gIdx},${iIdx},'categoria',this.value)" style="width:118px;">
                      ${['Carnes','Acompanhamentos','Bebidas','Suprimentos','Outros'].map(c => `<option value="${c}" ${it.categoria===c?'selected':''}>${c}</option>`).join('')}
                    </select>
                    <button type="button" class="btn-ghost" style="padding:4px 8px;color:#ff6b6b;" onclick="removerWhatsAppItem(${gIdx},${iIdx})" title="Remover item">✕</button>
                  </div>
                `).join('') : '<div style="font-size:0.75rem;color:var(--muted);">Nenhum item associado a este convidado.</div>'}
              </div>
            `).join('')}
            <div class="row" style="margin-top:10px;">
              <button type="button" class="btn-primary" onclick="confirmarImportacaoWhatsApp()">Confirmar e importar tudo</button>
              <button type="button" class="btn-ghost" onclick="cancelarImportacaoWhatsApp()">Cancelar</button>
            </div>
          </div>
        ` : ''}

        ${state.pendingImport ? `
          <div style="margin-top:16px;padding-top:14px;border-top:1px solid var(--line);">
            <p style="font-size:0.8125rem;color:#f2a93b;margin:0 0 8px;">⚠ Nomes repetidos encontrados — edite para acrescentar sobrenome antes de confirmar:</p>
            ${state.pendingImport.entries.map((e,i)=>{
              const isDup = state.pendingImport.duplicates.includes(normalizar(e.nome));
              return `<div class="row" style="margin-bottom:6px;align-items:center;">
                <input type="text" value="${esc(e.nome)}" oninput="setPendingNome(${i},this.value)"
                  style="flex:1 1 160px;${isDup?'border-color:#f2a93b;':''}">
                <select onchange="setPendingTipo(${i},this.value)">
                  ${Object.entries(TIPOS).map(([k,v])=>`<option value="${k}" ${e.tipo===k?'selected':''}>${v.label}</option>`).join('')}
                </select>
                ${isDup?'<span style="font-size:0.6875rem;color:#f2a93b;">repetido</span>':''}
              </div>`;
            }).join('')}
            <div class="row" style="margin-top:8px;">
              <button class="btn-primary" onclick="confirmarImportacao()">Confirmar e adicionar</button>
              <button class="btn-ghost" onclick="cancelarImportacao()">Cancelar</button>
            </div>
          </div>
        ` : ''}
      </section>
      ` : `
      <section class="card no-print">
        <div class="sec-title disp" style="justify-content:space-between;display:flex;align-items:center;">
          <span>👥 CONVIDADOS</span>
          <button class="btn-ghost no-print" style="font-size:0.6875rem;padding:6px 10px;" onclick="imprimirConvidados()">🖨 Imprimir lista</button>
        </div>
        <div>${guestChips}</div>
        <div class="counts">
          <span><b>${adultos}</b> adultos</span>
          <span><b>${adolescentes}</b> adolescentes</span>
          <span><b>${criancas}</b> crianças</span>
          <span><b>${state.convidados.length}</b> no total</span>
        </div>
      </section>
      `}

      ${dashHTML}
      ${addItemHTML}
      ${datalistColaboradoresHTML}
      ${listaHTML}
      ${printBtn}

      <div style="margin-top:32px;padding-top:16px;border-top:1px solid var(--line);text-align:center;font-size:0.75rem;color:var(--muted);">
        Organizado por <b style="color:var(--text);">${esc(ORGANIZADOR.nome)}</b> · ${esc(ORGANIZADOR.telefone)}
        <div style="margin-top:4px;color:#7a6d60;">Evento Colaborativo · ${APP_VERSION}</div>
      </div>
    </div>
  `;
}

aplicarTema();
aplicarFonte();
if(lerParamsURL().evento || lerParamsURL().l){
  restaurarEstado(); // cache local, útil se a conexão cair no meio da edição
  render();
}
iniciarFirebase();
window.addEventListener('beforeunload', persistir);
document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState==='hidden') persistir(); });
