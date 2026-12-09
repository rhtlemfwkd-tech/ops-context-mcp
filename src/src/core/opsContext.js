import {
  SEED_DEPLOYMENTS,
  SEED_INCIDENTS,
  SEED_RUNBOOKS,
  SEED_SERVICE_GRAPH,
} from './seedData.js';

function tokenize(text) {
  if (!text) return [];
  return String(text)
    .toLowerCase()
    .split(/[^a-z0-9가-힣_-]+/u)
    .filter((t) => t.length >= 2);
}

function overlapScore(queryTokens, targetText) {
  if (queryTokens.length === 0) return 0;
  const target = String(targetText || '').toLowerCase();
  let hits = 0;
  for (const token of queryTokens) {
    if (target.includes(token)) hits += 1;
  }
  return Number((hits / queryTokens.length).toFixed(3));
}

export function matchRunbooks({ service, query, limit = 3 }) {
  const tokens = tokenize([service, query].filter(Boolean).join(' '));
  return SEED_RUNBOOKS.map((rb) => {
    const haystack = `${rb.title} ${rb.service} ${rb.tags.join(' ')} ${rb.steps.join(' ')}`;
    const serviceBoost = service && rb.service === service ? 0.45 : 0;
    const score = Number(Math.min(1, overlapScore(tokens, haystack) + serviceBoost).toFixed(3));
    return { ...rb, relevanceScore: score, source: 'seed-runbook' };
  })
    .filter((rb) => rb.relevanceScore > 0)
    .sort((a, b) => b.relevanceScore - a.relevanceScore)
    .slice(0, limit);
}

export function inferServiceFromText(text) {
  const lower = String(text || '').toLowerCase();
  for (const service of Object.keys(SEED_SERVICE_GRAPH)) {
    if (lower.includes(service)) return service;
  }
  if (lower.includes('hikari') || lower.includes('checkout') || lower.includes('502')) {
    return 'checkout-api';
  }
  if (lower.includes('jwks') || lower.includes('oidc') || lower.includes('401')) {
    return 'auth-gateway';
  }
  if (lower.includes('crl') || lower.includes('ocsp') || lower.includes('air-gap')) {
    return 'internal-gateway';
  }
  return null;
}

function buildDemoRunbookStorageHtml(runbook) {
  const stepsHtml = runbook.steps.map((step) => `<li>${step}</li>`).join('');
  const tagsHtml = runbook.tags.map((tag) => `<code>${tag}</code>`).join(' ');
  return [
    `<h1>${runbook.title}</h1>`,
    `<p><strong>Service:</strong> ${runbook.service} &nbsp;|&nbsp; <strong>Runbook ID:</strong> ${runbook.id}</p>`,
    `<p><strong>Tags:</strong> ${tagsHtml}</p>`,
    `<h2>1. Immediate Triage &amp; Mitigation Steps</h2>`,
    `<ol>${stepsHtml}</ol>`,
    `<h2>2. Diagnostic Query</h2>`,
    `<pre>SELECT pid, state, now() - state_change AS idle_duration, query FROM pg_stat_activity WHERE state = 'idle in transaction' ORDER BY idle_duration DESC;</pre>`,
    `<h2>3. Recovery Verification</h2>`,
    `<p>Confirm <code>HikariPool-1</code> pending threads drop to <code>0</code> and <code>POST /v2/checkout</code> 5xx rate remains below <code>0.5%</code> for 5 consecutive minutes.</p>`,
  ].join('\n');
}

export async function buildIncidentContext(payload = {}, deps = {}) {
  const issueKey = payload.issueKey ? String(payload.issueKey).trim().toUpperCase() : null;
  const query = payload.query ? String(payload.query).trim() : '';
  const includeSeedFallback = payload.includeSeedFallback !== false;

  if (!issueKey && !query) {
    throw new Error('Either issueKey or query is required to fetch incident context.');
  }

  let liveIssue = null;
  if (issueKey && deps.getJiraIssue) {
    liveIssue = await deps.getJiraIssue(issueKey);
  } else if (!issueKey && query && deps.searchJiraIncidents) {
    const liveList = await deps.searchJiraIncidents(query, 1);
    if (liveList.length > 0 && deps.getJiraIssue) {
      liveIssue = await deps.getJiraIssue(liveList[0].key);
    } else if (liveList.length > 0) {
      liveIssue = {
        ...liveList[0],
        priority: liveList[0].priority || 'Unspecified',
        description: liveList[0].summary,
        created: new Date().toISOString(),
      };
    }
  }

  const seedIncident = includeSeedFallback
    ? (issueKey && SEED_INCIDENTS.find((i) => i.key === issueKey)) ||
      (!issueKey &&
        SEED_INCIDENTS.find(
          (i) =>
            overlapScore(tokenize(query), `${i.summary} ${i.description} ${i.symptoms.join(' ')}`) > 0.25,
        )) ||
      null
    : null;

  const incident = liveIssue
    ? {
        id: liveIssue.id || null,
        key: liveIssue.key,
        summary: liveIssue.summary,
        status: liveIssue.status,
        priority: liveIssue.priority,
        issueType: liveIssue.issueType || 'Issue',
        projectKey: liveIssue.projectKey || null,
        service: liveIssue.service || inferServiceFromText(`${liveIssue.summary} ${liveIssue.description}`),
        description: liveIssue.description,
        reportedAt: liveIssue.created,
        url: liveIssue.url || null,
        source: 'live-jira',
      }
    : seedIncident
      ? { ...seedIncident, source: 'seed-demo' }
      : {
          key: issueKey || 'AD-HOC',
          summary: query || `Unindexed incident ${issueKey}`,
          status: 'Unknown',
          priority: 'Unspecified',
          service: inferServiceFromText(query),
          description: query,
          reportedAt: new Date().toISOString(),
          source: 'query-only',
        };

  const serviceName = incident.service || inferServiceFromText(`${incident.summary} ${query}`);
  const searchTerm = [serviceName, incident.summary, query].filter(Boolean).join(' ').trim();

  const liveRunbooks = deps.searchConfluenceRunbooks
    ? await deps.searchConfluenceRunbooks(serviceName || searchTerm)
    : [];
  const seedRunbooks = includeSeedFallback
    ? matchRunbooks({ service: serviceName, query: `${incident.summary} ${query}` })
    : [];

  const remoteLinks =
    deps.getJiraRemoteLinks && incident.source === 'live-jira' && incident.key !== 'AD-HOC'
      ? await deps.getJiraRemoteLinks(incident.key)
      : [];

  const persistedLinks =
    deps.getKvs && incident.key !== 'AD-HOC'
      ? (await deps.getKvs(`runbook-links:${incident.key}`)) || []
      : [];
  const timeline =
    deps.getKvs && incident.key !== 'AD-HOC'
      ? (await deps.getKvs(`timeline:${incident.key}`)) || []
      : [];

  const primaryPageId = liveRunbooks[0]?.id || null;
  const cloudId = payload.cloudId || (deps.getCloudId ? deps.getCloudId() : null);
  const twgInfo = deps.queryTeamworkGraph
    ? await deps.queryTeamworkGraph({
        cloudId,
        issueId: liveIssue?.id || null,
        pageId: primaryPageId,
        service: serviceName,
      })
    : null;

  const deployments = serviceName ? SEED_DEPLOYMENTS.filter((d) => d.service === serviceName) : [];
  const serviceOwnership = serviceName ? SEED_SERVICE_GRAPH[serviceName] || null : null;

  const dedupedRunbooks = [];
  const seenTitles = new Set();
  for (const rb of [...liveRunbooks, ...seedRunbooks]) {
    const key = String(rb.title || rb.id).toLowerCase();
    if (seenTitles.has(key)) continue;
    seenTitles.add(key);
    dedupedRunbooks.push(rb);
  }

  let dataMode = 'seed-demo';
  if (liveIssue && (liveRunbooks.length > 0 || remoteLinks.length > 0 || twgInfo?.connected)) {
    dataMode = 'live';
  } else if (liveIssue || liveRunbooks.length > 0) {
    dataMode = 'hybrid-live';
  } else if (incident.source === 'query-only') {
    dataMode = 'query-only';
  }

  return {
    dataMode,
    incident,
    service: serviceName,
    ownership: twgInfo?.ownership || serviceOwnership,
    teamworkGraph: twgInfo || {
      mode: 'seed-fallback',
      connected: false,
      note: 'No live Teamwork Graph records returned; using service topology reference.',
    },
    runbooks: dedupedRunbooks.slice(0, 5),
    remoteLinks,
    persistedRunbookLinks: persistedLinks,
    recentDeployments: deployments,
    timeline,
    recommendedNextActions: buildRecommendedActions({
      incident,
      deployments,
      runbooks: dedupedRunbooks,
    }),
  };
}

function buildRecommendedActions({ incident, deployments, runbooks }) {
  const actions = [];
  const highRiskDeploy = deployments.find((d) => d.riskLevel === 'high');
  if (highRiskDeploy) {
    actions.push(
      `Inspect recent high-risk deployment ${highRiskDeploy.version} (${highRiskDeploy.jiraChangeKey}: ${highRiskDeploy.changeSummary}).`,
    );
  }
  if (runbooks.length > 0) {
    actions.push(`Follow primary runbook ${runbooks[0].id} (${runbooks[0].title}).`);
  } else if (incident?.source === 'query-only') {
    actions.push('No live incident or runbook found on this site — run setup-demo-data to create a real sample.');
  }
  if (incident?.key && incident.key !== 'AD-HOC') {
    actions.push(`Record triage findings with post-timeline-note on ${incident.key}.`);
  }
  return actions;
}

export async function searchSimilarIncidents(payload = {}, deps = {}) {
  const query = String(payload.query || '').trim();
  if (!query) {
    throw new Error('query is required to find similar incidents.');
  }
  const service = payload.service ? String(payload.service).trim() : null;
  const limit = Number.isInteger(payload.limit) && payload.limit > 0 ? Math.min(payload.limit, 10) : 5;
  const queryTokens = tokenize(query);

  const liveMatches = deps.searchJiraIncidents ? await deps.searchJiraIncidents(query, limit) : [];

  const seedMatches = SEED_INCIDENTS.map((inc) => {
    const text = `${inc.summary} ${inc.description} ${inc.symptoms.join(' ')} ${inc.resolution || ''}`;
    const serviceBoost = service && inc.service === service ? 0.35 : 0;
    const resolvedBoost = inc.resolution ? 0.1 : 0;
    const score = Number(Math.min(1, overlapScore(queryTokens, text) + serviceBoost + resolvedBoost).toFixed(3));
    return {
      key: inc.key,
      summary: inc.summary,
      status: inc.status,
      service: inc.service,
      similarityScore: score,
      resolution: inc.resolution,
      linkedRunbooks: inc.linkedRunbooks,
      source: 'seed-history',
    };
  })
    .filter((m) => m.similarityScore > 0.1)
    .sort((a, b) => b.similarityScore - a.similarityScore);

  const seenKeys = new Set();
  const merged = [];
  for (const item of [...liveMatches, ...seedMatches]) {
    if (seenKeys.has(item.key)) continue;
    seenKeys.add(item.key);
    merged.push(item);
  }

  return {
    query,
    serviceFilter: service,
    matches: merged.slice(0, limit),
  };
}

export async function attachRunbookToIncident(payload = {}, deps = {}) {
  const issueKey = String(payload.issueKey || '').trim().toUpperCase();
  const runbookId = String(payload.runbookId || '').trim();
  const rationale = payload.rationale ? String(payload.rationale).trim() : 'Linked via OpsContext MCP';

  if (!issueKey || !runbookId) {
    throw new Error('Both issueKey and runbookId are required.');
  }

  const knownRunbook = SEED_RUNBOOKS.find(
    (rb) => rb.id.toLowerCase() === runbookId.toLowerCase() || (rb.url && rb.url === runbookId),
  );

  let resolvedUrl = payload.url || (knownRunbook ? knownRunbook.url : null);
  let resolvedTitle = payload.title || (knownRunbook ? knownRunbook.title : runbookId);

  if (!resolvedUrl && /^https?:\/\//i.test(runbookId)) {
    resolvedUrl = runbookId;
  } else if (!resolvedUrl && /^\d+$/.test(runbookId) && deps.getSiteBaseUrl) {
    const baseUrl = await deps.getSiteBaseUrl();
    if (baseUrl) {
      resolvedUrl = `${baseUrl}/wiki/pages/viewpage.action?pageId=${runbookId}`;
    }
  }

  const linkRecord = {
    issueKey,
    runbookId: knownRunbook ? knownRunbook.id : runbookId,
    title: resolvedTitle,
    url: resolvedUrl,
    rationale,
    linkedAt: new Date().toISOString(),
  };

  if (deps.getKvs && deps.setKvs) {
    const existing = (await deps.getKvs(`runbook-links:${issueKey}`)) || [];
    const deduped = [
      linkRecord,
      ...existing.filter((item) => item.runbookId !== linkRecord.runbookId),
    ].slice(0, 20);
    await deps.setKvs(`runbook-links:${issueKey}`, deduped);
  }

  let jiraRemoteLinkCreated = false;
  if (deps.addJiraRemoteLink && linkRecord.url) {
    jiraRemoteLinkCreated = await deps.addJiraRemoteLink({
      issueKey,
      url: linkRecord.url,
      title: linkRecord.title,
      globalId: `opscontext-runbook:${linkRecord.runbookId}`,
      relationship: 'Runbook',
    });
  }

  let jiraCommentPosted = false;
  if (deps.postJiraComment) {
    const urlPart = linkRecord.url ? ` (${linkRecord.url})` : '';
    const commentText = `[OpsContext MCP] Linked runbook ${linkRecord.runbookId}: ${linkRecord.title}${urlPart} — ${rationale}`;
    jiraCommentPosted = await deps.postJiraComment(issueKey, commentText);
  }

  return {
    status: 'linked',
    jiraRemoteLinkCreated,
    jiraCommentPosted,
    link: linkRecord,
  };
}

export async function appendTimelineEntry(payload = {}, deps = {}) {
  const issueKey = String(payload.issueKey || '').trim().toUpperCase();
  const note = String(payload.note || '').trim();
  const allowedTypes = new Set(['observation', 'hypothesis', 'mitigation', 'handoff']);
  const rawType = String(payload.entryType || 'observation').trim().toLowerCase();
  const entryType = allowedTypes.has(rawType) ? rawType : 'observation';
  const author = payload.author ? String(payload.author).trim() : 'OpsContext MCP';

  if (!issueKey || !note) {
    throw new Error('Both issueKey and note are required.');
  }

  const entry = {
    id: `TL-${Date.now()}`,
    issueKey,
    entryType,
    note,
    author,
    createdAt: new Date().toISOString(),
  };

  let totalEntries = 1;
  if (deps.getKvs && deps.setKvs) {
    const existing = (await deps.getKvs(`timeline:${issueKey}`)) || [];
    const updated = [...existing, entry].slice(-50);
    await deps.setKvs(`timeline:${issueKey}`, updated);
    totalEntries = updated.length;
  }

  let jiraCommentPosted = false;
  if (deps.postJiraComment) {
    const formatted = `[OpsContext ${entry.entryType.toUpperCase()} | ${entry.author}] ${entry.note}`;
    jiraCommentPosted = await deps.postJiraComment(issueKey, formatted);
  }

  return {
    status: 'recorded',
    jiraCommentPosted,
    totalEntries,
    entry,
  };
}

export async function analyzeChangeImpact(payload = {}, deps = {}) {
  const service = String(payload.service || '').trim();
  if (!service) {
    throw new Error('service is required to query change impact.');
  }
  const windowHours =
    Number.isInteger(payload.windowHours) && payload.windowHours > 0 ? payload.windowHours : 24;

  const cloudId = payload.cloudId || (deps.getCloudId ? deps.getCloudId() : null);
  const twgResult = deps.queryTeamworkGraph
    ? await deps.queryTeamworkGraph({
        cloudId,
        issueId: payload.issueId || null,
        pageId: payload.pageId || null,
        service,
      })
    : null;
  const topology = SEED_SERVICE_GRAPH[service] || null;
  const deployments = SEED_DEPLOYMENTS.filter((d) => d.service === service);
  const liveRunbooks = deps.searchConfluenceRunbooks ? await deps.searchConfluenceRunbooks(service) : [];

  return {
    service,
    windowHours,
    ownership: twgResult?.ownership || topology,
    teamworkGraph: twgResult || {
      mode: 'seed-fallback',
      connected: false,
      note: 'Using seed topology; live Teamwork Graph returned no matching records for this context.',
    },
    recentDeployments: deployments,
    highRiskChanges: deployments.filter((d) => d.riskLevel === 'high'),
    relatedRunbooks:
      liveRunbooks.length > 0 ? liveRunbooks.slice(0, 3) : matchRunbooks({ service, query: service, limit: 3 }),
  };
}

export async function discoverWorkspace(deps = {}) {
  const [projects, spaces, existingDemoIssues, recentIssues, demoState, siteBaseUrl] =
    await Promise.all([
      deps.listJiraProjects ? deps.listJiraProjects(10) : Promise.resolve([]),
      deps.listConfluenceSpaces ? deps.listConfluenceSpaces(10) : Promise.resolve([]),
      deps.searchJiraByLabel ? deps.searchJiraByLabel('opscx:demo', 3) : Promise.resolve([]),
      deps.listRecentJiraIssues ? deps.listRecentJiraIssues(10) : Promise.resolve([]),
      deps.getKvs ? deps.getKvs('demo-workspace-state') : Promise.resolve(null),
      deps.getSiteBaseUrl ? deps.getSiteBaseUrl() : Promise.resolve(null),
    ]);

  return {
    siteBaseUrl,
    jiraProjects: projects,
    confluenceSpaces: spaces,
    existingDemoIssues,
    recentIssues,
    demoState,
  };
}

export async function setupDemoWorkspace(payload = {}, deps = {}) {
  const forceRecreate = Boolean(payload.forceRecreate);
  const existingKvs = deps.getKvs ? await deps.getKvs('demo-workspace-state') : null;
  const existingIssues = deps.searchJiraByLabel ? await deps.searchJiraByLabel('opscx:demo', 1) : [];

  if (!forceRecreate && existingIssues.length > 0) {
    return {
      status: 'already_exists',
      reused: true,
      incident: existingIssues[0],
      runbook: existingKvs?.runbook || null,
      message: `Live sample incident ${existingIssues[0].key} already exists on this site.`,
    };
  }

  const projects = deps.listJiraProjects ? await deps.listJiraProjects(10) : [];
  if (projects.length === 0) {
    throw new Error(
      'No accessible Jira project found on this site. Create one Jira project first (Projects -> Create project), then retry.',
    );
  }

  const targetProject =
    (payload.projectKey &&
      projects.find((p) => p.key.toUpperCase() === String(payload.projectKey).trim().toUpperCase())) ||
    projects[0];

  const issueTypes = deps.listProjectIssueTypes
    ? await deps.listProjectIssueTypes(targetProject.key)
    : [];
  const preferredOrder = ['Incident', '[System] Incident', 'Bug', 'Task', 'Story'];
  let chosenType = null;
  for (const name of preferredOrder) {
    chosenType = issueTypes.find((t) => !t.subtask && t.name.toLowerCase() === name.toLowerCase());
    if (chosenType) break;
  }
  if (!chosenType) {
    chosenType = issueTypes.find((t) => !t.subtask) || issueTypes[0];
  }
  if (!chosenType) {
    throw new Error(`No non-subtask issue type available in Jira project ${targetProject.key}.`);
  }

  // Create live Confluence Runbook page when Confluence spaces exist
  const templateRunbook = SEED_RUNBOOKS[0];
  let createdRunbook = null;
  const spaces = deps.listConfluenceSpaces ? await deps.listConfluenceSpaces(10) : [];
  if (spaces.length > 0 && deps.createConfluencePage) {
    const targetSpace =
      (payload.spaceKey &&
        spaces.find((s) => s.key.toUpperCase() === String(payload.spaceKey).trim().toUpperCase())) ||
      spaces.find((s) => s.type === 'global') ||
      spaces[0];

    createdRunbook = await deps.createConfluencePage({
      spaceId: targetSpace.id,
      title: `${templateRunbook.title} (${new Date().toISOString().slice(0, 10)})`,
      storageHtml: buildDemoRunbookStorageHtml(templateRunbook),
    });
  }

  const templateIncident = SEED_INCIDENTS[0];
  const createdIssue = deps.createJiraIssue
    ? await deps.createJiraIssue({
        projectKey: targetProject.key,
        issueTypeId: chosenType.id,
        summary: `[OpsContext Demo] ${templateIncident.summary}`,
        descriptionLines: [
          templateIncident.description,
          `Affected Service: ${templateIncident.service} (${templateIncident.team})`,
          `Suspected Deployment: v2.14.3 (DEP-904 / CHG-412 — synchronous audit-log insert inside checkout transaction)`,
          createdRunbook?.url
            ? `Linked Confluence Runbook: ${createdRunbook.title} (${createdRunbook.url})`
            : 'Runbook reference: RB-201 (checkout-api DB Connection Pool Exhaustion & Rollback)',
        ],
        labels: ['opscx:demo', 'svc:checkout-api', 'severity:p1'],
      })
    : null;

  if (!createdIssue) {
    throw new Error(`Failed to create sample Jira incident in project ${targetProject.key}.`);
  }

  let linked = null;
  if (createdRunbook) {
    linked = await attachRunbookToIncident(
      {
        issueKey: createdIssue.key,
        runbookId: createdRunbook.id,
        title: createdRunbook.title,
        url: createdRunbook.url,
        rationale: 'Auto-linked live Confluence runbook created by OpsContext setup-demo-data.',
      },
      deps,
    );
  }

  const initialTimeline = await appendTimelineEntry(
    {
      issueKey: createdIssue.key,
      entryType: 'observation',
      note: 'Provisioned live demo incident and correlated deployment v2.14.3 (CHG-412) with RB-201.',
      author: 'OpsContext Setup',
    },
    deps,
  );

  const state = {
    createdAt: new Date().toISOString(),
    projectKey: targetProject.key,
    incident: createdIssue,
    runbook: createdRunbook,
  };
  if (deps.setKvs) {
    await deps.setKvs('demo-workspace-state', state);
  }

  return {
    status: 'created',
    reused: false,
    incident: createdIssue,
    runbook: createdRunbook,
    linkResult: linked,
    timelineEntry: initialTimeline.entry,
    message: createdRunbook
      ? `Created live Jira incident ${createdIssue.key} and Confluence runbook ${createdRunbook.title}.`
      : `Created live Jira incident ${createdIssue.key} (Confluence space unavailable; KVS runbook fallback active).`,
  };
}
