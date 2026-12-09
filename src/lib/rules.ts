import type { Issue, Severity, SourceFile } from './types';

type Lang = 'js' | 'ts' | 'py' | 'go' | 'rb' | 'php' | 'java' | 'html' | 'other';

const CODE_LANGS: Lang[] = ['js', 'ts', 'py', 'go', 'rb', 'php', 'java'];

function langOf(path: string): Lang {
  const p = path.toLowerCase();
  if (/\.(ts|tsx)$/.test(p)) return 'ts';
  if (/\.(js|mjs|cjs|jsx)$/.test(p)) return 'js';
  if (p.endsWith('.py')) return 'py';
  if (p.endsWith('.go')) return 'go';
  if (p.endsWith('.rb')) return 'rb';
  if (p.endsWith('.php')) return 'php';
  if (p.endsWith('.java')) return 'java';
  if (p.endsWith('.html')) return 'html';
  return 'other';
}

function isScannable(path: string): boolean {
  const p = path.toLowerCase();
  if (/(^|\/)\.env/.test(p)) return false;
  return CODE_LANGS.includes(langOf(p));
}

const envNameOf = (key: string) =>
  key
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .toUpperCase();

const PLACEHOLDER = /process\.env|import\.meta\.env|os\.environ|os\.getenv|getenv\(|your_|example|changeme|placeholder|dummy|test|dev-only|xxxx/i;

interface Rule {
  id: string;
  severity: Severity;
  title: string;
  re: RegExp;
  langs?: Lang[];
  skip?: (line: string) => boolean;
  why: string;
  fix: string;
  patch?: (line: string, lang: Lang) => string | null;
  maxPerFile?: number;
}

const RULES: Rule[] = [
  {
    id: 'hardcoded-secret',
    severity: 'error',
    title: 'Hard-coded secret in source',
    re: /\b(api[_-]?key|secret|password|passwd|token|access[_-]?key|auth[_-]?token)\b\s*[:=]\s*(['"`])([^'"`\n]{6,})\2/i,
    langs: ['js', 'ts', 'py', 'go', 'rb', 'php', 'java'],
    skip: (line) => PLACEHOLDER.test(line),
    why: 'The value is written into the file, so it lands in git history and in every build. Anyone with the repo gets the key.',
    fix: 'Move the value to an environment variable and read it at runtime. Add the name to .env.example and .gitignore.',
    patch: (line, lang) => {
      const key = /\b(api[_-]?key|secret|password|passwd|token|access[_-]?key|auth[_-]?token)\b/i.exec(line)?.[0] ?? 'secret';
      const env = envNameOf(key);
      const value = /(['"`])([^'"`\n]{6,})\1/;
      if (!value.test(line)) return null;
      const expr =
        lang === 'py' ? `os.environ["${env}"]` : lang === 'js' || lang === 'ts' ? `process.env.${env}` : `getenv("${env}")`;
      return line.replace(value, expr);
    },
  },
  {
    id: 'sql-injection',
    severity: 'error',
    title: 'SQL built by string joining',
    re: /\b(SELECT|INSERT|UPDATE|DELETE)\b[^;\n]*(\+\s*[A-Za-z_$]|['"]\s*\+|\$\{|\{[^}]*\})/i,
    langs: ['js', 'ts', 'py'],
    why: 'User input is joined into the SQL text. One quote in a query value changes the query. This is a SQL injection.',
    fix: 'Pass values as parameters: db.run("... WHERE tag = ?", [tag]) or cursor.execute(sql, (tag,)).',
  },
  {
    id: 'eval',
    severity: 'error',
    title: 'eval() runs text as code',
    re: /(^|[^.\w])eval\s*\(/,
    langs: ['js', 'ts'],
    why: 'eval() runs any string as JavaScript. If the string comes from a request, an attacker runs their own code.',
    fix: 'Parse data with JSON.parse, or map known names to functions in an object. Never eval input.',
  },
  {
    id: 'shell-true',
    severity: 'error',
    title: 'Shell command from a string',
    re: /subprocess\.(run|call|Popen|check_output)\(.*shell\s*=\s*True/,
    langs: ['py'],
    why: 'shell=True passes the string to a shell. User values in the string can start other commands.',
    fix: 'Pass a list and leave the shell off: subprocess.run(["python", "trainer.py", "--data", path]).',
  },
  {
    id: 'console-log',
    severity: 'smell',
    title: 'Debug log left in code',
    re: /console\.(log|debug)\s*\(/,
    langs: ['js', 'ts'],
    skip: (line) => /eslint-disable|logger\.|DEBUG/.test(line),
    why: 'Debug logs print data to the console in production. They slow the app and can leak private values.',
    fix: 'Remove the line, or use a logger that you can turn off in production.',
    patch: () => '',
    maxPerFile: 3,
  },
  {
    id: 'debugger',
    severity: 'warning',
    title: 'debugger statement stops the app',
    re: /(^|[^.\w])debugger\s*;?/,
    langs: ['js', 'ts'],
    why: 'A debugger statement pauses execution when devtools are open. The page freezes for the user.',
    fix: 'Remove the statement before you ship.',
    patch: () => '',
  },
  {
    id: 'loose-equality',
    severity: 'smell',
    title: 'Loose equality (==)',
    re: /[^=!<>]==(?!=)/,
    langs: ['js', 'ts'],
    skip: (line) => /\/\//.test(line.split('==')[0]),
    why: '== converts types before it compares, so "1" == 1 is true and null == undefined is true. That hides bugs.',
    fix: 'Use === or !== so the types must match.',
    patch: (line) => line.replace(/([^=!<>])==(?!=)/g, '$1==='),
  },
  {
    id: 'var-declaration',
    severity: 'smell',
    title: 'Old var declaration',
    re: /(^|[^\w.$])var\s+[A-Za-z_$]/,
    langs: ['js', 'ts'],
    why: 'var ignores block scope and is hoisted. Closures and loops can read the wrong value.',
    fix: 'Use const for values that do not change, or let for values that do.',
    patch: (line) => line.replace(/(^|[^\w.$])var(\s+)/, '$1let$2'),
  },
  {
    id: 'innerhtml',
    severity: 'warning',
    title: 'HTML written through innerHTML',
    re: /\.innerHTML\s*=/,
    langs: ['js', 'ts'],
    why: 'innerHTML runs any markup and script in the string. User text can inject a script (XSS).',
    fix: 'Use textContent for text, or sanitise the HTML before you insert it.',
    patch: (line) => line.replace(/\.innerHTML(\s*=)/, '.textContent$1'),
  },
  {
    id: 'dangerous-html',
    severity: 'warning',
    title: 'dangerouslySetInnerHTML renders raw HTML',
    re: /dangerouslySetInnerHTML/,
    langs: ['js', 'ts'],
    why: 'React writes the string as HTML without checks. Untrusted note or user content can run a script.',
    fix: 'Render text as children, or clean the HTML with a library such as DOMPurify first.',
  },
  {
    id: 'empty-catch',
    severity: 'warning',
    title: 'Empty catch hides the failure',
    re: /catch\s*(\([^)]*\))?\s*\{\s*\}/,
    langs: ['js', 'ts'],
    why: 'The error is lost. The app keeps going in a broken state and you cannot find the cause.',
    fix: 'Log the error and handle it, or let it bubble up to the caller.',
  },
  {
    id: 'cors-wildcard',
    severity: 'warning',
    title: 'CORS allows every origin',
    re: /allow_origins\s*=\s*\[\s*["']\*["']|origin\s*:\s*["']\*["']|Access-Control-Allow-Origin["']?\s*[,:]\s*["']\*["']/,
    langs: ['js', 'ts', 'py'],
    why: 'Any site can call your API with the browser cookie of a logged-in user.',
    fix: 'List the exact front-end origins that you trust.',
  },
  {
    id: 'flask-debug',
    severity: 'warning',
    title: 'Debug mode turned on',
    re: /debug\s*=\s*True/,
    langs: ['py'],
    why: 'Debug mode shows a full traceback and code to the browser, and starts the reloader in production.',
    fix: 'Set debug from an environment variable, or keep it False when you deploy.',
    patch: (line) => line.replace(/debug\s*=\s*True/, 'debug=False'),
  },
  {
    id: 'mutable-default',
    severity: 'warning',
    title: 'Mutable default argument',
    re: /def\s+\w+\([^)]*=\s*(\[\]|\{\})/,
    langs: ['py'],
    why: 'Python builds the default list or dict once. Later calls share it, so data leaks between requests.',
    fix: 'Use None as the default, then create the list inside the function.',
    patch: (line) => line.replace(/=\s*\[\]/, '=None').replace(/=\s*\{\}/, '=None'),
  },
  {
    id: 'bare-except',
    severity: 'warning',
    title: 'Bare except catches everything',
    re: /^\s*except\s*:/,
    langs: ['py'],
    why: 'It also catches KeyboardInterrupt and SystemExit, so the program cannot stop or restart cleanly.',
    fix: 'Catch a real type, for example except Exception as err:',
    patch: (line) => line.replace(/except\s*:/, 'except Exception:'),
  },
  {
    id: 'select-star',
    severity: 'smell',
    title: 'SELECT * takes every column',
    re: /SELECT\s+\*\s+FROM/i,
    skip: (line) => /COUNT\(\*\)/i.test(line),
    langs: ['js', 'ts', 'py'],
    why: 'Every column travels from the database to the app, including large or private ones. A schema change can break the code.',
    fix: 'Name the columns that you need: SELECT id, title, tag FROM notes.',
  },
  {
    id: 'todo',
    severity: 'smell',
    title: 'Unfinished work marker',
    re: /(TODO|FIXME|HACK|XXX)\b/,
    langs: ['js', 'ts', 'py', 'go', 'rb', 'php', 'java'],
    why: 'A TODO in the code is easy to miss. It is not tracked, so it never gets fixed.',
    fix: 'Move it to an issue in your tracker, or finish the work now.',
    maxPerFile: 2,
  },
  {
    id: 'any-type',
    severity: 'smell',
    title: 'TypeScript any turns off checks',
    re: /:\s*any\b/,
    langs: ['ts'],
    why: 'any removes type checks for that value. Errors that the compiler would catch move to runtime.',
    fix: 'Use a real type, unknown with a guard, or a generic.',
    maxPerFile: 3,
  },
  {
    id: 'toml-hardcoded-url',
    severity: 'smell',
    title: 'Localhost URL in source',
    re: /https?:\/\/(localhost|127\.0\.0\.1):\d+/,
    langs: ['js', 'ts', 'py'],
    skip: (line) => /localhost\.|README|example/i.test(line),
    why: 'A localhost address works on your machine only. A build for another host calls the wrong server.',
    fix: 'Read the base URL from an environment variable with a localhost fallback.',
    maxPerFile: 2,
  },
];

function strip(src: string, lang: Lang): string {
  let out = '';
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && d === '*') {
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (c === '#' && (lang === 'py' || lang === 'rb')) {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      const q = c;
      i++;
      while (i < n && src[i] !== q) {
        if (src[i] === '\\') i++;
        else if (src[i] === '\n' && q !== '`') break;
        i++;
      }
      i++;
      out += ' ';
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

function braceReport(content: string, lang: Lang): { open: number; close: number } {
  const clean = strip(content, lang);
  let open = 0;
  let close = 0;
  for (const c of clean) {
    if (c === '{') open++;
    if (c === '}') close++;
  }
  return { open, close };
}

function severityRank(s: Severity): number {
  return s === 'error' ? 0 : s === 'warning' ? 1 : 2;
}

const NODE_BUILTINS = new Set([
  'fs', 'path', 'http', 'https', 'os', 'url', 'crypto', 'util', 'events', 'stream', 'child_process',
  'buffer', 'assert', 'net', 'tls', 'zlib', 'querystring', 'worker_threads', 'module', 'process',
  'readline', 'string_decoder', 'timers', 'v8', 'vm', 'dns', 'cluster', 'dgram', 'perf_hooks',
]);

export function findIssues(files: SourceFile[]): Issue[] {
  const issues: Issue[] = [];
  const counts = new Map<string, number>();

  for (const f of files) {
    if (!isScannable(f.path) || f.content.length > 300_000) continue;
    const lang = langOf(f.path);
    const lines = f.content.split('\n');

    lines.forEach((line, i) => {
      if (line.length > 500) return;
      for (const rule of RULES) {
        if (rule.langs && !rule.langs.includes(lang)) continue;
        if (rule.skip?.(line)) continue;
        if (!rule.re.test(line)) continue;
        const key = f.path + ':' + rule.id;
        const seen = counts.get(key) ?? 0;
        if (rule.maxPerFile && seen >= rule.maxPerFile) continue;
        counts.set(key, seen + 1);
        const patched = rule.patch ? rule.patch(line, lang) : null;
        issues.push({
          id: `${f.path}:${i + 1}:${rule.id}`,
          rule: rule.id,
          severity: rule.severity,
          title: rule.title,
          path: f.path,
          line: i + 1,
          snippet: line.trim(),
          why: rule.why,
          fix: rule.fix,
          patch: patched !== null && patched !== line ? { text: patched } : undefined,
        });
      }
    });

    if (CODE_LANGS.includes(lang) && lang !== 'py') {
      const { open, close } = braceReport(f.content, lang);
      if (open !== close) {
        issues.push({
          id: `${f.path}:braces`,
          rule: 'unbalanced-braces',
          severity: 'error',
          title: `Unbalanced braces (${open} "{" vs ${close} "}")`,
          path: f.path,
          line: lines.length,
          snippet: `${open} opening braces, ${close} closing braces`,
          why: 'The parser reads to the end and finds a block that never closes. The file cannot load, so the app will not start.',
          fix: 'Add the missing brace or remove the extra one. Check the block that starts near the end of the file, then re-scan.',
        });
      }
    }
  }

  const pkgFile = files.find((f) => f.path.split('/').pop() === 'package.json');
  if (pkgFile) {
    let deps = new Set<string>();
    try {
      const pkg = JSON.parse(pkgFile.content) as Record<string, unknown>;
      const map = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) } as Record<string, string>;
      deps = new Set(Object.keys(map));
    } catch {
      deps = new Set();
    }
    const reported = new Set<string>();
    for (const f of files) {
      if (!['js', 'ts'].includes(langOf(f.path))) continue;
      if (/(^|\/)(node_modules|dist|build|\.next|coverage)\//.test(f.path)) continue;
      f.content.split('\n').forEach((line, i) => {
        const m = /(?:from\s+|require\(\s*|import\(\s*|import\s+)['"]([^'"]+)['"]/.exec(line);
        if (!m) return;
        const spec = m[1];
        if (spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('node:')) return;
        if (/\.(css|scss|less|sass|svg|png|jpe?g|gif|webp|json|html?|md|txt|woff2?)$/i.test(spec)) return;
        const name = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
        if (NODE_BUILTINS.has(name) || deps.has(name) || reported.has(name)) return;
        reported.add(name);
        issues.push({
          id: `${f.path}:${i + 1}:missing-dep:${name}`,
          rule: 'missing-dependency',
          severity: 'warning',
          title: `Dependency "${name}" is imported but not declared`,
          path: f.path,
          line: i + 1,
          snippet: line.trim(),
          why: 'The import works on the machine that has the package in node_modules. A clean install fails with "module not found".',
          fix: `Run: npm install ${name}  (or remove the import). Then commit the updated package.json and lockfile.`,
        });
      });
    }
  }

  return issues.sort((a, b) => severityRank(a.severity) - severityRank(b.severity)).slice(0, 80);
}
