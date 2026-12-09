# OpsContext MCP — Incident & Runbook Context Server (Codegeist 2026)

**OpsContext MCP** is an Atlassian Forge app (*Runs on Atlassian* eligible, zero external servers) that connects **Jira Service Management incidents**, **Confluence runbooks**, **Teamwork Graph topology**, and **deployment change signals** into a unified set of **6 MCP tools** (`rovo:mcp`), a **Rovo Agent + Skill** (`Incident Copilot`), a **Jira Global Workspace**, and a **Jira Issue Panel**.

One Forge deployment serves both sides:
- **Inside Atlassian**: directly inside Jira (`Apps → OpsContext Incident Copilot` global workspace & issue panel) and **Rovo Chat** (`Incident Copilot` + `incident-triage-skill`).
- **Outside Atlassian**: connected over OAuth 2.1 at `https://mcp.atlassian.com/forge/<app-uuid>` from Claude Code, Cursor, or any MCP-compatible client (see [skill.md](./skill.md)).

## Exposed MCP Tools (`rovo:mcp`)

| Tool Key | Verb | Purpose |
| :--- | :---: | :--- |
| `fetch-incident-context` | `GET` | Fetches live Jira/JSM incident details (with seed fallback), correlates matching Confluence runbooks, remote links, recent deployments, Teamwork Graph signals, and KVS timeline. |
| `query-change-impact` | `GET` | Queries Teamwork Graph Curated/Direct Object signals (teams, linked deployments/PRs, Confluence contributors) and flags high-risk releases in the blast radius. |
| `find-similar-incidents` | `GET` | Ranks live Jira issues and historical resolved incidents by symptom, error signature, and service overlap without duplicates. |
| `link-runbook` | `UPDATE` | Attaches a Confluence runbook to a Jira incident via Jira Remote Link upsert, structured Jira comment, and Forge KVS persistence. |
| `post-timeline-note` | `CREATE` | Appends a timestamped triage entry (`observation`, `hypothesis`, `mitigation`, `handoff`) to Forge KVS and Jira comments. |
| `setup-demo-data` | `CREATE` | Idempotently provisions a real Confluence runbook page (`RB-201`), a live Jira incident (`svc:checkout-api`, `opscx:demo`), and a Jira Remote Link on any site. |

## Forge Modules (`src/manifest.yml`)

- `jira:globalPage` (`ops-context-workspace`) — Workspace hub for fresh/issue-free sites with one-click live demo provisioning and an issue inspector.
- `jira:issuePanel` (`ops-context-issue-panel`) — Native UI Kit 2 (`@forge/react`) panel with **Overview & Risk**, **Runbooks**, and **Timeline & MCP** tabs.
- `rovo:agent` (`incident-copilot-agent`) + `rovo:skill` (`incident-triage-skill`) — Built-in Rovo Incident Copilot.
- `rovo:mcp` (`ops-context-mcp-server`) — Exposes all 6 actions as an Atlassian-managed OAuth 2.1 MCP server.

## Local Verification (No Atlassian Login Required)

```bash
cd src
npm install
npm test
```

## Deploy & Connect to Your Cloud Developer Site

1. Create a free developer bundle site at `https://go.atlassian.com/cloud-dev` and verify Rovo is enabled.
2. Create an Atlassian API token at `https://id.atlassian.com/manage-profile/security/api-tokens`.
3. Authenticate, register the app ID, deploy, and install:

```bash
cd src
npx forge login
npx forge register ops-context-mcp
npx forge lint
npx forge deploy -e production
npx forge install -e production -p Jira --confirm-scopes
npx forge install -e production -p Confluence --confirm-scopes
```

4. Enable external MCP exposure in **Atlassian Administration → Apps → Sites → your site → Connected apps → OpsContext MCP → Tools**, then connect your MCP client to `https://mcp.atlassian.com/forge/<app-uuid>`.

## Policies & Support

- **Support / Issues:** https://github.com/rhtlemfwkd-tech/ops-context-mcp/issues
- **Privacy Policy:** [PRIVACY.md](./PRIVACY.md)
- **Terms of Service:** [TERMS.md](./TERMS.md)
- **License:** [MIT](./LICENSE)
