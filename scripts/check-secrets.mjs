import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const patterns = [
 ['private key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
 ['GitHub credential', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/],
 ['AWS access identifier', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
 ['OpenAI credential', /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}\b/],
 ['database URL with remote credentials', /postgres(?:ql)?:\/\/[^\s:@/]+:[^\s@/]+@(?!localhost(?=[:/])|127\.0\.0\.1(?=[:/])|db(?=[:/]))[^\s/'"]+/i],
];
const paths=execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(Boolean);
let failures=0, scanned=0;
for(const path of paths){
 if(path==='scripts/check-secrets.mjs')continue;
 if(/(^|\/)(?:\.env(?:\..+)?|.*\.gops|.*\.(?:pem|key))$/.test(path)&&path!=='.env.example'){
  console.error('Unexpected sensitive file: '+path);failures++;continue;
 }
 const bytes=readFileSync(path);if(bytes.includes(0))continue;scanned++;
 for(const [index,line] of bytes.toString('utf8').split('\n').entries()){
  for(const [kind,pattern] of patterns)if(pattern.test(line)){
   console.error(path+':'+(index+1)+' possible '+kind);failures++;
  }
 }
}
console.log('Scanned '+scanned+' tracked text files; '+failures+' potential findings (matched values never printed).');
if(failures)process.exitCode=1;
