# Alchemy CLI (`@techfusion/alchemy-cli`)

Standalone CLI for Alchemy CRM & Multichannel Outreach (`https://engine.techfusion-alchemy.xyz`).

## Quick Start (Agents & Humans)

Hand your agent:

```text
set up https://techfusion-alchemy.xyz/SKILL.md
```

Or install manually:

```bash
# macOS / Linux
curl -fsSL https://techfusion-alchemy.xyz/install.sh | sh

# Windows PowerShell
irm https://techfusion-alchemy.xyz/install.ps1 | iex
```

Then authenticate in one click and write the bundled agent skill:

```bash
alchemy setup --client antigravity
alchemy skill get -o ~/.gemini/config/skills/alchemy/SKILL.md
alchemy whoami
```

## Development & Tests

```bash
npm test
```
