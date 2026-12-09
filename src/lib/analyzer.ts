import type {
  Analysis,
  ArchEdge,
  ArchNode,
  Category,
  LanguageStat,
  LibraryHit,
  RuntimeInfo,
  SourceFile,
  Tone,
} from './types';
import { findIssues } from './rules';

const EXT: Record<string, { name: string; color: string }> = {
  ts: { name: 'TypeScript', color: '#4c8dff' },
  tsx: { name: 'TypeScript', color: '#4c8dff' },
  js: { name: 'JavaScript', color: '#f5d45a' },
  jsx: { name: 'JavaScript', color: '#f5d45a' },
  mjs: { name: 'JavaScript', color: '#f5d45a' },
  cjs: { name: 'JavaScript', color: '#f5d45a' },
  py: { name: 'Python', color: '#58b8ff' },
  go: { name: 'Go', color: '#4dd0e1' },
  rs: { name: 'Rust', color: '#ff9d6b' },
  java: { name: 'Java', color: '#f89820' },
  rb: { name: 'Ruby', color: '#ff5b6b' },
  php: { name: 'PHP', color: '#a78bfa' },
  cs: { name: 'C#', color: '#7dd3fc' },
  html: { name: 'HTML', color: '#ff8a65' },
  css: { name: 'CSS', color: '#5eead4' },
  scss: { name: 'CSS', color: '#5eead4' },
  json: { name: 'JSON', color: '#cbd5e1' },
  md: { name: 'Markdown', color: '#94a3b8' },
  yml: { name: 'YAML', color: '#fca5a5' },
  yaml: { name: 'YAML', color: '#fca5a5' },
  toml: { name: 'TOML', color: '#fcd34d' },
  sql: { name: 'SQL', color: '#f472b6' },
  sh: { name: 'Shell', color: '#86efac' },
  txt: { name: 'Text', color: '#94a3b8' },
};

const CATEGORY_ORDER: Category[] = [
  'frontend',
  'backend',
  'database',
  'auth',
  'ai',
  'payments',
  'email',
  'realtime',
  'styling',
  'testing',
  'tooling',
  'library',
];

const cat = (name: string, category: Category, re: RegExp) => ({ name, category, re });

const LIB_RULES: { name: string; category: Category; re: RegExp }[] = [
  cat('React', 'frontend', /from\s+['"]react['"]|require\(['"]react['"]\)|react-dom/),
  cat('Next.js', 'frontend', /from\s+['"]next|require\(['"]next/),
  cat('Vue', 'frontend', /from\s+['"]vue['"]|createApp\(/),
  cat('Svelte', 'frontend', /from\s+['"]svelte|svelte\//),
  cat('Angular', 'frontend', /@angular\/core/),
  cat('Solid', 'frontend', /from\s+['"]solid-js/),
  cat('Vite', 'tooling', /from\s+['"]vite|vite\.config|['"]vite['"]/),
  cat('Webpack', 'tooling', /webpack/),
  cat('Tailwind CSS', 'styling', /tailwind/),
  cat('Sass', 'styling', /\.scss|from\s+['"]sass/),
  cat('Express', 'backend', /from\s+['"]express|require\(['"]express/),
  cat('Fastify', 'backend', /from\s+['"]fastify|require\(['"]fastify/),
  cat('Koa', 'backend', /from\s+['"]koa|require\(['"]koa/),
  cat('NestJS', 'backend', /@nestjs\//),
  cat('Hono', 'backend', /from\s+['"]hono/),
  cat('FastAPI', 'backend', /from\s+fastapi|FastAPI\(/),
  cat('Flask', 'backend', /from\s+flask|Flask\(__name__\)/),
  cat('Django', 'backend', /from\s+django|django\./),
  cat('Rails', 'backend', /\brails\b/),
  cat('Spring Boot', 'backend', /org\.springframework|spring-boot/),
  cat('Prisma', 'database', /@prisma\/client|prisma\.schema/),
  cat('Mongoose', 'database', /from\s+['"]mongoose|require\(['"]mongoose/),
  cat('Sequelize', 'database', /sequelize/),
  cat('TypeORM', 'database', /typeorm/),
  cat('Drizzle', 'database', /drizzle-orm/),
  cat('SQLite', 'database', /sqlite/),
  cat('PostgreSQL', 'database', /postgres|require\(['"]pg['"]\)/),
  cat('MySQL', 'database', /mysql/),
  cat('MongoDB', 'database', /mongodb/),
  cat('Redis', 'database', /redis/),
  cat('SQLAlchemy', 'database', /sqlalchemy/),
  cat('Supabase', 'database', /supabase/),
  cat('Firebase', 'database', /firebase/),
  cat('JSON Web Tokens', 'auth', /jsonwebtoken|jwt\.sign|jwt\.decode|from\s+jwt/i),
  cat('Passport', 'auth', /passport/),
  cat('Clerk', 'auth', /@clerk/),
  cat('Auth0', 'auth', /auth0/),
  cat('Stripe', 'payments', /stripe/i),
  cat('OpenAI', 'ai', /from\s+['"]openai|openai\(|import\s+openai/i),
  cat('Anthropic', 'ai', /anthropic/i),
  cat('LangChain', 'ai', /langchain/),
  cat('scikit-learn', 'ai', /sklearn/),
  cat('PyTorch', 'ai', /import\s+torch|pytorch/),
  cat('TensorFlow', 'ai', /tensorflow/),
  cat('pandas', 'library', /import\s+pandas|from\s+pandas/),
  cat('NumPy', 'library', /import\s+numpy|from\s+numpy/),
  cat('Axios', 'library', /from\s+['"]axios|require\(['"]axios/),
  cat('GraphQL', 'library', /graphql/),
  cat('tRPC', 'library', /@trpc/),
  cat('Socket.IO', 'realtime', /socket\.io/),
  cat('Jest', 'testing', /\bjest\b/),
  cat('Vitest', 'testing', /\bvitest\b/),
  cat('Pytest', 'testing', /\bpytest\b/),
  cat('Playwright', 'testing', /playwright/),
  cat('GitHub Actions', 'tooling', /uses:\s*actions\//),
  cat('Vercel', 'tooling', /vercel/),
];

export function detectLanguages(files: SourceFile[]): LanguageStat[] {
  const map = new Map<string, LanguageStat>();
  for (const f of files) {
    const base = (f.path.split('/').pop() ?? f.path).toLowerCase();
    const ext = base.includes('.') ? base.split('.').pop() ?? '' : '';
    const meta =
      base === 'dockerfile'
        ? { name: 'Dockerfile', color: '#60a5fa' }
        : base === 'makefile'
          ? { name: 'Makefile', color: '#f472b6' }
          : EXT[ext];
    if (!meta) continue;
    const cur = map.get(meta.name) ?? { ...meta, files: 0, lines: 0 };
    cur.files += 1;
    cur.lines += f.content.split('\n').filter((l) => l.trim().length > 0).length;
    map.set(meta.name, cur);
  }
  return [...map.values()].sort((a, b) => b.lines - a.lines);
}

function manifestCategory(name: string): Category {
  if (/^(react|react-dom|vue|svelte|next|@angular|solid-js|preact)/.test(name)) return 'frontend';
  if (/(express|fastify|koa|nest|hono)/.test(name)) return 'backend';
  if (/(prisma|mongoose|sequelize|typeorm|drizzle|sqlite|^pg$|mysql|mongodb|redis|knex|better-sqlite3)/.test(name)) {
    return 'database';
  }
  if (/(jwt|passport|bcrypt|auth0|clerk|next-auth)/.test(name)) return 'auth';
  if (/stripe/.test(name)) return 'payments';
  if (/(openai|anthropic|langchain|@ai-sdk)/.test(name)) return 'ai';
  if (/(tailwind|sass|postcss|styled-components)/.test(name)) return 'styling';
  if (/(jest|vitest|mocha|playwright|cypress)/.test(name)) return 'testing';
  if (/(vite|webpack|rollup|esbuild|typescript|eslint|prettier)/.test(name)) return 'tooling';
  return 'library';
}

export function detectLibraries(files: SourceFile[]): LibraryHit[] {
  const found = new Map<string, LibraryHit>();

  for (const f of files) {
    for (const r of LIB_RULES) {
      if (found.has(r.name.toLowerCase())) continue;
      const m = r.re.exec(f.content);
      if (!m) continue;
      const start = Math.max(f.content.lastIndexOf('\n', m.index) + 1, 0);
      const endRaw = f.content.indexOf('\n', m.index);
      const line = f.content.slice(start, endRaw === -1 ? undefined : endRaw).trim();
      found.set(r.name.toLowerCase(), {
        name: r.name,
        category: r.category,
        evidence: `${f.path}: ${line.slice(0, 90)}`,
      });
    }
  }

  for (const f of files) {
    const base = (f.path.split('/').pop() ?? '').toLowerCase();
    if (base === 'dockerfile' || base.startsWith('docker-compose')) {
      found.set('docker', { name: 'Docker', category: 'tooling', evidence: f.path });
    }
    if (base === 'package.json') {
      try {
        const pkg = JSON.parse(f.content) as Record<string, unknown>;
        const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) } as Record<string, string>;
        for (const name of Object.keys(deps)) {
          const key = name.toLowerCase();
          if (found.has(key)) continue;
          found.set(key, { name, category: manifestCategory(name), evidence: 'declared in package.json' });
        }
      } catch {
        /* ignore broken json */
      }
    }
    if (base === 'requirements.txt') {
      for (const raw of f.content.split('\n')) {
        const name = raw.trim().split(/[=<>~!;\s[]/)[0];
        if (!name || name.startsWith('#') || name.startsWith('-')) continue;
        const key = name.toLowerCase();
        if (found.has(key)) continue;
        found.set(key, {
          name,
          category: /sklearn|torch|tensorflow|transformers|openai|anthropic|langchain/.test(key) ? 'ai' : 'library',
          evidence: 'listed in requirements.txt',
        });
      }
    }
  }

  return [...found.values()]
    .sort((a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category))
    .slice(0, 40);
}

const unique = (items: string[]) => [...new Set(items.filter(Boolean))];

export function detectEntryPoints(files: SourceFile[]): string[] {
  const known = new Set([
    'index.js', 'index.ts', 'index.tsx', 'main.js', 'main.ts', 'main.tsx', 'main.py', 'app.py',
    'app.tsx', 'app.ts', 'server.js', 'server.ts', 'manage.py', 'main.go', 'main.rs', 'program.cs',
  ]);
  const hits = files
    .filter((f) => known.has((f.path.split('/').pop() ?? '').toLowerCase()))
    .map((f) => f.path);
  return hits.slice(0, 6);
}

export function detectRuntime(files: SourceFile[], languages: LanguageStat[], libraries: LibraryHit[]): RuntimeInfo[] {
  const out: RuntimeInfo[] = [];
  const paths = files.map((f) => f.path.toLowerCase());
  const bases = new Set(paths.map((p) => p.split('/').pop() ?? p));
  const text = files.map((f) => f.content).join('\n');
  const names = new Set(libraries.map((l) => l.name.toLowerCase()));
  const has = (...xs: string[]) => xs.some((x) => names.has(x.toLowerCase()));

  const runtimes: string[] = [];
  if (languages.some((l) => l.name === 'JavaScript' || l.name === 'TypeScript')) {
    const v = /"node"\s*:\s*"([^"]+)"/.exec(text)?.[1];
    runtimes.push(v ? `Node.js ${v.replace(/[>=^~\s]/g, '')}` : 'Node.js');
  }
  if (languages.some((l) => l.name === 'Python')) {
    const v = /python(?:-version)?\s*[:=]\s*["']?([\d.]+)/i.exec(text)?.[1] ?? /FROM\s+python:([\d.]+)/i.exec(text)?.[1];
    runtimes.push(v ? `Python ${v}` : 'Python 3');
  }
  for (const l of languages) {
    if (['Go', 'Rust', 'Java', 'Ruby', 'PHP', 'C#'].includes(l.name) && !runtimes.includes(l.name)) runtimes.push(l.name);
  }
  if (runtimes.length) out.push({ icon: '{ }', label: 'Runtime', value: runtimes.join(' · '), tone: 'amber' });

  if (has('docker')) {
    const expose = /EXPOSE\s+(\d+)/i.exec(text)?.[1];
    out.push({ icon: '◈', label: 'Container', value: expose ? `Docker · port ${expose}` : 'Docker', tone: 'cyan' });
  }

  const pm = bases.has('pnpm-lock.yaml')
    ? 'pnpm'
    : bases.has('yarn.lock')
      ? 'yarn'
      : bases.has('package-lock.json')
        ? 'npm'
        : bases.has('poetry.lock') || bases.has('pyproject.toml')
          ? 'poetry / pip'
          : bases.has('uv.lock')
            ? 'uv'
            : bases.has('go.mod')
              ? 'go modules'
              : bases.has('cargo.toml')
                ? 'cargo'
                : bases.has('package.json')
                  ? 'npm'
                  : '';
  if (pm) out.push({ icon: '⤓', label: 'Packages', value: pm, tone: 'violet' });

  if (has('vite', 'next.js', 'webpack', 'angular')) {
    const tool = ['Vite', 'Next.js', 'Webpack', 'Angular'].find((n) => has(n));
    out.push({ icon: '⚡', label: 'Build tool', value: tool ?? 'Bundler', tone: 'amber' });
  } else if (has('docker')) {
    out.push({ icon: '⚡', label: 'Build tool', value: 'Dockerfile image', tone: 'amber' });
  }

  const backend = ['Express', 'Fastify', 'Koa', 'NestJS', 'Hono', 'FastAPI', 'Flask', 'Django', 'Rails', 'Spring Boot'].find(
    (n) => has(n),
  );
  const frontend = ['React', 'Next.js', 'Vue', 'Svelte', 'Angular', 'Solid'].find((n) => has(n));
  if (frontend) {
    out.push({ icon: '▤', label: 'Front end', value: frontend, tone: 'cyan' });
  }
  if (backend) {
    out.push({ icon: '⚙', label: 'Back end', value: backend, tone: 'violet' });
  }

  const db = ['SQLite', 'PostgreSQL', 'MySQL', 'MongoDB', 'Redis', 'Prisma', 'Mongoose', 'Supabase', 'Firebase'].filter((n) =>
    has(n),
  );
  if (db.length) out.push({ icon: '▦', label: 'Data store', value: db.slice(0, 2).join(' · '), tone: 'green' });

  const ports = unique([
    ...Array.from(text.matchAll(/listen\(\s*(\d{2,5})/g), (m) => m[1]),
    ...Array.from(text.matchAll(/EXPOSE\s+(\d{2,5})/g), (m) => m[1]),
    ...Array.from(text.matchAll(/--port[ =](\d{2,5})/g), (m) => m[1]),
    ...Array.from(text.matchAll(/port\s*=\s*(\d{2,5})/g), (m) => m[1]),
  ]).slice(0, 4);
  if (ports.length) out.push({ icon: '⇢', label: 'Ports', value: ports.join(', '), tone: 'rose' });

  const envs = unique([
    ...Array.from(text.matchAll(/process\.env\.([A-Z][A-Z0-9_]*)/g), (m) => m[1]),
    ...Array.from(text.matchAll(/os\.environ(?:\.get)?\(\s*["']([A-Z][A-Z0-9_]*)/g), (m) => m[1]),
    ...Array.from(text.matchAll(/import\.meta\.env\.([A-Z][A-Z0-9_]*)/g), (m) => m[1]),
  ]);
  if (envs.length) {
    out.push({ icon: '$', label: 'Env vars', value: envs.slice(0, 5).join(', '), tone: 'slate' });
  }

  const deploy = ['vercel', 'netlify', 'fly.toml', 'render.yaml', 'railway'].find((n) => bases.has(n));
  if (deploy) out.push({ icon: '▲', label: 'Deploy target', value: deploy.replace('.toml', '').replace('.yaml', ''), tone: 'green' });

  if (paths.some((p) => p.includes('.github/workflows'))) {
    out.push({ icon: '↻', label: 'CI', value: 'GitHub Actions', tone: 'slate' });
  }

  if (has('pytest', 'jest', 'vitest', 'playwright')) {
    const tools = ['pytest', 'jest', 'vitest', 'playwright'].filter((n) => has(n));
    out.push({ icon: '✓', label: 'Tests', value: tools.join(' · '), tone: 'green' });
  }

  return out.slice(0, 9);
}

function buildGraph(files: SourceFile[], libraries: LibraryHit[], entryPoints: string[]) {
  const names = new Map(libraries.map((l) => [l.name.toLowerCase(), l]));
  const has = (...xs: string[]) => xs.some((x) => names.has(x.toLowerCase()));
  const nodes: ArchNode[] = [];
  const edges: ArchEdge[] = [];

  const clientFiles = files.filter((f) => /\.(tsx|jsx|vue|svelte|html|css|scss)$/i.test(f.path));
  const serverFiles = files.filter(
    (f) => /\.(js|mjs|cjs|ts|py|go|rb|php|java|rs)$/i.test(f.path) && !/\.(tsx|jsx)$/i.test(f.path),
  );
  const dataFiles = files.filter((f) => /(schema\.prisma|\.sql$|migrations?\/)/i.test(f.path));

  const frontendFw = ['React', 'Next.js', 'Vue', 'Svelte', 'Angular', 'Solid'].filter((n) => has(n));
  const backendFw = ['Express', 'Fastify', 'Koa', 'NestJS', 'Hono', 'FastAPI', 'Flask', 'Django', 'Rails', 'Spring Boot'].filter(
    (n) => has(n),
  );
  const dataLibs = libraries.filter((l) => l.category === 'database').map((l) => l.name);
  const extLibs = libraries
    .filter((l) => ['ai', 'auth', 'payments', 'email', 'realtime'].includes(l.category))
    .map((l) => l.name);

  const entryFiles = entryPoints.length ? entryPoints : files.slice(0, 3).map((f) => f.path);
  nodes.push({
    id: 'entry',
    label: 'Entry points',
    kind: 'entry',
    detail: entryFiles.slice(0, 2).join(' · ') || 'No start file found',
    files: entryFiles,
  });

  if (clientFiles.length || frontendFw.length) {
    nodes.push({
      id: 'client',
      label: frontendFw[0] ? `${frontendFw[0]} client` : 'Browser client',
      kind: 'client',
      detail: frontendFw.length ? frontendFw.join(' · ') : 'HTML, CSS and page scripts',
      files: clientFiles.map((f) => f.path),
    });
  }

  if (serverFiles.length || backendFw.length) {
    nodes.push({
      id: 'server',
      label: backendFw[0] ? `${backendFw[0]} server` : 'Backend / API',
      kind: 'server',
      detail: `${serverFiles.length} server files · ${backendFw.length ? backendFw.join(' · ') : 'HTTP handlers'}`,
      files: serverFiles.map((f) => f.path),
    });
  }

  if (dataLibs.length || dataFiles.length) {
    nodes.push({
      id: 'data',
      label: dataLibs[0] ?? 'Database',
      kind: 'data',
      detail: dataLibs.length ? dataLibs.slice(0, 3).join(' · ') : 'Schema and migrations',
      files: dataFiles.map((f) => f.path).slice(0, 8),
    });
  }

  if (extLibs.length) {
    nodes.push({
      id: 'external',
      label: 'External services',
      kind: 'external',
      detail: extLibs.slice(0, 3).join(' · '),
      files: [],
    });
  }

  const ids = new Set(nodes.map((n) => n.id));
  if (ids.has('entry') && ids.has('client')) edges.push({ from: 'entry', to: 'client', label: 'loads' });
  if (ids.has('entry') && ids.has('server')) edges.push({ from: 'entry', to: 'server', label: 'boots' });
  if (ids.has('client') && ids.has('server')) {
    edges.push({ from: 'client', to: 'server', label: has('Axios') ? 'axios' : 'REST' });
  } else if (ids.has('entry') && !ids.has('client') && ids.has('server')) {
    edges.push({ from: 'entry', to: 'server', label: 'runs' });
  }
  if (ids.has('server') && ids.has('data')) edges.push({ from: 'server', to: 'data', label: 'SQL' });
  if (ids.has('server') && ids.has('external')) edges.push({ from: 'server', to: 'external', label: 'SDK' });

  return { nodes, edges };
}

export function analyze(files: SourceFile[]): Analysis {
  const languages = detectLanguages(files);
  const libraries = detectLibraries(files);
  const entryPoints = detectEntryPoints(files);
  const runtime = detectRuntime(files, languages, libraries);
  const { nodes, edges } = buildGraph(files, libraries, entryPoints);
  const issues = files.length ? findIssues(files) : [];
  const lines = files.reduce((n, f) => n + f.content.split('\n').length, 0);

  return {
    files: files.length,
    lines,
    languages,
    libraries,
    runtime,
    nodes,
    edges,
    issues,
    entryPoints,
  };
}

export type { Tone };
