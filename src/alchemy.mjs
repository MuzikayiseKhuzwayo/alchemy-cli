import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { FULL_SKILL_MARKDOWN, SKILL_VERSION } from './skill-content.mjs';

export const CLI_VERSION = SKILL_VERSION;
export const DEFAULT_BASE_URL = 'https://engine.techfusion-alchemy.xyz/crm/api/v2';
export const DEFAULT_SKILL_URL = 'https://techfusion-alchemy.xyz/SKILL.md';

const CORE_RESOURCES = {
  leads: 'leads',
  deals: 'deals',
  people: 'people',
  orgs: 'organizations',
  organizations: 'organizations',
  tasks: 'tasks',
  quotes: 'quotes',
  orders: 'orders',
  invoices: 'invoices',
  deliveries: 'deliveries',
  'purchase-orders': 'purchase-orders',
  products: 'products',
  features: 'features',
  monitors: 'monitors',
};

export function defaultConfigPath() {
  return path.join(os.homedir(), '.alchemy', 'config.json');
}

export function loadConfig(configPath = defaultConfigPath()) {
  if (!fs.existsSync(configPath)) {
    return { baseUrl: DEFAULT_BASE_URL, token: '' };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    return {
      baseUrl: String(raw.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, ''),
      token: String(raw.token || ''),
    };
  } catch {
    return { baseUrl: DEFAULT_BASE_URL, token: '' };
  }
}

export function saveConfig(cfg, configPath = defaultConfigPath()) {
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2) + '\n', { mode: 0o600 });
}

export function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-o' || arg === '-v' || arg === '-h') {
      const aliasMap = { '-o': 'out', '-v': 'version', '-h': 'help' };
      const key = aliasMap[arg];
      if (arg === '-o' && argv[i + 1] !== undefined && !argv[i + 1].startsWith('-')) {
        flags[key] = argv[i + 1];
        i++;
      } else {
        flags[key] = true;
      }
      continue;
    }
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq !== -1) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positionals.push(arg);
    }
  }
  return { positionals, flags };
}

export function deriveExtensionUrl(baseUrl) {
  const parsed = new URL(baseUrl);
  return `${parsed.origin}/crm/extension`;
}

export function openBrowserUrl(url) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
    return true;
  } catch {
    return false;
  }
}

export async function runBrowserLogin({
  baseUrl,
  client = 'alchemy-cli',
  stderr = process.stderr,
  openBrowserImpl = openBrowserUrl,
  timeoutMs = 180_000,
}) {
  const state = crypto.randomBytes(16).toString('hex');

  return await new Promise((resolve, reject) => {
    let settled = false;
    let timer = null;

    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      server.close(() => {
        if (err) reject(err);
        else resolve(value);
      });
    };

    const server = http.createServer((req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        if (reqUrl.pathname !== '/callback') {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not found');
          return;
        }

        const returnedState = reqUrl.searchParams.get('state') || '';
        const returnedToken = reqUrl.searchParams.get('token') || '';
        const returnedBaseUrl = reqUrl.searchParams.get('base_url') || baseUrl;

        if (returnedState !== state || !returnedToken) {
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end('<html><body><h2>Alchemy CLI authorization failed</h2><p>State mismatch or missing token.</p></body></html>');
          finish(new Error('Browser callback state mismatch or missing token.'));
          return;
        }

        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(
          '<html><body style="font-family:system-ui,sans-serif;padding:2rem;background:#09090b;color:#f4f4f5">' +
            '<h2>Alchemy CLI connected</h2>' +
            '<p>Your scoped workspace API key has been saved locally. You can close this tab and return to your terminal or agent.</p>' +
            '</body></html>'
        );
        finish(null, { token: returnedToken, baseUrl: returnedBaseUrl.replace(/\/+$/, '') });
      } catch (err) {
        finish(err);
      }
    });

    server.on('error', (err) => finish(err));

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const callbackUrl = `http://127.0.0.1:${addr.port}/callback`;
      const authUrl = new URL(deriveExtensionUrl(baseUrl));
      authUrl.searchParams.set('cli_callback', callbackUrl);
      authUrl.searchParams.set('cli_state', state);
      authUrl.searchParams.set('cli_client', String(client || 'alchemy-cli'));

      stderr.write(`Opening browser to approve Alchemy CLI access:\n${authUrl.toString()}\n`);
      openBrowserImpl(authUrl.toString());

      timer = setTimeout(() => {
        finish(new Error('Timed out waiting for browser approval. Run `alchemy login --token <api-key>` to authenticate manually.'));
      }, timeoutMs);
    });
  });
}

export async function apiRequest({ baseUrl, token, method, route, query, body, fetchImpl = fetch }) {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const cleanRoute = route.startsWith('/') ? route : `/${route}`;
  const url = new URL(`${cleanBase}${cleanRoute}`);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== '') {
        url.searchParams.set(k, String(v));
      }
    }
  }

  const headers = {
    Accept: 'application/json',
    'User-Agent': `alchemy-cli/${CLI_VERSION}`,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  let payload;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  const res = await fetchImpl(url.toString(), { method, headers, body: payload });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }

  if (!res.ok) {
    const err = new Error(json?.message || `HTTP ${res.status}`);
    err.status = res.status;
    err.payload = json;
    throw err;
  }

  return { status: res.status, data: json };
}

function parseJsonInput(flags) {
  if (typeof flags.data === 'string') {
    return JSON.parse(flags.data);
  }
  if (typeof flags.file === 'string') {
    const raw = fs.readFileSync(flags.file, 'utf8').trim();
    if (flags.file.endsWith('.jsonl')) {
      return raw
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => JSON.parse(line));
    }
    return JSON.parse(raw);
  }
  return null;
}

function buildLeadFromFlags(flags) {
  const lead = {};
  const map = [
    ['name', 'full_name'],
    ['full-name', 'full_name'],
    ['company', 'company'],
    ['role', 'role'],
    ['email', 'email'],
    ['phone', 'phone'],
    ['website', 'website'],
    ['linkedin', 'linkedin'],
    ['instagram', 'instagram'],
    ['facebook', 'facebook'],
    ['x', 'x_handle'],
    ['skool', 'skool'],
    ['opener', 'personalized_opener'],
    ['description', 'description'],
    ['stage', 'pipeline_stage'],
    ['source', 'lead_source'],
    ['slug', 'client_ref'],
  ];
  for (const [flagKey, apiKey] of map) {
    if (typeof flags[flagKey] === 'string' && flags[flagKey].trim() !== '') {
      lead[apiKey] = flags[flagKey].trim();
    }
  }
  if (typeof flags.campaign === 'string' && flags.campaign.trim() !== '') {
    const platform = typeof flags.platform === 'string' ? flags.platform.trim() : 'linkedin';
    lead.campaigns = { [platform]: flags.campaign.trim() };
  }
  return lead;
}

function printOutput(data, { stdout }) {
  stdout.write(JSON.stringify(data, null, 2) + '\n');
}

function printHelp(stdout) {
  stdout.write(
    [
      `alchemy v${CLI_VERSION} — Standalone CLI for Alchemy CRM & Multichannel Outreach`,
      '',
      'Auth & Agent Setup:',
      '  alchemy setup [--client <agent-name>] [--token <api-key>] [--no-browser]',
      '  alchemy login [--token <api-key>] [--base-url <url>] [--client <name>]',
      '  alchemy whoami',
      '  alchemy logout',
      '  alchemy skill get -o <skills-dir>/alchemy/SKILL.md',
      '  alchemy skill install [--out <path>] [--url <skill-url>]',
      '  alchemy mcp info',
      '',
      'Core CRM (leads, deals, people, orgs, tasks, quotes, orders, invoices, products):',
      '  alchemy <resource> list [--page 1] [--per-page 25]',
      '  alchemy <resource> get <external_id>',
      '  alchemy <resource> create --data \'{"title":"..."}\' [--dry-run]',
      '  alchemy <resource> update <external_id> --data \'{"title":"..."}\' [--dry-run]',
      '  alchemy <resource> delete <external_id> [--dry-run]',
      '  alchemy leads push --name "..." --company "..." --linkedin "..." [--campaign <id>] [--file leads.jsonl] [--dry-run]',
      '',
      'Multichannel Outreach:',
      '  alchemy outreach metadata',
      '  alchemy outreach campaigns list [--platform linkedin] [--status active]',
      '  alchemy outreach campaigns get <id>',
      '  alchemy outreach campaigns create --data \'{"name":"...","platform":"linkedin"}\'',
      '  alchemy outreach campaigns update <id>|--all-active [--start-hour 6] [--end-hour 21] [--status active|paused] [--data \'{...}\'] [--dry-run]',
      '  alchemy outreach campaigns setup <id> [--blueprint <key>] [--with-sequence] [--file <path.json>] [--data \'{...}\'] [--dry-run]',
      '  alchemy outreach campaigns reset <id> --scope config|assets|recipients|all [--blueprint <key>] [--confirm] [--dry-run]',
      '  alchemy outreach ingest --file leads.jsonl [--dry-run]',
      '  alchemy outreach analytics',
      '  alchemy outreach status',
      '  alchemy outreach activities list',
      '  alchemy outreach reply-drafts list|approve|escalate|discard [id]',
      '  alchemy outreach precall list|create|reschedule|cancel [id]',
      '  alchemy outreach assets catalog|list|generate|upload',
      '  alchemy outreach comments draft --data \'{...}\'',
      '',
      'System:',
      '  alchemy system health|sync-stages|generate-tasks',
      '',
    ].join('\n')
  );
}

export async function runCli(argv, io = {}) {
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;
  const fetchImpl = io.fetchImpl || fetch;
  const openBrowserImpl = io.openBrowserImpl || openBrowserUrl;
  const browserTimeoutMs = io.browserTimeoutMs ?? 180_000;
  const configPath = io.configPath || defaultConfigPath();

  const { positionals, flags } = parseArgs(argv);
  const cmd = positionals[0];

  if (flags.version || cmd === 'version') {
    stdout.write(`${CLI_VERSION}\n`);
    return 0;
  }

  if (!cmd || cmd === 'help' || flags.help) {
    printHelp(stdout);
    return 0;
  }

  const saved = loadConfig(configPath);
  let baseUrl = String(flags['base-url'] || process.env.ALCHEMY_BASE_URL || saved.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
  let token = String(flags.token || process.env.ALCHEMY_API_KEY || saved.token || '');
  const dryRun = Boolean(flags['dry-run']);

  try {
    if (cmd === 'setup' || cmd === 'login') {
      const explicitToken = String(flags.token || process.env.ALCHEMY_API_KEY || '');
      const client = typeof flags.client === 'string' && flags.client.trim() !== '' ? flags.client.trim() : 'alchemy-cli';

      if (explicitToken) {
        token = explicitToken;
      } else if (cmd === 'setup' && saved.token && !flags.force) {
        try {
          const existing = await apiRequest({ baseUrl, token: saved.token, method: 'GET', route: '/auth/me', fetchImpl });
          printOutput({ ok: true, already_configured: true, base_url: baseUrl, cli_version: CLI_VERSION, ...existing.data }, { stdout });
          return 0;
        } catch {
          // Saved token expired or invalid — proceed to fresh login.
        }
      }

      if (!explicitToken) {
        if (flags['no-browser']) {
          stderr.write(
            'Error: provide --token <api-key> (or set ALCHEMY_API_KEY), or omit --no-browser for 1-click browser approval.\n' +
              `Mint a scoped key at: ${deriveExtensionUrl(baseUrl)}\n`
          );
          return 1;
        }

        const callbackResult = await runBrowserLogin({
          baseUrl,
          client,
          stderr,
          openBrowserImpl,
          timeoutMs: browserTimeoutMs,
        });
        token = callbackResult.token;
        baseUrl = callbackResult.baseUrl;
      }

      const me = await apiRequest({ baseUrl, token, method: 'GET', route: '/auth/me', fetchImpl });
      saveConfig({ baseUrl, token }, configPath);
      printOutput({ ok: true, base_url: baseUrl, cli_version: CLI_VERSION, ...me.data }, { stdout });
      return 0;
    }

    if (cmd === 'logout') {
      if (token) {
        try {
          await apiRequest({ baseUrl, token, method: 'DELETE', route: '/auth/token', fetchImpl });
        } catch {
          // Best-effort server revoke; always clear local file.
        }
      }
      if (fs.existsSync(configPath)) {
        fs.unlinkSync(configPath);
      }
      printOutput({ ok: true, message: 'Logged out and removed local credentials.' }, { stdout });
      return 0;
    }

    if (cmd === 'skill' && (positionals[1] === 'get' || positionals[1] === 'install')) {
      const outFlag = typeof flags.out === 'string' ? flags.out : '';
      const outPath = outFlag || path.join(os.homedir(), '.gemini', 'config', 'skills', 'alchemy', 'SKILL.md');

      let content = FULL_SKILL_MARKDOWN;
      let source = `bundled:${CLI_VERSION}`;

      if (typeof flags.url === 'string' && flags.url.trim() !== '') {
        const res = await fetchImpl(flags.url.trim());
        if (!res.ok) {
          throw new Error(`Failed to fetch skill from ${flags.url} (HTTP ${res.status})`);
        }
        content = await res.text();
        source = flags.url.trim();
      }

      if (positionals[1] === 'get' && !outFlag) {
        stdout.write(content);
        return 0;
      }

      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, content, 'utf8');
      printOutput({ ok: true, installed_to: outPath, version: CLI_VERSION, source }, { stdout });
      return 0;
    }

    if (!token) {
      stderr.write('Error: not authenticated. Run `alchemy setup` or `alchemy login --token <api-key>` (or set ALCHEMY_API_KEY).\n');
      return 1;
    }

    if (cmd === 'whoami') {
      const res = await apiRequest({ baseUrl, token, method: 'GET', route: '/auth/me', fetchImpl });
      printOutput(res.data, { stdout });
      return 0;
    }

    if (cmd === 'mcp') {
      const sub = positionals[1] || 'info';
      if (sub === 'info') {
        const res = await apiRequest({ baseUrl, token, method: 'GET', route: '/mcp', fetchImpl });
        printOutput(res.data, { stdout });
        return 0;
      }
      stderr.write(`Unknown mcp subcommand: ${sub}\n`);
      return 1;
    }

    if (cmd === 'system') {
      const sub = positionals[1] || 'health';
      if (sub === 'health') {
        const res = await apiRequest({ baseUrl, token, method: 'GET', route: '/system/health', fetchImpl });
        printOutput(res.data, { stdout });
        return 0;
      }
      const routeMap = {
        'sync-stages': '/automations/sync-lead-stages',
        'generate-tasks': '/automations/generate-playbook-tasks',
      };
      if (!routeMap[sub]) {
        stderr.write(`Unknown system subcommand: ${sub}\n`);
        return 1;
      }
      if (dryRun) {
        printOutput({ dry_run: true, method: 'POST', route: routeMap[sub] }, { stdout });
        return 0;
      }
      const res = await apiRequest({ baseUrl, token, method: 'POST', route: routeMap[sub], body: {}, fetchImpl });
      printOutput(res.data, { stdout });
      return 0;
    }

    if (cmd === 'leads' && positionals[1] === 'push') {
      const fromFile = parseJsonInput(flags);
      const leads = Array.isArray(fromFile)
        ? fromFile
        : fromFile && typeof fromFile === 'object'
          ? (Array.isArray(fromFile.leads) ? fromFile.leads : [fromFile])
          : [buildLeadFromFlags(flags)];
      const body = { leads };
      if (typeof flags.owner === 'string') {
        body.owner = flags.owner;
      }
      if (dryRun) {
        printOutput({ dry_run: true, method: 'POST', route: '/outreach/ingest', body }, { stdout });
        return 0;
      }
      const res = await apiRequest({ baseUrl, token, method: 'POST', route: '/outreach/ingest', body, fetchImpl });
      printOutput(res.data, { stdout });
      return 0;
    }

    if (CORE_RESOURCES[cmd]) {
      const apiResource = CORE_RESOURCES[cmd];
      const action = positionals[1] || 'list';
      const id = positionals[2];

      if (action === 'list') {
        const res = await apiRequest({
          baseUrl,
          token,
          method: 'GET',
          route: `/${apiResource}`,
          query: { page: flags.page, per_page: flags['per-page'], search: flags.search },
          fetchImpl,
        });
        printOutput(res.data, { stdout });
        return 0;
      }
      if (action === 'get') {
        if (!id) throw new Error(`Missing ${cmd} external_id.`);
        const res = await apiRequest({ baseUrl, token, method: 'GET', route: `/${apiResource}/${id}`, fetchImpl });
        printOutput(res.data, { stdout });
        return 0;
      }
      if (action === 'create') {
        const body = parseJsonInput(flags) || {};
        if (dryRun) {
          printOutput({ dry_run: true, method: 'POST', route: `/${apiResource}`, body }, { stdout });
          return 0;
        }
        const res = await apiRequest({ baseUrl, token, method: 'POST', route: `/${apiResource}`, body, fetchImpl });
        printOutput(res.data, { stdout });
        return 0;
      }
      if (action === 'update') {
        if (!id) throw new Error(`Missing ${cmd} external_id.`);
        const body = parseJsonInput(flags) || {};
        if (dryRun) {
          printOutput({ dry_run: true, method: 'PATCH', route: `/${apiResource}/${id}`, body }, { stdout });
          return 0;
        }
        const res = await apiRequest({ baseUrl, token, method: 'PATCH', route: `/${apiResource}/${id}`, body, fetchImpl });
        printOutput(res.data, { stdout });
        return 0;
      }
      if (action === 'delete') {
        if (!id) throw new Error(`Missing ${cmd} external_id.`);
        if (dryRun) {
          printOutput({ dry_run: true, method: 'DELETE', route: `/${apiResource}/${id}` }, { stdout });
          return 0;
        }
        const res = await apiRequest({ baseUrl, token, method: 'DELETE', route: `/${apiResource}/${id}`, fetchImpl });
        printOutput(res.data ?? { ok: true, deleted: id }, { stdout });
        return 0;
      }
      throw new Error(`Unknown ${cmd} action: ${action}`);
    }

    if (cmd === 'outreach') {
      const sub = positionals[1];
      const action = positionals[2];
      const id = positionals[3];

      if (sub === 'metadata' || sub === 'analytics' || sub === 'status') {
        const res = await apiRequest({ baseUrl, token, method: 'GET', route: `/outreach/${sub}`, fetchImpl });
        printOutput(res.data, { stdout });
        return 0;
      }
      if (sub === 'campaigns') {
        if (!action || action === 'list') {
          const res = await apiRequest({
            baseUrl,
            token,
            method: 'GET',
            route: '/outreach/campaigns',
            query: { platform: flags.platform, status: flags.status },
            fetchImpl,
          });
          printOutput(res.data, { stdout });
          return 0;
        }
        if (action === 'get') {
          if (!id) throw new Error('Missing campaign id. Usage: alchemy outreach campaigns get <id>');
          const res = await apiRequest({
            baseUrl,
            token,
            method: 'GET',
            route: `/outreach/campaigns/${encodeURIComponent(id)}`,
            fetchImpl,
          });
          printOutput(res.data, { stdout });
          return 0;
        }
        if (action === 'create') {
          const body = parseJsonInput(flags) || {};
          if (dryRun) {
            printOutput({ dry_run: true, method: 'POST', route: '/outreach/campaigns', body }, { stdout });
            return 0;
          }
          const res = await apiRequest({ baseUrl, token, method: 'POST', route: '/outreach/campaigns', body, fetchImpl });
          printOutput(res.data, { stdout });
          return 0;
        }
        if (action === 'update') {
          const body = { ...(parseJsonInput(flags) || {}) };
          if (flags['start-hour'] !== undefined) body.active_start_hour = Number(flags['start-hour']);
          if (flags['end-hour'] !== undefined) body.active_end_hour = Number(flags['end-hour']);
          if (flags.timezone !== undefined) body.timezone = String(flags.timezone);
          if (flags.status !== undefined) body.status = String(flags.status);
          if (flags.name !== undefined) body.name = String(flags.name);
          if (flags['daily-connect-limit'] !== undefined) body.daily_connect_limit = Number(flags['daily-connect-limit']);
          if (flags['daily-dm-limit'] !== undefined) body.daily_dm_limit = Number(flags['daily-dm-limit']);
          if (flags['weekly-connect-limit'] !== undefined) body.weekly_connect_limit = Number(flags['weekly-connect-limit']);
          if (flags['weekly-dm-limit'] !== undefined) body.weekly_dm_limit = Number(flags['weekly-dm-limit']);

          if (Object.keys(body).length === 0) {
            throw new Error('No update fields provided. Pass --data \'{...}\' or flags like --start-hour 6 --end-hour 21.');
          }

          if (flags['all-active']) {
            const listRes = await apiRequest({
              baseUrl,
              token,
              method: 'GET',
              route: '/outreach/campaigns',
              query: { platform: flags.platform, status: 'active' },
              fetchImpl,
            });
            const campaigns = Array.isArray(listRes.data?.data) ? listRes.data.data : [];
            if (dryRun) {
              printOutput(
                {
                  dry_run: true,
                  method: 'PATCH',
                  matched: campaigns.length,
                  targets: campaigns.map((c) => ({
                    id: c.id,
                    name: c.name,
                    platform: c.platform,
                    current_start_hour: c.active_start_hour,
                    current_end_hour: c.active_end_hour,
                  })),
                  body,
                },
                { stdout }
              );
              return 0;
            }
            const updated = [];
            for (const c of campaigns) {
              const res = await apiRequest({
                baseUrl,
                token,
                method: 'PATCH',
                route: `/outreach/campaigns/${encodeURIComponent(c.id)}`,
                body,
                fetchImpl,
              });
              updated.push(res.data?.data ?? res.data);
            }
            printOutput({ updated: updated.length, data: updated }, { stdout });
            return 0;
          }

          if (!id) {
            throw new Error('Missing campaign id (or pass --all-active). Usage: alchemy outreach campaigns update <id> --data \'{...}\'');
          }
          if (dryRun) {
            printOutput(
              { dry_run: true, method: 'PATCH', route: `/outreach/campaigns/${encodeURIComponent(id)}`, body },
              { stdout }
            );
            return 0;
          }
          const res = await apiRequest({
            baseUrl,
            token,
            method: 'PATCH',
            route: `/outreach/campaigns/${encodeURIComponent(id)}`,
            body,
            fetchImpl,
          });
          printOutput(res.data, { stdout });
          return 0;
        }
        if (action === 'setup') {
          if (!id) {
            throw new Error('Missing campaign id. Usage: alchemy outreach campaigns setup <id> [--blueprint <key>] [--with-sequence] [--file <path.json>] [--data \'{...}\'] [--dry-run]');
          }
          const body = { ...(parseJsonInput(flags) || {}) };
          if (typeof flags.blueprint === 'string' && flags.blueprint.trim() !== '') {
            body.blueprint_key = flags.blueprint.trim();
          }
          if (flags['with-sequence'] === true || flags['with-sequence'] === 'true') {
            body.include_sequence = true;
          }
          if (dryRun) {
            body.dry_run = true;
          }
          const res = await apiRequest({
            baseUrl,
            token,
            method: 'POST',
            route: `/outreach/campaigns/${encodeURIComponent(id)}/setup`,
            body,
            fetchImpl,
          });
          printOutput(res.data, { stdout });
          return 0;
        }
        if (action === 'reset') {
          if (!id) {
            throw new Error('Missing campaign id. Usage: alchemy outreach campaigns reset <id> --scope config|assets|recipients|all [--blueprint <key>] [--confirm] [--dry-run]');
          }
          const scope = typeof flags.scope === 'string' ? flags.scope.trim() : '';
          if (!['config', 'assets', 'recipients', 'all'].includes(scope)) {
            throw new Error('Missing or invalid --scope. Must be one of: config, assets, recipients, all.');
          }
          const body = { scope };
          if (typeof flags.blueprint === 'string' && flags.blueprint.trim() !== '') {
            body.blueprint_key = flags.blueprint.trim();
          }
          if (flags.confirm === true || flags.confirm === 'true') {
            body.confirm = true;
          }
          if (dryRun) {
            body.dry_run = true;
          }
          const res = await apiRequest({
            baseUrl,
            token,
            method: 'POST',
            route: `/outreach/campaigns/${encodeURIComponent(id)}/reset`,
            body,
            fetchImpl,
          });
          printOutput(res.data, { stdout });
          return 0;
        }
      }
      if (sub === 'ingest') {
        const parsed = parseJsonInput(flags);
        const body = Array.isArray(parsed) ? { leads: parsed } : parsed || { leads: [buildLeadFromFlags(flags)] };
        if (dryRun) {
          printOutput({ dry_run: true, method: 'POST', route: '/outreach/ingest', body }, { stdout });
          return 0;
        }
        const res = await apiRequest({ baseUrl, token, method: 'POST', route: '/outreach/ingest', body, fetchImpl });
        printOutput(res.data, { stdout });
        return 0;
      }
      if (sub === 'activities') {
        const res = await apiRequest({
          baseUrl,
          token,
          method: 'GET',
          route: '/outreach/activities',
          query: { lead_id: flags.lead, platform: flags.platform },
          fetchImpl,
        });
        printOutput(res.data, { stdout });
        return 0;
      }
      if (sub === 'reply-drafts') {
        if (!action || action === 'list') {
          const res = await apiRequest({ baseUrl, token, method: 'GET', route: '/outreach/reply-drafts', fetchImpl });
          printOutput(res.data, { stdout });
          return 0;
        }
        if (['approve', 'escalate', 'discard'].includes(action)) {
          if (!id) throw new Error('Missing reply draft ID.');
          const route = `/outreach/reply-drafts/${id}/${action}`;
          if (dryRun) {
            printOutput({ dry_run: true, method: 'POST', route }, { stdout });
            return 0;
          }
          const res = await apiRequest({ baseUrl, token, method: 'POST', route, body: {}, fetchImpl });
          printOutput(res.data, { stdout });
          return 0;
        }
      }
      if (sub === 'precall') {
        if (!action || action === 'list') {
          const res = await apiRequest({ baseUrl, token, method: 'GET', route: '/outreach/precall-bookings', fetchImpl });
          printOutput(res.data, { stdout });
          return 0;
        }
        if (action === 'create') {
          const body = parseJsonInput(flags) || {};
          if (dryRun) {
            printOutput({ dry_run: true, method: 'POST', route: '/outreach/precall-bookings', body }, { stdout });
            return 0;
          }
          const res = await apiRequest({ baseUrl, token, method: 'POST', route: '/outreach/precall-bookings', body, fetchImpl });
          printOutput(res.data, { stdout });
          return 0;
        }
      }
      if (sub === 'assets') {
        const route = action === 'catalog' ? '/outreach/assets/catalog' : '/outreach/assets';
        if (!action || action === 'list' || action === 'catalog') {
          const res = await apiRequest({ baseUrl, token, method: 'GET', route, fetchImpl });
          printOutput(res.data, { stdout });
          return 0;
        }
        if (action === 'generate' || action === 'upload') {
          const body = parseJsonInput(flags) || {};
          const postRoute = `/outreach/assets/${action}`;
          if (dryRun) {
            printOutput({ dry_run: true, method: 'POST', route: postRoute, body }, { stdout });
            return 0;
          }
          const res = await apiRequest({ baseUrl, token, method: 'POST', route: postRoute, body, fetchImpl });
          printOutput(res.data, { stdout });
          return 0;
        }
      }
      if (sub === 'comments' && action === 'draft') {
        const body = parseJsonInput(flags) || {};
        if (dryRun) {
          printOutput({ dry_run: true, method: 'POST', route: '/outreach/comments/draft', body }, { stdout });
          return 0;
        }
        const res = await apiRequest({ baseUrl, token, method: 'POST', route: '/outreach/comments/draft', body, fetchImpl });
        printOutput(res.data, { stdout });
        return 0;
      }
      throw new Error(`Unknown outreach subcommand: ${sub || '(none)'}`);
    }

    stderr.write(`Unknown command: ${cmd}. Run \`alchemy --help\` for usage.\n`);
    return 1;
  } catch (err) {
    if (err.status === 403 && err.payload?.required_scope) {
      stderr.write(
        `Permission denied (HTTP 403): missing scope "${err.payload.required_scope}".\n` +
          `Generate a key with "${err.payload.required_scope}" enabled at: ${deriveExtensionUrl(baseUrl)}\n`
      );
      return 1;
    }
    stderr.write(`Error: ${err.message}\n`);
    return 1;
  }
}
