import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';

function extractTextFromAdf(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(extractTextFromAdf).join(' ');
  const parts = [];
  if (node.text) parts.push(node.text);
  if (node.content) parts.push(extractTextFromAdf(node.content));
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function sanitizeSearchText(raw) {
  return String(raw || '')
    .replace(/["\\\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildAdfParagraphs(lines) {
  return {
    type: 'doc',
    version: 1,
    content: lines
      .filter((line) => typeof line === 'string' && line.trim().length > 0)
      .map((line) => ({
        type: 'paragraph',
        content: [{ type: 'text', text: line }],
      })),
  };
}

function computeSimpleOverlap(query, target) {
  const qTokens = sanitizeSearchText(query)
    .toLowerCase()
    .split(/[^a-z0-9가-힣_-]+/u)
    .filter((t) => t.length >= 2);
  if (qTokens.length === 0) return 0.5;
  const hay = String(target || '').toLowerCase();
  let hits = 0;
  for (const token of qTokens) {
    if (hay.includes(token)) hits += 1;
  }
  return Number(Math.max(0.25, Math.min(0.99, hits / qTokens.length)).toFixed(2));
}

function extractCloudIdFromContext(context) {
  if (!context) return null;
  if (context.cloudId) return context.cloudId;
  const ari = String(context.installContext || '');
  const match = ari.match(/ari:cloud:[^:]*::[^/]+\/([a-zA-Z0-9-]+)/);
  return match ? match[1] : null;
}

export function createAtlassianDeps(runtimeContext = null) {
  let cachedBaseUrl = null;

  async function getSiteBaseUrl() {
    if (cachedBaseUrl) return cachedBaseUrl;
    try {
      const res = await api.asUser().requestJira(route`/rest/api/3/serverInfo`);
      if (!res.ok) return null;
      const data = await res.json();
      cachedBaseUrl = data.baseUrl ? String(data.baseUrl).replace(/\/$/, '') : null;
      return cachedBaseUrl;
    } catch {
      return null;
    }
  }

  function toAbsoluteWikiUrl(baseUrl, webui) {
    if (!webui) return null;
    if (/^https?:\/\//i.test(webui)) return webui;
    const path = webui.startsWith('/wiki') ? webui : `/wiki${webui.startsWith('/') ? '' : '/'}${webui}`;
    return baseUrl ? `${baseUrl}${path}` : path;
  }

  return {
    getCloudId() {
      return extractCloudIdFromContext(runtimeContext);
    },

    getSiteBaseUrl,

    async getJiraIssue(issueKey) {
      try {
        const res = await api
          .asUser()
          .requestJira(
            route`/rest/api/3/issue/${issueKey}?fields=summary,status,priority,issuetype,project,description,created,labels`,
          );
        if (!res.ok) return null;
        const data = await res.json();
        const fields = data.fields || {};
        const labels = Array.isArray(fields.labels) ? fields.labels : [];
        const baseUrl = await getSiteBaseUrl();
        return {
          id: data.id || null,
          key: data.key,
          summary: fields.summary || '',
          status: fields.status?.name || 'Unknown',
          priority: fields.priority?.name || 'Unspecified',
          issueType: fields.issuetype?.name || 'Issue',
          projectKey: fields.project?.key || null,
          projectId: fields.project?.id || null,
          description: extractTextFromAdf(fields.description),
          created: fields.created || new Date().toISOString(),
          labels,
          service: labels.find((l) => l.startsWith('svc:'))?.slice(4) || null,
          url: baseUrl ? `${baseUrl}/browse/${data.key}` : null,
        };
      } catch {
        return null;
      }
    },

    async searchJiraIncidents(query, limit = 5) {
      try {
        const cleanQ = sanitizeSearchText(query);
        if (!cleanQ) return [];
        const jql = `text ~ "${cleanQ}" ORDER BY updated DESC`;
        const res = await api
          .asUser()
          .requestJira(
            route`/rest/api/3/search/jql?jql=${jql}&maxResults=${limit}&fields=summary,status,priority,issuetype,labels`,
          );
        if (!res.ok) return [];
        const data = await res.json();
        const baseUrl = await getSiteBaseUrl();
        return (data.issues || []).map((issue) => {
          const summary = issue.fields?.summary || '';
          const labels = Array.isArray(issue.fields?.labels) ? issue.fields.labels : [];
          return {
            id: issue.id || null,
            key: issue.key,
            summary,
            status: issue.fields?.status?.name || 'Unknown',
            priority: issue.fields?.priority?.name || 'Unspecified',
            issueType: issue.fields?.issuetype?.name || 'Issue',
            service: labels.find((l) => l.startsWith('svc:'))?.slice(4) || null,
            similarityScore: computeSimpleOverlap(cleanQ, `${summary} ${labels.join(' ')}`),
            resolution: null,
            linkedRunbooks: [],
            url: baseUrl ? `${baseUrl}/browse/${issue.key}` : null,
            source: 'live-jira',
          };
        });
      } catch {
        return [];
      }
    },

    async searchJiraByLabel(label, limit = 5) {
      try {
        const cleanLabel = sanitizeSearchText(label);
        if (!cleanLabel) return [];
        const jql = `labels = "${cleanLabel}" ORDER BY created DESC`;
        const res = await api
          .asUser()
          .requestJira(route`/rest/api/3/search/jql?jql=${jql}&maxResults=${limit}&fields=summary,status,labels,project`);
        if (!res.ok) return [];
        const data = await res.json();
        const baseUrl = await getSiteBaseUrl();
        return (data.issues || []).map((issue) => ({
          id: issue.id || null,
          key: issue.key,
          summary: issue.fields?.summary || '',
          status: issue.fields?.status?.name || 'Unknown',
          projectKey: issue.fields?.project?.key || null,
          url: baseUrl ? `${baseUrl}/browse/${issue.key}` : null,
        }));
      } catch {
        return [];
      }
    },

    async listRecentJiraIssues(limit = 10) {
      try {
        const jql = 'updated >= -365d ORDER BY updated DESC';
        const res = await api
          .asUser()
          .requestJira(
            route`/rest/api/3/search/jql?jql=${jql}&maxResults=${limit}&fields=summary,status,priority,issuetype,labels,project`,
          );
        if (!res.ok) return [];
        const data = await res.json();
        const baseUrl = await getSiteBaseUrl();
        return (data.issues || []).map((issue) => {
          const labels = Array.isArray(issue.fields?.labels) ? issue.fields.labels : [];
          return {
            id: issue.id || null,
            key: issue.key,
            summary: issue.fields?.summary || '',
            status: issue.fields?.status?.name || 'Unknown',
            priority: issue.fields?.priority?.name || 'Unspecified',
            issueType: issue.fields?.issuetype?.name || 'Issue',
            projectKey: issue.fields?.project?.key || null,
            service: labels.find((l) => l.startsWith('svc:'))?.slice(4) || null,
            url: baseUrl ? `${baseUrl}/browse/${issue.key}` : null,
          };
        });
      } catch {
        return [];
      }
    },

    async listJiraProjects(limit = 10) {
      try {
        const res = await api.asUser().requestJira(route`/rest/api/3/project/search?maxResults=${limit}`);
        if (res.ok) {
          const data = await res.json();
          return (data.values || [])
            .filter((p) => !p.archived)
            .map((p) => ({
              id: p.id,
              key: p.key,
              name: p.name,
              projectTypeKey: p.projectTypeKey || 'software',
            }));
        }
        const fallback = await api.asUser().requestJira(route`/rest/api/3/project`);
        if (!fallback.ok) return [];
        const list = await fallback.json();
        return (Array.isArray(list) ? list : [])
          .filter((p) => !p.archived)
          .slice(0, limit)
          .map((p) => ({
            id: p.id,
            key: p.key,
            name: p.name,
            projectTypeKey: p.projectTypeKey || 'software',
          }));
      } catch {
        return [];
      }
    },

    async listProjectIssueTypes(projectKey) {
      try {
        const res = await api
          .asUser()
          .requestJira(route`/rest/api/3/issue/createmeta/${projectKey}/issuetypes`);
        if (!res.ok) return [];
        const data = await res.json();
        const items = data.issueTypes || data.values || [];
        return items.map((t) => ({
          id: t.id,
          name: t.name,
          subtask: Boolean(t.subtask),
        }));
      } catch {
        return [];
      }
    },

    async createJiraIssue({ projectKey, issueTypeId, summary, descriptionLines = [], labels = [] }) {
      try {
        const payload = {
          fields: {
            project: { key: projectKey },
            issuetype: { id: String(issueTypeId) },
            summary,
            description: buildAdfParagraphs(descriptionLines),
            labels,
          },
        };
        const res = await api.asUser().requestJira(route`/rest/api/3/issue`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        });
        if (!res.ok) return null;
        const data = await res.json();
        const baseUrl = await getSiteBaseUrl();
        return {
          id: data.id || null,
          key: data.key,
          url: baseUrl ? `${baseUrl}/browse/${data.key}` : null,
        };
      } catch {
        return null;
      }
    },

    async postJiraComment(issueKey, text) {
      try {
        const body = { body: buildAdfParagraphs([text]) };
        const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        });
        return res.ok;
      } catch {
        return false;
      }
    },

    async getJiraRemoteLinks(issueKey) {
      try {
        const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`);
        if (!res.ok) return [];
        const data = await res.json();
        return (Array.isArray(data) ? data : []).map((item) => ({
          id: item.id,
          globalId: item.globalId || null,
          relationship: item.relationship || 'links to',
          title: item.object?.title || item.object?.url || 'Linked Resource',
          url: item.object?.url || null,
          application: item.application?.name || null,
          source: 'live-jira-remotelink',
        }));
      } catch {
        return [];
      }
    },

    async addJiraRemoteLink({ issueKey, url, title, globalId = null, relationship = 'Runbook' }) {
      try {
        const payload = {
          ...(globalId ? { globalId } : {}),
          relationship,
          object: {
            url,
            title,
          },
        };
        const res = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        });
        return res.ok;
      } catch {
        return false;
      }
    },

    async listConfluenceSpaces(limit = 10) {
      try {
        const res = await api.asUser().requestConfluence(route`/wiki/api/v2/spaces?limit=${limit}`);
        if (!res.ok) return [];
        const data = await res.json();
        return (data.results || []).map((space) => ({
          id: String(space.id),
          key: space.key,
          name: space.name,
          type: space.type || 'global',
        }));
      } catch {
        return [];
      }
    },

    async createConfluencePage({ spaceId, title, storageHtml }) {
      try {
        const payload = {
          spaceId: String(spaceId),
          status: 'current',
          title,
          body: {
            representation: 'storage',
            value: storageHtml,
          },
        };
        const res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        });
        if (!res.ok) return null;
        const data = await res.json();
        const baseUrl = await getSiteBaseUrl();
        const webui = data._links?.webui || `/spaces/${data.spaceId}/pages/${data.id}`;
        return {
          id: String(data.id),
          title: data.title,
          spaceId: String(data.spaceId || spaceId),
          url: toAbsoluteWikiUrl(baseUrl, webui),
          source: 'live-confluence',
        };
      } catch {
        return null;
      }
    },

    async searchConfluenceRunbooks(query) {
      try {
        const cleanQ = sanitizeSearchText(query);
        if (!cleanQ) return [];
        const cql = `type = page AND text ~ "${cleanQ}"`;
        const res = await api
          .asUser()
          .requestConfluence(route`/wiki/rest/api/content/search?cql=${cql}&limit=5`);
        if (!res.ok) return [];
        const data = await res.json();
        const baseUrl = await getSiteBaseUrl();
        return (data.results || []).map((page) => ({
          id: String(page.id),
          title: page.title,
          url: toAbsoluteWikiUrl(baseUrl, page._links?.webui || `/pages/viewpage.action?pageId=${page.id}`),
          space: page.space?.key || 'WIKI',
          relevanceScore: computeSimpleOverlap(cleanQ, page.title),
          source: 'live-confluence',
        }));
      } catch {
        return [];
      }
    },

    async queryTeamworkGraph({ cloudId = null, issueId = null, pageId = null, spaceAri = null, service = null } = {}) {
      const resolvedCloudId = cloudId || extractCloudIdFromContext(runtimeContext);
      const diagnostics = [];

      async function runTwg(label, gqlQuery, variables) {
        try {
          const res = await api.asUser().requestTeamworkGraph(gqlQuery, variables);
          if (!res.ok) {
            diagnostics.push(`${label}:http_${res.status}`);
            return null;
          }
          const json = await res.json();
          if (Array.isArray(json?.errors) && json.errors.length > 0) {
            diagnostics.push(`${label}:graphql_error`);
            return null;
          }
          diagnostics.push(`${label}:ok`);
          return json?.data || null;
        } catch {
          diagnostics.push(`${label}:exception`);
          return null;
        }
      }

      const result = {
        mode: 'unavailable',
        connected: false,
        cloudId: resolvedCloudId,
        workItem: null,
        linkedDeployments: [],
        linkedPullRequests: [],
        spaceTeams: [],
        pageContributors: [],
        diagnostics,
      };

      if (resolvedCloudId && issueId) {
        const issueAri = `ari:cloud:jira:${resolvedCloudId}:issue/${issueId}`;
        const direct = await runTwg(
          'jiraWorkItem',
          `query opsContextWorkItem($id: ID!) {
            jiraWorkItem(id: $id) {
              id
              key
              summary
              webUrl
              status { name }
              assignee { name }
            }
          }`,
          { id: issueAri },
        );
        if (direct?.jiraWorkItem) {
          result.workItem = direct.jiraWorkItem;
          result.connected = true;
        }

        const deploymentsData = await runTwg(
          'linkedDeployments',
          `query opsContextDeployments($id: ID!) {
            jiraWorkItemLinkedExternalDeployments(id: $id, first: 10) {
              edges {
                node {
                  __typename
                }
              }
            }
          }`,
          { id: issueAri },
        );
        if (deploymentsData?.jiraWorkItemLinkedExternalDeployments?.edges) {
          result.linkedDeployments = deploymentsData.jiraWorkItemLinkedExternalDeployments.edges.map((e) => e.node);
          result.connected = true;
        }

        const prData = await runTwg(
          'linkedPullRequests',
          `query opsContextPRs($id: ID!) {
            jiraWorkItemLinkedExternalPullRequests(id: $id, first: 10) {
              edges {
                node {
                  __typename
                }
              }
            }
          }`,
          { id: issueAri },
        );
        if (prData?.jiraWorkItemLinkedExternalPullRequests?.edges) {
          result.linkedPullRequests = prData.jiraWorkItemLinkedExternalPullRequests.edges.map((e) => e.node);
          result.connected = true;
        }
      }

      if (spaceAri) {
        const teamsData = await runTwg(
          'teamsBySpace',
          `query opsContextSpaceTeams($spaceAri: ID!) {
            atlassianTeamsBySpace(spaceAri: $spaceAri, first: 10) {
              edges {
                node {
                  __typename
                  ... on AtlassianTeam {
                    id
                    displayName
                  }
                }
              }
            }
          }`,
          { spaceAri },
        );
        if (teamsData?.atlassianTeamsBySpace?.edges) {
          result.spaceTeams = teamsData.atlassianTeamsBySpace.edges
            .map((e) => e.node)
            .filter(Boolean);
          result.connected = true;
        }
      }

      if (resolvedCloudId && pageId) {
        const pageAri = `ari:cloud:confluence:${resolvedCloudId}:page/${pageId}`;
        const contributorsData = await runTwg(
          'pageContributors',
          `query opsContextPageContributors($id: ID!) {
            confluencePageContributors(id: $id, first: 10) {
              edges {
                node {
                  __typename
                  ... on AtlassianUser {
                    accountId
                    name
                  }
                }
              }
            }
          }`,
          { id: pageAri },
        );
        if (contributorsData?.confluencePageContributors?.edges) {
          result.pageContributors = contributorsData.confluencePageContributors.edges
            .map((e) => e.node)
            .filter(Boolean);
          result.connected = true;
        }
      }

      // Lightweight ping fallback when no specific ARI was available yet
      if (!result.connected) {
        const echoData = await runTwg(
          'echoPing',
          `query opsContextPing($msg: String!) { echo(myString: $msg) }`,
          { msg: service || 'ops-context' },
        );
        if (echoData?.echo) {
          result.mode = 'live-twg-ping';
          result.connected = true;
          result.echo = echoData.echo;
          return result;
        }
      }

      if (result.connected) {
        result.mode = 'live-twg-curated';
        return result;
      }

      return null;
    },

    async getKvs(key) {
      try {
        return await kvs.get(key);
      } catch (err) {
        if (err?.code !== 'KEY_NOT_FOUND') {
          console.error('KVS get failed', key, err?.code || err?.message || err);
        }
        return null;
      }
    },

    async setKvs(key, value) {
      try {
        await kvs.set(key, value);
        return true;
      } catch (err) {
        console.error('KVS set failed', key, err?.code || err?.message || err);
        return false;
      }
    },
  };
}
