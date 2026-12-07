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


  function splitGuestNames(rawNames) {
    var cleaned = sanitizeText(rawNames, 160);
    if (!cleaned) return [];
    return cleaned
      .split(/\s*,\s*|\s+e\s+/i)
      .map(function (n) { return sanitizeText(n, 80); })
      .filter(function (n) { return n.length >= 2; });
  }

  function parseItemTokens(rawItems) {
    var cleaned = sanitizeText(rawItems, 240).replace(/\.+$/, '').trim();
    if (!cleaned) return [];
    var parts = cleaned.split(/\s*,\s*|\s+e\s+/i);
    var results = [];
    for (var i = 0; i < parts.length; i++) {
      var seg = parts[i].trim();
      if (!seg) continue;
      var multiNum = seg.match(/\d+[.,]?\d*\s+[^\d]+/g);
      if (multiNum && multiNum.length > 1) {
        for (var j = 0; j < multiNum.length; j++) {
          var m = multiNum[j].trim().match(/^(\d+[.,]?\d*)\s+(.+)$/);
          if (m) {
            var qCheck = sanitizeQuantity(m[1]);
            results.push({
              nome: sanitizeText(m[2], 80),
              qtd: qCheck.valid ? qCheck.value : 1,
              unidade: 'un'
            });
          }
        }
        continue;
      }
      var singleMatch = seg.match(/^(\d+[.,]?\d*)\s+(.+)$/);
      if (singleMatch) {
        var qSingle = sanitizeQuantity(singleMatch[1]);
        results.push({
          nome: sanitizeText(singleMatch[2], 80),
          qtd: qSingle.valid ? qSingle.value : 1,
          unidade: 'un'
        });
      } else {
        results.push({
          nome: sanitizeText(seg, 80),
          qtd: 1,
          unidade: 'un'
        });
      }
    }
    return results.filter(function (it) { return it.nome.length >= 2; });
  }

  /**
   * Interpreta listas livres coladas do WhatsApp contendo convidados e itens.
   */
  function parseWhatsAppList(rawText) {
    if (typeof rawText !== 'string' || !rawText.trim()) return [];
    var lines = rawText.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    var entries = [];
    var pendingGuests = null;

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];

      if (i === 0 && line === line.toUpperCase() && line.indexOf('-') === -1 && !/\d/.test(line) && line.length > 18) {
        continue;
      }

      var subSegments = line.split(/\s{4,}/).map(function (s) { return s.trim(); }).filter(Boolean);

      for (var s = 0; s < subSegments.length; s++) {
        var seg = subSegments[s];
        var guestPart = '';
        var itemPart = '';

        var dashMatch = seg.match(/^(.+?)\s*[-–—]\s*(.+)$/);
        if (dashMatch) {
          guestPart = dashMatch[1];
          itemPart = dashMatch[2];
        } else if (seg.indexOf(',') === -1) {
          var capsItemMatch = seg.match(/^([A-ZÀ-Ý][a-zà-ÿ]+(?:\s+[A-ZÀ-Ý][a-zà-ÿ]+){0,2})\s{2,}([A-ZÀ-Ý0-9].+)$/);
          if (capsItemMatch) {
            guestPart = capsItemMatch[1];
            itemPart = capsItemMatch[2];
          } else {
            var numSplitMatch = seg.match(/^([A-Za-zÀ-ÿ]+(?:\s+[A-Za-zÀ-ÿ]+){0,2})\s+(\d+[.,]?\d*\s+.+)$/);
            if (numSplitMatch) {
              guestPart = numSplitMatch[1];
              itemPart = numSplitMatch[2];
            }
          }
        }

        if (guestPart && itemPart) {
          if (pendingGuests) {
            entries.push({ convidados: pendingGuests, itens: [] });
            pendingGuests = null;
          }
          var guests = splitGuestNames(guestPart);
          var items = parseItemTokens(itemPart);
          if (guests.length) {
            entries.push({ convidados: guests, itens: items });
          }
        } else if (pendingGuests) {
          var contItems = parseItemTokens(seg);
          entries.push({ convidados: pendingGuests, itens: contItems });
          pendingGuests = null;
        } else {
          var possibleGuests = splitGuestNames(seg);
          if (possibleGuests.length) {
            pendingGuests = possibleGuests;
          }
        }
      }
    }

    if (pendingGuests) {
      entries.push({ convidados: pendingGuests, itens: [] });
    }

    return entries;
  }

  return {
    sanitizeText: sanitizeText,
    parseWhatsAppList: parseWhatsAppList,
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
