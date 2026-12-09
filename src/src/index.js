import { makeResolver } from '@forge/resolver';
import { createAtlassianDeps } from './core/atlassianClient.js';
import {
  analyzeChangeImpact,
  appendTimelineEntry,
  attachRunbookToIncident,
  buildIncidentContext,
  discoverWorkspace,
  searchSimilarIncidents,
  setupDemoWorkspace,
} from './core/opsContext.js';

export async function fetchIncidentContext(payload = {}, context = null) {
  return buildIncidentContext(payload, createAtlassianDeps(context));
}

export async function findSimilarIncidents(payload = {}, context = null) {
  return searchSimilarIncidents(payload, createAtlassianDeps(context));
}

export async function linkRunbook(payload = {}, context = null) {
  return attachRunbookToIncident(payload, createAtlassianDeps(context));
}

export async function postTimelineNote(payload = {}, context = null) {
  return appendTimelineEntry(payload, createAtlassianDeps(context));
}

export async function queryChangeImpact(payload = {}, context = null) {
  return analyzeChangeImpact(payload, createAtlassianDeps(context));
}

export async function setupDemoData(payload = {}, context = null) {
  return setupDemoWorkspace(payload, createAtlassianDeps(context));
}

export const issuePanelResolver = makeResolver({
  getPanelData: async ({ payload, context }) => {
    const deps = createAtlassianDeps(context);
    const issueKey = payload?.issueKey || context?.extension?.issue?.key || null;
    const cloudId = context?.cloudId || deps.getCloudId();

    const [incidentContext, workspace] = await Promise.all([
      issueKey ? buildIncidentContext({ issueKey, cloudId }, deps) : Promise.resolve(null),
      discoverWorkspace(deps),
    ]);

    let similarIncidents = [];
    if (incidentContext?.incident?.summary) {
      const similar = await searchSimilarIncidents(
        {
          query: incidentContext.incident.summary,
          service: incidentContext.service || undefined,
          limit: 4,
        },
        deps,
      );
      similarIncidents = (similar.matches || []).filter((m) => m.key !== issueKey);
    }

    return {
      issueKey,
      cloudId,
      incidentContext,
      similarIncidents,
      workspace,
      mcpEndpoint: 'https://mcp.atlassian.com/forge/8c0c38e3-ed2f-4207-83f8-1c6c23431e9b',
    };
  },

  setupDemo: async ({ payload, context }) => {
    return setupDemoWorkspace(payload || {}, createAtlassianDeps(context));
  },

  linkRunbookAction: async ({ payload, context }) => {
    const issueKey = payload?.issueKey || context?.extension?.issue?.key;
    return attachRunbookToIncident({ ...payload, issueKey }, createAtlassianDeps(context));
  },

  postTimelineAction: async ({ payload, context }) => {
    const issueKey = payload?.issueKey || context?.extension?.issue?.key;
    return appendTimelineEntry(
      {
        ...payload,
        issueKey,
        author: payload?.author || 'OpsContext Issue Panel',
      },
      createAtlassianDeps(context),
    );
  },

  searchSimilarAction: async ({ payload, context }) => {
    return searchSimilarIncidents(payload || {}, createAtlassianDeps(context));
  },
});
