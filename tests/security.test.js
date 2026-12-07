const test = require('node:test');
const assert = require('node:assert/strict');
const {
  sanitizeText,
  sanitizeFirebaseId,
  extractSafeLinkId,
  sanitizeDateISO,
  sanitizeEmail,
  sanitizeQuantity,
  validateConvidado,
  validateCustomItem,
  validateContribution,
  parseWhatsAppList
} = require('../src/security.js');

test('1. Deve bloquear XSS e caracteres perigosos preservando acentos, + e :', () => {
  const ataque = '<script>alert("xss")</script>2kg + 1 pacote às 14:00h (Sábado)';
  const limpo = sanitizeText(ataque);

  assert.equal(limpo.includes('<'), false);
  assert.equal(limpo.includes('>'), false);
  assert.equal(limpo.includes('"'), false);
  assert.equal(limpo, 'scriptalert(xss)/script2kg + 1 pacote às 14:00h (Sábado)');
});

test('2. Deve bloquear Path Traversal nos parâmetros ?l= e ?evento= da URL', () => {
  assert.equal(sanitizeFirebaseId('abc123xyz9'), 'abc123xyz9');
  assert.equal(sanitizeFirebaseId('../usuarios'), '');
  assert.equal(sanitizeFirebaseId('evento/meta/donoUid'), '');
  assert.equal(sanitizeFirebaseId('<script>'), '');
});

test('3. Deve extrair com segurança o código de convite em reivindicarLink()', () => {
  assert.equal(
    extractSafeLinkId('https://ailtonito.github.io/evento-coletivo/?l=abc123xyz9'),
    'abc123xyz9'
  );
  assert.equal(extractSafeLinkId('?l=abc123xyz9'), 'abc123xyz9');
  assert.equal(extractSafeLinkId('abc123xyz9'), 'abc123xyz9');
  assert.equal(extractSafeLinkId('https://evil.com/?l=../../usuarios'), '');
  assert.equal(extractSafeLinkId('<script>alert(1)</script>'), '');
});

test('4. Deve validar datas ISO (YYYY-MM-DD) e rejeitar datas inexistentes', () => {
  const ok = sanitizeDateISO('2026-12-20');
  assert.equal(ok.valid, true);
  assert.equal(ok.value, '2026-12-20');

  assert.equal(sanitizeDateISO('2026-02-30').valid, false);
  assert.equal(sanitizeDateISO('20/12/2026').valid, false);
  assert.equal(sanitizeDateISO('').valid, false);
});

test('5. Deve validar e-mails para o EmailJS e bloquear Header Injection', () => {
  const ok = sanitizeEmail('  Ailtonito@Gmail.com ');
  assert.equal(ok.valid, true);
  assert.equal(ok.value, 'ailtonito@gmail.com');

  const crlf = sanitizeEmail("atacante@teste.com\nBcc: vitima@teste.com");
  assert.equal(crlf.valid, false);
});

test('6. Deve validar quantidades de itens e contribuições (vírgula BR e limites)', () => {
  const qtdBr = sanitizeQuantity('2,5');
  assert.equal(qtdBr.valid, true);
  assert.equal(qtdBr.value, 2.5);

  assert.equal(sanitizeQuantity(0).valid, false);
  assert.equal(sanitizeQuantity(-3).valid, false);
  assert.equal(sanitizeQuantity(NaN).valid, false);
  assert.equal(sanitizeQuantity(Infinity).valid, false);
});

test('7. Deve sanitizar convidado e normalizar tipo inválido para adulto', () => {
  const res = validateConvidado({ nome: '  <b>Carlos</b>  ', tipo: 'hacker' });
  assert.equal(res.valid, true);
  assert.equal(res.sanitized.nome, 'bCarlos/b');
  assert.equal(res.sanitized.tipo, 'adulto');
});

test('8. Deve validar item customizado completo antes de salvar no Realtime Database', () => {
  const ok = validateCustomItem({
    nome: 'Costela Janela',
    unidade: 'kg',
    qtd: '4,5',
    categoria: 'Carnes'
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.sanitized.necessario, 4.5);

  const invalido = validateCustomItem({
    nome: '<>',
    unidade: 'kg',
    qtd: -1,
    categoria: 'Carnes'
  });
  assert.equal(invalido.valid, false);
  assert.equal(invalido.errors.length, 2);
});

test('9. Deve validar contribuição de convidado com observação sanitizada', () => {
  const ok = validateContribution({
    guestId: 1730000000,
    qtd: '1,5',
    obs: 'picanha + linguiça 14:00h <script>alert(1)</script>'
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.sanitized.qtd, 1.5);
  assert.equal(ok.sanitized.obs, 'picanha + linguiça 14:00h scriptalert(1)/script');
});

test('10. Deve interpretar lista real do WhatsApp com múltiplos formatos e grupos', () => {
  const listaNatal = `
NATAL NA CASA DA TIA VANESSA E TWO LÊ

Jessica - Sobremesa  de chocolate.

Jennifer - 2 pudins 2 mousses              Ana 2 cheste

Rafaela - Sobremesa e refrigerante 

Angela - Arroz de forno

Keli - 12 refrigerante

Hebert e fernanda- Sobre coxa ao forno e 1 mouse de maracuja

Darlene e Tia Lena 
salada de maionese e salpicão.

Tia Tina  CHESTER E  UM  PEDAÇO DE  PERNIL

Priscila  , Sandra  e Tom 

Lombo e Farofa e descartáveis  .
`;

  const parsed = parseWhatsAppList(listaNatal);
  assert.equal(parsed.length, 10, 'Deve extrair os 10 grupos/participantes ignorando o título');

  assert.deepEqual(parsed[0].convidados, ['Jessica']);
  assert.equal(parsed[0].itens[0].nome, 'Sobremesa de chocolate');

  assert.deepEqual(parsed[1].convidados, ['Jennifer']);
  assert.equal(parsed[1].itens.length, 2);
  assert.equal(parsed[1].itens[0].qtd, 2);

  assert.deepEqual(parsed[2].convidados, ['Ana']);
  assert.equal(parsed[2].itens[0].qtd, 2);
  assert.equal(parsed[2].itens[0].nome, 'cheste');

  assert.deepEqual(parsed[5].convidados, ['Keli']);
  assert.equal(parsed[5].itens[0].qtd, 12);

  assert.deepEqual(parsed[6].convidados, ['Hebert', 'fernanda']);
  assert.equal(parsed[6].itens.length, 2);

  assert.deepEqual(parsed[7].convidados, ['Darlene', 'Tia Lena']);
  assert.equal(parsed[7].itens.length, 2);

  assert.deepEqual(parsed[8].convidados, ['Tia Tina']);
  assert.equal(parsed[8].itens.length, 2);

  assert.deepEqual(parsed[9].convidados, ['Priscila', 'Sandra', 'Tom']);
  assert.equal(parsed[9].itens.length, 3);
});
