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
  customForm:{nome:'', unidade:'kg', qtd:'', categoria:'Carnes'},
  proporcao: 1, // multiplicador global aplicado aos itens calculados por fórmula
  bulkText:'', bulkCategoria:'adulto',
  pendingImport:null, // {entries:[{nome,tipo}], duplicates:[nome,...]}
  tema: localStorage.getItem('churrasco-tema') || 'brasa',
  fontScale: Number(localStorage.getItem('churrasco-fonte')) || 1,
  settingsOpen: false,
  savedAt: null,
  // ---- Colaboração online (Firebase) ----
  eventoId: null,        // id do evento compartilhado (null = ainda só local neste aparelho)
  somenteLeitura: false, // true quando aberto via link "?ver=1" (visualização, sem editar)
  syncStatus: 'local',   // 'local' | 'conectando' | 'online' | 'offline'
  souOrganizador: false  // true só depois de logar com o e-mail do organizador
};

function toggleSettings(){
  state.settingsOpen = !state.settingsOpen;
  render();
}

// ---- Persistência local (até 48h) ----
const STORAGE_KEY = 'churrasco-dados-v1';
const EXPIRA_MS = 48 * 60 * 60 * 1000; // 48 horas

function persistir(){
  try{
    const snapshot = {
      convidados: state.convidados,
      calculado: state.calculado,
      contributions: state.contributions,
      customItems: state.customItems,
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
    state.proporcao = dados.proporcao || 1;
    state.savedAt = dados.savedAt;
  }catch(e){
    // dados corrompidos ou storage indisponível — segue com estado vazio
  }
}

// ---- Colaboração online (Firebase Realtime Database + papéis) ----
let firebaseAuthPronto = false;
let syncRef = null;
let syncTimer = null;
let ultimoEnviadoJSON = null; // usado p/ ignorar o "eco" do nosso próprio envio

function lerParamsURL(){
  const p = new URLSearchParams(location.search);
  return { evento: p.get('evento'), ver: p.get('ver') === '1' };
}

// Remove os parâmetros que o Firebase acrescenta na URL depois do login por e-mail
// (apiKey, oobCode, mode, lang...), mantendo só ?evento= e ?ver= se existirem.
function limparParametrosAuthDaURL(){
  const { evento, ver } = lerParamsURL();
  const url = new URL(location.origin + location.pathname);
  if(evento) url.searchParams.set('evento', evento);
  if(ver) url.searchParams.set('ver','1');
  history.replaceState(null, '', url.toString());
}

function iniciarFirebase(){
  if(typeof firebase === 'undefined' || typeof db === 'undefined'){
    console.warn('Firebase não carregado — o app segue funcionando 100% offline neste aparelho.');
    return;
  }

  const finalizarSeForLinkDeLogin = () => {
    if(!firebase.auth().isSignInWithEmailLink(location.href)) return Promise.resolve();
    let email = window.localStorage.getItem('churrasco-email-login');
    if(!email) email = prompt('Confirme o e-mail que você usou para pedir o login de organizador:');
    if(!email) { limparParametrosAuthDaURL(); return Promise.resolve(); }
    return firebase.auth().signInWithEmailLink(email, location.href).then(()=>{
      window.localStorage.removeItem('churrasco-email-login');
      limparParametrosAuthDaURL();
    }).catch(err=>{
      alert('Não foi possível concluir o login de organizador: ' + err.message);
      limparParametrosAuthDaURL();
    });
  };

  finalizarSeForLinkDeLogin().then(()=>{
    firebase.auth().onAuthStateChanged(user=>{
      if(!user){
        firebase.auth().signInAnonymously().catch(err=>{
          console.warn('Login anônimo do Firebase falhou — seguindo offline.', err);
        });
        return;
      }
      firebaseAuthPronto = true;
      state.souOrganizador = !!(user.email && user.email === ORGANIZADOR_EMAIL);
      const { evento, ver } = lerParamsURL();
      state.somenteLeitura = ver;
      if(evento && state.eventoId !== evento) conectarEvento(evento);
      else render();
    });
  });
}

function iniciarLoginOrganizador(){
  const email = prompt('Digite o e-mail cadastrado como organizador:');
  if(!email) return;
  const actionCodeSettings = { url: location.href, handleCodeInApp: true };
  firebase.auth().sendSignInLinkToEmail(email, actionCodeSettings).then(()=>{
    window.localStorage.setItem('churrasco-email-login', email);
    alert('Enviamos um link de confirmação para ' + email + '. Abra o e-mail NESTE MESMO aparelho/navegador e clique no link para virar organizador.');
  }).catch(err=>{
    alert('Não foi possível enviar o e-mail: ' + err.message);
  });
}

function sairDoLoginOrganizador(){
  firebase.auth().signOut().then(()=>{
    state.souOrganizador = false;
    render();
  });
}

function snapshotAtual(){
  return {
    convidados: state.convidados,
    calculado: state.calculado,
    contributions: state.contributions,
    customItems: state.customItems,
    proporcao: state.proporcao,
    atualizadoEm: Date.now()
  };
}

function conectarEvento(id, opts){
  opts = opts || {};
  state.eventoId = id;
  state.syncStatus = 'conectando';
  if(syncRef) syncRef.off();
  syncRef = db.ref('eventos/' + id + '/dados');

  if(opts.criar){
    const user = firebase.auth().currentUser;
    db.ref('eventos/' + id + '/meta').set({
      organizadorUid: user ? user.uid : null,
      organizadorEmail: user ? (user.email || null) : null,
      criadoEm: Date.now()
    }).catch(err=> console.warn('Não foi possível registrar o evento (confira as regras do banco / se você está logado como organizador).', err));
    ultimoEnviadoJSON = JSON.stringify(snapshotAtual());
    syncRef.set(snapshotAtual());
  }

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
        state.proporcao = dados.proporcao || 1;
      }
    }
    render();
  }, (err)=>{
    console.warn('Erro de sincronização com o Firebase (confira as regras do banco).', err);
    state.syncStatus = 'offline';
    render();
  });

  atualizarURLComEvento(id);
  render();
}

function atualizarURLComEvento(id){
  const url = new URL(location.href);
  url.searchParams.set('evento', id);
  if(state.somenteLeitura) url.searchParams.set('ver','1'); else url.searchParams.delete('ver');
  history.replaceState(null, '', url.toString());
}

function gerarIdEvento(){
  return Math.random().toString(36).slice(2,8) + Date.now().toString(36).slice(-4);
}

function criarLinkCompartilhavel(){
  if(!state.souOrganizador){
    alert('Só o organizador pode gerar o link colaborativo. Peça pra ele entrar como organizador neste app.');
    return;
  }
  if(!firebaseAuthPronto){
    alert('Ainda conectando ao Firebase — tente de novo em 1 segundo.');
    return;
  }
  conectarEvento(gerarIdEvento(), {criar:true});
}

function iniciarNovoEvento(){
  if(!state.souOrganizador){
    alert('Só o organizador pode iniciar um evento novo.');
    return;
  }
  if(!confirm('Isso vai começar um evento em branco (convidados e itens atuais ficam guardados no evento anterior, no link antigo). Continuar?')) return;
  state.convidados = [];
  state.calculado = false;
  state.contributions = {};
  state.customItems = [];
  state.proporcao = 1;
  state.draft = {};
  state.savedAt = null;
  localStorage.removeItem(STORAGE_KEY);
  conectarEvento(gerarIdEvento(), {criar:true});
}

function enviarEstadoParaFirebase(){
  if(!syncRef || state.somenteLeitura) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(()=>{
    const snap = snapshotAtual();
    ultimoEnviadoJSON = JSON.stringify(snap);
    syncRef.set(snap).catch(err=> console.warn('Falha ao sincronizar com o Firebase', err));
  }, 400);
}

function linkAtual(){ return location.href; }

function linkSomenteLeitura(){
  const url = new URL(location.href);
  url.searchParams.set('ver','1');
  return url.toString();
}

function copiarTexto(texto, mensagem){
  navigator.clipboard.writeText(texto).then(()=>{
    alert(mensagem);
  }).catch(()=>{
    prompt('Copie o link abaixo:', texto);
  });
}
function copiarLink(){ copiarTexto(linkAtual(), 'Link copiado! Quem abrir pode editar junto com você.'); }
function copiarLinkVisualizacao(){ copiarTexto(linkSomenteLeitura(), 'Link de visualização copiado!'); }

function textoRelatorioWhatsApp(){
  const ctx = window.__RELATORIO_CTX || {itensCalc:[], adultos:0, adolescentes:0, criancas:0};
  let txt = `🔥 *CHURRASCO COLETIVO*\n${ctx.adultos} adultos · ${ctx.adolescentes} adolescentes · ${ctx.criancas} crianças\n\n`;
  (ctx.itensCalc || []).forEach(cat=>{
    txt += `*${cat.nome.toUpperCase()}*\n`;
    cat.itens.forEach(it=>{
      const emoji = it.status==='completo' ? '✅' : (it.status==='parcial' ? '🟠' : '⚪');
      txt += `${emoji} ${it.nome}: ${fmt(it.atribuido,it.unidade)}/${fmt(it.necessario,it.unidade)} ${it.unidade}\n`;
    });
    txt += `\n`;
  });
  if(state.eventoId) txt += `Acompanhe e colabore aqui: ${linkAtual()}\n`;
  txt += `Organizado por ${ORGANIZADOR.nome} · ${ORGANIZADOR.telefone}`;
  return txt;
}
function enviarRelatorioWhatsApp(){
  window.open('https://wa.me/?text=' + encodeURIComponent(textoRelatorioWhatsApp()), '_blank');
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
      <div class="ri-eyebrow">🔥 CHURRASCO COLETIVO</div>
      <h1 class="ri-titulo">${titulos[filtro] || 'Relatório'}</h1>
      <div class="ri-meta">${ctx.adultos} adultos · ${ctx.adolescentes} adolescentes · ${ctx.criancas} crianças · gerado em ${dataGeracao}</div>
    </div>
    ${corpo}
    <div class="ri-rodape">Organizado por ${esc(ORGANIZADOR.nome)} · ${esc(ORGANIZADOR.telefone)}<br>Churrasco Coletivo · ${APP_VERSION}</div>
  `;
}

function imprimir(filtro){
  document.getElementById('area-impressao').innerHTML = construirRelatorioImpressao(filtro);
  document.body.classList.add('modo-impressao');
  window.print();
}
window.addEventListener('afterprint', ()=>{
  document.body.classList.remove('modo-impressao');
});

function recomecar(){
  if(!confirm('Isso vai apagar convidados, contribuições e itens adicionados neste aparelho. Continuar?')) return;
  localStorage.removeItem(STORAGE_KEY);
  state.convidados = [];
  state.calculado = false;
  state.contributions = {};
  state.customItems = [];
  state.proporcao = 1;
  state.savedAt = null;
  render();
}

function baixarBackup(){
  const snapshot = {
    convidados: state.convidados,
    calculado: state.calculado,
    contributions: state.contributions,
    customItems: state.customItems,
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
      state.proporcao = dados.proporcao || 1;
      state.savedAt = Date.now();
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

function aplicarTema(){
  document.documentElement.setAttribute('data-theme', state.tema);
}
function aplicarFonte(){
  document.documentElement.style.fontSize = (16*state.fontScale)+'px';
}
function setTema(nome){
  state.tema = nome;
  localStorage.setItem('churrasco-tema', nome);
  aplicarTema();
  render();
}
function ajustarFonte(dir){
  const idx = FONT_STEPS.indexOf(state.fontScale);
  const novoIdx = Math.min(FONT_STEPS.length-1, Math.max(0, (idx===-1?1:idx) + dir));
  state.fontScale = FONT_STEPS[novoIdx];
  localStorage.setItem('churrasco-fonte', state.fontScale);
  aplicarFonte();
  render();
}

const ORGANIZADOR = { nome:'Ailton Oliveira', telefone:'(11) 91531-4650' };
// ⚠️ Troque pelo seu e-mail real. Precisa ser IDÊNTICO ao que você vai usar
// para logar como organizador, e também ao que vai colar nas regras do Firebase.
const ORGANIZADOR_EMAIL = 'ailtonito@gmail.com';
const APP_VERSION = 'v0.14';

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
  const cats = CATEGORIAS_BASE.map(c=>({nome:c.nome, itens:[...c.itens, ...state.customItems.filter(i=>i.categoria===c.nome)]}));
  const outros = state.customItems.filter(i=>!CATEGORIAS_BASE.some(c=>c.nome===i.categoria));
  if(outros.length) cats.push({nome:'Outros itens', itens: outros});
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
  const entradas = parseListaColada(state.bulkText, state.bulkCategoria);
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
  const entradas = state.pendingImport.entries.filter(e=>e.nome.trim());
  entradas.forEach((e,i)=> state.convidados.push({id:Date.now()+i, nome:e.nome.trim(), tipo:e.tipo}) );
  state.pendingImport = null;
  state.bulkText=''; state.calculado=false;
  render();
}
function cancelarImportacao(){
  state.pendingImport = null;
  render();
}
function calcular(){ state.calculado = true; render(); }

function ajustarProporcao(delta){
  state.proporcao = Math.max(0.1, Math.round((state.proporcao + delta)*10)/10);
  render();
}

function adicionarItemCustom(){
  const f = state.customForm;
  const n = f.nome.trim();
  const qtd = Number(f.qtd);
  if(!n || !qtd || qtd<=0) return;
  state.customItems.push({nome:n, unidade:f.unidade, necessario:qtd, categoria:f.categoria});
  state.customForm = {nome:'', unidade:'kg', qtd:'', categoria:f.categoria};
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
  state.contributions[itemNome].push({id, guestId:Number(d.guestId), qtd, obs:(d.obs||'').trim()});
  state.draft[itemNome] = {guestId:'', qtd:'', obs:''};
  render();
}
function removerContribuicao(itemNome, id){
  state.contributions[itemNome] = (state.contributions[itemNome]||[]).filter(c=>c.id!==id);
  render();
}

function setDraft(itemNome, field, value){
  if(!state.draft[itemNome]) state.draft[itemNome] = {guestId:'', qtd:'', obs:''};
  state.draft[itemNome][field] = value;
}

function esc(s){ return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function render(){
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
        return {...it, necessario:nec, atribuido:atrib, restante: Math.max(0, Math.round((nec-atrib)*10)/10), status:st, lista, isCustom: it.necessario!==undefined};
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
              <div style="font-weight:600;font-size:0.875rem;">${esc(it.nome)} ${(it.isCustom && !state.somenteLeitura)?`<button class="no-print btn-ghost" style="padding:2px 6px;font-size:0.625rem;margin-left:6px;" onclick="removerItemCustom('${esc(it.nome)}')">remover</button>`:''}</div>
              <div style="font-size:0.75rem;color:var(--muted);">${fmt(it.atribuido,it.unidade)} de ${fmt(it.necessario,it.unidade)} ${it.unidade}</div>
            </div>
            <span class="status-tag" style="color:${s.color}">${it.status==='parcial' ? 'Faltam '+fmt(it.restante,it.unidade)+' '+it.unidade : s.label}</span>
          </div>
          ${it.lista.length? `<div class="no-print" style="margin-top:8px;">${it.lista.map(c=>{
            const g = colaboradores.find(x=>x.id===c.guestId);
            return `<span class="chip">${esc(g?g.nome:'?')} <span style="color:#8fa876">${fmt(c.qtd,it.unidade)} ${it.unidade}</span>${c.obs?` <span style="color:var(--muted);font-style:italic;">"${esc(c.obs)}"</span>`:''}${state.somenteLeitura?'':` <button onclick="removerContribuicao('${esc(it.nome)}','${c.id}')">✕</button>`}</span>`;
          }).join('')}</div>` : ''}
          ${(it.restante>0 && !state.somenteLeitura) ? `<div class="contrib-form no-print">
            <select onchange="setDraft('${esc(it.nome)}','guestId',this.value)">
              <option value="">Quem traz?</option>
              ${colaboradores.map(c=>`<option value="${c.id}" ${d.guestId==c.id?'selected':''}>${esc(c.nome)}</option>`).join('')}
            </select>
            <input type="number" min="0" max="${it.restante}" step="${step}" value="${d.qtd}" placeholder="até ${fmt(it.restante,it.unidade)}"
              onchange="setDraft('${esc(it.nome)}','qtd',this.value)">
            <input type="text" placeholder="obs (ex: picanha)" style="width:110px;" value="${esc(d.obs||'')}"
              oninput="setDraft('${esc(it.nome)}','obs',this.value)">
            <button class="btn-primary" onclick="adicionarContribuicao('${esc(it.nome)}', ${it.restante})">+</button>
          </div>` : ''}
        </div>`;
      }).join('')}
    </section>
  `).join('') : '';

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
    </section>` : '';

  const printBtn = itensCalc ? `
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

  const papelLabel = state.somenteLeitura ? '👁 Visualizador (só leitura)'
    : state.souOrganizador ? '👑 Organizador (edita tudo, cria eventos)'
    : '✏️ Colaborador (edita este evento)';

  const loginOrganizadorHTML = state.souOrganizador ? `
    <p style="font-size:0.75rem;color:#7a6d60;margin:10px 0 0;">Logado como organizador (${esc(firebase.auth().currentUser && firebase.auth().currentUser.email || '')}) · <button class="link-btn" onclick="sairDoLoginOrganizador()">sair</button></p>
  ` : `
    <p style="font-size:0.75rem;color:#7a6d60;margin:10px 0 0;">É você quem organiza? <button class="link-btn" onclick="iniciarLoginOrganizador()">Entrar como organizador</button> (confirmamos por e-mail)</p>
  `;

  const shareHTML = `
    <section class="card no-print">
      <div class="sec-title disp">🔗 COLABORAR ONLINE</div>
      <p style="font-size:0.75rem;color:var(--flame);margin-top:-6px;font-weight:700;">${papelLabel}</p>
      ${state.eventoId ? `
        ${statusLabel ? `<p style="font-size:0.8125rem;color:var(--muted);margin-top:-4px;">${statusLabel}</p>` : ''}
        <div class="row">
          <input type="text" readonly value="${esc(linkAtual())}" style="flex:1 1 220px;" onclick="this.select()">
          <button class="btn-primary" onclick="copiarLink()">Copiar link</button>
        </div>
        ${!state.somenteLeitura ? `
        <div class="row" style="margin-top:8px;">
          <button class="btn-ghost" style="flex:1 1 auto;" onclick="copiarLinkVisualizacao()">👁 Copiar link só p/ visualizar</button>
          <button class="btn-ghost" style="flex:1 1 auto;" onclick="enviarRelatorioWhatsApp()">📲 Enviar relatório no WhatsApp</button>
        </div>
        <p style="font-size:0.75rem;color:#7a6d60;margin:8px 0 0;">Quem abrir este link edita junto com você. O link "só visualizar" mostra tudo sem deixar mexer em nada — bom pra compartilhar mais largamente.</p>
        ${state.souOrganizador ? `<button class="btn-ghost" style="width:100%;margin-top:8px;" onclick="iniciarNovoEvento()">🆕 Iniciar um evento novo do zero</button>` : ''}
        ` : `<p style="font-size:0.75rem;color:#7a6d60;margin:8px 0 0;">Você está no modo visualização — dá pra ver tudo em tempo real, mas não editar.</p>`}
      ` : `
        ${state.souOrganizador ? `
        <p style="font-size:0.8125rem;color:var(--muted);margin-top:-6px;">Gere um link para outras pessoas colaborarem com você em tempo real, de qualquer aparelho.</p>
        <button class="btn-flame" onclick="criarLinkCompartilhavel()">Gerar link colaborativo</button>
        ` : `<p style="font-size:0.8125rem;color:var(--muted);margin-top:-6px;">Só o organizador pode criar um evento novo. Se é você, entre como organizador abaixo; se não, peça o link pra ele.</p>`}
      `}
      ${loginOrganizadorHTML}
    </section>
  `;

  document.getElementById('app').innerHTML = `
    <div class="hero">
      <div class="hero-inner">
        <div class="eyebrow disp">🔥 ${state.eventoId ? (state.somenteLeitura?'VISUALIZANDO':'ONLINE') : 'OFFLINE'} · CHURRASCO COLETIVO</div>
        <h1 class="disp">QUEM VEM, TRAZ.</h1>
        <p>Liste os convidados, feche a lista e divida cada item entre quem quiser colaborar. Funciona sem internet.</p>
        <button class="settings-toggle no-print ${state.settingsOpen?'open':''}" onclick="toggleSettings()">
          🎨 Tema e fonte <span class="chev">▾</span>
        </button>
        <div class="settings-bar no-print ${state.settingsOpen?'open':''}">
          <div class="settings-group">
            <span class="settings-label">Tema</span>
            <button class="swatch swatch-brasa ${state.tema==='brasa'?'active':''}" title="Brasa" onclick="setTema('brasa')"></button>
            <button class="swatch swatch-oliva ${state.tema==='oliva'?'active':''}" title="Oliva" onclick="setTema('oliva')"></button>
            <button class="swatch swatch-noite ${state.tema==='noite'?'active':''}" title="Noite" onclick="setTema('noite')"></button>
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
      </div>
    </div>
    <div class="wrap">
      ${state.savedAt ? `
      <div class="save-status no-print">
        <span>💾 Rascunho salvo neste aparelho ${tempoRelativo(state.savedAt)} · ${expiraEm(state.savedAt)}</span>
        <button class="link-btn" onclick="recomecar()">Começar do zero</button>
      </div>` : ''}
      ${shareHTML}
      ${!state.somenteLeitura ? `
      <div class="no-print" style="display:flex;flex-wrap:wrap;gap:8px;margin:0 0 14px;">
        <button class="btn-ghost" style="flex:1 1 auto;padding:8px;font-size:0.75rem;" onclick="baixarBackup()" ${state.convidados.length===0?'disabled':''}>⬇️ Baixar backup</button>
        <button class="btn-ghost" style="flex:1 1 auto;padding:8px;font-size:0.75rem;" onclick="abrirRestaurarBackup()">⬆️ Restaurar backup</button>
        <input type="file" id="input-backup" accept="application/json" style="display:none;" onchange="restaurarBackup(this)">
      </div>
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

      <section class="card no-print">
        <div class="sec-title disp">📋 ADICIONAR VÁRIOS DE UMA VEZ</div>
        <p style="font-size:0.8125rem;color:var(--muted);margin-top:-6px;">
          Cole uma lista numerada com seções "Adultos / Adolescentes / Crianças", ou uma lista simples separada por vírgula.
        </p>
        <textarea rows="6" placeholder="Cole aqui a lista..." style="width:100%;background:var(--bg);border:1px solid rgba(245,237,228,.15);border-radius:8px;color:var(--text);padding:10px;font-size:0.8125rem;"
          oninput="state.bulkText=this.value">${esc(state.bulkText)}</textarea>
        <div class="row" style="margin-top:8px;">
          <span style="font-size:0.8125rem;color:var(--muted);align-self:center;">Categoria padrão (se não houver seção no texto):</span>
          <select onchange="state.bulkCategoria=this.value">
            ${Object.entries(TIPOS).map(([k,v])=>`<option value="${k}" ${state.bulkCategoria===k?'selected':''}>${v.label}</option>`).join('')}
          </select>
          <button class="btn-primary" onclick="processarListaColada()">Processar lista</button>
        </div>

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
        <div class="sec-title disp">👥 CONVIDADOS</div>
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
      ${listaHTML}
      ${printBtn}

      <div style="margin-top:32px;padding-top:16px;border-top:1px solid var(--line);text-align:center;font-size:0.75rem;color:var(--muted);">
        Organizado por <b style="color:var(--text);">${esc(ORGANIZADOR.nome)}</b> · ${esc(ORGANIZADOR.telefone)}
        <div style="margin-top:4px;color:#7a6d60;">Churrasco Coletivo · ${APP_VERSION}</div>
      </div>
    </div>
  `;
  persistir();
}

aplicarTema();
aplicarFonte();
if(!lerParamsURL().evento){
  restaurarEstado(); // só restaura o rascunho local se não estiver entrando num evento compartilhado
}
render();
iniciarFirebase();
window.addEventListener('beforeunload', persistir);
document.addEventListener('visibilitychange', ()=>{ if(document.visibilityState==='hidden') persistir(); });
