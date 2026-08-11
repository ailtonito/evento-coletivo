// Configuração do Firebase — projeto "churrasco-coletivo"
// Esses valores NÃO são segredos: é normal e seguro que fiquem visíveis no
// código do site. Quem protege os dados são as REGRAS do Realtime Database
// (veja database.rules.json / instruções de configuração), não esconder essa config.
const firebaseConfig = {
  apiKey: "AIzaSyCzo5NKfLLubMiPtn_5DJQ58mi9DhBp20A",
  authDomain: "churrasco-coletivo.firebaseapp.com",
  // ⚠️ SUBSTITUA pela URL do seu Realtime Database (ver passo 2 das instruções).
  // Formato: https://churrasco-coletivo-default-rtdb.<REGIAO>.firebasedatabase.app
  databaseURL: "https://churrasco-coletivo-default-rtdb.firebaseio.com",
  projectId: "churrasco-coletivo",
  storageBucket: "churrasco-coletivo.firebasestorage.app",
  messagingSenderId: "544284726197",
  appId: "1:544284726197:web:5bd8be24e65da4ad87bffc"
};

firebase.initializeApp(firebaseConfig);
const db = firebase.database();

// ⚠️ Troque pelo seu e-mail real. Precisa ser IDÊNTICO ao e-mail que você vai
// usar pra logar como administrador, e também ao que está em database.rules.json.
const ORGANIZADOR_EMAIL = 'ailtonito@gmail.com';

// EmailJS — manda o aviso de "pedido de acesso" pro seu e-mail sem precisar
// abrir cliente de e-mail. Crie uma conta grátis em emailjs.com (até 200
// e-mails/mês de graça) e cole os 3 valores abaixo. Enquanto não configurar,
// o app usa automaticamente o jeito antigo (abrir e-mail) como reserva.
const EMAILJS_PUBLIC_KEY = '3m0Q9jAlXCwChKSPu';
const EMAILJS_SERVICE_ID = 'service_b8a8qml';
const EMAILJS_TEMPLATE_ID = 'template_4gxhjpl';
if(typeof emailjs !== 'undefined' && EMAILJS_PUBLIC_KEY !== 'COLE_AQUI'){
  emailjs.init(EMAILJS_PUBLIC_KEY);
}

