import { createApplication } from './app.js';
import { initialize, db } from './store.js';
import { refreshAlerts } from './data.js';
import { monitor } from './monitoring.js';

await initialize();
const app = createApplication();
const server = app.listen(Number(process.env.PORT || 8080), process.env.HOST || '0.0.0.0', () => {
  monitor.emit({ type: 'service_start', state: 'ready' });
});
const alertTimer = setInterval(() => {
  refreshAlerts().then(()=>monitor.jobResult('sla-refresh',true),()=>monitor.jobResult('sla-refresh',false));
  db.query("DELETE FROM auth_limits WHERE expires<now(); DELETE FROM sessions WHERE expires<now()")
    .then(()=>monitor.jobResult('session-cleanup',true),()=>monitor.jobResult('session-cleanup',false));
}, 60000);
alertTimer.unref();
function stop() {
  clearInterval(alertTimer);
  server.close(() => db.end().then(() => process.exit(0)));
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
