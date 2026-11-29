import express from 'express';
import {randomBytes,createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {db,tx,initialize,matches,passwordHash} from './store.js';
const app=express(), api=express.Router();
app.disable('x-powered-by');app.use('/api',api);api.use(express.json({limit:'20kb'}));
function fail(code,message){throw Object.assign(Error(message),{status:code});}
function str(value,min=1,max=240){
 if(typeof value!=='string'||value.trim().length<min||value.trim().length>max)fail(400,'Check the required fields and lengths.');
 return value.trim();
}
function allowed(value,list){if(!list.includes(value))fail(400,'Invalid selection.');return value;}
function role(user,...roles){if(!roles.includes(user.role))fail(403,'Permission denied.');}
const digest=s=>createHash('sha256').update(s).digest('hex');
const token=req=>digest(/(?:^|;\s*)ops=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie??'')?.[1]??'');
const attempts=new Map();
setInterval(()=>{
 for(const [key,value] of attempts)if(value.until<Date.now())attempts.delete(key);
},60000).unref();
api.use((req,res,next)=>{
 res.set('Cache-Control','no-store');
 if(req.method!=='GET'){
  if(!req.is('application/json'))fail(415,'Send JSON.');
  if(!req.body || typeof req.body!=='object' || Array.isArray(req.body))fail(400,'Send a JSON object.');
 }
 next();
});
api.get('/health',async(_,res)=>{await db.query('SELECT 1');res.json({ok:true});});
api.post('/login',async(req,res)=>{
 const email=str(req.body.email).toLowerCase(), pw=str(req.body.password,1,128);
 const key=email;
 const previous=attempts.get(key);
 const entry=previous&&previous.until>Date.now()?previous:{count:0,until:Date.now()+900000};
 if(entry.count>=20)fail(429,'Wait before trying this account again.');
 entry.count++;attempts.set(key,entry);
 const {rows:[user]}=await db.query('SELECT * FROM accounts WHERE email=$1 AND active',[email]);
 if(!(await matches(pw,user?.password_digest))||!user)fail(401,'Check your email and password.');
 attempts.delete(key);
 const raw=randomBytes(32).toString('hex');
 await db.query("INSERT INTO sessions VALUES($1,$2,now()+interval '8 hours')",[digest(raw),user.id]);
 res.cookie('ops',raw,{httpOnly:true,sameSite:'strict',secure:process.env.COOKIE_SECURE!=='false',maxAge:28800000,path:'/'}).json({ok:true});
});
api.use(async(req,res,next)=>{
 const {rows:[u]}=await db.query('SELECT a.id,a.name,a.email,a.role,a.office FROM accounts a JOIN sessions s ON s.account=a.id WHERE a.active AND s.digest=$1 AND s.expires>now()',[token(req)]);
 if(!u)fail(401,'Sign in.');req.actor=u;next();
});
api.post('/logout',async(req,res)=>{await db.query('DELETE FROM sessions WHERE digest=$1',[token(req)]);res.clearCookie('ops',{path:'/'}).json({ok:true});});
api.get('/desk',async(req,res)=>{
 const u=req.actor, scope=u.role==='employee'?u.id:null;
 const rows=async(sql,args)=>(await db.query(sql,args)).rows;
 const tickets=await rows('SELECT i.*,a.name AS requester_name,a.office,b.name AS owner_name FROM incidents i JOIN accounts a ON a.id=i.requester LEFT JOIN accounts b ON b.id=i.owner WHERE ($1::int IS NULL OR i.requester=$1) ORDER BY i.id DESC',[scope]);
 const history=await rows('SELECT h.*,a.name FROM history h JOIN incidents i ON i.id=h.incident JOIN accounts a ON a.id=h.actor WHERE ($1::int IS NULL OR i.requester=$1) ORDER BY h.id DESC',[scope]);
 const assets=await rows('SELECT x.*,a.name FROM assets x LEFT JOIN accounts a ON a.id=x.holder WHERE ($1::int IS NULL OR x.holder=$1) ORDER BY x.tag',[scope]);
 const people=scope?[]:await rows('SELECT id,name,email,role,active FROM accounts ORDER BY name');
 const requests=u.role==='admin'?await rows('SELECT r.*,a.name FROM requests r JOIN accounts a ON a.id=r.person ORDER BY r.id DESC'):[];
 const solutions=await rows('SELECT title,body FROM solutions ORDER BY id DESC');
 const stats=scope?null:(await rows("SELECT count(*) FILTER(WHERE resolved IS NULL AND due<now()) AS overdue,round(avg(extract(epoch FROM responded-opened)/60)::numeric,1) AS minutes,count(responded) AS replies FROM incidents"))[0];
 const recurring=scope?[]:await rows("SELECT lower(cause) AS cause,count(*) AS total FROM incidents WHERE cause IS NOT NULL GROUP BY 1 HAVING count(*)>1 ORDER BY 2 DESC");
 res.json({user:u,tickets,history,assets,people,requests,solutions,stats,recurring});
});
api.post('/tickets',async(req,res)=>{
 const b=req.body,u=req.actor, hours={P1:4,P2:8,P3:72,P4:120};
 const priority=allowed(b.priority,Object.keys(hours)),category=allowed(b.category,['Access','Network','Software','Hardware']);
 const id=await tx(async c=>{
 const {rows:[t]}=await c.query("INSERT INTO incidents(title,details,category,priority,requester,due) VALUES($1,$2,$3,$4,$5,now()+$6::int*interval '1 hour') RETURNING id",[str(b.title,5,160),str(b.details,10,3000),category,priority,u.id,hours[priority]]);
 await c.query("INSERT INTO history(incident,actor,action,note) VALUES($1,$2,'Created','Ticket submitted')",[t.id,u.id]);return t.id;
 });res.status(201).json({id});
});
api.post('/tickets/:id/work',async(req,res)=>{
 const b=req.body,u=req.actor;role(u,'admin','agent');
 await tx(async c=>{
 const {rows:[t]}=await c.query('SELECT * FROM incidents WHERE id=$1 FOR UPDATE',[req.params.id]);
 if(!t)fail(404,'Ticket unavailable.');
 const action=allowed(b.action,['Assign','Investigate','Reply','Escalate','Resolve','Close']);
 let state=t.state,owner=t.owner,note='',cause=t.cause;
 if(action==='Assign'||action==='Escalate'){
 if(['Closed','Resolved'].includes(state))fail(409,'Ticket already resolved.');
 const {rows:[a]}=await c.query("SELECT id,name FROM accounts WHERE id=$1 AND active AND role IN ('agent','admin') FOR SHARE",[b.owner]);
 if(!a)fail(400,'Select an active support owner.');
 if(action==='Escalate'&&a.id===owner)fail(409,'Select another owner.');
 owner=a.id;note=a.name;
 if(action==='Escalate'){state='Escalated';note+=' · '+str(b.note,5,1500);}else if(state==='New')state='Assigned';
 }else{
 if(!owner || (u.role!=='admin'&&owner!==u.id))fail(403,'Assign the ticket to its handler first.');
 const rules={Investigate:['Assigned','Escalated'],Reply:['Assigned','Investigating','Escalated'],Resolve:['Investigating','Escalated'],Close:['Resolved']};
 if(!rules[action].includes(state))fail(409,'Action unavailable for this status.');
 if(action==='Reply')note=str(b.note,2,1500);
 if(action==='Investigate')state='Investigating';
 if(action==='Resolve'){cause=str(b.cause,3);note=str(b.note,5,1500);state='Resolved';}
 if(action==='Close')state='Closed';
 }
 await c.query("UPDATE incidents SET state=$2,owner=$3,cause=$4,responded=CASE WHEN $5='Reply' THEN coalesce(responded,now()) ELSE responded END,resolved=CASE WHEN $5='Resolve' THEN now() ELSE resolved END WHERE id=$1",[t.id,state,owner,cause,action]);
 await c.query('INSERT INTO history(incident,actor,action,note) VALUES($1,$2,$3,$4)',[t.id,u.id,action,note]);
 });res.json({ok:true});
});
api.post('/solutions',async(req,res)=>{role(req.actor,'admin','agent');await db.query('INSERT INTO solutions(title,body,author) VALUES($1,$2,$3)',[str(req.body.title,3),str(req.body.body,10,4000),req.actor.id]);res.sendStatus(201);});
api.use((req,res,next)=>{role(req.actor,'admin');next();});
api.post('/people',async(req,res)=>{
 const b=req.body,email=str(b.email).toLowerCase();if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail(400,'Invalid email.');
 await db.query('INSERT INTO accounts(name,email,office,role,password_digest,active) VALUES($1,$2,$3,$4,$5,false)',[str(b.name),email,str(b.office),allowed(b.role,['employee','agent','admin']),await passwordHash(str(b.password,12,128))]);res.sendStatus(201);
});
api.post('/assets',async(req,res)=>{await db.query('INSERT INTO assets(tag,model) VALUES($1,$2)',[str(req.body.tag),str(req.body.model)]);res.sendStatus(201);});
api.post('/assets/:id/custody',async(req,res)=>{
 const result=await db.query('UPDATE assets SET holder=$2 WHERE id=$1 AND ($2::int IS NULL OR EXISTS(SELECT 1 FROM accounts WHERE id=$2 AND active FOR SHARE))',[req.params.id,req.body.person||null]);
 if(!result.rowCount)fail(400,'Choose an asset and active holder.');res.sendStatus(200);
});
api.post('/requests',async(req,res)=>{
 const b=req.body,k=allowed(b.kind,['Onboard','Offboard']);
 if(Number(b.person)===req.actor.id)fail(409,'Select another account.');
 const result=await db.query("INSERT INTO requests(person,kind,requested_by) SELECT id,$2,$3 FROM accounts WHERE id=$1 AND active=($2='Offboard')",[b.person,k,req.actor.id]);
 if(!result.rowCount)fail(409,'Request does not match account status.');res.sendStatus(201);
});
api.post('/requests/:id/finish',async(req,res)=>{
 await tx(async c=>{
 const {rows:[r]}=await c.query('SELECT * FROM requests WHERE id=$1 AND finished IS NULL FOR UPDATE',[req.params.id]);
 if(!r||r.person===req.actor.id)fail(409,'Request unavailable.');
 await c.query('SELECT id FROM accounts WHERE id=$1 FOR UPDATE',[r.person]);
 if(r.kind==='Offboard'){
 if((await c.query("SELECT 1 FROM incidents WHERE owner=$1 AND resolved IS NULL LIMIT 1",[r.person])).rowCount)fail(409,'Reassign open incidents first.');
 await c.query('DELETE FROM sessions WHERE account=$1',[r.person]);await c.query('UPDATE assets SET holder=NULL WHERE holder=$1',[r.person]);}
 await c.query('UPDATE accounts SET active=$2 WHERE id=$1',[r.person,r.kind==='Onboard']);
 await c.query('UPDATE requests SET finished=now(),finished_by=$2 WHERE id=$1',[r.id,req.actor.id]);
 });res.sendStatus(200);
});
app.use(express.static(fileURLToPath(new URL('../dist/',import.meta.url))));
app.use((e,req,res,next)=>{const code=e.status||({'23505':409,'23503':400,'22P02':400}[e.code])||500;res.status(code).json({error:e.status?e.message:code===409?'An existing record conflicts with this request.':code===500?'Database or service error.':'Invalid reference.'});});
await initialize();
app.listen(Number(process.env.PORT||8080),process.env.HOST||'0.0.0.0');
