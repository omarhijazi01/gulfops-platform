import pg from 'pg';
import {randomBytes,scrypt as derive,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {readFile} from 'node:fs/promises';
export const db=new pg.Pool({
 connectionString:process.env.DATABASE_URL,
 max:5,
 connectionTimeoutMillis:10000,
 idleTimeoutMillis:30000,
 statement_timeout:15000,
});
const scrypt=promisify(derive);
export async function passwordHash(value){
 const salt=randomBytes(16).toString('hex');
 return salt+':'+(await scrypt(value,salt,64)).toString('hex');
}
export async function matches(value,digest){
 const valid=typeof digest==='string' && /^[a-f0-9]{32}:[a-f0-9]{128}$/i.test(digest);
 const [salt,hash]=(valid?digest:('0'.repeat(32)+':'+'0'.repeat(128))).split(':');
 const equal=timingSafeEqual(await scrypt(value,salt,64),Buffer.from(hash,'hex'));
 return valid && equal;
}
export async function tx(work, context){
 const c=await db.connect();
 try{
  await c.query(context?.snapshot ? 'BEGIN ISOLATION LEVEL REPEATABLE READ' : 'BEGIN');
  if(context) await c.query("SELECT set_config('app.actor',$1,true),set_config('app.request_id',$2,true)",[String(context.actor?.id || ''),context.requestId || '']);
  const result=await work(c);await c.query('COMMIT');return result;
 }
 catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
}
async function initializeV1(){
 await tx(async c=>{
  await c.query('SELECT pg_advisory_xact_lock(360116)');
  await c.query('CREATE TABLE IF NOT EXISTS schema_versions(version integer PRIMARY KEY)');
  if((await c.query('SELECT 1 FROM schema_versions WHERE version=1')).rowCount)return;
  const pw=process.env.SEED_PASSWORD;
  if(!pw||pw.length<12)throw Error('Set SEED_PASSWORD to at least 12 characters on first startup.');
  await c.query(await readFile(new URL('../db/001.sql',import.meta.url),'utf8'));
  for(const [name,role,office] of [['Noor','employee','Dubai'],['Rami','agent','Riyadh'],['Hala','admin','Doha']]){
   await c.query('INSERT INTO accounts(email,name,role,office,password_digest) VALUES($1,$2,$3,$4,$5)',[role+'@gulfops.example',name,role,office,await passwordHash(pw)]);
  }
  await c.query("INSERT INTO assets(tag,model,holder) VALUES('DXB-021','Latitude 5440',1)");
  await c.query("INSERT INTO solutions(title,body,author) VALUES('Portal sign-in failure','Check whether the account is active. Confirm the assigned application role before escalating to Identity Support.',2)");
  await c.query("INSERT INTO incidents(title,details,category,priority,requester,due) VALUES('Branch portal unavailable','Employees in the Dubai office cannot open the internal portal.','Network','P2',1,now()+interval '8 hours')");
  await c.query("INSERT INTO history(incident,actor,action,note) VALUES(1,1,'Created','Reported from Dubai')");
  await c.query('INSERT INTO schema_versions VALUES(1)');
 });
}

export async function initialize() {
 await initializeV1();
 await tx(async client => {
  await client.query('SELECT pg_advisory_xact_lock(360116)');
  if ((await client.query('SELECT 1 FROM schema_versions WHERE version=2')).rowCount) return;
  await client.query(await readFile(new URL('../db/002.sql', import.meta.url), 'utf8'));
  await client.query('INSERT INTO schema_versions VALUES(2)');
 });
}
