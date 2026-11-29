import { randomBytes, scrypt as derive, createCipheriv, createDecipheriv, createHash } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(derive);
export const backupTables = [
  'accounts', 'calendars', 'sla_policies', 'incidents', 'history', 'assets',
  'requests', 'solutions', 'comments', 'attachments', 'notifications', 'audit',
];

export async function exportData(client) {
  const tables = {};
  for (const table of backupTables) {
    const { rows } = await client.query('SELECT * FROM "' + table + '"');
    tables[table] = rows.map(row => {
      if (table === 'attachments') return { ...row, content: row.content.toString('base64') };
      return row;
    });
  }
  return { format: 'gulfops-logical-v2', created: new Date().toISOString(), tables };
}

export async function encryptBackup(data, password) {
  if (typeof password !== 'string' || password.length < 16 || password.length > 128) {
    throw new Error('Use a backup passphrase of 16 to 128 characters.');
  }
  const salt = randomBytes(16), iv = randomBytes(12);
  const key = await scrypt(password, salt, 32);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const plain = Buffer.from(JSON.stringify(data));
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.from(JSON.stringify({
    format: 'gulfops-encrypted-v1',
    salt: salt.toString('base64'), iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    checksum: createHash('sha256').update(plain).digest('hex'),
    data: ciphertext.toString('base64'),
  }));
}

export async function decryptBackup(bytes, password) {
  const encrypted = JSON.parse(bytes.toString());
  if (encrypted.format !== 'gulfops-encrypted-v1') throw new Error('Unsupported backup.');
  const key = await scrypt(password, Buffer.from(encrypted.salt, 'base64'), 32);
  const cipher = createDecipheriv('aes-256-gcm', key, Buffer.from(encrypted.iv, 'base64'));
  cipher.setAuthTag(Buffer.from(encrypted.tag, 'base64'));
  const plain = Buffer.concat([cipher.update(Buffer.from(encrypted.data, 'base64')), cipher.final()]);
  if (createHash('sha256').update(plain).digest('hex') !== encrypted.checksum) throw new Error('Backup checksum mismatch.');
  const decoded = JSON.parse(plain);
  if (decoded.format !== 'gulfops-logical-v2') throw new Error('Unsupported database format.');
  return decoded;
}
