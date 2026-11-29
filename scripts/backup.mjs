import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { db, tx } from '../server/store.js';
import { exportData, encryptBackup } from '../server/backup.js';

const output = resolve(process.argv[2] || 'backups/gulfops-' + new Date().toISOString().replaceAll(':','-') + '.gops');
try {
  const bytes = await tx(async client => encryptBackup(await exportData(client), process.env.BACKUP_PASSPHRASE), { snapshot: true });
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, bytes, { flag: 'wx', mode: 0o600 });
  console.log('Encrypted backup saved to ' + output);
} finally { await db.end(); }
