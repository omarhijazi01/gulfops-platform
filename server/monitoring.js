import { performance } from 'node:perf_hooks';

const jobNames = ['sla-refresh', 'session-cleanup'];
const methods = new Set(['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS']);
export function createMonitor({ now = Date.now, write = event => console.log(JSON.stringify(event)), capacity = 1000 } = {}) {
  const started = now(), samples = [], errors = [], jobs = {};
  let total = 0, failures = 0;
  for (const job of jobNames) jobs[job] = { state: 'not-run', lastRun: null, lastSuccess: null, failures: 0 };
  function emit(event) { write({ timestamp: new Date(now()).toISOString(), ...event }); }
  function record({ method, route, status, durationMs, requestId }) {
    const event = { type: 'api_request', method: methods.has(method) ? method : 'OTHER',
      route: typeof route === 'string' && /^\/[a-z0-9/:_-]*$/i.test(route) ? route : 'unmatched',
      status, durationMs: Math.round(Math.max(0, durationMs) * 10) / 10, requestId };
    total++;
    samples.push(event);
    if (samples.length > capacity) samples.shift();
    if (status >= 500) {
      failures++;
      errors.push({ timestamp: new Date(now()).toISOString(), ...event });
      if (errors.length > 20) errors.shift();
    }
    emit(event);
  }
  function middleware(req, res, next) {
    const start = performance.now();
    res.once('finish', () => record({ method: req.method, route: req.route?.path,
      status: res.statusCode, durationMs: performance.now() - start, requestId: req.requestId }));
    next();
  }
  function jobResult(name, ok) {
    if (!jobNames.includes(name)) throw new Error('Unknown monitored task');
    const job = jobs[name];
    job.state = ok ? 'ok' : 'failed';
    job.lastRun = new Date(now()).toISOString();
    if (ok) job.lastSuccess = job.lastRun;
    else job.failures++;
    emit({ type: 'background_job', job: name, state: job.state });
  }
  function snapshot() {
    const durations = samples.map(s => s.durationMs).sort((a,b) => a-b);
    const percentile = p => durations.length ? durations[Math.ceil(durations.length*p)-1] : null;
    return {
      startedAt: new Date(started).toISOString(), uptimeSeconds: Math.max(0,Math.floor((now()-started)/1000)),
      requests: total, serverErrors: failures,
      recent: { count: samples.length, serverErrors: samples.filter(s=>s.status>=500).length,
        p50Ms: percentile(0.5), p95Ms: percentile(0.95) },
      errors: errors.map(e=>({...e})).reverse(),
      jobs: Object.fromEntries(jobNames.map(name=>[name,{...jobs[name]}])),
    };
  }
  return { record, middleware, jobResult, snapshot, emit };
}
export const monitor = createMonitor();
