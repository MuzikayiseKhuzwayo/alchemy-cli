export const SKILL_VERSION = '1.2.0';

export const FULL_SKILL_MARKDOWN = `---
name: alchemy
description: >-
  Operate the user's Alchemy CRM & Multichannel Outreach workspace
  (https://engine.techfusion-alchemy.xyz) via the standalone alchemy CLI or
  Hosted MCP server. Push leads, inspect & update campaigns (schedules, limits,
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
alchemy leads push --name "Jane Doe" --company "Acme Realty" --linkedin "https://www.linkedin.com/in/janedoe/" --dry-run
alchemy leads push --file leads.jsonl
\`\`\`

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
- Campaign management tools: \`alchemy_list_campaigns\`, \`alchemy_update_campaign\`

## 4. Scope Safety Rules
- Every key is pinned to a single workspace (\`team:<id>\`) and enforced server-side.
- Default Agent keys grant \`crm:read\`, \`crm:write\` (includes updating campaign schedules, limits, and status), \`outreach:read\`, \`outreach:ingest\`, and \`outreach:draft\`.
- Elevated scopes (\`outreach:enroll\`, \`outreach:send\`, \`crm:delete\`, \`ops:admin\`) return \`HTTP 403\` with \`required_scope\` unless explicitly enabled when minting the key. Never attempt to bypass scope errors — tell the user which scope is missing and direct them to \`https://engine.techfusion-alchemy.xyz/crm/extension\`.
`;
