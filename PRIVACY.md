# Privacy Policy — OpsContext MCP

**Effective date:** 2026-12-09  
**Operator / Publisher:** rhtlemfwkd-tech (`https://github.com/rhtlemfwkd-tech/ops-context-mcp`)

## Summary

**OpsContext MCP** is an Atlassian Forge application (*Runs on Atlassian* eligible) that runs entirely inside Atlassian's Forge runtime. It operates **no external backend servers**, performs **no third-party analytics or tracking**, and does **not** copy or store Atlassian user personal data (such as `AccountID`) on external systems.

## Data Processed and Stored

All Atlassian API calls execute in the authenticated user's permission context (`asUser()`). Within the Atlassian-hosted **Forge Key-Value Store (KVS)** for the installed site, the app stores only operational incident triage records:

- `runbook-links:<issueKey>`: Confluence runbook page IDs, titles, URLs, and link rationale attached to an incident.
- `timeline:<issueKey>`: Incident triage timeline entries (`observation`, `hypothesis`, `mitigation`, `handoff`) explicitly submitted by users or agents.
- `demo-workspace-state`: Metadata identifying the provisioned sample incident and Confluence runbook created by `setup-demo-data`.

## External MCP Access (Optional, Admin-Controlled)

When a site administrator explicitly enables external MCP tool exposure under **Atlassian Administration → Apps → Sites → Connected apps**, external MCP clients (such as Claude Code or Cursor) connect through Atlassian's managed OAuth 2.1 gateway (`https://mcp.atlassian.com/forge/<appId>`). Access requires per-site OAuth consent and remains strictly bounded by the consenting user's existing Jira and Confluence permissions.

## Data Retention and Deletion

All stored operational records reside in Atlassian-hosted Forge KVS for your site. Uninstalling the app removes the installation and associated access grants in accordance with Atlassian Forge platform lifecycle policies.

## Children's Privacy

OpsContext MCP is a developer and site-reliability tool and is not directed at children.

## Contact

For privacy questions, support requests, or deletion inquiries:

- **GitHub Issues:** https://github.com/rhtlemfwkd-tech/ops-context-mcp/issues
- **Email:** rhtlemfwkd@gmail.com
