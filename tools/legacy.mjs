import fs from 'node:fs';
import crypto from 'node:crypto';
// Print SQL locally for the owner's project. Never print or upload raw invite keys.
const roster=JSON.parse(fs.readFileSync(process.argv[2],'utf8')),quote=s=>"'"+String(s).replaceAll("'","''")+"'";
for(const m of roster){if(!/^[A-Za-z0-9_-]{43}$/.test(m.key))throw Error('Invalid key');
 const d=crypto.createHash('sha256').update('bcc-invite-v1:'+m.key).digest('hex');
 console.log('update public.bcc_members set invite_digest='+quote(d)+',alias='+quote(m.alias)+(m.email?',owner_email='+quote(m.email.trim().toLowerCase()):'')+' where code='+quote(m.code)+' and owner_id is null;');
}

