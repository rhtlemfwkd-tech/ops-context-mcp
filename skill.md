---
name: ops-context-mcp
description: Connect third-party AI coding agents (Claude Code, Cursor, Codex) to Atlassian OpsContext MCP for live Jira incident triage, Confluence runbook retrieval/linking, and Teamwork Graph impact analysis.
---

# OpsContext MCP Skill (External Agents)

Use this skill when connecting an external AI agent to an Atlassian Cloud site that has **OpsContext MCP** installed.

## MCP Server Endpoint

- **Forge MCP Gateway**: `https://mcp.atlassian.com/forge/8c0c38e3-ed2f-4207-83f8-1c6c23431e9b`
- **Transport**: Streamable HTTP with Atlassian OAuth 2.1 consent

### Quick Setup (Claude Code)

```bash
claude mcp add --transport http ops-context-mcp \
  https://mcp.atlassian.com/forge/8c0c38e3-ed2f-4207-83f8-1c6c23431e9b
```

Run `/mcp` in Claude Code, complete the OAuth 2.1 browser consent, and select the target Atlassian site where an admin has enabled OpsContext MCP tools under **Admin → Apps → Sites → Connected apps → OpsContext MCP → Tools selection**.

## Available MCP Tools

1. `fetch-incident-context` — Correlate a Jira/JSM incident key or symptom query with Confluence runbooks, deployments, Jira remote links, and Teamwork Graph metadata.
2. `query-change-impact` — Inspect service ownership, Teamwork Graph linked teams/work items/deployments, and recent high-risk releases.
3. `find-similar-incidents` — Search live Jira issues and historical resolved incidents for proven mitigations.
4. `link-runbook` — Attach a Confluence runbook to a Jira incident via Jira Remote Link, structured Jira comment, and Forge KVS.
5. `post-timeline-note` — Append a timestamped `observation`, `hypothesis`, `mitigation`, or `handoff` note to Jira + KVS.
6. `setup-demo-data` — Provision a real Confluence runbook page, Jira incident issue, and remote link on a fresh site for instant end-to-end testing.

## Recommended Triage Sequence

1. Run `fetch-incident-context` with `issueKey` or symptom keywords.
2. If the site is empty, run `setup-demo-data` (only when requested) to create live test artifacts.
3. Run `query-change-impact` and `find-similar-incidents` in parallel.
4. Present confirmed evidence vs. hypotheses with exact Jira/Confluence URLs before proposing mutations (`link-runbook`, `post-timeline-note`).
