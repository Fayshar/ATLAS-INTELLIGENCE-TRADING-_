// Pure Domain Boundary AST & Lexical Guard — enforces zero I/O, zero network, zero framework, zero env access inside src/domain/
import fs from 'fs';
import path from 'path';

export interface DomainPurityViolation {
  file: string;
  line: number;
  column: number;
  rule: string;
  detail: string;
}

const FORBIDDEN_MODULES = [
  'express',
  'firebase',
  'firebase-admin',
  'ws',
  'axios',
  'node-fetch',
  'fs',
  'node:fs',
  'http',
  'node:http',
  'https',
  'node:https',
  'net',
  'node:net',
  'child_process',
  'node:child_process',
  'crypto',
  'node:crypto',
  'path',
  'node:path',
  'os',
  'node:os',
];

const FORBIDDEN_GLOBALS = new Set([
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'window',
  'document',
  'localStorage',
  'sessionStorage',
]);

interface Token {
  kind: 'ident' | 'string' | 'punct';
  value: string;
  line: number;
  column: number;
}

function tokenizeTypeScript(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  let col = 1;

  const advance = (count = 1) => {
    for (let k = 0; k < count && i < source.length; k++) {
      if (source[i] === '\n') {
        line += 1;
        col = 1;
      } else {
        col += 1;
      }
      i += 1;
    }
  };

  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];

    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      advance();
      continue;
    }

    // Single-line comment
    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') advance();
      continue;
    }

    // Block comment
    if (ch === '/' && next === '*') {
      advance(2);
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        advance();
      }
      advance(2);
      continue;
    }

    // String literals ('...', "...", `...`)
    if (ch === "'" || ch === '"' || ch === '`') {
      const quote = ch;
      const startLine = line;
      const startCol = col;
      advance();
      let val = '';
      while (i < source.length) {
        const c = source[i];
        if (c === '\\') {
          advance();
          if (i < source.length) {
            val += source[i];
            advance();
          }
          continue;
        }
        if (c === quote) {
          advance();
          break;
        }
        val += c;
        advance();
      }
      tokens.push({ kind: 'string', value: val, line: startLine, column: startCol });
      continue;
    }

    // Identifiers & keywords
    if (/[A-Za-z_$]/.test(ch)) {
      const startLine = line;
      const startCol = col;
      let val = '';
      while (i < source.length && /[A-Za-z0-9_$]/.test(source[i])) {
        val += source[i];
        advance();
      }
      tokens.push({ kind: 'ident', value: val, line: startLine, column: startCol });
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch)) {
      const startLine = line;
      const startCol = col;
      let val = '';
      while (i < source.length && /[0-9_a-fA-FxXoObBn.]/.test(source[i])) {
        val += source[i];
        advance();
      }
      tokens.push({ kind: 'punct', value: val, line: startLine, column: startCol });
      continue;
    }

    // Punctuation
    tokens.push({ kind: 'punct', value: ch, line, column: col });
    advance();
  }

  return tokens;
}

function collectDomainSourceFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectDomainSourceFiles(full));
    } else if (
      entry.name.endsWith('.ts') &&
      !entry.name.endsWith('.test.ts') &&
      !entry.name.endsWith('.d.ts')
    ) {
      files.push(full);
    }
  }
  return files;
}

function isForbiddenModule(mod: string): boolean {
  return (
    FORBIDDEN_MODULES.some((f) => mod === f || mod.startsWith(`${f}/`)) ||
    mod.includes('/lib/') ||
    mod.includes('/server/')
  );
}

export function scanDomainFileForViolations(filePath: string, sourceText: string): DomainPurityViolation[] {
  const tokens = tokenizeTypeScript(sourceText);
  const violations: DomainPurityViolation[] = [];

  const report = (tok: Token, rule: string, detail: string) => {
    violations.push({
      file: filePath,
      line: tok.line,
      column: tok.column,
      rule,
      detail,
    });
  };

  for (let idx = 0; idx < tokens.length; idx++) {
    const tok = tokens[idx];
    const prev = idx > 0 ? tokens[idx - 1] : undefined;
    const next = idx + 1 < tokens.length ? tokens[idx + 1] : undefined;

    // 1. Static import/export-from specifiers
    if (tok.kind === 'ident' && (tok.value === 'import' || tok.value === 'export')) {
      if (next?.kind === 'punct' && next.value === '(' && tok.value === 'import') {
        report(tok, 'FORBIDDEN_DYNAMIC_IMPORT', 'Dynamic import() is prohibited in Pure Domain');
        continue;
      }
      // Look ahead within statement for `from 'mod'` or `import 'mod'`
      if (tok.value === 'import' && next?.kind === 'string') {
        if (isForbiddenModule(next.value)) {
          report(next, 'FORBIDDEN_DOMAIN_IMPORT', `Domain cannot import '${next.value}'`);
        }
        continue;
      }
      for (let j = idx + 1; j < tokens.length; j++) {
        if (tokens[j].kind === 'punct' && tokens[j].value === ';') break;
        if (tokens[j].kind === 'ident' && tokens[j].value === 'from' && tokens[j + 1]?.kind === 'string') {
          const modTok = tokens[j + 1];
          if (isForbiddenModule(modTok.value)) {
            report(modTok, 'FORBIDDEN_DOMAIN_IMPORT', `Domain cannot import '${modTok.value}'`);
          }
          break;
        }
      }
    }

    // 2. Direct fetch() / require() call (when not preceded by '.')
    if (
      tok.kind === 'ident' &&
      (tok.value === 'fetch' || tok.value === 'require') &&
      next?.kind === 'punct' &&
      next.value === '(' &&
      prev?.value !== '.'
    ) {
      report(tok, 'FORBIDDEN_DOMAIN_CALL', `Direct '${tok.value}()' call is prohibited in Pure Domain`);
      continue;
    }

    // 3. Browser / network globals (skip property keys `.foo`, `foo:`, declarations `const foo`, or shadowed local variables/params)
    if (tok.kind === 'ident' && FORBIDDEN_GLOBALS.has(tok.value)) {
      const isMember = prev?.value === '.';
      const isObjKey = next?.value === ':' && (prev?.value === '{' || prev?.value === ',');
      const isDecl = prev?.value === 'const' || prev?.value === 'let' || prev?.value === 'var' || prev?.value === 'interface' || prev?.value === 'type';
      const isParamDecl = next?.value === ':' || next?.value === '?';
      // Check if an enclosing declaration in the same file declared `const/let/var <tok>` or `(<tok>` parameter
      let isShadowed = false;
      for (let k = idx - 1; k >= 0; k--) {
        const t = tokens[k];
        if (t.kind === 'ident' && t.value === tok.value) {
          const kp = tokens[k - 1]?.value;
          const kn = tokens[k + 1]?.value;
          if (kp === 'const' || kp === 'let' || kp === 'var' || ((kp === ',' || kp === '(') && (kn === ':' || kn === '?' || kn === '='))) {
            isShadowed = true;
            break;
          }
        }
        if (tokens[k].value === 'function' && tokens[k - 1]?.value !== '.') break;
      }
      if (!isMember && !isObjKey && !isDecl && !isParamDecl && !isShadowed) {
        report(tok, 'FORBIDDEN_BROWSER_OR_IO_GLOBAL', `Global '${tok.value}' is prohibited in Pure Domain`);
      }
    }

    // 4. process.env access
    if (
      tok.kind === 'ident' &&
      tok.value === 'process' &&
      next?.value === '.' &&
      tokens[idx + 2]?.kind === 'ident' &&
      tokens[idx + 2]?.value === 'env'
    ) {
      report(tok, 'FORBIDDEN_ENV_ACCESS', `'process.env' access is prohibited in Pure Domain`);
    }
  }

  return violations;
}

export function checkAllDomainPurity(rootOrDomainDir: string = process.cwd()): DomainPurityViolation[] {
  const candidate = path.resolve(rootOrDomainDir, 'src', 'domain');
  const domainDir = fs.existsSync(candidate) ? candidate : path.resolve(rootOrDomainDir);
  if (!fs.existsSync(domainDir)) return [];
  const files = collectDomainSourceFiles(domainDir);
  const allViolations: DomainPurityViolation[] = [];
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    allViolations.push(...scanDomainFileForViolations(path.relative(process.cwd(), file), content));
  }
  return allViolations;
}

const isCliEntry = process.argv[1]?.endsWith('check_domain_purity.ts');
if (isCliEntry) {
  const pureDirectories = [
    'src/domain',
    'ATLAS/core/orchestrator',
    'ATLAS/intelligence/contracts',
    'ATLAS/intelligence/knowledge_graph',
    'ATLAS/divisions',
  ];
  const violations: DomainPurityViolation[] = [];
  for (const relDir of pureDirectories) {
    const absDir = path.resolve(process.cwd(), relDir);
    if (fs.existsSync(absDir)) {
      const files = collectDomainSourceFiles(absDir);
      for (const file of files) {
        const content = fs.readFileSync(file, 'utf8');
        violations.push(...scanDomainFileForViolations(path.relative(process.cwd(), file), content));
      }
    }
  }
  if (violations.length > 0) {
    console.error(`DOMAIN PURITY GATE FAILED (${violations.length} violation(s)):`);
    for (const v of violations) {
      console.error(`  - ${v.file}:${v.line}:${v.column} [${v.rule}] ${v.detail}`);
    }
    process.exit(1);
  }
  console.log(
    'DOMAIN PURITY GATE PASSED: Zero I/O, framework, or env violations across src/domain/ and pure ATLAS/ modules.'
  );
}
