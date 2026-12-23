export const SKILL_VERSION = '1.3.1';

export const FULL_SKILL_MARKDOWN = `---
name: alchemy
description: >-
  Operate the user's Alchemy CRM & Multichannel Outreach workspace
  (https://engine.techfusion-alchemy.xyz) via the standalone alchemy CLI or
  Hosted MCP server. Push leads, inspect, configure & reset campaigns
  (blueprints, brand kits, reply grounding, asset modals, schedules, limits,
  status, sequences), manage deals/tasks/quotes/invoices, draft social replies,
  and query multichannel analytics with workspace-pinned, server-enforced scoped
  API keys.
metadata:
  version: "${SKILL_VERSION}"
---

# Alchemy CRM & Multichannel Outreach

Use the \`alchemy\` CLI (v${SKILL_VERSION}) to interact with the user's Alchemy workspace (\`https://engine.techfusion-alchemy.xyz/crm/api/v2\`).

## 1. Check Auth & Version

\`\`\`bash
alchemy whoami
\`\`\`

- If not authenticated, run \`alchemy setup --client <agent-name>\` (opens the user's browser for 1-click scoped key approval at \`https://engine.techfusion-alchemy.xyz/crm/extension\`) or \`alchemy login --token <api-key>\`.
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

## 3. Hosted MCP Alternative (Zero CLI Required)

Any MCP-capable client can connect directly via Streamable HTTP JSON-RPC:
- Endpoint: \`https://engine.techfusion-alchemy.xyz/mcp\` (or \`https://engine.techfusion-alchemy.xyz/crm/api/v2/mcp\`)
- Auth Header: \`Authorization: Bearer <scoped-api-key>\`
- Campaign management tools: \`alchemy_list_campaigns\`, \`alchemy_update_campaign\`, \`alchemy_setup_campaign\`, \`alchemy_reset_campaign\`

## 4. Scope Safety Rules
- Every key is pinned to a single workspace (\`team:<id>\`) and enforced server-side.
- Default Agent keys grant \`crm:read\`, \`crm:write\` (includes updating/setting up campaigns and resetting \`config\`/\`assets\`), \`outreach:read\`, \`outreach:ingest\`, and \`outreach:draft\`.
- Elevated scopes (\`outreach:enroll\`, \`outreach:send\`, \`crm:delete\`, \`ops:admin\`) return \`HTTP 403\` with \`required_scope\` unless explicitly enabled when minting the key. Never attempt to bypass scope errors — tell the user which scope is missing and direct them to \`https://engine.techfusion-alchemy.xyz/crm/extension\`.
`;
