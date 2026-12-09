import { isIP } from "node:net";
import { createHash } from "node:crypto";

export interface SshProfile { id:string; userId:string; botId:string; host:string; port:number; username:string }
const slug=/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/;
const login=/^[a-zA-Z_][a-zA-Z0-9_-]{0,31}$/;
/** Operator-controlled allowlist. No URLs, DNS, shell metacharacters, credentials or runtime host overrides. */
export function sshProfiles(raw:string|undefined,userId:string,botId:string):SshProfile[] {
  if(!raw||Buffer.byteLength(raw)>32768)return [];
  try{
    const rows:unknown=JSON.parse(raw);
    if(!Array.isArray(rows)||rows.length>64)return [];
    const result:SshProfile[]=[];const seen=new Set<string>();
    for(const o of rows){
      if(!o||typeof o!=="object"||o.userId!==userId||o.botId!==botId)continue;
      if(typeof o.id!=="string"||!slug.test(o.id)||seen.has(o.id)||typeof o.host!=="string"||!isIP(o.host)||
         o.host.includes("%")||typeof o.username!=="string"||!login.test(o.username)||!Number.isInteger(o.port)||o.port<1||o.port>65535)continue;
      seen.add(o.id);result.push({id:o.id,userId,botId,host:o.host,port:o.port,username:o.username});
    }
    return result;
  }catch{return [];}
}
/** Bind a session to the authorized endpoint and principal, not just a reusable profile ID. */
export function sshLaunchBinding(p:SshProfile):string {
  return "ssh-v1:"+createHash("sha256").update(JSON.stringify([p.userId,p.botId,p.id,p.host,p.port,p.username])).digest("hex");
}
export function terminalLaunchAllowed(binding:string|null,profileId:string|null,profiles:SshProfile[]):boolean {
  if(binding==="local-v1") return profileId===null;
  if(!binding||!profileId)return false;
  return profiles.some(p=>p.id===profileId && sshLaunchBinding(p)===binding);
}
/** The SSH session runs in the existing private bot container, never in the SKLUBOT server process.
 * Keys and host pins must be explicitly provisioned by the operator inside that container. */
export function sshCommand(p:SshProfile,lifetimeSeconds=3600):string {
  if(!slug.test(p.id)||!login.test(p.username)||!isIP(p.host)||p.host.includes("%")||
     !Number.isInteger(p.port)||p.port<1||p.port>65535)throw Error("Invalid SSH profile");
  if(!Number.isSafeInteger(lifetimeSeconds)||lifetimeSeconds<60||lifetimeSeconds>86400)throw Error("Invalid SSH lifetime");
  const base="/root/.ssh/sklubot-"+p.id;
  return ["exec","timeout","--foreground","-k","5s",String(lifetimeSeconds)+"s","ssh","-F","/dev/null","-tt",
    "-o","BatchMode=yes","-o","StrictHostKeyChecking=yes","-o","UserKnownHostsFile="+base+".known_hosts",
    "-o","GlobalKnownHostsFile=/dev/null","-o","UpdateHostKeys=no","-o","IdentitiesOnly=yes",
    "-o","IdentityAgent=none","-o","PasswordAuthentication=no","-o","KbdInteractiveAuthentication=no",
    "-o","ForwardAgent=no","-o","ForwardX11=no","-o","ClearAllForwardings=yes","-o","PermitLocalCommand=no",
    "-o","EscapeChar=none","-o","ConnectTimeout=10","-o","ServerAliveInterval=20","-o","ServerAliveCountMax=3",
    "-i",base+".key","-p",String(p.port),"-l",p.username,"--",p.host].join(" ");
}
