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
    assert.match(written, /metadata:\s*\n\s*version:\s*"1\.5\.0"/);
    assert.match(written, /alchemy outreach campaigns update/);
    assert.match(written, /alchemy outreach campaigns setup/);
    assert.match(written, /alchemy meetings list/);
    assert.match(written, /alchemy meetings prep --criterion/);
    assert.match(written, /alchemy meetings ingest --provider/);
    assert.match(written, /alchemy meetings close/);
    assert.match(written, /alchemy meetings audit/);
    assert.match(written, /alchemy meetings report --days 30/);
    assert.match(written, /alchemy_meeting_prep/);
    assert.match(written, /--with-sequence/);
    assert.match(written, /alchemy outreach campaigns reset/);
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

test('alchemy outreach campaigns get and update support single id, --all-active, and --dry-run', async () => {
  const calls = [];
  const { server, baseUrl } = await startMockServer(({ method, url, body }) => {
    calls.push({ method, url, body });
    if (method === 'GET' && url === '/crm/api/v2/outreach/campaigns?status=active') {
      return {
        status: 200,
        body: {
          data: [
            { id: 'camp-1', name: 'Camp 1', platform: 'linkedin', status: 'active', active_start_hour: 8, active_end_hour: 18 },
            { id: 'camp-2', name: 'Camp 2', platform: 'email', status: 'active', active_start_hour: 8, active_end_hour: 18 },
          ],
        },
      };
    }
    if (method === 'GET' && url === '/crm/api/v2/outreach/campaigns/camp-1') {
      return {
        status: 200,
        body: { data: { id: 'camp-1', name: 'Camp 1', active_start_hour: 8, active_end_hour: 18 } },
      };
    }
    if (method === 'PATCH' && url.startsWith('/crm/api/v2/outreach/campaigns/')) {
      const id = url.split('/').pop();
      return {
        status: 200,
        body: { data: { id, ...body } },
      };
    }
    return { status: 404, body: { message: 'Not found' } };
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alchemy-camp-'));
  const configPath = path.join(tmpDir, 'config.json');
  fs.writeFileSync(configPath, JSON.stringify({ baseUrl, token: 'alc_test_123' }));

  try {
    // 1. get single campaign
    const getOut = makeStream();
    assert.equal(await runCli(['outreach', 'campaigns', 'get', 'camp-1'], { stdout: getOut, stderr: makeStream(), configPath }), 0);
    assert.equal(JSON.parse(getOut.text()).data.id, 'camp-1');

    // 2. dry-run single update makes no PATCH call
    const dryOut = makeStream();
    assert.equal(
      await runCli(['outreach', 'campaigns', 'update', 'camp-1', '--start-hour', '6', '--end-hour', '21', '--dry-run'], {
        stdout: dryOut,
        stderr: makeStream(),
        configPath,
      }),
      0
    );
    const dryJson = JSON.parse(dryOut.text());
    assert.equal(dryJson.dry_run, true);
    assert.equal(dryJson.method, 'PATCH');
    assert.deepEqual(dryJson.body, { active_start_hour: 6, active_end_hour: 21 });

    // 3. --all-active live update patches both active campaigns
    const allOut = makeStream();
    assert.equal(
      await runCli(['outreach', 'campaigns', 'update', '--all-active', '--start-hour', '6', '--end-hour', '21'], {
        stdout: allOut,
        stderr: makeStream(),
        configPath,
      }),
      0
    );
    const allJson = JSON.parse(allOut.text());
    assert.equal(allJson.updated, 2);
    assert.equal(calls.filter((c) => c.method === 'PATCH').length, 2);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('alchemy outreach campaigns setup and reset forward blueprint, --with-sequence, file, scope, confirm, and server-side dry-run flags', async () => {
  const calls = [];
  const { server, baseUrl } = await startMockServer(({ method, url, body }) => {
    calls.push({ method, url, body });
    if (method === 'POST' && url === '/crm/api/v2/outreach/campaigns/camp-1/setup') {
      return {
        status: 200,
        body: {
          dry_run: Boolean(body?.dry_run),
          blueprint_applied: body?.blueprint_key ?? null,
          changes: {
            reply_booking_url: { from: null, to: body?.reply_booking_url ?? null },
            include_sequence: { from: false, to: Boolean(body?.include_sequence) },
          },
          data: { id: 'camp-1', ...body },
        },
      };
    }
    if (method === 'POST' && url === '/crm/api/v2/outreach/campaigns/camp-1/reset') {
      if (body?.scope === 'recipients' && !body?.dry_run && !body?.confirm) {
        return { status: 422, body: { message: 'Pass confirm=true to reset campaign recipients' } };
      }
      return {
        status: 200,
        body: {
          dry_run: Boolean(body?.dry_run),
          scope: body?.scope,
          blueprint_applied: body?.blueprint_key ?? null,
          changes: { brand_kit_json: { from: 'paper', to: 'obsidian' } },
          assets_marked_for_regeneration: body?.scope === 'assets' ? 3 : 0,
          recipients_reset: body?.scope === 'recipients' ? 2 : 0,
          recipients_preserved_sent: body?.scope === 'recipients' ? 1 : 0,
        },
      };
    }
    return { status: 404, body: { message: 'Not found' } };
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alchemy-setup-reset-'));
  const configPath = path.join(tmpDir, 'config.json');
  const payloadFile = path.join(tmpDir, 'setup.json');
  fs.writeFileSync(configPath, JSON.stringify({ baseUrl, token: 'alc_test_123' }));
  fs.writeFileSync(
    payloadFile,
    JSON.stringify({ reply_booking_url: 'https://cal.com/alchemy/15min', priority: 20 })
  );

  try {
    // 1. setup with --blueprint, --with-sequence, --file, and server-side --dry-run
    const setupOut = makeStream();
    const setupCode = await runCli(
      ['outreach', 'campaigns', 'setup', 'camp-1', '--blueprint', 'skool_community_owner', '--with-sequence', '--file', payloadFile, '--dry-run'],
      { stdout: setupOut, stderr: makeStream(), configPath }
    );
    assert.equal(setupCode, 0);
    assert.equal(calls.length, 1);
    const setupJson = JSON.parse(setupOut.text());
    assert.equal(setupJson.dry_run, true);
    assert.equal(setupJson.blueprint_applied, 'skool_community_owner');
    assert.equal(setupJson.changes.include_sequence.to, true);
    assert.equal(calls[0].body.reply_booking_url, 'https://cal.com/alchemy/15min');
    assert.equal(calls[0].body.priority, 20);
    assert.equal(calls[0].body.include_sequence, true);
    assert.equal(calls[0].body.dry_run, true);

    // 2. reset config with --blueprint and server-side --dry-run
    const resetCfgOut = makeStream();
    const resetCfgCode = await runCli(
      ['outreach', 'campaigns', 'reset', 'camp-1', '--scope', 'config', '--blueprint', 'b2b_diagnostic', '--dry-run'],
      { stdout: resetCfgOut, stderr: makeStream(), configPath }
    );
    assert.equal(resetCfgCode, 0);
    assert.equal(calls.length, 2);
    const resetCfgJson = JSON.parse(resetCfgOut.text());
    assert.equal(resetCfgJson.scope, 'config');
    assert.equal(resetCfgJson.blueprint_applied, 'b2b_diagnostic');
    assert.equal(resetCfgJson.dry_run, true);
    assert.equal(resetCfgJson.changes.brand_kit_json.to, 'obsidian');
    assert.equal(calls[1].body.dry_run, true);

    // 3. reset recipients with --confirm
    const resetRecipOut = makeStream();
    const resetRecipCode = await runCli(
      ['outreach', 'campaigns', 'reset', 'camp-1', '--scope', 'recipients', '--confirm'],
      { stdout: resetRecipOut, stderr: makeStream(), configPath }
    );
    assert.equal(resetRecipCode, 0);
    assert.equal(calls.length, 3);
    const resetRecipJson = JSON.parse(resetRecipOut.text());
    assert.equal(resetRecipJson.scope, 'recipients');
    assert.equal(resetRecipJson.recipients_reset, 2);
    assert.equal(resetRecipJson.recipients_preserved_sent, 1);
    assert.equal(calls[2].body.confirm, true);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('alchemy meetings subcommands cover list, prep, ingest, close, audit, report, and --dry-run', async () => {
  const calls = [];
  const { server, baseUrl } = await startMockServer(({ method, url, body }) => {
    calls.push({ method, url, body });
    if (method === 'GET' && url.startsWith('/crm/api/v2/meetings/outcomes')) {
      return {
        status: 200,
        body: {
          data: [{ id: 12, mode: 'external_revenue', series_key: 'acme-pilot', outcome_status: 'hit', lag_status: 'pending_7d' }],
        },
      };
    }
    if (method === 'POST' && url === '/crm/api/v2/meetings/prep') {
      return {
        status: 201,
        body: {
          data: { id: 12, success_criterion: body.success_criterion, mode: body.mode || 'external_revenue' },
        },
      };
    }
    if (method === 'POST' && url === '/crm/api/v2/meetings/artifacts/google_meet_gemini') {
      return {
        status: 201,
        body: {
          data: { id: 12, source_provider: 'google_meet_gemini', host_talk_share_pct: 32.5 },
          diagnostics: { flags: [] },
          tasks_created: body.create_tasks ? 1 : 0,
        },
      };
    }
    if (method === 'POST' && url === '/crm/api/v2/meetings/outcomes/12/close') {
      return {
        status: 200,
        body: {
          data: { id: 12, outcome_status: body.outcome_status, artifact_type: body.artifact_type ?? null, closer_score: body.closer_score ?? null },
        },
      };
    }
    if (method === 'POST' && url === '/crm/api/v2/meetings/outcomes/12/audit-lag') {
      return {
        status: 200,
        body: {
          data: { id: 12, lag_status: body.status, defect_code: body.defect_code ?? null },
        },
      };
    }
    if (method === 'GET' && url.startsWith('/crm/api/v2/meetings/performance/report')) {
      return {
        status: 200,
        body: {
          data: { window_days: 14, metrics: { show_rate_pct: 85.0, verified_hit_rate_pct: 75.0 }, hard_triggers: [] },
        },
      };
    }
    return { status: 404, body: { message: 'Not found' } };
  });

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'alchemy-meetings-'));
  const configPath = path.join(tmpDir, 'config.json');
  const notesPath = path.join(tmpDir, 'notes.md');
  fs.writeFileSync(configPath, JSON.stringify({ baseUrl, token: 'alc_test_123' }));
  fs.writeFileSync(notesPath, '## **Acme Pilot**\n\nMuzi: Welcome!\nAlex: Ready to start the pilot.\n');

  try {
    // 1. list with filters
    const listOut = makeStream();
    assert.equal(
      await runCli(['meetings', 'list', '--mode', 'external_revenue', '--series', 'acme-pilot', '--pending-lag'], {
        stdout: listOut,
        stderr: makeStream(),
        configPath,
      }),
      0
    );
    assert.equal(calls[0].method, 'GET');
    assert.equal(calls[0].url, '/crm/api/v2/meetings/outcomes?mode=external_revenue&series_key=acme-pilot&pending_lag=1');
    assert.equal(JSON.parse(listOut.text()).data[0].id, 12);

    // 2. prep dry-run (no network call) & live
    const prepDryOut = makeStream();
    assert.equal(
      await runCli(
        ['meetings', 'prep', '--criterion', 'Lock pilot scope', '--lead', '108', '--booking', '42', '--mode', 'external_revenue', '--series', 'acme-pilot', '--dry-run'],
        { stdout: prepDryOut, stderr: makeStream(), configPath }
      ),
      0
    );
    assert.equal(calls.length, 1);
    const prepDryJson = JSON.parse(prepDryOut.text());
    assert.equal(prepDryJson.dry_run, true);
    assert.equal(prepDryJson.route, '/meetings/prep');
    assert.equal(prepDryJson.body.lead_id, 108);
    assert.equal(prepDryJson.body.pre_call_booking_id, 42);

    const prepOut = makeStream();
    assert.equal(
      await runCli(
        ['meetings', 'prep', '--criterion', 'Lock pilot scope', '--lead', '108', '--booking', '42', '--mode', 'external_revenue', '--series', 'acme-pilot'],
        { stdout: prepOut, stderr: makeStream(), configPath }
      ),
      0
    );
    assert.equal(calls.length, 2);
    assert.equal(calls[1].url, '/crm/api/v2/meetings/prep');
    assert.equal(calls[1].body.success_criterion, 'Lock pilot scope');

    // 3. ingest dry-run & live with markdown file + --create-tasks
    const ingestDryOut = makeStream();
    assert.equal(
      await runCli(
        ['meetings', 'ingest', '--provider', 'google_meet_gemini', '--file', notesPath, '--host', 'Muzi', '--mode', 'external_revenue', '--series', 'acme-pilot', '--create-tasks', '--dry-run'],
        { stdout: ingestDryOut, stderr: makeStream(), configPath }
      ),
      0
    );
    assert.equal(calls.length, 2);
    const ingestDryJson = JSON.parse(ingestDryOut.text());
    assert.equal(ingestDryJson.dry_run, true);
    assert.equal(ingestDryJson.route, '/meetings/artifacts/google_meet_gemini');
    assert.match(ingestDryJson.body.raw_markdown, /Acme Pilot/);
    assert.equal(ingestDryJson.body.create_tasks, true);

    const ingestOut = makeStream();
    assert.equal(
      await runCli(
        ['meetings', 'ingest', '--provider', 'google_meet_gemini', '--file', notesPath, '--host', 'Muzi', '--mode', 'external_revenue', '--series', 'acme-pilot', '--create-tasks'],
        { stdout: ingestOut, stderr: makeStream(), configPath }
      ),
      0
    );
    assert.equal(calls.length, 3);
    assert.equal(calls[2].url, '/crm/api/v2/meetings/artifacts/google_meet_gemini');
    assert.equal(JSON.parse(ingestOut.text()).tasks_created, 1);

    // 4. close dry-run & live
    const closeDryOut = makeStream();
    assert.equal(
      await runCli(
        ['meetings', 'close', '12', '--outcome', 'hit', '--artifact-type', 'next_meeting', '--artifact', 'Kickoff booked', '--closer-score', '6', '--dry-run'],
        { stdout: closeDryOut, stderr: makeStream(), configPath }
      ),
      0
    );
    assert.equal(calls.length, 3);
    assert.equal(JSON.parse(closeDryOut.text()).body.closer_score, 6);

    const closeOut = makeStream();
    assert.equal(
      await runCli(
        ['meetings', 'close', '12', '--outcome', 'hit', '--artifact-type', 'next_meeting', '--artifact', 'Kickoff booked', '--closer-score', '6'],
        { stdout: closeOut, stderr: makeStream(), configPath }
      ),
      0
    );
    assert.equal(calls.length, 4);
    assert.equal(calls[3].url, '/crm/api/v2/meetings/outcomes/12/close');
    assert.equal(calls[3].body.artifact_summary, 'Kickoff booked');
    assert.equal(calls[3].body.closer_score, 6);

    // 5. audit dry-run & live
    const auditDryOut = makeStream();
    assert.equal(
      await runCli(['meetings', 'audit', '12', '--status', 'false_hit', '--defect', 'hollow_close', '--dry-run'], {
        stdout: auditDryOut,
        stderr: makeStream(),
        configPath,
      }),
      0
    );
    assert.equal(calls.length, 4);
    assert.equal(JSON.parse(auditDryOut.text()).body.defect_code, 'hollow_close');

    const auditOut = makeStream();
    assert.equal(
      await runCli(['meetings', 'audit', '12', '--status', 'verified'], {
        stdout: auditOut,
        stderr: makeStream(),
        configPath,
      }),
      0
    );
    assert.equal(calls.length, 5);
    assert.equal(calls[4].url, '/crm/api/v2/meetings/outcomes/12/audit-lag');
    assert.equal(JSON.parse(auditOut.text()).data.lag_status, 'verified');

    // 6. report
    const reportOut = makeStream();
    assert.equal(
      await runCli(['meetings', 'report', '--days', '14'], { stdout: reportOut, stderr: makeStream(), configPath }),
      0
    );
    assert.equal(calls.length, 6);
    assert.equal(calls[5].url, '/crm/api/v2/meetings/performance/report?days=14');
    assert.equal(JSON.parse(reportOut.text()).data.metrics.show_rate_pct, 85);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
