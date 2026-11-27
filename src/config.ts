import 'dotenv/config';
import { z } from 'zod';

const ConfigSchema=z.object({
 NODE_ENV:z.enum(['development','test','production']).default('development'),
 PORT:z.coerce.number().int().min(1).max(65535).default(3000),
 HOST:z.string().default('127.0.0.1'),
 DATABASE_URL:z.string().min(1),
 ADMIN_API_KEY:z.string().min(32),
 ENFORCEMENT_MODE:z.enum(['dry_run','live']).default('dry_run'),
 LIVE_ENFORCEMENT_ACK:z.string().optional(),
 NOSANA_JOB_STOP_AUTHORITY_CONFIRMED:z.enum(['true','false']).default('false'),
 CREDENTIAL_ENCRYPTION_KEY:z.string().optional(),
 NOSANA_CLIENT_FACTORY_MODULE:z.string().optional(),
 M2_WORKER_POLL_MS:z.coerce.number().int().min(250).max(60000).default(1000),
 M2_LEASE_SECONDS:z.coerce.number().int().min(10).max(600).default(60),
 M2_CONFIRM_TIMEOUT_MS:z.coerce.number().int().min(1000).max(300000).default(30000),
 M2_CONFIRM_POLL_MS:z.coerce.number().int().min(250).max(10000).default(2000),
 M2_MAX_ATTEMPTS:z.coerce.number().int().min(1).max(10).default(5),
 M2_RETRY_BASE_MS:z.coerce.number().int().min(500).max(60000).default(2000),
 M2_RETRY_MAX_MS:z.coerce.number().int().min(1000).max(600000).default(60000),
 M3_DEPLOYMENT_ENFORCEMENT_ENABLED:z.enum(['true','false']).default('false'),
 M3_DEPLOYMENT_STOP_ACK:z.string().optional(),
 M3_DEPLOYMENT_AUTHORITY_CONFIRMED:z.enum(['true','false']).default('false'),
 M3_NOSANA_DEPLOYMENT_FACTORY_MODULE:z.string().optional(),
 M3_CREDENTIAL_REVOCATION_ENABLED:z.enum(['true','false']).default('false'),
 M3_CREDENTIAL_REVOCATION_ACK:z.string().optional(),
 M3_CREDENTIAL_REVOCATION_FACTORY_MODULE:z.string().optional(),
 M3_HEARTBEAT_MONITOR_ENABLED:z.enum(['true','false']).default('true'),
 M3_HEARTBEAT_SCAN_MS:z.coerce.number().int().min(1000).max(300000).default(5000),
 M3_API_HEALTH_TICK_MS:z.coerce.number().int().min(1000).max(60000).default(5000),
 M3_API_HEALTH_STALE_MS:z.coerce.number().int().min(5000).max(300000).default(30000),
 M3_WORKER_POLL_MS:z.coerce.number().int().min(250).max(60000).default(1000),
 M3_LEASE_SECONDS:z.coerce.number().int().min(10).max(600).default(60),
 M3_CONFIRM_TIMEOUT_MS:z.coerce.number().int().min(1000).max(300000).default(30000),
 M3_CONFIRM_POLL_MS:z.coerce.number().int().min(250).max(10000).default(2000),
 M3_MAX_ATTEMPTS:z.coerce.number().int().min(1).max(10).default(5),
 M3_RETRY_BASE_MS:z.coerce.number().int().min(500).max(60000).default(2000),
 M3_RETRY_MAX_MS:z.coerce.number().int().min(1000).max(600000).default(60000),
 LOG_LEVEL:z.enum(['fatal','error','warn','info','debug','trace','silent']).default('info')
}).superRefine((v,ctx)=>{
 if(v.ENFORCEMENT_MODE==='live'&&v.NOSANA_JOB_STOP_AUTHORITY_CONFIRMED==='true'){
  if(v.LIVE_ENFORCEMENT_ACK!=='I_UNDERSTAND_JOB_STOP_IS_TERMINAL')ctx.addIssue({code:'custom',path:['LIVE_ENFORCEMENT_ACK'],message:'Live job enforcement requires explicit terminal-stop acknowledgement'});
  if(!v.CREDENTIAL_ENCRYPTION_KEY||!/^[0-9a-fA-F]{64}$/.test(v.CREDENTIAL_ENCRYPTION_KEY))ctx.addIssue({code:'custom',path:['CREDENTIAL_ENCRYPTION_KEY'],message:'Live job enforcement requires a 32-byte hex encryption key'});
  if(!v.NOSANA_CLIENT_FACTORY_MODULE)ctx.addIssue({code:'custom',path:['NOSANA_CLIENT_FACTORY_MODULE'],message:'M2 Nosana SDK factory module is required for live job enforcement'});
 }
 if(v.M3_DEPLOYMENT_ENFORCEMENT_ENABLED==='true'){
  if(v.ENFORCEMENT_MODE!=='live')ctx.addIssue({code:'custom',path:['ENFORCEMENT_MODE'],message:'Deployment enforcement requires ENFORCEMENT_MODE=live'});
  if(v.M3_DEPLOYMENT_STOP_ACK!=='I_UNDERSTAND_DEPLOYMENT_STOP_IS_TERMINAL')ctx.addIssue({code:'custom',path:['M3_DEPLOYMENT_STOP_ACK'],message:'Deployment stop requires explicit terminal-stop acknowledgement'});
  if(v.M3_DEPLOYMENT_AUTHORITY_CONFIRMED!=='true')ctx.addIssue({code:'custom',path:['M3_DEPLOYMENT_AUTHORITY_CONFIRMED'],message:'Resolve deployment authorization V-03 before enabling deployment enforcement'});
  if(!v.CREDENTIAL_ENCRYPTION_KEY||!/^[0-9a-fA-F]{64}$/.test(v.CREDENTIAL_ENCRYPTION_KEY))ctx.addIssue({code:'custom',path:['CREDENTIAL_ENCRYPTION_KEY'],message:'Deployment enforcement requires credential encryption key'});
  if(!v.M3_NOSANA_DEPLOYMENT_FACTORY_MODULE)ctx.addIssue({code:'custom',path:['M3_NOSANA_DEPLOYMENT_FACTORY_MODULE'],message:'Deployment factory module is required'});
 }
 if(v.M3_CREDENTIAL_REVOCATION_ENABLED==='true'){
  if(v.ENFORCEMENT_MODE!=='live')ctx.addIssue({code:'custom',path:['ENFORCEMENT_MODE'],message:'Credential revocation requires ENFORCEMENT_MODE=live'});
  if(v.M3_CREDENTIAL_REVOCATION_ACK!=='I_UNDERSTAND_CREDENTIAL_REVOCATION_IS_EXTERNAL')ctx.addIssue({code:'custom',path:['M3_CREDENTIAL_REVOCATION_ACK'],message:'Credential revocation requires explicit acknowledgement'});
  if(!v.M3_CREDENTIAL_REVOCATION_FACTORY_MODULE)ctx.addIssue({code:'custom',path:['M3_CREDENTIAL_REVOCATION_FACTORY_MODULE'],message:'A validated issuer adapter module is required'});
 }
 if(v.M2_LEASE_SECONDS*1000<=v.M2_CONFIRM_TIMEOUT_MS+v.M2_CONFIRM_POLL_MS)ctx.addIssue({code:'custom',path:['M2_LEASE_SECONDS'],message:'M2 lease must exceed its confirmation timeout'});
 if(v.M3_LEASE_SECONDS*1000<=v.M3_CONFIRM_TIMEOUT_MS+v.M3_CONFIRM_POLL_MS)ctx.addIssue({code:'custom',path:['M3_LEASE_SECONDS'],message:'M3 lease must exceed its confirmation timeout'});
});
const parsed=ConfigSchema.safeParse(process.env);
if(!parsed.success)throw new Error(`Invalid environment configuration:\n${parsed.error.message}`);

export type Config={nodeEnv:'development'|'test'|'production';port:number;host:string;databaseUrl:string;adminApiKey:string;enforcementMode:'dry_run'|'live';logLevel:'fatal'|'error'|'warn'|'info'|'debug'|'trace'|'silent';m2:{jobAuthorityConfirmed:boolean;worker:{pollMs:number;leaseSeconds:number;confirmTimeoutMs:number;confirmPollMs:number;maxAttempts:number;retryBaseMs:number;retryMaxMs:number}};m3:{deploymentEnabled:boolean;credentialRevocationEnabled:boolean;heartbeatMonitorEnabled:boolean;heartbeatScanMs:number;apiHealthTickMs:number;apiHealthStaleMs:number;worker:{pollMs:number;leaseSeconds:number;confirmTimeoutMs:number;confirmPollMs:number;maxAttempts:number;retryBaseMs:number;retryMaxMs:number}}};
export const config:Config={
 nodeEnv:parsed.data.NODE_ENV,port:parsed.data.PORT,host:parsed.data.HOST,databaseUrl:parsed.data.DATABASE_URL,adminApiKey:parsed.data.ADMIN_API_KEY,enforcementMode:parsed.data.ENFORCEMENT_MODE,logLevel:parsed.data.LOG_LEVEL,
 m2:{jobAuthorityConfirmed:parsed.data.NOSANA_JOB_STOP_AUTHORITY_CONFIRMED==='true',worker:{pollMs:parsed.data.M2_WORKER_POLL_MS,leaseSeconds:parsed.data.M2_LEASE_SECONDS,confirmTimeoutMs:parsed.data.M2_CONFIRM_TIMEOUT_MS,confirmPollMs:parsed.data.M2_CONFIRM_POLL_MS,maxAttempts:parsed.data.M2_MAX_ATTEMPTS,retryBaseMs:parsed.data.M2_RETRY_BASE_MS,retryMaxMs:parsed.data.M2_RETRY_MAX_MS}},
 m3:{deploymentEnabled:parsed.data.M3_DEPLOYMENT_ENFORCEMENT_ENABLED==='true',credentialRevocationEnabled:parsed.data.M3_CREDENTIAL_REVOCATION_ENABLED==='true',heartbeatMonitorEnabled:parsed.data.M3_HEARTBEAT_MONITOR_ENABLED==='true',heartbeatScanMs:parsed.data.M3_HEARTBEAT_SCAN_MS,apiHealthTickMs:parsed.data.M3_API_HEALTH_TICK_MS,apiHealthStaleMs:parsed.data.M3_API_HEALTH_STALE_MS,worker:{pollMs:parsed.data.M3_WORKER_POLL_MS,leaseSeconds:parsed.data.M3_LEASE_SECONDS,confirmTimeoutMs:parsed.data.M3_CONFIRM_TIMEOUT_MS,confirmPollMs:parsed.data.M3_CONFIRM_POLL_MS,maxAttempts:parsed.data.M3_MAX_ATTEMPTS,retryBaseMs:parsed.data.M3_RETRY_BASE_MS,retryMaxMs:parsed.data.M3_RETRY_MAX_MS}}
};
