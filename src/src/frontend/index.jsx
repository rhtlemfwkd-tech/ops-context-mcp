import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  Code,
  Heading,
  Inline,
  Link,
  LinkButton,
  LoadingButton,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Tag,
  TagGroup,
  Text,
  Textfield,
  useProductContext,
  xcss,
} from '@forge/react';
import { events, invoke } from '@forge/bridge';

const cardStyle = xcss({
  padding: 'space.150',
  backgroundColor: 'elevation.surface.raised',
  borderColor: 'color.border',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderRadius: 'border.radius.100',
});

const subtleCardStyle = xcss({
  padding: 'space.100',
  backgroundColor: 'elevation.surface.sunken',
  borderRadius: 'border.radius.100',
});

function getDataModeAppearance(dataMode) {
  if (dataMode === 'live') return 'success';
  if (dataMode === 'hybrid-live') return 'inprogress';
  return 'moved';
}

function getRiskAppearance(riskLevel) {
  if (riskLevel === 'high') return 'removed';
  if (riskLevel === 'medium') return 'moved';
  return 'success';
}

function App() {
  const productContext = useProductContext();
  const panelIssueKey = productContext?.extension?.issue?.key || null;

  const [selectedIssueKey, setSelectedIssueKey] = useState(null);
  const activeIssueKey = panelIssueKey || selectedIssueKey;

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState(null);
  const [statusBanner, setStatusBanner] = useState(null);
  const [noteInput, setNoteInput] = useState('');

  const loadPanel = useCallback(async () => {
    setLoading(true);
    try {
      const result = await invoke('getPanelData', { issueKey: activeIssueKey });
      setData(result);
    } catch (err) {
      setStatusBanner({
        appearance: 'error',
        title: 'Failed to load OpsContext data',
        text: err?.message || 'Unexpected error while calling issuePanelResolver.',
      });
    } finally {
      setLoading(false);
    }
  }, [activeIssueKey]);

  useEffect(() => {
    loadPanel();
  }, [loadPanel]);

  useEffect(() => {
    const subscription = events.on('JIRA_ISSUE_CHANGED', () => {
      loadPanel();
    });
    return () => {
      if (subscription && typeof subscription.then === 'function') {
        subscription.then((sub) => sub?.unsubscribe?.()).catch(() => {});
      } else {
        subscription?.unsubscribe?.();
      }
    };
  }, [loadPanel]);

  const handleSetupDemo = async () => {
    setBusyAction('setup-demo');
    setStatusBanner(null);
    try {
      const res = await invoke('setupDemo', {
        projectKey: productContext?.extension?.project?.key,
      });
      setStatusBanner({
        appearance: 'success',
        title: res.reused ? 'Existing Demo Incident Found' : 'Live Demo Incident & Runbook Ready',
        text: res.message,
      });
      if (!panelIssueKey && res?.incident?.key) {
        setSelectedIssueKey(res.incident.key);
      } else {
        await loadPanel();
      }
    } catch (err) {
      setStatusBanner({
        appearance: 'error',
        title: 'Demo setup failed',
        text: err?.message || 'Could not create sample Jira issue or Confluence runbook.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleLinkRunbook = async (rb) => {
    if (!activeIssueKey) return;
    setBusyAction(`link:${rb.id}`);
    setStatusBanner(null);
    try {
      const res = await invoke('linkRunbookAction', {
        issueKey: activeIssueKey,
        runbookId: rb.id,
        title: rb.title,
        url: rb.url || undefined,
        rationale: `Linked from OpsContext Jira Panel for ${activeIssueKey}`,
      });
      setStatusBanner({
        appearance: 'success',
        title: `Linked ${rb.id}`,
        text: res.jiraRemoteLinkCreated
          ? 'Attached as Jira Remote Link, comment, and KVS record.'
          : 'Saved to Forge KVS and posted Jira comment.',
      });
      await loadPanel();
    } catch (err) {
      setStatusBanner({
        appearance: 'error',
        title: 'Failed to link runbook',
        text: err?.message || 'Unknown error',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handlePostTimeline = async (entryType = 'observation', presetText = null) => {
    const textToPost = (presetText || noteInput || '').trim();
    if (!activeIssueKey || !textToPost) return;
    setBusyAction('post-note');
    setStatusBanner(null);
    try {
      const res = await invoke('postTimelineAction', {
        issueKey: activeIssueKey,
        entryType,
        note: textToPost,
      });
      setNoteInput('');
      setStatusBanner({
        appearance: 'success',
        title: 'Timeline Note Recorded',
        text: res.jiraCommentPosted
          ? 'Posted to Jira comments and Forge KVS timeline.'
          : 'Saved to Forge KVS timeline.',
      });
      await loadPanel();
    } catch (err) {
      setStatusBanner({
        appearance: 'error',
        title: 'Failed to post timeline note',
        text: err?.message || 'Unknown error',
      });
    } finally {
      setBusyAction(null);
    }
  };

  if (loading && !data) {
    return (
      <Box padding="space.150">
        <Inline space="space.100" alignBlock="center">
          <Spinner size="small" />
          <Text>Loading live Jira, Confluence, and Teamwork Graph context...</Text>
        </Inline>
      </Box>
    );
  }

  const ctx = data?.incidentContext;
  const incident = ctx?.incident;
  const twg = ctx?.teamworkGraph || {};
  const runbooks = ctx?.runbooks || [];
  const deployments = ctx?.recentDeployments || [];
  const remoteLinks = ctx?.remoteLinks || [];
  const timeline = ctx?.timeline || [];
  const workspace = data?.workspace || {};
  const similarIncidents = data?.similarIncidents || [];
  const demoIssue = workspace?.existingDemoIssues?.[0] || null;
  const jiraProjects = workspace?.jiraProjects || [];
  const confluenceSpaces = workspace?.confluenceSpaces || [];
  const recentIssues = workspace?.recentIssues || [];

  if (!activeIssueKey) {
    return (
      <Stack space="space.200">
        <Inline spread="space-between" alignBlock="center">
          <Inline space="space.100" alignBlock="center">
            <Heading as="h2">OpsContext Incident Copilot</Heading>
            <Lozenge appearance="inprogress">GLOBAL WORKSPACE</Lozenge>
            <Lozenge appearance="default">Projects: {jiraProjects.length}</Lozenge>
            <Lozenge appearance="default">Spaces: {confluenceSpaces.length}</Lozenge>
          </Inline>
          <Button appearance="default" iconBefore="refresh" onClick={loadPanel} isDisabled={loading}>
            Refresh
          </Button>
        </Inline>

        {statusBanner ? (
          <SectionMessage appearance={statusBanner.appearance} title={statusBanner.title}>
            <Text>{statusBanner.text}</Text>
          </SectionMessage>
        ) : null}

        <Box xcss={cardStyle}>
          <Stack space="space.100">
            <Heading as="h4">One-Click Live Demo Provisioning</Heading>
            <Text>
              No Jira issue is selected yet. Provision a real Confluence runbook (RB-201), a live Jira
              incident issue (svc:checkout-api), and a Jira Remote Link in one click — or pick an
              existing issue below.
            </Text>
            {jiraProjects.length === 0 ? (
              <SectionMessage appearance="warning" title="No Jira project found on this site">
                <Text>
                  Create at least one Jira project first (Projects → Create project), then click Refresh
                  or retry demo setup.
                </Text>
              </SectionMessage>
            ) : (
              <Inline space="space.100" alignBlock="center">
                <LoadingButton
                  appearance="primary"
                  isLoading={busyAction === 'setup-demo'}
                  onClick={handleSetupDemo}
                >
                  {demoIssue ? `Open Demo (${demoIssue.key})` : 'Create Live Demo Incident & Runbook'}
                </LoadingButton>
                {demoIssue?.url ? (
                  <LinkButton appearance="default" href={demoIssue.url} target="_blank">
                    Open {demoIssue.key} in Jira
                  </LinkButton>
                ) : null}
              </Inline>
            )}
          </Stack>
        </Box>

        <Box xcss={cardStyle}>
          <Stack space="space.100">
            <Heading as="h4">Live Jira Issues ({recentIssues.length})</Heading>
            {recentIssues.length === 0 ? (
              <Text>
                No Jira issues exist on this site yet. Use the button above to create a live sample
                incident and Confluence runbook.
              </Text>
            ) : (
              recentIssues.map((issue) => (
                <Box key={issue.key} xcss={subtleCardStyle}>
                  <Inline spread="space-between" alignBlock="center" space="space.150">
                    <Inline space="space.100" alignBlock="center" shouldWrap>
                      <Lozenge appearance="inprogress">{issue.key}</Lozenge>
                      <Lozenge appearance="default">{issue.status}</Lozenge>
                      {issue.service ? <Lozenge appearance="new">{issue.service}</Lozenge> : null}
                      <Text>{issue.summary}</Text>
                    </Inline>
                    <Inline space="space.075" alignBlock="center">
                      <Button
                        appearance="default"
                        spacing="compact"
                        onClick={() => setSelectedIssueKey(issue.key)}
                      >
                        Inspect Copilot
                      </Button>
                      {issue.url ? (
                        <LinkButton
                          appearance="subtle"
                          spacing="compact"
                          href={issue.url}
                          target="_blank"
                        >
                          Open in Jira
                        </LinkButton>
                      ) : null}
                    </Inline>
                  </Inline>
                </Box>
              ))
            )}
          </Stack>
        </Box>

        <Box xcss={cardStyle}>
          <Stack space="space.100">
            <Heading as="h4">Discovered Workspace &amp; External MCP</Heading>
            <Text>
              Jira Projects:{' '}
              {jiraProjects.length > 0
                ? jiraProjects.map((p) => `${p.key} (${p.name})`).join(', ')
                : 'None'}
            </Text>
            <Text>
              Confluence Spaces:{' '}
              {confluenceSpaces.length > 0
                ? confluenceSpaces.map((s) => `${s.key} (${s.name})`).join(', ')
                : 'None'}
            </Text>
            <Text>External OAuth 2.1 MCP Gateway:</Text>
            <Code>{data?.mcpEndpoint}</Code>
            <Text>
              Rovo Chat prompt: <Code>Set up a live sample incident and Confluence runbook on this site</Code>
            </Text>
          </Stack>
        </Box>
      </Stack>
    );
  }

  return (
    <Stack space="space.150">
      <Inline spread="space-between" alignBlock="center">
        <Inline space="space.100" alignBlock="center">
          {!panelIssueKey ? (
            <Button appearance="subtle" onClick={() => setSelectedIssueKey(null)}>
              ← Workspace
            </Button>
          ) : null}
          {!panelIssueKey && incident?.key ? (
            <Lozenge appearance="inprogress">{incident.key}</Lozenge>
          ) : null}
          <Lozenge appearance={getDataModeAppearance(ctx?.dataMode)}>
            {ctx?.dataMode === 'live'
              ? 'LIVE JIRA + CONFLUENCE'
              : ctx?.dataMode === 'hybrid-live'
                ? 'LIVE JIRA'
                : 'SEED FALLBACK'}
          </Lozenge>
          <Lozenge appearance={twg.connected ? 'success' : 'default'}>
            {twg.connected ? `TWG: ${twg.mode}` : 'TWG: FALLBACK'}
          </Lozenge>
          {ctx?.service ? <Lozenge appearance="new">{ctx.service}</Lozenge> : null}
        </Inline>
        <Inline space="space.100" alignBlock="center">
          {!panelIssueKey && incident?.url ? (
            <LinkButton appearance="default" href={incident.url} target="_blank">
              Open {incident.key} in Jira
            </LinkButton>
          ) : null}
          <Button appearance="default" iconBefore="refresh" onClick={loadPanel} isDisabled={loading}>
            Refresh
          </Button>
        </Inline>
      </Inline>

      {statusBanner ? (
        <SectionMessage appearance={statusBanner.appearance} title={statusBanner.title}>
          <Text>{statusBanner.text}</Text>
        </SectionMessage>
      ) : null}

      <Tabs id="ops-context-tabs">
        <TabList>
          <Tab>Overview &amp; Risk</Tab>
          <Tab>
            Runbooks <Badge>{runbooks.length}</Badge>
          </Tab>
          <Tab>
            Timeline &amp; MCP <Badge>{timeline.length}</Badge>
          </Tab>
        </TabList>

        <TabPanel>
          <Stack space="space.150">
            <Box xcss={cardStyle}>
              <Stack space="space.100">
                <Heading as="h4">Service Ownership &amp; Teamwork Graph</Heading>
                <Text>
                  {ctx?.ownership?.team
                    ? `Owning Team: ${ctx.ownership.team} (${ctx.ownership.tier || 'Service'})`
                    : 'No service label (svc:<name>) detected on this issue yet.'}
                </Text>
                {ctx?.ownership?.dependencies?.length ? (
                  <TagGroup>
                    {ctx.ownership.dependencies.map((dep) => (
                      <Tag key={dep} text={dep} />
                    ))}
                  </TagGroup>
                ) : null}
                {twg.workItem ? (
                  <Text>
                    TWG Direct Object: <Code>{twg.workItem.key}</Code> ({twg.workItem.status?.name || 'Active'})
                  </Text>
                ) : null}
                <Text>
                  TWG Signals: Deployments ({twg.linkedDeployments?.length || 0}) · PRs (
                  {twg.linkedPullRequests?.length || 0}) · Confluence Contributors (
                  {twg.pageContributors?.length || 0})
                </Text>
              </Stack>
            </Box>

            <Box xcss={cardStyle}>
              <Stack space="space.100">
                <Heading as="h4">Correlated Deployments</Heading>
                {deployments.length === 0 ? (
                  <Text>
                    Add label <Code>svc:checkout-api</Code> or mention a service keyword to correlate change risk.
                  </Text>
                ) : (
                  deployments.map((dep) => (
                    <Box key={dep.id} xcss={subtleCardStyle}>
                      <Stack space="space.050">
                        <Inline space="space.100" alignBlock="center">
                          <Lozenge appearance={getRiskAppearance(dep.riskLevel)}>
                            {dep.riskLevel.toUpperCase()} RISK
                          </Lozenge>
                          <Text>
                            {dep.version} ({dep.jiraChangeKey})
                          </Text>
                        </Inline>
                        <Text>{dep.changeSummary}</Text>
                        <Text>
                          Author: {dep.author} · {dep.deployedAt}
                        </Text>
                      </Stack>
                    </Box>
                  ))
                )}
              </Stack>
            </Box>

            <Box xcss={cardStyle}>
              <Stack space="space.100">
                <Heading as="h4">Quick Triage Actions</Heading>
                <Inline space="space.100" alignBlock="center">
                  <Textfield
                    name="timelineNote"
                    placeholder="Add triage observation or mitigation note..."
                    value={noteInput}
                    onChange={(e) => setNoteInput(e?.target?.value ?? '')}
                  />
                  <LoadingButton
                    appearance="primary"
                    isLoading={busyAction === 'post-note'}
                    isDisabled={!noteInput.trim()}
                    onClick={() => handlePostTimeline('observation')}
                  >
                    Post Note
                  </LoadingButton>
                </Inline>
                <Inline space="space.100" alignBlock="center">
                  <LoadingButton
                    appearance="default"
                    isLoading={busyAction === 'setup-demo'}
                    onClick={handleSetupDemo}
                  >
                    {demoIssue ? `Demo Ready (${demoIssue.key})` : 'Create Live Demo Incident & Runbook'}
                  </LoadingButton>
                  {demoIssue?.url ? (
                    <LinkButton appearance="subtle" href={demoIssue.url} target="_blank">
                      Open {demoIssue.key} in Jira
                    </LinkButton>
                  ) : null}
                </Inline>
              </Stack>
            </Box>
          </Stack>
        </TabPanel>

        <TabPanel>
          <Stack space="space.150">
            <Box xcss={cardStyle}>
              <Stack space="space.100">
                <Heading as="h4">Matched Confluence Runbooks</Heading>
                {runbooks.length === 0 ? (
                  <Text>No matching Confluence pages found yet. Click Create Live Demo Incident &amp; Runbook to provision one.</Text>
                ) : (
                  runbooks.map((rb) => (
                    <Box key={`${rb.id}-${rb.title}`} xcss={subtleCardStyle}>
                      <Stack space="space.075">
                        <Inline spread="space-between" alignBlock="center">
                          <Inline space="space.075" alignBlock="center">
                            <Lozenge appearance={rb.source === 'live-confluence' ? 'success' : 'default'}>
                              {rb.source === 'live-confluence' ? 'CONFLUENCE' : 'SEED TEMPLATE'}
                            </Lozenge>
                            {rb.url ? (
                              <Link href={rb.url} openNewTab>
                                {rb.title}
                              </Link>
                            ) : (
                              <Text>{rb.title}</Text>
                            )}
                          </Inline>
                          <LoadingButton
                            appearance="primary"
                            isLoading={busyAction === `link:${rb.id}`}
                            onClick={() => handleLinkRunbook(rb)}
                          >
                            Link to Issue
                          </LoadingButton>
                        </Inline>
                        {rb.steps?.length ? <Text>First step: {rb.steps[0]}</Text> : null}
                      </Stack>
                    </Box>
                  ))
                )}
              </Stack>
            </Box>

            <Box xcss={cardStyle}>
              <Stack space="space.100">
                <Heading as="h4">Jira Remote Links ({remoteLinks.length})</Heading>
                {remoteLinks.length === 0 ? (
                  <Text>No remote links attached to {incident?.key || 'this issue'} yet.</Text>
                ) : (
                  remoteLinks.map((rl) => (
                    <Inline key={String(rl.id)} space="space.100" alignBlock="center">
                      <Lozenge appearance="inprogress">{rl.relationship}</Lozenge>
                      {rl.url ? (
                        <Link href={rl.url} openNewTab>
                          {rl.title}
                        </Link>
                      ) : (
                        <Text>{rl.title}</Text>
                      )}
                    </Inline>
                  ))
                )}
              </Stack>
            </Box>

            <Box xcss={cardStyle}>
              <Stack space="space.100">
                <Heading as="h4">Similar Incidents</Heading>
                {similarIncidents.length === 0 ? (
                  <Text>No similar incidents matched.</Text>
                ) : (
                  similarIncidents.map((sim) => (
                    <Box key={sim.key} xcss={subtleCardStyle}>
                      <Stack space="space.050">
                        <Inline space="space.075" alignBlock="center">
                          <Lozenge appearance={sim.source === 'live-jira' ? 'success' : 'default'}>
                            {sim.key}
                          </Lozenge>
                          <Text>{sim.summary}</Text>
                        </Inline>
                        {sim.resolution ? <Text>Mitigation: {sim.resolution}</Text> : null}
                      </Stack>
                    </Box>
                  ))
                )}
              </Stack>
            </Box>
          </Stack>
        </TabPanel>

        <TabPanel>
          <Stack space="space.150">
            <Box xcss={cardStyle}>
              <Stack space="space.100">
                <Heading as="h4">Incident Timeline Log ({timeline.length})</Heading>
                {timeline.length === 0 ? (
                  <Text>No OpsContext timeline entries recorded for {incident?.key || 'this issue'} yet.</Text>
                ) : (
                  timeline.map((entry) => (
                    <Box key={entry.id} xcss={subtleCardStyle}>
                      <Stack space="space.050">
                        <Inline space="space.075" alignBlock="center">
                          <Lozenge appearance="information">{entry.entryType.toUpperCase()}</Lozenge>
                          <Text>
                            {entry.author} · {entry.createdAt}
                          </Text>
                        </Inline>
                        <Text>{entry.note}</Text>
                      </Stack>
                    </Box>
                  ))
                )}
              </Stack>
            </Box>

            <Box xcss={cardStyle}>
              <Stack space="space.100">
                <Heading as="h4">External MCP Endpoint &amp; Workspace Discovery</Heading>
                <Text>
                  Connect Claude Code, Cursor, or any OAuth 2.1 MCP client using:
                </Text>
                <Code>{data?.mcpEndpoint}</Code>
                <Text>
                  Discovered Jira Projects: {workspace?.jiraProjects?.length || 0} · Confluence Spaces:{' '}
                  {workspace?.confluenceSpaces?.length || 0}
                </Text>
              </Stack>
            </Box>
          </Stack>
        </TabPanel>
      </Tabs>
    </Stack>
  );
}

ForgeReconciler.render(<App />);
