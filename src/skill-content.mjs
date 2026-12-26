export const SKILL_VERSION = '1.5.0';

export const FULL_SKILL_MARKDOWN = `---
name: alchemy
description: >-
  Operate the user's Alchemy CRM & Multichannel Outreach workspace
  (https://engine.techfusion-alchemy.xyz) via the standalone alchemy CLI or
  Hosted MCP server. Push leads, inspect, configure & reset campaigns
  (blueprints, brand kits, reply grounding, asset modals, schedules, limits,
  status, sequences), run pre-meeting prep & post-meeting performance analysis
  (Google Meet Gemini, Fireflies, Fathom, Otter, Granola, Zoom, Teams, manual),
  manage deals/tasks/quotes/invoices, draft social replies, and query
  multichannel & meeting analytics with workspace-pinned, scoped API keys.
metadata:
  version: "${SKILL_VERSION}"
---

# Alchemy CRM & Multichannel Outreach

Use the \`alchemy\` CLI (v${SKILL_VERSION}) and the workspace API (\`https://engine.techfusion-alchemy.xyz/crm/api/v2\`) to run the user's CRM, multichannel outreach, and full meeting lifecycle (pre-meeting prep, post-meeting analysis, and performance insights).

## 1. Check Auth & Version

\`\`\`bash
alchemy whoami
\`\`\`

- If not authenticated, run \`alchemy setup --client <agent-name>\` (opens the user's browser for 1-click scoped key approval at \`https://engine.techfusion-alchemy.xyz/crm/extension\`) or \`alchemy login --token <api-key>\`.
- The saved token lives in \`~/.alchemy/config.json\` and authenticates all \`https://engine.techfusion-alchemy.xyz/crm/api/v2/*\` requests via \`Authorization: Bearer <token>\`.
- If the installed CLI version is newer than this skill's \`metadata.version\`, refresh this file with:

\`\`\`bash
alchemy skill get -o <skills-dir>/alchemy/SKILL.md
\`\`\`

## 2. Core Commands (Always Prefer \`--dry-run\` Before Mutating)

### Push Leads & Multichannel Outreach Campaigns
\`\`\`bash
alchemy outreach metadata
alchemy outreach campaigns list [--platform linkedin] [--status active]
alchemy outreach campaigns get <campaign_id>
alchemy outreach campaigns update <campaign_id> --data '{"active_start_hour":6,"active_end_hour":21}' --dry-run
alchemy outreach campaigns update --all-active --start-hour 6 --end-hour 21 --dry-run
alchemy outreach campaigns update <campaign_id> --status paused --dry-run
alchemy outreach campaigns setup <campaign_id> --blueprint skool_community_owner --with-sequence --data '{"reply_booking_url":"https://cal.com/you/15min"}' --dry-run
alchemy outreach campaigns setup <campaign_id> --file campaign-setup.json
alchemy outreach campaigns reset <campaign_id> --scope config [--blueprint b2b_diagnostic] --dry-run
alchemy outreach campaigns reset <campaign_id> --scope assets --dry-run
alchemy outreach campaigns reset <campaign_id> --scope recipients --dry-run
alchemy outreach campaigns reset <campaign_id> --scope recipients --confirm
alchemy leads push --name "Jane Doe" --company "Acme Realty" --linkedin "https://www.linkedin.com/in/janedoe/" --dry-run
alchemy leads push --file leads.jsonl
\`\`\`

### Campaign Blueprints & Brand Kit Theme Presets
- **Available Blueprints (\`--blueprint\` / \`blueprint_key\`):**
  - \`skool_community_owner\` — Skool / Community Owner Growth & Retention Audit (default preset: \`paper\`)
  - \`b2b_diagnostic\` — B2B Outbound & Pipeline Diagnostic (default preset: \`obsidian\`)
  - \`saas_growth_audit\` — SaaS Acquisition & Demo Conversion Audit (default preset: \`clean-saas\`)
  - \`custom\` — Custom Business Blueprint (default preset: \`obsidian\`)
- **Theme Presets (\`brand_kit_json.preset\`):**
  - \`obsidian\` (Dark Editorial), \`paper\` (Warm Executive Memo), \`clean-saas\` (Crisp Slate Briefing), \`midnight\` (Deep Navy Executive Deck)
- **Starter Sequences (\`--with-sequence\` / \`include_sequence: true\`):**
  - Pass \`--with-sequence\` on \`alchemy outreach campaigns setup\` to also populate the blueprint's default starter outreach sequence alongside the campaign configuration.
- **Server-Side \`--dry-run\` Diffs & Reset Safety Rules:**
  - Passing \`--dry-run\` to \`campaigns setup\` or \`campaigns reset\` sends \`dry_run: true\` to the live API endpoint so the server computes and returns the real \`from -> to\` \`changes\` diff, \`blueprint_applied\`, \`assets_marked_for_regeneration\`, and \`recipients_reset\` counts without mutating the database.
  - Always preview with \`--dry-run\` first before mutating.
  - \`--scope config\` resets campaign specifics (reply grounding, \`asset_modal_*\`, \`brand_kit_json\`, \`asset_blueprint_json\`) while preserving campaign name, platform, status, and recipients.
  - \`--scope assets\` marks linked outreach assets for regeneration (\`status=pending\`, clears rendered HTML) while preserving view/event analytics history.
  - \`--scope recipients\` or \`--scope all\` requires elevated scope (\`outreach:enroll\` or \`ops:admin\`) AND explicit \`--confirm\` (returns \`HTTP 422\` without \`--confirm\` when not a \`--dry-run\`). Requeues only failed/stalled/queued rows and **never** deletes or overwrites sent/replied/completed history.

### Core CRM CRUD (\`leads\`, \`deals\`, \`people\`, \`orgs\`, \`tasks\`, \`quotes\`, \`orders\`, \`invoices\`, \`products\`)
\`\`\`bash
alchemy leads list --per-page 25
alchemy deals list --per-page 25
alchemy deals create --data '{"title":"Enterprise Pilot","amount":12000}' --dry-run
alchemy tasks list
\`\`\`

### Multichannel Analytics, Drafts & Copilot
\`\`\`bash
alchemy outreach analytics
alchemy outreach status
alchemy outreach reply-drafts list
alchemy outreach precall list
alchemy outreach comments draft --data '{"platform":"linkedin","post_text":"..."}'
alchemy mcp info
\`\`\`

## 3. Meeting Performance, Pre-Call Prep & Insights

Run the full pre-meeting and post-meeting loop using first-class \`alchemy meetings\` commands (all mutations support \`--dry-run\`) with the default Agent API key (\`outreach:read\` + \`outreach:draft\`):

### A. Upcoming Meetings, Outcome History & Pending 7-Day Lag Audits
\`\`\`bash
alchemy outreach precall list
alchemy meetings list [--mode external_revenue|internal_ops] [--series <key>]
alchemy meetings list --pending-lag
\`\`\`

### B. Pre-Meeting Prep Dossier (C.L.O.S.E.R. & Internal Ops)
Lock a 1-line binary \`--criterion\` and generate a structured \`prep_brief\` pulling linked \`Lead\`, \`Deal\`, and \`PreCallBooking\` context (including the 7-block C.L.O.S.E.R. checklist and \`<= 40%\` host talk-share cap for \`external_revenue\`, or pre-read/close gates for \`internal_ops\`):
\`\`\`bash
alchemy meetings prep --criterion "Lock 30-day pilot scope and book kickoff call" --lead 108 --booking 42 --mode external_revenue --series acme-pilot --dry-run
alchemy meetings prep --criterion "Lock 30-day pilot scope and book kickoff call" --lead 108 --booking 42 --mode external_revenue --series acme-pilot
\`\`\`

### C. Post-Meeting Artifact Ingestion (Provider-Agnostic)
Ingest notes/transcripts from **any** notetaker (\`google_meet_gemini\`, \`fireflies\`, \`fathom\`, \`otter\`, \`granola\`, \`read_ai\`, \`zoom\`, \`teams\`, \`email_forward\`, or \`manual\`). Accepts \`.md\` (sent as \`raw_markdown\`), \`.txt\` (sent as \`raw_transcript\`), or \`.json\` (structured \`utterances\`/\`decisions\`/\`actions\`):
\`\`\`bash
alchemy meetings ingest --provider google_meet_gemini --file notes.md --host "Muzi" --mode external_revenue --series acme-pilot --create-tasks --dry-run
alchemy meetings ingest --provider google_meet_gemini --file notes.md --host "Muzi" --mode external_revenue --series acme-pilot --create-tasks
\`\`\`
- \`--create-tasks\` spawns CRM \`Task\` records for every **owned** action (skipping \`[Unassigned]\` orphans).
- Returns exact \`host_talk_share_pct\`, \`external_talk_share_pct\`, \`duration_minutes\`, \`orphan_action_count\`, and \`diagnostics.flags\` (\`no_show_detected\`, \`host_monologue_critical\`, \`host_talk_above_target\`, \`orphan_actions_detected\`, \`no_decisions_recorded\`). Empty or host-only transcripts auto-classify as \`no_show_external\`.

### D. Evidence-Gated Close & 7-Day Lag Audit (\`FALSE HIT\` Protection)
- **Close a held meeting:**
  - \`--outcome hit\` requires \`--artifact-type\` (\`decision\`, \`task\`, \`deal_stage\`, \`next_meeting\`, \`disqualified\`) + \`--artifact "..."\` (returns \`HTTP 422\` without evidence) and arms \`lag_status: "pending_7d"\`.
  - \`--outcome miss\` requires a closed-taxonomy \`--defect\`: \`status_theater\`, \`missing_decision_maker\`, \`unprepared_scope\`, \`orphan_action\`, \`hollow_close\`, \`re_litigated\`, or \`zombie_recurring\`.
\`\`\`bash
alchemy meetings close <outcome_id> --outcome hit --artifact-type next_meeting --artifact "Kickoff booked for Jan 4" --closer-score 6 --dry-run
alchemy meetings close <outcome_id> --outcome miss --defect hollow_close --dry-run
\`\`\`
- **Verify 7 days later:**
\`\`\`bash
alchemy meetings audit <outcome_id> --status verified --dry-run
alchemy meetings audit <outcome_id> --status false_hit --defect hollow_close --dry-run
\`\`\`

### E. Weekly 5-Minute Performance Insights & Hard Triggers
\`\`\`bash
alchemy meetings report --days 30
\`\`\`
- Returns \`metrics\` (\`show_rate_pct\`, \`verified_hit_rate_pct\`, \`false_hit_rate_pct\`, \`cost_per_outcome_hours\`, \`avg_host_talk_share_pct\`), \`host_scorecards\`, \`top_defects\`, \`totals.pending_lag_audits\`, and automated \`hard_triggers\`:
  - \`SUNSET_SERIES\` — recurring internal series \`< 70%\` Verified HIT over >= 3 sessions
  - \`CONSECUTIVE_MISSES\` — 2 consecutive \`MISS\`es in a series
  - \`EXTERNAL_FALSE_HIT_SPIKE\` — external \`FALSE HIT\` rate \`> 20%\`
  - \`LOW_SHOW_RATE\` — show rate \`< 60%\` across >= 5 scheduled slots
  - \`RE_LITIGATION\` — same \`decision_topic_key\` reopened across multiple meetings

## 4. Hosted MCP Alternative (Zero CLI Required)

Any MCP-capable client can connect directly via Streamable HTTP JSON-RPC:
- Endpoint: \`https://engine.techfusion-alchemy.xyz/mcp\` (or \`https://engine.techfusion-alchemy.xyz/crm/api/v2/mcp\`)
- Auth Header: \`Authorization: Bearer <scoped-api-key>\`
- Campaign management tools: \`alchemy_list_campaigns\`, \`alchemy_update_campaign\`, \`alchemy_setup_campaign\`, \`alchemy_reset_campaign\`
- Meeting lifecycle tools: \`alchemy_list_meeting_outcomes\`, \`alchemy_meeting_report\`, \`alchemy_meeting_prep\`, \`alchemy_ingest_meeting_artifact\`, \`alchemy_close_meeting_outcome\`

## 5. Scope Safety Rules
- Every key is pinned to a single workspace (\`team:<id>\`) and enforced server-side.
- Default Agent keys grant \`crm:read\`, \`crm:write\` (includes updating/setting up campaigns and resetting \`config\`/\`assets\`), \`outreach:read\`, \`outreach:ingest\`, and \`outreach:draft\` (covers all Meeting Prep, Artifact Ingestion, Close, Lag Audit, and Performance Report endpoints).
- Elevated scopes (\`outreach:enroll\`, \`outreach:send\`, \`crm:delete\`, \`ops:admin\`) return \`HTTP 403\` with \`required_scope\` unless explicitly enabled when minting the key. Never attempt to bypass scope errors — tell the user which scope is missing and direct them to \`https://engine.techfusion-alchemy.xyz/crm/extension\`.
`;
