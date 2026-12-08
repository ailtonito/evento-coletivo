import fs from 'node:fs';
import path from 'node:path';

const API_KEY = process.env.GEMINI_API_KEY;
if (!API_KEY) {
  console.error('Erro: GEMINI_API_KEY não definida nos Secrets do repositório.');
  process.exit(1);
}

const ALLOWED_EXTENSIONS = new Set(['.html', '.css', '.js', '.mjs', '.json', '.md', '.rules']);
const IGNORED_DIRS = new Set(['.git', 'node_modules', '.firebase', '.github']);

function collectProjectFiles(dir, baseDir = dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    const relPath = path.relative(baseDir, fullPath).replace(/\\/g, '/');

    if (entry.isDirectory()) {
      results.push(...collectProjectFiles(fullPath, baseDir));
    } else if (ALLOWED_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      const stat = fs.statSync(fullPath);
      if (stat.size <= 150_000) {
        results.push({
          path: relPath,
          content: fs.readFileSync(fullPath, 'utf8'),
        });
      }
    }
  }
  return results;
}

const agentsGuide = fs.existsSync('.github/AGENTS.md')
  ? fs.readFileSync('.github/AGENTS.md', 'utf8')
  : '';

const projectFiles = collectProjectFiles('.');
const filesContext = projectFiles
  .map((f) => `--- ARQUIVO: ${f.path} ---\n${f.content}\n`)
  .join('\n');

const issueContext = `
Issue #${process.env.ISSUE_NUMBER}: ${process.env.ISSUE_TITLE}

Descrição:
${process.env.ISSUE_BODY || '(Sem descrição adicional)'}

${process.env.COMMENT_BODY ? `Instrução extra via comentário:\n${process.env.COMMENT_BODY}` : ''}
`.trim();

const prompt = `
Você é um engenheiro de software sênior atuando como agente autônomo no repositório "evento-coletivo".
Siga rigorosamente as regras abaixo:
${agentsGuide}

Tarefa solicitada na Issue:
${issueContext}

Arquivos atuais do repositório (branch develop):
${filesContext}

Instruções de saída:
- Retorne APENAS um JSON válido seguindo o schema definido.
- Inclua em "files" somente os arquivos que precisam ser criados ou modificados, contendo o conteúdo COMPLETO de cada arquivo alterado.
- Nunca omita partes existentes de um arquivo usando comentários como "// resto do código aqui".
- Escreva "prSummary" em Markdown claro em português, explicando o que foi alterado e o que testar manualmente.
`;

const responseSchema = {
  type: 'OBJECT',
  properties: {
    prSummary: { type: 'STRING' },
    files: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          path: { type: 'STRING' },
          content: { type: 'STRING' },
        },
        required: ['path', 'content'],
      },
    },
  },
  required: ['prSummary', 'files'],
};

const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:generateContent?key=${API_KEY}`;

const response = await fetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.2,
      responseMimeType: 'application/json',
      responseSchema,
    },
  }),
});

if (!response.ok) {
  const errText = await response.text();
  console.error('Falha na API do Gemini:', response.status, errText);
  process.exit(1);
}

const data = await response.json();
const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
if (!rawText) {
  console.error('Resposta vazia da API do Gemini.');
  process.exit(1);
}

const result = JSON.parse(rawText);

for (const file of result.files || []) {
  const normalized = path.normalize(file.path).replace(/^(\.\.(\/|\\|$))+/, '');
  if (normalized.startsWith('.github/') || normalized.startsWith('.git/')) {
    console.warn(`Ignorando alteração protegida em: ${normalized}`);
    continue;
  }
  fs.mkdirSync(path.dirname(normalized), { recursive: true });
  fs.writeFileSync(normalized, file.content, 'utf8');
  console.log(`Arquivo atualizado: ${normalized}`);
}

const summaryMarkdown = `## Resumo das Alterações (Gerado pelo Agente)

Resolve #${process.env.ISSUE_NUMBER}

${result.prSummary}

---
*Checklist antes do Merge em \`develop\`:*
- [ ] Revisar diff dos arquivos alterados
- [ ] Testar fluxo no navegador / Firebase Hosting Preview
- [ ] Confirmar que integrações com Firebase e EmailJS continuam funcionando
`;

fs.writeFileSync('.github/scripts/pr-summary.md', summaryMarkdown, 'utf8');
