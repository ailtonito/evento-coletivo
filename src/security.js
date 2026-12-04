/**
 * Módulo de Sanitização e Segurança — Evento Colaborativo (v0.24+)
 * Compatível com:
 *  - Navegador via <script src="src/security.js"></script> (expõe window.EventoSecurity)
 *  - Node.js via require('../src/security.js') (para testes automatizados)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.EventoSecurity = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var DANGEROUS_CHARS_REGEX = /[<>"'`\\;{}[\]$]/g;
  var CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F-\u009F]/g;
  var EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
  var LINK_ID_REGEX = /^[a-zA-Z0-9_-]{4,40}$/;
  var DATE_ISO_REGEX = /^\d{4}-\d{2}-\d{2}$/;
  var TIPOS_CONVIDADO_VALIDOS = ['adulto', 'adolescente', 'crianca'];
  var UNIDADES_VALIDAS = ['kg', 'L', 'un', 'latas'];
  var CATEGORIAS_VALIDAS = ['Carnes', 'Acompanhamentos', 'Bebidas', 'Suprimentos', 'Outros'];

  function sanitizeText(input, maxLength) {
    if (maxLength === undefined) maxLength = 120;
    if (input === null || input === undefined) return '';
    if (typeof input !== 'string') {
      input = String(input);
    }

    return input
      .replace(CONTROL_CHARS_REGEX, '')
      .replace(DANGEROUS_CHARS_REGEX, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLength);
  }

  function sanitizeFirebaseId(id) {
    if (typeof id !== 'string') return '';
    var cleaned = id.trim();
    return LINK_ID_REGEX.test(cleaned) ? cleaned : '';
  }

  function extractSafeLinkId(rawInput) {
    if (typeof rawInput !== 'string') return '';
    var bruto = rawInput.trim();
    if (!bruto) return '';

    var id = '';
    try {
      var url = new URL(bruto.indexOf('://') !== -1 ? bruto : 'https://x.com/?' + bruto.replace(/^\?/, ''));
      id = url.searchParams.get('l') || '';
    } catch (e) {
      id = bruto;
    }

    if (!id) {
      id = bruto;
    }

    return sanitizeFirebaseId(id);
  }

  function sanitizeDateISO(dateStr) {
    if (typeof dateStr !== 'string') {
      return { valid: false, value: '', error: 'Data inválida.' };
    }
    var cleaned = dateStr.trim();
    if (!DATE_ISO_REGEX.test(cleaned)) {
      return { valid: false, value: '', error: 'Formato de data inválido (use AAAA-MM-DD).' };
    }
    var parts = cleaned.split('-').map(Number);
    var parsed = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    var isRealDate = parsed.getUTCFullYear() === parts[0]
      && (parsed.getUTCMonth() + 1) === parts[1]
      && parsed.getUTCDate() === parts[2];

    if (!isRealDate) {
      return { valid: false, value: '', error: 'Data inexistente no calendário.' };
    }
    return { valid: true, value: cleaned, error: null };
  }

  function sanitizeEmail(email) {
    if (typeof email !== 'string') {
      return { valid: false, value: '', error: 'E-mail deve ser texto.' };
    }
    if (/[\r\n]/.test(email)) {
      return { valid: false, value: '', error: 'Quebras de linha não são permitidas no e-mail.' };
    }
    var cleaned = email.trim().toLowerCase();
    if (cleaned.length > 254 || !EMAIL_REGEX.test(cleaned)) {
      return { valid: false, value: cleaned, error: 'Formato de e-mail inválido.' };
    }
    return { valid: true, value: cleaned, error: null };
  }

  function sanitizeQuantity(value, maxAllowed) {
    if (maxAllowed === undefined) maxAllowed = 10000;
    if (typeof value === 'string') {
      value = value.replace(/\s/g, '').replace(',', '.');
    }
    var num = Number(value);
    if (!Number.isFinite(num) || num <= 0 || num > maxAllowed) {
      return { valid: false, value: 0, error: 'Quantidade inválida ou fora do limite permitido.' };
    }
    var rounded = Math.round(num * 100) / 100;
    return { valid: true, value: rounded, error: null };
  }

  function validateConvidado(convidado) {
    if (!convidado || typeof convidado !== 'object') {
      return { valid: false, errors: ['Convidado inválido.'] };
    }
    var errors = [];
    var nome = sanitizeText(convidado.nome, 80);
    var tipo = TIPOS_CONVIDADO_VALIDOS.indexOf(convidado.tipo) !== -1 ? convidado.tipo : 'adulto';

    if (!nome || nome.length < 1) {
      errors.push('Nome do convidado é obrigatório.');
    }

    return {
      valid: errors.length === 0,
      errors: errors,
      sanitized: { nome: nome, tipo: tipo }
    };
  }

  function validateCustomItem(item) {
    if (!item || typeof item !== 'object') {
      return { valid: false, errors: ['Item inválido.'] };
    }
    var errors = [];
    var nome = sanitizeText(item.nome, 80);
    var unidade = UNIDADES_VALIDAS.indexOf(item.unidade) !== -1 ? item.unidade : 'kg';
    var categoria = CATEGORIAS_VALIDAS.indexOf(item.categoria) !== -1 ? item.categoria : 'Outros';
    var qtdCheck = sanitizeQuantity(item.necessario !== undefined ? item.necessario : item.qtd);

    if (!nome || nome.length < 2) {
      errors.push('O nome do item deve ter pelo menos 2 caracteres válidos.');
    }
    if (!qtdCheck.valid) {
      errors.push(qtdCheck.error);
    }

    return {
      valid: errors.length === 0,
      errors: errors,
      sanitized: {
        nome: nome,
        unidade: unidade,
        necessario: qtdCheck.value,
        categoria: categoria
      }
    };
  }

  function validateContribution(contrib) {
    if (!contrib || typeof contrib !== 'object') {
      return { valid: false, errors: ['Contribuição inválida.'] };
    }
    var errors = [];
    var guestId = Number(contrib.guestId);
    var qtdCheck = sanitizeQuantity(contrib.qtd);
    var obs = sanitizeText(contrib.obs || '', 100);

    if (!Number.isFinite(guestId) || guestId <= 0) {
      errors.push('Colaborador inválido.');
    }
    if (!qtdCheck.valid) {
      errors.push(qtdCheck.error);
    }

    return {
      valid: errors.length === 0,
      errors: errors,
      sanitized: {
        guestId: guestId,
        qtd: qtdCheck.value,
        obs: obs
      }
    };
  }

  return {
    sanitizeText: sanitizeText,
    sanitizeFirebaseId: sanitizeFirebaseId,
    extractSafeLinkId: extractSafeLinkId,
    sanitizeDateISO: sanitizeDateISO,
    sanitizeEmail: sanitizeEmail,
    sanitizeQuantity: sanitizeQuantity,
    validateConvidado: validateConvidado,
    validateCustomItem: validateCustomItem,
    validateContribution: validateContribution
  };
}));
