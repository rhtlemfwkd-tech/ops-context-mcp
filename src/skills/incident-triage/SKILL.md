---
name: incident-triage
description: Evidence-first SRE triage workflow correlating live Jira incidents, Confluence runbooks, recent deployments, and Teamwork Graph context.
---

# Incident Triage Skill

Follow this strict evidence-first protocol whenever an engineer asks to investigate, triage, or mitigate a service incident:

1. **Fetch Live Context First**
   - Call `fetch-incident-context` with the Jira `issueKey` (if known) or a symptom/service `query`.
   - Explicitly inspect the `dataMode` and `source` fields (`live-jira`, `live-confluence`, `live-twg-curated` vs `seed-demo`). Never disguise seed fallback data as live site state.
2. **Handle Empty Sites Gracefully**
   - If the active Atlassian site has no matching incident or Confluence runbook yet, report that clearly and offer `setup-demo-data` so the user can create a real Confluence runbook page, Jira incident issue, and remote link on their site.
3. **Correlate Change Impact & Past Mitigations**
   - When a service name is identified, call `query-change-impact` to check Teamwork Graph team ownership, linked deployments/PRs, and high-risk changes.
   - Call `find-similar-incidents` to retrieve prior root causes and verified recovery steps.
4. **Separate Evidence From Hypotheses**
   - Report confirmed observations (metrics, timestamps, Jira status, Confluence page links) separately from suspected root causes.
   - Ask for confirmation before calling `link-runbook` or `post-timeline-note` unless the user explicitly requested those write actions.
