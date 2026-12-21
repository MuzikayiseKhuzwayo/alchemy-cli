import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCli } from '../src/alchemy.mjs';

function makeStream() {
  let buf = '';
  return {
    isTTY: false,
    write(chunk) {
      buf += String(chunk);
    },
    text() {
      return buf;
    },
  };
}

function startMockServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      const parsed = body ? JSON.parse(body) : null;
      const result = await handler({ method: req.method, url: req.url, headers: req.headers, body: parsed });
      res.writeHead(result.status || 200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(result.body ?? {}));
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}/crm/api/v2` });
    });
  });
}

test('alchemy login stores config and whoami prints team & scopes', async () => {
  const { server, baseUrl } = await startMockServer(({ url, headers }) => {
    if (url === '/crm/api/v2/auth/me' && headers.authorization === 'Bearer alc_test_123') {
      return {
        status: 200,
        body: {
          user: { id: 1, name: 'Muzi', email: 'muzi@techfusion-alchemy.xyz' },
          team: { id: 7, name: 'Techfusion' },
          token: { name: 'agent-cli', scopes: ['crm:read', 'outreach:ingest'] },
        },
      };
    }
    return { status: 401, body: { message: 'Unauthenticated.' } };
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alchemy-cli-'));
  const configPath = path.join(tmpDir, 'config.json');

  try {
    const out1 = makeStream();
    const err1 = makeStream();
    const code1 = await runCli(['login', '--base-url', baseUrl, '--token', 'alc_test_123'], {
      stdout: out1,
      stderr: err1,
      configPath,
    });
    assert.equal(code1, 0, err1.text());
    assert.equal(JSON.parse(out1.text()).team.name, 'Techfusion');

    const out2 = makeStream();
    const code2 = await runCli(['whoami'], { stdout: out2, stderr: makeStream(), configPath });
    assert.equal(code2, 0);
    assert.deepEqual(JSON.parse(out2.text()).token.scopes, ['crm:read', 'outreach:ingest']);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('alchemy leads push sends ingest payload and surfaces 403 scope guidance', async () => {
  const received = [];
  const { server, baseUrl } = await startMockServer(({ method, url, body }) => {
    received.push({ method, url, body });
    if (body?.leads?.[0]?.campaigns) {
      return {
        status: 403,
        body: { message: 'Missing required API scope: outreach:enroll.', required_scope: 'outreach:enroll' },
      };
    }
    return { status: 200, body: { data: { summary: { processed: 1, leads_created: 1 } } } };
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alchemy-cli-'));
  const configPath = path.join(tmpDir, 'config.json');
  fs.writeFileSync(configPath, JSON.stringify({ baseUrl, token: 'alc_test_123' }));

  try {
    // 1. Dry-run makes zero network calls
    const dryOut = makeStream();
    const dryCode = await runCli(
      ['leads', 'push', '--name', 'Jane Doe', '--company', 'Acme Realty', '--linkedin', 'https://linkedin.com/in/janedoe', '--dry-run'],
      { stdout: dryOut, stderr: makeStream(), configPath }
    );
    assert.equal(dryCode, 0);
    assert.equal(received.length, 0);
    assert.equal(JSON.parse(dryOut.text()).dry_run, true);

    // 2. Live push without campaign succeeds
    const liveOut = makeStream();
    const liveCode = await runCli(
      ['leads', 'push', '--name', 'Jane Doe', '--company', 'Acme Realty', '--linkedin', 'https://linkedin.com/in/janedoe'],
      { stdout: liveOut, stderr: makeStream(), configPath }
    );
    assert.equal(liveCode, 0);
    assert.equal(received.length, 1);
    assert.equal(received[0].body.leads[0].full_name, 'Jane Doe');

    // 3. Push with campaign when key lacks outreach:enroll surfaces actionable 403 message
    const errStream = makeStream();
    const errCode = await runCli(
      ['leads', 'push', '--name', 'Jane Doe', '--company', 'Acme Realty', '--campaign', 'camp-uuid-1'],
      { stdout: makeStream(), stderr: errStream, configPath }
    );
    assert.equal(errCode, 1);
    assert.match(errStream.text(), /missing scope "outreach:enroll"/);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('alchemy skill get -o writes bundled versioned SKILL.md without network', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alchemy-skill-'));
  const skillOut = path.join(tmpDir, 'alchemy', 'SKILL.md');

  try {
    const out = makeStream();
    const code = await runCli(['skill', 'get', '-o', skillOut], { stdout: out, stderr: makeStream() });
    assert.equal(code, 0);
    const meta = JSON.parse(out.text());
    assert.equal(meta.ok, true);
    assert.equal(meta.installed_to, skillOut);

    const written = fs.readFileSync(skillOut, 'utf8');
    assert.match(written, /metadata:\s*\n\s*version:\s*"1\.1\.0"/);
    assert.match(written, /alchemy skill get -o/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('alchemy setup completes 1-click localhost browser callback login flow', async () => {
  const { server, baseUrl } = await startMockServer(({ url, headers }) => {
    if (url === '/crm/api/v2/auth/me' && headers.authorization === 'Bearer alc_browser_tok_999') {
      return {
        status: 200,
        body: {
          user: { id: 1, name: 'Muzi', email: 'muzi@techfusion-alchemy.xyz' },
          team: { id: 7, name: 'Techfusion' },
          token: { name: 'antigravity', scopes: ['crm:read', 'outreach:ingest'] },
        },
      };
    }
    return { status: 401, body: { message: 'Unauthenticated.' } };
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alchemy-setup-'));
  const configPath = path.join(tmpDir, 'config.json');

  try {
    const out = makeStream();
    const err = makeStream();
    const code = await runCli(['setup', '--client', 'antigravity', '--base-url', baseUrl], {
      stdout: out,
      stderr: err,
      configPath,
      openBrowserImpl: (openedUrl) => {
        const parsed = new URL(openedUrl);
        const cb = parsed.searchParams.get('cli_callback');
        const state = parsed.searchParams.get('cli_state');
        const cbUrl = new URL(cb);
        cbUrl.searchParams.set('state', state);
        cbUrl.searchParams.set('token', 'alc_browser_tok_999');
        cbUrl.searchParams.set('base_url', baseUrl);
        setTimeout(() => {
          fetch(cbUrl.toString()).catch(() => {});
        }, 20);
        return true;
      },
    });

    assert.equal(code, 0, err.text());
    const result = JSON.parse(out.text());
    assert.equal(result.ok, true);
    assert.equal(result.team.name, 'Techfusion');

    const saved = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    assert.equal(saved.token, 'alc_browser_tok_999');
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
