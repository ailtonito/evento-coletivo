const test = require('node:test');
const assert = require('node:assert/strict');
const {
  sanitizeText,
  sanitizeFirebaseId,
  sanitizeEmail,
  sanitizeQuantity,
  validateConvidado,
  validateCustomItem,
  validateContribution
} = require('../src/security.js');

test('1. Deve bloquear XSS e caracteres perigosos em textos sem afetar acentos', () => {
  const ataque = '<script>alert("xss")</script>Churrasco da Família - Sábado (2026)';
  const limpo = sanitizeText(ataque);

  assert.equal(limpo.includes('<'), false);
  assert.equal(limpo.includes('>'), false);
  assert.equal(limpo.includes('"'), false);
  assert.equal(limpo, 'scriptalert(xss)/scriptChurrasco da Família - Sábado (2026)');
});

test('2. Deve bloquear Path Traversal nos parâmetros ?l= e ?evento= da URL', () => {
  assert.equal(sanitizeFirebaseId('abc123xyz9'), 'abc123xyz9');
  assert.equal(sanitizeFirebaseId('../usuarios'), '', 'Não deve permitir ../');
  assert.equal(sanitizeFirebaseId('evento/meta/donoUid'), '', 'Não deve permitir barras /');
  assert.equal(sanitizeFirebaseId('<script>'), '', 'Não deve permitir tags');
});

test('3. Deve validar e-mails para o EmailJS e bloquear Header Injection', () => {
  const ok = sanitizeEmail('  Ailtonito@Gmail.com ');
  assert.equal(ok.valid, true);
  assert.equal(ok.value, 'ailtonito@gmail.com');

  const crlf = sanitizeEmail("atacante@teste.com\nBcc: vitima@teste.com");
  assert.equal(crlf.valid, false, 'Deve bloquear quebra de linha');
});

test('4. Deve validar quantidades de itens e contribuições (vírgula BR e limites)', () => {
  const qtdBr = sanitizeQuantity('2,5');
  assert.equal(qtdBr.valid, true);
  assert.equal(qtdBr.value, 2.5);

  assert.equal(sanitizeQuantity(0).valid, false, 'Não deve aceitar zero');
  assert.equal(sanitizeQuantity(-3).valid, false, 'Não deve aceitar negativo');
  assert.equal(sanitizeQuantity(NaN).valid, false, 'Não deve aceitar NaN');
  assert.equal(sanitizeQuantity(Infinity).valid, false, 'Não deve aceitar Infinity');
});

test('5. Deve sanitizar convidado e normalizar tipo inválido para adulto', () => {
  const res = validateConvidado({ nome: '  <b>Carlos</b>  ', tipo: 'hacker' });
  assert.equal(res.valid, true);
  assert.equal(res.sanitized.nome, 'bCarlos/b');
  assert.equal(res.sanitized.tipo, 'adulto');
});

test('6. Deve validar item customizado completo antes de salvar no Realtime Database', () => {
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

test('7. Deve validar contribuição de convidado com observação sanitizada', () => {
  const ok = validateContribution({
    guestId: 1730000000,
    qtd: '1,5',
    obs: 'picanha <script>alert(1)</script>'
  });
  assert.equal(ok.valid, true);
  assert.equal(ok.sanitized.qtd, 1.5);
  assert.equal(ok.sanitized.obs.includes('<'), false);
});
