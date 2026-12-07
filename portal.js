// ===================== PORTAL (login, aprovação, painel) =====================
// Só entra em ação quando NÃO há "?evento=" na URL — quem abre um link de
// evento direto continua indo direto pro app.js, sem passar por aqui.

let portalState = {
  carregando: true,
  usuario: null,          // {uid, email, nome}
  ehAdmin: false,
  perfil: null,           // conteúdo de /usuarios/{uid}
  modoAuth: 'entrar',     // 'entrar' | 'criarConta'
  formEmail: '', formSenha: '', formNome: '', erroAuth: '',
  usuariosPendentes: [],
  todosUsuarios: [],
  meusEventosLista: [],
  todosEventosAdmin: [],
  novoEventoNome: '', novoEventoData: '',
  mensagem: ''
};

function escPortal(s){
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

function iniciarPortal(){
  const p = lerParamsURL();
  if(p.evento || p.l) return; // quem tem link de evento ou de convite não passa pelo portal
  if(typeof firebase === 'undefined' || typeof db === 'undefined'){
    document.getElementById('app').innerHTML = '<div class="wrap"><p style="padding:60px 0;text-align:center;color:var(--muted)">Firebase não carregado — confira sua conexão.</p></div>';
    return;
  }

  firebase.auth().onAuthStateChanged(user=>{
    if(!user || user.isAnonymous){
      portalState.carregando = false;
      portalState.usuario = null;
      renderPortal();
      return;
    }

    portalState.usuario = { uid:user.uid, email:user.email, nome: user.displayName || (user.email||'').split('@')[0] };
    portalState.ehAdmin = user.email === ORGANIZADOR_EMAIL;

    if(portalState.ehAdmin){
      portalState.carregando = false;
      escutarPainelAdmin();
      renderPortal();
    } else {
      garantirPerfilUsuario(user).then(()=>{
        escutarMeuPerfil(user.uid);
        escutarMeusEventos(user.uid);
      });
    }
  });
}

function garantirPerfilUsuario(user){
  const ref = db.ref('usuarios/' + user.uid);
  return ref.once('value').then(snap=>{
    if(!snap.exists()){
      return ref.update({
        email: user.email,
        nome: user.displayName || (user.email||'').split('@')[0],
        criadoEm: Date.now()
      });
    }
  });
}

function escutarMeuPerfil(uid){
  db.ref('usuarios/' + uid).on('value', snap=>{
    portalState.perfil = snap.val() || {};
    portalState.carregando = false;
    renderPortal();
  });
}

function escutarMeusEventos(uid){
  db.ref('meusEventos/' + uid).on('value', snap=>{
    const dados = snap.val() || {};
    const lista = Object.entries(dados).map(([id, v]) => ({ id, ...v }));
    limparEventosVencidosDaLista(lista, uid);
    portalState.meusEventosLista = lista;
    renderPortal();
  });
}

function escutarPainelAdmin(){
  db.ref('usuarios').on('value', snap=>{
    const dados = snap.val() || {};
    const todos = Object.entries(dados).map(([uid, v]) => ({ uid, ...v }));
    portalState.usuariosPendentes = todos.filter(u => !u.aprovado && !u.recusado && !u.suspenso);
    portalState.todosUsuarios = todos;
    renderPortal();
  });
  db.ref('todosEventos').on('value', snap=>{
    const dados = snap.val() || {};
    const lista = Object.entries(dados).map(([id, v]) => ({ id, ...v }));
    limparEventosVencidosDaLista(lista, null);
    portalState.todosEventosAdmin = lista;
    renderPortal();
  });
}

// ---- limpeza "preguiçosa" de eventos vencidos (1 dia após a data do evento) ----
// Sem Cloud Functions (que exigiriam plano pago) não dá pra ter um cron de verdade;
// então checamos sempre que o dono ou o admin abrem a lista de eventos.
function limparEventosVencidosDaLista(lista, uidForcado){
  const AGORA = Date.now();
  const UM_DIA = 24 * 60 * 60 * 1000;
  lista.forEach(ev=>{
    if(!ev.dataEvento) return;
    const vencimento = new Date(ev.dataEvento + 'T00:00:00').getTime() + UM_DIA;
    if(AGORA > vencimento){
      excluirEventoPortal(ev.id, ev.donoUid || uidForcado, {silencioso:true, linkEdicaoId: ev.linkEdicaoId, linkVisualizacaoId: ev.linkVisualizacaoId});
    }
  });
}

function excluirEventoPortal(eventoId, donoUid, opts){
  opts = opts || {};
  const passo1 = {};
  passo1['eventos/' + eventoId + '/dados'] = null;
  passo1['todosEventos/' + eventoId] = null;
  if(donoUid) passo1['meusEventos/' + donoUid + '/' + eventoId] = null;
  if(opts.linkEdicaoId) passo1['links/' + opts.linkEdicaoId] = null;
  if(opts.linkVisualizacaoId) passo1['links/' + opts.linkVisualizacaoId] = null;
  return db.ref().update(passo1).then(()=>{
    return db.ref('eventos/' + eventoId + '/meta').remove();
  }).catch(err=>{
    console.warn('Falha ao excluir evento', err);
    if(!opts.silencioso) alert('Não foi possível excluir o evento: ' + err.message + '\n\nConfira se as regras do Realtime Database publicadas são as mais recentes.');
    throw err;
  });
}

// ---- autenticação ----
function loginGoogle(){
  portalState.erroAuth = '';
  const provider = new firebase.auth.GoogleAuthProvider();
  firebase.auth().signInWithPopup(provider).catch(err=>{
    portalState.erroAuth = traduzErroAuth(err);
    renderPortal();
  });
}
function entrarComEmailSenha(){
  portalState.erroAuth = '';
  firebase.auth().signInWithEmailAndPassword(portalState.formEmail, portalState.formSenha).catch(err=>{
    portalState.erroAuth = traduzErroAuth(err);
    renderPortal();
  });
}
function criarContaEmailSenha(){
  portalState.erroAuth = '';
  const nomeLimpo = (typeof EventoSecurity !== 'undefined')
    ? EventoSecurity.sanitizeText(portalState.formNome, 80)
    : portalState.formNome.trim();
  if(!nomeLimpo){ portalState.erroAuth = 'Digite um nome válido.'; renderPortal(); return; }
  let emailLimpo = portalState.formEmail.trim();
  if (typeof EventoSecurity !== 'undefined') {
    const emailCheck = EventoSecurity.sanitizeEmail(emailLimpo);
    if (!emailCheck.valid) { portalState.erroAuth = emailCheck.error; renderPortal(); return; }
    emailLimpo = emailCheck.value;
  }
  portalState.formNome = nomeLimpo;
  portalState.formEmail = emailLimpo;
  firebase.auth().createUserWithEmailAndPassword(emailLimpo, portalState.formSenha).then(cred=>{
    return cred.user.updateProfile({ displayName: nomeLimpo });
  }).then(()=>{
    notificarAdminPorEmail();
  }).catch(err=>{
    portalState.erroAuth = traduzErroAuth(err);
    renderPortal();
  });
}
function recuperarSenha(){
  if(!portalState.formEmail){ portalState.erroAuth = 'Digite seu e-mail acima primeiro.'; renderPortal(); return; }
  firebase.auth().sendPasswordResetEmail(portalState.formEmail).then(()=>{
    alert('Enviamos um link pra redefinir a senha no e-mail informado.');
  }).catch(err=>{ portalState.erroAuth = traduzErroAuth(err); renderPortal(); });
}
function logoutPortal(){
  firebase.auth().signOut().then(()=>{
    portalState.usuario = null;
    portalState.perfil = null;
    portalState.ehAdmin = false;
    portalState.carregando = false;
    renderPortal();
  });
}
function traduzErroAuth(err){
  const map = {
    'auth/invalid-email': 'E-mail inválido.',
    'auth/user-not-found': 'Não existe conta com esse e-mail.',
    'auth/wrong-password': 'Senha incorreta.',
    'auth/invalid-credential': 'E-mail ou senha incorretos.',
    'auth/email-already-in-use': 'Já existe conta com esse e-mail — tente entrar.',
    'auth/weak-password': 'Senha muito curta (mínimo 6 caracteres).',
    'auth/popup-closed-by-user': 'Login cancelado.'
  };
  return map[err.code] || ('Erro: ' + err.message);
}

function notificarAdminPorEmail(){
  const rawEmail = portalState.formEmail || (firebase.auth().currentUser && firebase.auth().currentUser.email) || '';
  const rawNome = portalState.formNome || (firebase.auth().currentUser && firebase.auth().currentUser.displayName) || '';
  const email = (typeof EventoSecurity !== 'undefined' && EventoSecurity.sanitizeEmail(rawEmail).valid)
    ? EventoSecurity.sanitizeEmail(rawEmail).value
    : rawEmail.trim();
  const nome = (typeof EventoSecurity !== 'undefined')
    ? EventoSecurity.sanitizeText(rawNome, 80)
    : rawNome.trim();
  const btn = document.getElementById('btn-notificar-admin');

  const emailjsConfigurado = typeof emailjs !== 'undefined'
    && typeof EMAILJS_SERVICE_ID !== 'undefined' && EMAILJS_SERVICE_ID !== 'COLE_AQUI'
    && typeof EMAILJS_TEMPLATE_ID !== 'undefined' && EMAILJS_TEMPLATE_ID !== 'COLE_AQUI';

  if(!emailjsConfigurado){
    // Ainda não configuramos o envio automático — usa o jeito antigo (abre o e-mail) como reserva.
    const assunto = encodeURIComponent('Solicitação de acesso — Evento Colaborativo');
    const corpo = encodeURIComponent(`Olá! Quero acesso pra criar eventos no Evento Colaborativo.\n\nMeu nome: ${nome}\nMeu e-mail de login: ${email}\n\nPode aprovar meu acesso?`);
    window.open(`mailto:${ORGANIZADOR_EMAIL}?subject=${assunto}&body=${corpo}`, '_blank');
    return;
  }

  if(btn){ btn.disabled = true; btn.textContent = 'Enviando...'; }
  emailjs.send(EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, {
    from_name: nome || '(sem nome)',
    from_email: email,
    message: `Nova solicitação de acesso ao Evento Colaborativo.\n\nNome: ${nome}\nE-mail de login: ${email}`
  }).then(()=>{
    alert('Prontinho! O organizador foi avisado por e-mail — não precisa fazer mais nada.');
    if(btn){ btn.disabled = false; btn.textContent = '📧 Avisar o organizador por e-mail'; }
  }).catch(err=>{
    console.warn('Falha ao enviar pelo EmailJS', err);
    alert('Não consegui enviar automaticamente agora. Tente de novo em instantes, ou avise o organizador direto: ' + ORGANIZADOR.telefone);
    if(btn){ btn.disabled = false; btn.textContent = '📧 Avisar o organizador por e-mail'; }
  });
}

// ---- ações do administrador ----
function aprovarUsuario(uid){ db.ref('usuarios/' + uid + '/aprovado').set(true); }
function recusarUsuario(uid){ db.ref('usuarios/' + uid + '/recusado').set(true); }
function suspenderUsuario(uid){
  if(!confirm('Suspender o acesso desta pessoa? Ela não vai conseguir criar nem editar eventos até você reativar. Os eventos que ela já criou continuam existindo normalmente.')) return;
  db.ref('usuarios/' + uid + '/suspenso').set(true);
}
function reativarUsuario(uid){
  db.ref('usuarios/' + uid).update({ suspenso: false, recusado: false, aprovado: true });
}
function excluirUsuario(uid, nome){
  if(!confirm(`Excluir o cadastro de ${nome || 'esta pessoa'}? Isso remove o acesso dela ao app, mas não apaga a conta de login (e-mail/Google) nem os eventos que ela já criou.\n\nSe quiser bloquear o login dela por completo, use o Firebase Console > Authentication > Users.`)) return;
  db.ref('usuarios/' + uid).remove().catch(err=>{
    alert('Não foi possível excluir: ' + err.message);
  });
}

// ---- eventos (usuário aprovado ou admin) ----
function criarEventoNovo(){
  const nome = (typeof EventoSecurity !== 'undefined')
    ? EventoSecurity.sanitizeText(portalState.novoEventoNome, 120)
    : (portalState.novoEventoNome || '').trim();
  let data = portalState.novoEventoData;
  if(!nome){ portalState.mensagem = 'Dê um nome válido pro evento (ex: Churrasco do Ano Novo).'; renderPortal(); return; }
  if (typeof EventoSecurity !== 'undefined') {
    const checkData = EventoSecurity.sanitizeDateISO(data);
    if(!checkData.valid){ portalState.mensagem = checkData.error; renderPortal(); return; }
    data = checkData.value;
  } else if(!data){
    portalState.mensagem = 'Escolha a data em que o evento vai acontecer.'; renderPortal(); return;
  }
  const user = firebase.auth().currentUser;
  const id = gerarIdEvento();
  const linkEdicaoId = gerarIdEvento();
  const linkVisualizacaoId = gerarIdEvento();
  const meta = { donoUid: user.uid, donoEmail: user.email, nomeEvento: nome, dataEvento: data, criadoEm: Date.now() };
  const updates = {};
  updates['eventos/' + id + '/meta'] = meta;
  updates['meusEventos/' + user.uid + '/' + id] = { nomeEvento: nome, dataEvento: data, criadoEm: meta.criadoEm, linkEdicaoId, linkVisualizacaoId };
  updates['todosEventos/' + id] = { ...meta, linkEdicaoId, linkVisualizacaoId };
  updates['links/' + linkEdicaoId] = { eventoId: id, modo: 'editar' };
  updates['links/' + linkVisualizacaoId] = { eventoId: id, modo: 'ver' };
  db.ref().update(updates).then(()=>{
    location.href = location.pathname + '?evento=' + id;
  }).catch(err=>{
    portalState.mensagem = 'Não foi possível criar: ' + err.message;
    renderPortal();
  });
}
function abrirEvento(id){ location.href = location.pathname + '?evento=' + id; }
function copiarLinkPortal(linkId){
  if(!linkId){ alert('Esse link ainda não foi gerado — abra o evento uma vez pra criar os links.'); return; }
  const url = location.origin + location.pathname + '?l=' + linkId;
  navigator.clipboard.writeText(url).then(()=> alert('Link copiado!')).catch(()=> prompt('Copie:', url));
}
function excluirMeuEvento(id, linkEdicaoId, linkVisualizacaoId){
  if(!confirm('Excluir este evento agora? Não dá pra desfazer.')) return;
  excluirEventoPortal(id, firebase.auth().currentUser.uid, {linkEdicaoId, linkVisualizacaoId}).catch(()=>{});
}
function excluirEventoAdminPortal(id, donoUid, linkEdicaoId, linkVisualizacaoId){
  if(!confirm('Excluir este evento agora (como admin)? Não dá pra desfazer.')) return;
  excluirEventoPortal(id, donoUid, {linkEdicaoId, linkVisualizacaoId}).catch(()=>{});
}

function reivindicarLink(){
  const bruto = (document.getElementById('input-reivindicar-link').value || '').trim();
  if(!bruto){ alert('Cole o link ou o código que você recebeu.'); return; }
  const id = (typeof EventoSecurity !== 'undefined')
    ? EventoSecurity.extractSafeLinkId(bruto)
    : bruto.replace(/[^a-zA-Z0-9_-]/g,'');
  if(!id){ alert('Não consegui reconhecer esse link/código. Confira e tente de novo.'); return; }
  location.href = location.pathname + '?l=' + id;
}

// ---- telas ----
function renderPortal(){
  const app = document.getElementById('app');
  if(portalState.carregando){
    app.innerHTML = '<div class="wrap"><p style="padding:60px 0;text-align:center;color:var(--muted)">Carregando…</p></div>';
    return;
  }
  if(!portalState.usuario){ app.innerHTML = telaLogin(); return; }
  if(portalState.ehAdmin){ app.innerHTML = telaAdmin(); return; }
  if(!portalState.perfil || !portalState.perfil.aprovado || portalState.perfil.suspenso){ app.innerHTML = telaAguardando(); return; }
  app.innerHTML = telaDashboard();
}

function telaLogin(){
  return `
    <div class="hero"><div class="hero-inner">
      <div class="eyebrow disp">🔥 EVENTO COLABORATIVO</div>
      <h1 class="disp">${portalState.modoAuth === 'criarConta' ? 'Criar conta' : 'Entrar'}</h1>
      <p>Organize um churrasco em grupo, com convidados colaborando em tempo real.</p>
      ${temaPickerHTML()}
    </div></div>
    <div class="wrap">
      <button class="btn-flame no-print" style="margin-top:6px;" onclick="iniciarDemonstracao()">🎬 Ver demonstração (sem precisar de conta)</button>
      <p style="text-align:center;font-size:0.75rem;color:#7a6d60;margin:6px 0 18px;">Mexa no app com dados de exemplo — nada é salvo, é só pra você conhecer.</p>

      <section class="card">
        <div class="auth-tabs">
          <button class="auth-tab ${portalState.modoAuth==='entrar'?'active':''}" onclick="portalState.modoAuth='entrar';portalState.erroAuth='';renderPortal()">Entrar</button>
          <button class="auth-tab ${portalState.modoAuth==='criarConta'?'active':''}" onclick="portalState.modoAuth='criarConta';portalState.erroAuth='';renderPortal()">Criar conta</button>
        </div>

        <button class="btn-flame" style="background:#fff;color:#333;" onclick="loginGoogle()">🔵 Continuar com Google</button>
        <div style="text-align:center;color:var(--muted);font-size:0.75rem;margin:14px 0;">ou com e-mail</div>

        ${portalState.modoAuth === 'criarConta' ? `
          <div class="field-group">
            <label class="field-label">Seu nome</label>
            <input type="text" placeholder="Como devemos te chamar" value="${escPortal(portalState.formNome)}" style="width:100%;" oninput="portalState.formNome=this.value">
          </div>
        ` : ''}
        <div class="field-group">
          <label class="field-label">E-mail</label>
          <input type="email" placeholder="seu@email.com" value="${escPortal(portalState.formEmail)}" style="width:100%;" oninput="portalState.formEmail=this.value">
        </div>
        <div class="field-group">
          <label class="field-label">Senha</label>
          <input type="password" placeholder="Sua senha" value="${escPortal(portalState.formSenha)}" style="width:100%;" oninput="portalState.formSenha=this.value">
        </div>
        ${portalState.erroAuth ? `<p style="color:var(--bad);font-size:0.8125rem;">${escPortal(portalState.erroAuth)}</p>` : ''}
        ${portalState.modoAuth === 'criarConta' ? `
          <button class="btn-primary" style="width:100%;" onclick="criarContaEmailSenha()">Criar conta e pedir acesso</button>
        ` : `
          <button class="btn-primary" style="width:100%;" onclick="entrarComEmailSenha()">Entrar</button>
          <p style="font-size:0.8125rem;margin-top:10px;text-align:center;">
            <button class="link-btn" onclick="recuperarSenha()">Esqueci a senha</button>
          </p>
        `}
      </section>

      <div class="claim-box no-print">
        <span class="settings-label">📎 Recebeu um convite?</span>
        <p style="font-size:0.8125rem;color:var(--muted);margin:6px 0 10px;">Cole aqui o link ou o código que te mandaram — não precisa entrar com conta pra isso.</p>
        <div class="row">
          <input type="text" id="input-reivindicar-link" placeholder="Cole o link ou código do evento" style="flex:1 1 180px;" onkeydown="if(event.key==='Enter')reivindicarLink()">
          <button class="btn-primary" onclick="reivindicarLink()">Abrir evento</button>
        </div>
      </div>

      <a href="demonstracao.html" target="_blank" rel="noopener" class="no-print" style="display:flex;align-items:center;justify-content:center;gap:8px;background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:12px 16px;margin-top:16px;text-decoration:none;color:var(--text);font-weight:700;font-size:0.875rem;">
        🎬 Ver demonstração em vídeo →
      </a>

      <div class="feature-grid">
        <div class="feature-card">
          <span class="feature-icon">🤝</span>
          <div class="feature-title">Colabore em tempo real</div>
          <div class="feature-desc">Convide quem quiser — cada contribuição aparece na hora, no celular de todo mundo.</div>
        </div>
        <div class="feature-card">
          <span class="feature-icon">🔐</span>
          <div class="feature-title">Você controla o acesso</div>
          <div class="feature-desc">Um link pra quem vai editar, outro só pra quem quer acompanhar — sem bagunça na lista.</div>
        </div>
        <div class="feature-card">
          <span class="feature-icon">📲</span>
          <div class="feature-title">Direto no WhatsApp</div>
          <div class="feature-desc">Mande o link do evento ou o relatório pronto sem sair da conversa do grupo.</div>
        </div>
        <div class="feature-card">
          <span class="feature-icon">🗓️</span>
          <div class="feature-title">Some sozinho depois</div>
          <div class="feature-desc">Marque a data do evento — ele se apaga automaticamente no dia seguinte, sem lixo acumulado.</div>
        </div>
      </div>
    </div>
  `;
}

function telaAguardando(){
  const suspenso = portalState.perfil && portalState.perfil.suspenso;
  const recusado = portalState.perfil && portalState.perfil.recusado;
  return `
    <div class="hero"><div class="hero-inner">
      <div class="eyebrow disp">🔥 EVENTO COLABORATIVO</div>
      <h1 class="disp">${suspenso ? 'Acesso suspenso' : 'Aguardando aprovação'}</h1>
    </div></div>
    <div class="wrap">
      <section class="card">
        ${suspenso ? `
          <p>Seu acesso foi suspenso temporariamente por ${escPortal(ORGANIZADOR.nome)}. Fale com ele(a) se quiser entender o motivo.</p>
        ` : recusado ? `
          <p>Seu acesso não foi aprovado. Fale com ${escPortal(ORGANIZADOR.nome)} se achar que foi engano.</p>
        ` : `
          <p>Sua conta (<b>${escPortal(portalState.usuario.email)}</b>) foi criada, mas só quem organiza pode liberar a criação de eventos.</p>
          <button id="btn-notificar-admin" class="btn-flame" onclick="notificarAdminPorEmail()">📧 Avisar o organizador por e-mail</button>
          <p style="font-size:0.8125rem;color:var(--muted);margin-top:10px;">Assim que for aprovado(a), esta página libera sozinha — pode deixar aberta ou voltar depois.</p>
        `}
        <button class="btn-ghost" style="width:100%;margin-top:14px;" onclick="logoutPortal()">Sair</button>
      </section>
    </div>
  `;
}

function cardCriarEvento(){
  return `
      <section class="card">
        <div class="sec-title disp">🆕 CRIAR EVENTO</div>
        <input type="text" placeholder="Nome do evento (ex: Churrasco de aniversário)" value="${escPortal(portalState.novoEventoNome)}" style="width:100%;margin-bottom:8px;" oninput="portalState.novoEventoNome=this.value">
        <input type="date" value="${escPortal(portalState.novoEventoData)}" style="width:100%;margin-bottom:8px;" oninput="portalState.novoEventoData=this.value">
        ${portalState.mensagem ? `<p style="color:var(--bad);font-size:0.8125rem;">${escPortal(portalState.mensagem)}</p>` : ''}
        <button class="btn-flame" onclick="criarEventoNovo()">Criar evento</button>
      </section>
  `;
}

function telaDashboard(){
  const eventos = portalState.meusEventosLista.slice().sort((a,b)=> (a.dataEvento||'').localeCompare(b.dataEvento||''));
  return `
    <div class="hero"><div class="hero-inner">
      <div class="eyebrow disp">🔥 EVENTO COLABORATIVO</div>
      <h1 class="disp">Olá, ${escPortal(portalState.usuario.nome)}</h1>
      <p>Seus eventos ficam guardados aqui — cada um some sozinho 1 dia depois da data marcada.</p>
      ${temaPickerHTML()}
    </div></div>
    <div class="wrap">
      ${cardCriarEvento()}

      <section class="card">
        <div class="sec-title disp">📋 MEUS EVENTOS</div>
        ${eventos.length === 0 ? `<p style="color:var(--muted);font-size:0.875rem;">Nenhum evento ainda.</p>` : eventos.map(ev => `
          <div class="item-row">
            <div class="item-head">
              <div>
                <div style="font-weight:700;">${escPortal(ev.nomeEvento)}</div>
                <div style="font-size:0.8125rem;color:var(--muted);">📅 ${escPortal(ev.dataEvento)} · some no dia seguinte</div>
              </div>
            </div>
            <div class="row" style="margin-top:8px;">
              <button class="btn-primary" onclick="abrirEvento('${ev.id}')">Abrir / editar</button>
              <button class="btn-ghost" onclick="copiarLinkPortal('${ev.linkEdicaoId||''}')">Copiar link colaborar</button>
              <button class="btn-ghost" onclick="copiarLinkPortal('${ev.linkVisualizacaoId||''}')">Copiar link visualizar</button>
              <button class="btn-ghost" style="color:var(--bad);" onclick="excluirMeuEvento('${ev.id}','${ev.linkEdicaoId||''}','${ev.linkVisualizacaoId||''}')">Excluir agora</button>
            </div>
          </div>
        `).join('')}
      </section>
      <button class="btn-ghost" style="width:100%;" onclick="logoutPortal()">Sair</button>
    </div>
  `;
}

function telaAdmin(){
  const pendentes = portalState.usuariosPendentes;
  const outrosUsuarios = portalState.todosUsuarios.filter(u => u.aprovado || u.recusado || u.suspenso);
  const eventos = portalState.todosEventosAdmin.slice().sort((a,b)=> (a.dataEvento||'').localeCompare(b.dataEvento||''));
  return `
    <div class="hero"><div class="hero-inner">
      <div class="eyebrow disp">🔥 EVENTO COLABORATIVO · 👑 ADMIN</div>
      <h1 class="disp">Painel do organizador</h1>
    </div></div>
    <div class="wrap">
      <section class="card">
        <div class="sec-title disp">⏳ PEDIDOS DE ACESSO</div>
        ${pendentes.length === 0 ? `<p style="color:var(--muted);font-size:0.875rem;">Nenhum pedido pendente.</p>` : pendentes.map(u => `
          <div class="item-row">
            <div><b>${escPortal(u.nome || '(sem nome)')}</b><br><span style="color:var(--muted);font-size:0.8125rem;">${escPortal(u.email)}</span></div>
            <div class="row" style="margin-top:8px;">
              <button class="btn-primary" onclick="aprovarUsuario('${u.uid}')">✅ Aprovar</button>
              <button class="btn-ghost" style="color:var(--bad);" onclick="recusarUsuario('${u.uid}')">Recusar</button>
            </div>
          </div>
        `).join('')}
      </section>

      ${cardCriarEvento()}

      <section class="card">
        <div class="sec-title disp">👥 GERENCIAR USUÁRIOS</div>
        ${outrosUsuarios.length === 0 ? `<p style="color:var(--muted);font-size:0.875rem;">Ninguém aprovado ainda.</p>` : outrosUsuarios.map(u => {
          const statusLabel = u.suspenso ? '⏸ Suspenso' : u.recusado ? '🚫 Recusado' : '✅ Ativo';
          const statusColor = u.suspenso ? 'var(--flame)' : u.recusado ? 'var(--bad)' : 'var(--ok)';
          return `
          <div class="item-row">
            <div>
              <b>${escPortal(u.nome || '(sem nome)')}</b>
              <span style="color:${statusColor};font-size:0.75rem;font-weight:700;margin-left:6px;">${statusLabel}</span>
              <br><span style="color:var(--muted);font-size:0.8125rem;">${escPortal(u.email)}</span>
            </div>
            <div class="row" style="margin-top:8px;">
              ${(u.suspenso || u.recusado) ? `<button class="btn-primary" onclick="reativarUsuario('${u.uid}')">▶️ Reativar</button>` : `<button class="btn-ghost" onclick="suspenderUsuario('${u.uid}')">⏸ Suspender</button>`}
              <button class="btn-ghost" style="color:var(--bad);" onclick="excluirUsuario('${u.uid}','${escPortal(u.nome||u.email)}')">🗑 Excluir cadastro</button>
            </div>
          </div>`;
        }).join('')}
        <p style="font-size:0.75rem;color:#7a6d60;margin-top:10px;">"Excluir cadastro" tira o acesso da pessoa ao app, mas não apaga a conta de login dela nem os eventos que já criou. Pra bloquear o login por completo, use o Firebase Console → Authentication.</p>
      </section>

      <section class="card">
        <div class="sec-title disp">📢 NOTIFICAR USUÁRIOS SOBRE NOVIDADE</div>
        <p style="font-size:0.8125rem;color:var(--muted);margin-top:-4px;">
          Envie um aviso sobre a versão atual (<b>${typeof APP_VERSION !== 'undefined' ? APP_VERSION : 'v0.25'}</b>) para os organizadores ativos.
        </p>
        <textarea id="admin-novidade-msg" rows="3" style="width:100%;background:var(--bg);border:1px solid rgba(245,237,228,.15);border-radius:8px;color:var(--text);padding:10px;font-size:0.8125rem;">${escPortal(typeof APP_NOVIDADE_TEXTO !== 'undefined' ? APP_NOVIDADE_TEXTO : 'Novidade no Evento Colaborativo: importação inteligente de listas do WhatsApp!')}</textarea>
        <div class="row" style="margin-top:8px;align-items:center;">
          <button type="button" id="btn-notificar-usuarios" class="btn-primary" onclick="notificarUsuariosNovidade()">📧 Avisar usuários aprovados</button>
          <span style="font-size:0.75rem;color:var(--muted);">${outrosUsuarios.filter(u => u.aprovado && !u.suspenso && !u.recusado && u.email).length} destinatário(s) ativo(s)</span>
        </div>
      </section>

      <section class="card">
        <div class="sec-title disp">📋 TODOS OS EVENTOS</div>
        ${eventos.length === 0 ? `<p style="color:var(--muted);font-size:0.875rem;">Nenhum evento criado ainda.</p>` : eventos.map(ev => `
          <div class="item-row">
            <div>
              <div style="font-weight:700;">${escPortal(ev.nomeEvento)}</div>
              <div style="font-size:0.8125rem;color:var(--muted);">${escPortal(ev.donoEmail)} · 📅 ${escPortal(ev.dataEvento)}</div>
            </div>
            <div class="row" style="margin-top:8px;">
              <button class="btn-primary" onclick="abrirEvento('${ev.id}')">Abrir</button>
              <button class="btn-ghost" onclick="copiarLinkPortal('${ev.linkEdicaoId||''}')">Copiar link colaborar</button>
              <button class="btn-ghost" onclick="copiarLinkPortal('${ev.linkVisualizacaoId||''}')">Copiar link visualizar</button>
              <button class="btn-ghost" style="color:var(--bad);" onclick="excluirEventoAdminPortal('${ev.id}','${ev.donoUid}','${ev.linkEdicaoId||''}','${ev.linkVisualizacaoId||''}')">Excluir agora</button>
            </div>
          </div>
        `).join('')}
      </section>
      <button class="btn-ghost" style="width:100%;" onclick="logoutPortal()">Sair</button>
    </div>
  `;
}

async function notificarUsuariosNovidade(){
  const ativos = (portalState.todosUsuarios || []).filter(u => u.aprovado && !u.suspenso && !u.recusado && u.email);
  if (!ativos.length) {
    alert('Nenhum usuário aprovado com e-mail cadastrado para notificar.');
    return;
  }
  const campoMsg = document.getElementById('admin-novidade-msg');
  const rawMsg = campoMsg ? campoMsg.value : '';
  const msgLimpa = (typeof EventoSecurity !== 'undefined') ? EventoSecurity.sanitizeText(rawMsg, 500) : rawMsg.trim();
  if (!msgLimpa) {
    alert('Escreva a mensagem da novidade antes de enviar.');
    return;
  }

  const emailsValidos = ativos
    .map(u => {
      if (typeof EventoSecurity !== 'undefined') {
        const check = EventoSecurity.sanitizeEmail(u.email);
        return check.valid ? { email: check.value, nome: EventoSecurity.sanitizeText(u.nome || 'Organizador', 80) } : null;
      }
      return { email: u.email.trim(), nome: (u.nome || 'Organizador').trim() };
    })
    .filter(Boolean);

  if (!emailsValidos.length) {
    alert('Nenhum e-mail válido encontrado entre os usuários aprovados.');
    return;
  }

  const versaoAtual = (typeof APP_VERSION !== 'undefined') ? APP_VERSION : 'v0.25';
  const urlApp = window.location.origin + window.location.pathname;
  const temTemplateNovidades = typeof emailjs !== 'undefined'
    && typeof EMAILJS_SERVICE_ID !== 'undefined' && EMAILJS_SERVICE_ID !== 'COLE_AQUI'
    && typeof EMAILJS_NOVIDADES_TEMPLATE_ID !== 'undefined' && EMAILJS_NOVIDADES_TEMPLATE_ID !== 'COLE_AQUI';

  if (temTemplateNovidades) {
    if (!confirm('Enviar e-mail automático via EmailJS para ' + emailsValidos.length + ' usuário(s) aprovado(s)?')) return;
    const btn = document.getElementById('btn-notificar-usuarios');
    if (btn) { btn.disabled = true; btn.textContent = 'Enviando...'; }
    let enviados = 0;
    for (const dest of emailsValidos) {
      try {
        await emailjs.send(EMAILJS_SERVICE_ID, EMAILJS_NOVIDADES_TEMPLATE_ID, {
          to_email: dest.email,
          to_name: dest.nome,
          version: versaoAtual,
          message: msgLimpa + '\n\nAcesse o app: ' + urlApp
        });
        enviados++;
      } catch (e) {
        console.warn('Falha ao enviar novidade para ' + dest.email, e);
      }
    }
    if (btn) { btn.disabled = false; btn.textContent = '📧 Avisar usuários aprovados'; }
    alert('Concluído! ' + enviados + ' de ' + emailsValidos.length + ' e-mail(s) enviado(s).');
    return;
  }

  const bcc = encodeURIComponent(emailsValidos.map(d => d.email).join(','));
  const assunto = encodeURIComponent('Novidade no Evento Colaborativo (' + versaoAtual + ')');
  const corpo = encodeURIComponent('Olá!\n\n' + msgLimpa + '\n\nAcesse agora: ' + urlApp + '\n\nAbraços,\n' + ORGANIZADOR.nome);
  window.open('mailto:' + ORGANIZADOR_EMAIL + '?bcc=' + bcc + '&subject=' + assunto + '&body=' + corpo, '_blank');
}

iniciarPortal();
