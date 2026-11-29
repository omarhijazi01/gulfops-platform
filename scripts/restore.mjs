import { readFile } from 'node:fs/promises';
import { db } from '../server/store.js';
import { decryptBackup, backupTables } from '../server/backup.js';

const [file, schema] = process.argv.slice(2);
if (!file || !/^gulfops_restore_[a-z0-9_]+$/.test(schema || '')) {
  throw new Error('Usage: node scripts/restore.mjs backup.gops gulfops_restore_UNIQUE_NAME (lowercase). Restores only to a new schema.');
}
const data = await decryptBackup(await readFile(file), process.env.BACKUP_PASSPHRASE);
const client = await db.connect();
function normalized(value) {
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return value.toString('base64');
  if (Array.isArray(value)) return value.map(normalized);
  if (value && typeof value === 'object') return Object.fromEntries(
    Object.keys(value).sort().map(key => [key, normalized(value[key])]));
  return value;
}
try {
  await client.query('BEGIN');
  await client.query('CREATE SCHEMA "' + schema + '"');
  await client.query('SET LOCAL search_path TO "' + schema + '"');
  await client.query("SELECT set_config('app.restore','yes',true)");
  await client.query(await readFile(new URL('../db/001.sql',import.meta.url),'utf8'));
  await client.query(await readFile(new URL('../db/002.sql',import.meta.url),'utf8'));
  await client.query('TRUNCATE calendars,sla_policies');
  for (const table of backupTables) {
    if (!Array.isArray(data.tables[table])) throw new Error('Backup is missing ' + table);
    const { rows: metadata } = await client.query(
      'SELECT column_name FROM information_schema.columns WHERE table_schema=$1 AND table_name=$2', [schema,table]);
    const allowed = new Set(metadata.map(row=>row.column_name));
    for (const original of data.tables[table]) {
      const row = { ...original };
      if (table === 'attachments') row.content = Buffer.from(row.content,'base64');
      const columns = Object.keys(row);
      if (!columns.length || columns.some(column=>!allowed.has(column))) throw new Error('Invalid backup columns.');
      await client.query(
        'INSERT INTO "' + table + '" (' + columns.map(column=>'"'+column+'"').join(',') +
        ') OVERRIDING SYSTEM VALUE VALUES (' + columns.map((_,index)=>'$'+(index+1)).join(',') + ')',
        Object.values(row));
    }
    if (allowed.has('id')) {
      const { rows: [result] } = await client.query('SELECT pg_get_serial_sequence($1,$2) AS sequence',[schema+'.'+table,'id']);
      if (result.sequence) await client.query(
        'SELECT setval($1,coalesce((SELECT max(id) FROM "'+table+'"),1),(SELECT count(*)>0 FROM "'+table+'"))',[result.sequence]);
    }
    const { rows: [count] } = await client.query('SELECT count(*) AS count FROM "'+table+'"');
    if (Number(count.count)!==data.tables[table].length) throw new Error('Row count verification failed for '+table);
    const restored = (await client.query('SELECT * FROM "'+table+'"')).rows;
    const expected = data.tables[table].map(row=>JSON.stringify(normalized(row))).sort();
    const actual = restored.map(row=>JSON.stringify(normalized(row))).sort();
    if (JSON.stringify(actual)!==JSON.stringify(expected)) throw new Error('Content verification failed for '+table);
  }
  await client.query('CREATE TABLE schema_versions(version integer PRIMARY KEY)');
  await client.query('INSERT INTO schema_versions VALUES(1),(2)');
  await client.query('COMMIT');
  console.log('Restore verified in isolated schema ' + schema + '. Existing application tables were preserved.');
} catch(error) {
  await client.query('ROLLBACK');
  throw error;
} finally { client.release(); await db.end(); }
