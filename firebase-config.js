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

