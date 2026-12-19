/**
 * Rule-based triage used when AI is disabled or fails. Deliberately simple and
 * predictable. "cause" rules describe resource problems; "symptom" rules describe
 * effects users notice. When both match, the cause is the better explanation
 * (e.g. DB CPU at 98% explains the API error rate, not the other way round).
 */
const RULES = [
  {
    kind: 'cause',
    test: /cpu|load average|throttl/i,
    cause: 'Resource saturation: CPU is maxed out, usually from a traffic spike, an expensive query or job, or a runaway process.',
    steps: ['Find the top CPU consumers (processes or slow queries) on the affected host', 'Compare current traffic with the normal level for this time of day', 'Throttle or stop the noisy workload, or scale out'],
  },
  {
    kind: 'cause',
    test: /memory|oom|heap/i,
    cause: 'Memory pressure: a leak or an oversized workload is exhausting memory, leading to OOM kills or swapping.',
    steps: ['Check memory usage trend and recent OOM kills', 'Restart the leaking instance to restore service', 'Capture a heap profile before the next restart'],
  },
  {
    kind: 'cause',
    test: /disk|storage|volume|inode|filesystem/i,
    cause: 'Disk space is running out, which can block writes, logging and databases.',
    steps: ['Find the largest directories and recently grown files', 'Free space safely (rotate/compress logs, clear temp files)', 'Expand the volume or add retention limits'],
  },
  {
    kind: 'cause',
    test: /crash|crashloop|backoff|restart|exit code/i,
    cause: 'The application is crashing on start or repeatedly, often due to a bad config, missing secret or a failing dependency.',
    steps: ['Read the logs of the last crashed instance', 'Check what changed recently (deploy, config, secrets)', 'Roll back the last change if it lines up with the start of the incident'],
  },
  {
    kind: 'cause',
    test: /connection|pool|refused|too many clients/i,
    cause: 'Connection exhaustion: clients cannot get connections to a dependency (database, cache or upstream).',
    steps: ['Check active vs. maximum connections on the dependency', 'Look for connection leaks or long-held transactions', 'Temporarily raise pool limits or shed load'],
  },
  {
    kind: 'cause',
    test: /deploy|release|rollout|version/i,
    cause: 'A recent deployment is the most likely trigger.',
    steps: ['Confirm the deploy time against the incident start time', 'Roll back to the previous version', 'Compare error logs before and after the deploy'],
  },
  {
    kind: 'cause',
    test: /cert|ssl|tls/i,
    cause: 'A TLS certificate problem (expired or misconfigured) is breaking secure connections.',
    steps: ['Check certificate expiry dates', 'Renew/redeploy the certificate', 'Verify the full certificate chain'],
  },
  {
    kind: 'symptom',
    test: /5\d\d|error.?rate|errors|exception|failure/i,
    cause: 'The service is returning errors to users; the underlying cause is likely a failing dependency or a recent change.',
    steps: ['Check which endpoints are failing and their error messages', 'Check the health of downstream dependencies', 'Check recent deploys or config changes'],
  },
  {
    kind: 'symptom',
    test: /latency|slow|timeout|p9\d|response time/i,
    cause: 'Requests are slow, typically because a dependency (database, external API) is slow or overloaded.',
    steps: ['Find which dependency calls got slower', 'Check database slow-query logs', 'Check for traffic spikes or lock contention'],
  },
  {
    kind: 'symptom',
    test: /queue|backlog|lag|consumer/i,
    cause: 'Work is piling up faster than consumers can process it.',
    steps: ['Check consumer health and throughput', 'Scale consumers if they are healthy but slow', 'Look for poison messages blocking processing'],
  },
];

const SEVERITY_ORDER = { critical: 3, warning: 2, info: 1 };

function alertText(alert) {
  const labels = alert.labels instanceof Map ? Object.fromEntries(alert.labels) : alert.labels || {};
  return [alert.alertname, alert.summary, alert.description, ...Object.keys(labels)].filter(Boolean).join(' ');
}

function ruleBasedTriage(incident, alerts) {
  const ordered = [...alerts].sort(
    (a, b) => SEVERITY_ORDER[b.severity] - SEVERITY_ORDER[a.severity] || (b.count ?? 1) - (a.count ?? 1)
  );

  const matches = [];
  for (const alert of ordered) {
    for (const rule of RULES) {
      if (rule.test.test(alertText(alert))) matches.push({ rule, alert });
    }
  }

  const best = matches.find((m) => m.rule.kind === 'cause') ?? matches[0];
  // Steps for the most likely cause come first, then the rest (de-duplicated).
  const rankedMatches = best ? [best, ...matches.filter((m) => m !== best)] : matches;
  const steps = [...new Set(rankedMatches.flatMap((m) => m.rule.steps))].slice(0, 5);
  const top = ordered[0];

  const summary = top
    ? `${alerts.length} unique alert(s) across ${[...new Set(alerts.map((a) => a.service))].join(', ')}. Most severe: ${top.alertname} on ${top.service} (${top.severity}).`
    : `Incident on ${incident.services.join(', ') || incident.groupKey} with no alert details.`;

  return {
    summary,
    likelyCause: best
      ? `${best.rule.cause} (matched "${best.alert.alertname}" on ${best.alert.service})`
      : 'No known pattern matched these alerts. Start from the most severe alert and check recent changes.',
    firstSteps: steps.length > 0 ? steps : ['Open the dashboards for the affected services', 'Check recent deploys and config changes', 'Escalate to the owning team if unclear'],
    confidence: 'low',
  };
}

module.exports = { ruleBasedTriage, RULES };
