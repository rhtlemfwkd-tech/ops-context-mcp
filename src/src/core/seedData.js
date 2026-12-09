export const SEED_INCIDENTS = [
  {
    key: 'OPS-101',
    summary: 'checkout-api 502 spike and HikariCP connection pool exhaustion after v2.14.3 rollout',
    status: 'Investigating',
    priority: 'Highest',
    service: 'checkout-api',
    team: 'Payments Core SRE',
    reportedAt: '2026-12-09T04:12:00Z',
    symptoms: ['502 Bad Gateway', 'HikariPool-1 connection timeout', 'p99 latency > 8s'],
    description:
      'Error rate on POST /v2/checkout jumped from 0.2% to 14.8% 18 minutes after release v2.14.3. Pods are healthy on CPU/memory but thread dumps show threads blocked waiting on postgres-primary connection checkout.',
    linkedRunbooks: ['RB-201'],
    resolution: null,
  },
  {
    key: 'OPS-087',
    summary: 'checkout-api connection starvation during batch invoice reconciliation',
    status: 'Resolved',
    priority: 'High',
    service: 'checkout-api',
    team: 'Payments Core SRE',
    reportedAt: '2026-11-18T11:30:00Z',
    symptoms: ['HikariPool-1 connection timeout', 'DB lock wait', '502 Bad Gateway'],
    description:
      'Long-running analytic query shared the OLTP connection pool with checkout-api.',
    linkedRunbooks: ['RB-201'],
    resolution:
      'Rolled back pool maxLifetime mismatch, routed reconciliation job to read-replica, and capped idle-in-transaction timeout at 5s. Recovery verified in 7 minutes.',
  },
  {
    key: 'OPS-064',
    summary: 'auth-gateway JWKS cache stampede on key rotation',
    status: 'Resolved',
    priority: 'Highest',
    service: 'auth-gateway',
    team: 'Identity Platform',
    reportedAt: '2026-10-29T02:05:00Z',
    symptoms: ['401 Unauthorized', 'JWKS fetch timeout', 'Redis CPU 98%'],
    description:
      'Expired OIDC JWKS TTL triggered synchronized upstream key fetches from 48 gateway pods.',
    linkedRunbooks: ['RB-202'],
    resolution:
      'Enabled stale-while-revalidate JWKS jitter and pre-warmed secondary key set before rotation.',
  },
  {
    key: 'OPS-049',
    summary: 'citizen-portal closed-network TLS CRL check stall on internal gateway',
    status: 'Resolved',
    priority: 'High',
    service: 'internal-gateway',
    team: 'Public Infra Ops',
    reportedAt: '2026-10-11T06:40:00Z',
    symptoms: ['TLS handshake timeout', 'CRL unreachable', '504 Gateway Timeout'],
    description:
      'Air-gapped cluster nodes attempted outbound CRL validation after proxy config drift.',
    linkedRunbooks: ['RB-203'],
    resolution:
      'Restored internal OCSP responder bundle and added startup air-gap egress self-check.',
  },
];

export const SEED_RUNBOOKS = [
  {
    id: 'RB-201',
    title: 'Runbook: checkout-api DB Connection Pool Exhaustion & Rollback',
    service: 'checkout-api',
    space: 'SRE',
    url: null,
    isSeedTemplate: true,
    tags: ['hikaricp', 'postgres', '502', 'connection-pool', 'rollback'],
    steps: [
      'Check pg_stat_activity for idle-in-transaction sessions older than 5s.',
      'Compare active release tag against last green baseline (kubectl rollout history).',
      'If regression started within 30m of deploy, execute rollback before tuning pool max.',
      'Verify Hikari pending threads drop to 0 and 5xx rate < 0.5% for 5 minutes.',
    ],
  },
  {
    id: 'RB-202',
    title: 'Runbook: auth-gateway JWKS Rotation & Cache Stampede Recovery',
    service: 'auth-gateway',
    space: 'IDP',
    url: null,
    isSeedTemplate: true,
    tags: ['jwks', 'oidc', '401', 'redis', 'cache-stampede'],
    steps: [
      'Confirm both active and previous kid entries exist in JWKS endpoint.',
      'Enable singleflight lock / stale-while-revalidate flag in gateway config.',
      'Drain Redis hot-key pressure and monitor 401 rate recovery.',
    ],
  },
  {
    id: 'RB-203',
    title: 'Runbook: Air-Gapped / Restricted Network Gateway TLS & Proxy Audit',
    service: 'internal-gateway',
    space: 'INFRA',
    url: null,
    isSeedTemplate: true,
    tags: ['tls', 'crl', 'ocsp', 'air-gap', '504'],
    steps: [
      'Verify zero outbound DNS/CRL calls from restricted namespace.',
      'Validate local OCSP/CA bundle checksum against release manifest.',
      'Restart ingress proxy pods sequentially and inspect handshake p95.',
    ],
  },
];

export const SEED_DEPLOYMENTS = [
  {
    id: 'DEP-904',
    service: 'checkout-api',
    version: 'v2.14.3',
    deployedAt: '2026-12-09T03:54:00Z',
    author: 'payments-release-bot',
    commitSha: '9f4a21c',
    changeSummary: 'Add synchronous audit-log insert inside checkout transaction block',
    riskLevel: 'high',
    jiraChangeKey: 'CHG-412',
  },
  {
    id: 'DEP-899',
    service: 'checkout-api',
    version: 'v2.14.2',
    deployedAt: '2026-12-08T10:15:00Z',
    author: 'payments-sre-oncall',
    commitSha: '7c18b0e',
    changeSummary: 'Emit structured latency histograms for upstream payment PSP',
    riskLevel: 'low',
    jiraChangeKey: 'CHG-408',
  },
  {
    id: 'DEP-895',
    service: 'auth-gateway',
    version: 'v1.9.0',
    deployedAt: '2026-12-08T05:20:00Z',
    author: 'idp-ci',
    commitSha: '3d99e41',
    changeSummary: 'Upgrade OIDC library minor version with strict kid validation',
    riskLevel: 'medium',
    jiraChangeKey: 'CHG-401',
  },
];

export const SEED_SERVICE_GRAPH = {
  'checkout-api': {
    team: 'Payments Core SRE',
    tier: 'Tier-1 Critical',
    dependencies: ['postgres-primary', 'psp-relay', 'audit-ledger'],
    owners: ['oncall-payments@example.internal', 'payments-sre-oncall'],
  },
  'auth-gateway': {
    team: 'Identity Platform',
    tier: 'Tier-1 Critical',
    dependencies: ['redis-session', 'oidc-issuer'],
    owners: ['oncall-idp@example.internal'],
  },
  'internal-gateway': {
    team: 'Public Infra Ops',
    tier: 'Tier-2 Core',
    dependencies: ['local-ocsp-responder', 'private-ca'],
    owners: ['oncall-infra@example.internal'],
  },
};
