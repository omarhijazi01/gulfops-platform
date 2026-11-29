import { createApplication } from './app.js';
import { initialize, db } from './store.js';
import { refreshAlerts } from './data.js';

await initialize();
const app = createApplication();
const server = app.listen(Number(process.env.PORT || 8080), process.env.HOST || '0.0.0.0', () => {
  console.log('GulfOps 360 service is ready.');
});
const alertTimer = setInterval(() => {
  refreshAlerts().catch(error => console.error('SLA alert refresh failed', error.code || 'unknown'));
  db.query("DELETE FROM auth_limits WHERE expires<now(); DELETE FROM sessions WHERE expires<now()")
    .catch(error => console.error('Session cleanup failed', error.code || 'unknown'));
}, 60000);
alertTimer.unref();
function stop() {
  clearInterval(alertTimer);
  server.close(() => db.end().then(() => process.exit(0)));
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
