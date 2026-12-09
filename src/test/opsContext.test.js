import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeChangeImpact,
  appendTimelineEntry,
  attachRunbookToIncident,
  buildIncidentContext,
  discoverWorkspace,
  searchSimilarIncidents,
  setupDemoWorkspace,
} from '../src/core/opsContext.js';

function createMemoryKvs() {
  const store = new Map();
  return {
    getKvs: async (k) => store.get(k) ?? null,
    setKvs: async (k, v) => {
      store.set(k, v);
      return true;
    },
  };
}

test('buildIncidentContext correlates seed incident, runbook, and high-risk deployment', async () => {
  const ctx = await buildIncidentContext({ issueKey: 'OPS-101' }, createMemoryKvs());
  assert.equal(ctx.dataMode, 'seed-demo');
  assert.equal(ctx.incident.key, 'OPS-101');
  assert.equal(ctx.service, 'checkout-api');
  assert.equal(ctx.ownership.team, 'Payments Core SRE');
  assert.ok(ctx.runbooks.some((r) => r.id === 'RB-201'));
  assert.ok(ctx.recentDeployments.some((d) => d.version === 'v2.14.3'));
  assert.ok(ctx.recommendedNextActions.length >= 2);
});

test('buildIncidentContext prefers live Jira, Confluence, remote links, and Teamwork Graph', async () => {
  const mem = createMemoryKvs();
  const deps = {
    ...mem,
    getCloudId: () => 'cloud-123',
    getJiraIssue: async (key) => ({
      id: '10042',
      key,
      summary: 'checkout-api 502 surge in eu-west',
      status: 'Open',
      priority: 'P1',
      description: 'HikariPool-1 timeout observed',
      created: '2026-12-09T04:00:00Z',
      service: 'checkout-api',
      url: 'https://demo.atlassian.net/browse/LIVE-42',
    }),
    getJiraRemoteLinks: async () => [
      {
        id: 77,
        relationship: 'Runbook',
        title: 'Live Confluence Runbook: Checkout DB Recovery',
        url: 'https://demo.atlassian.net/wiki/pages/991122',
        source: 'live-jira-remotelink',
      },
    ],
    searchConfluenceRunbooks: async () => [
      {
        id: '991122',
        title: 'Live Confluence Runbook: Checkout DB Recovery',
        url: 'https://demo.atlassian.net/wiki/spaces/SRE/pages/991122',
        space: 'SRE',
        relevanceScore: 0.95,
        source: 'live-confluence',
      },
    ],
    queryTeamworkGraph: async () => ({
      mode: 'live-twg-curated',
      connected: true,
      workItem: { id: 'ari:cloud:jira:cloud-123:issue/10042', key: 'LIVE-42' },
    }),
  };

  const ctx = await buildIncidentContext({ issueKey: 'LIVE-42' }, deps);
  assert.equal(ctx.dataMode, 'live');
  assert.equal(ctx.incident.source, 'live-jira');
  assert.equal(ctx.runbooks[0].source, 'live-confluence');
  assert.equal(ctx.remoteLinks.length, 1);
  assert.equal(ctx.teamworkGraph.mode, 'live-twg-curated');
  assert.equal(ctx.teamworkGraph.connected, true);
});

test('searchSimilarIncidents ranks live and resolved matching incidents without duplicates', async () => {
  const res = await searchSimilarIncidents(
    {
      query: 'HikariPool connection timeout 502',
      service: 'checkout-api',
    },
    {
      searchJiraIncidents: async () => [
        {
          key: 'INC-5',
          summary: 'checkout-api 502 HikariPool timeout',
          status: 'Open',
          service: 'checkout-api',
          similarityScore: 0.9,
          source: 'live-jira',
        },
      ],
    },
  );
  assert.ok(res.matches.length >= 2);
  assert.equal(res.matches[0].key, 'INC-5');
  assert.ok(res.matches.some((m) => m.key === 'OPS-087' && m.resolution));
});

test('attachRunbookToIncident creates remote link, comment, and KVS persistence', async () => {
  const mem = createMemoryKvs();
  let commentCount = 0;
  let remoteLinkCalls = 0;
  const deps = {
    ...mem,
    getSiteBaseUrl: async () => 'https://demo.atlassian.net',
    addJiraRemoteLink: async ({ issueKey, url }) => {
      remoteLinkCalls += 1;
      assert.equal(issueKey, 'INC-101');
      assert.equal(url, 'https://demo.atlassian.net/wiki/pages/viewpage.action?pageId=55123');
      return true;
    },
    postJiraComment: async () => {
      commentCount += 1;
      return true;
    },
  };

  const linkRes = await attachRunbookToIncident(
    {
      issueKey: 'INC-101',
      runbookId: '55123',
      title: 'Checkout DB Recovery Runbook',
      rationale: 'Matches HikariCP exhaustion pattern',
    },
    deps,
  );
  assert.equal(linkRes.status, 'linked');
  assert.equal(linkRes.jiraRemoteLinkCreated, true);
  assert.equal(linkRes.jiraCommentPosted, true);
  assert.equal(remoteLinkCalls, 1);

  const noteRes = await appendTimelineEntry(
    {
      issueKey: 'INC-101',
      entryType: 'mitigation',
      note: 'Initiated rollback from v2.14.3 to v2.14.2',
      author: 'Claude Code MCP',
    },
    deps,
  );
  assert.equal(noteRes.status, 'recorded');
  assert.equal(noteRes.totalEntries, 1);
  assert.equal(commentCount, 2);

  const ctx = await buildIncidentContext({ issueKey: 'INC-101' }, mem);
  assert.equal(ctx.persistedRunbookLinks.length, 1);
  assert.equal(ctx.persistedRunbookLinks[0].runbookId, '55123');
  assert.equal(ctx.timeline.length, 1);
});

test('setupDemoWorkspace creates Confluence runbook, Jira incident, remote link, and stays idempotent', async () => {
  const mem = createMemoryKvs();
  const createdPages = [];
  const createdIssues = [];
  const remoteLinks = [];
  const comments = [];

  const deps = {
    ...mem,
    searchJiraByLabel: async () =>
      createdIssues.map((i) => ({ key: i.key, url: i.url })),
    listJiraProjects: async () => [{ id: '10000', key: 'OPS', name: 'Operations' }],
    listProjectIssueTypes: async () => [
      { id: '10001', name: 'Task', subtask: false },
      { id: '10002', name: 'Incident', subtask: false },
    ],
    listConfluenceSpaces: async () => [{ id: '200', key: 'SRE', name: 'SRE Space', type: 'global' }],
    createConfluencePage: async (page) => {
      const created = {
        id: '3001',
        title: page.title,
        spaceId: page.spaceId,
        url: 'https://demo.atlassian.net/wiki/spaces/SRE/pages/3001',
      };
      createdPages.push(created);
      return created;
    },
    createJiraIssue: async (issue) => {
      const created = {
        id: '10900',
        key: 'OPS-1',
        url: 'https://demo.atlassian.net/browse/OPS-1',
        issueTypeId: issue.issueTypeId,
      };
      createdIssues.push(created);
      return created;
    },
    addJiraRemoteLink: async (rl) => {
      remoteLinks.push(rl);
      return true;
    },
    postJiraComment: async (key, text) => {
      comments.push({ key, text });
      return true;
    },
  };

  const first = await setupDemoWorkspace({}, deps);
  assert.equal(first.status, 'created');
  assert.equal(first.reused, false);
  assert.equal(createdPages.length, 1);
  assert.equal(createdIssues.length, 1);
  assert.equal(createdIssues[0].issueTypeId, '10002');
  assert.equal(remoteLinks.length, 1);
  assert.equal(comments.length, 2);

  const second = await setupDemoWorkspace({}, deps);
  assert.equal(second.status, 'already_exists');
  assert.equal(second.reused, true);
  assert.equal(createdIssues.length, 1);

  const ws = await discoverWorkspace(deps);
  assert.equal(ws.jiraProjects.length, 1);
  assert.equal(ws.confluenceSpaces.length, 1);
  assert.equal(ws.existingDemoIssues.length, 1);
  assert.deepEqual(ws.recentIssues, []);
});

test('setupDemoWorkspace still succeeds when Confluence is unavailable on site', async () => {
  const mem = createMemoryKvs();
  const deps = {
    ...mem,
    searchJiraByLabel: async () => [],
    listJiraProjects: async () => [{ id: '10000', key: 'SUP', name: 'Support' }],
    listProjectIssueTypes: async () => [{ id: '10005', name: 'Bug', subtask: false }],
    listConfluenceSpaces: async () => [],
    createJiraIssue: async () => ({
      id: '10901',
      key: 'SUP-1',
      url: 'https://demo.atlassian.net/browse/SUP-1',
    }),
    postJiraComment: async () => true,
  };

  const res = await setupDemoWorkspace({}, deps);
  assert.equal(res.status, 'created');
  assert.equal(res.runbook, null);
  assert.equal(res.incident.key, 'SUP-1');
});

test('analyzeChangeImpact surfaces high-risk deployments and service ownership', async () => {
  const res = await analyzeChangeImpact({ service: 'checkout-api', windowHours: 24 });
  assert.equal(res.service, 'checkout-api');
  assert.equal(res.ownership.tier, 'Tier-1 Critical');
  assert.equal(res.highRiskChanges.length, 1);
  assert.equal(res.highRiskChanges[0].version, 'v2.14.3');
});

test('validation rejects missing required inputs', async () => {
  await assert.rejects(() => buildIncidentContext({}), /issueKey or query/);
  await assert.rejects(() => searchSimilarIncidents({}), /query is required/);
  await assert.rejects(() => attachRunbookToIncident({ issueKey: 'OPS-101' }), /runbookId/);
  await assert.rejects(() => appendTimelineEntry({ issueKey: 'OPS-101' }), /note/);
  await assert.rejects(() => analyzeChangeImpact({}), /service is required/);
});
