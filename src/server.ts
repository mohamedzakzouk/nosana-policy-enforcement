import { buildApp } from './app.js';
import { config } from './config.js';
import { pool } from './db/pool.js';
import { startApiHealthTicker } from './heartbeat/health-ticker.js';
import { HeartbeatMonitor } from './heartbeat/monitor.js';
import { loadNosanaClientFactory } from './nosana/factory-loader.js';
import { NosanaJobAdapter } from './nosana/sdk-adapter.js';
import { EnforcementWorker } from './enforcement/worker.js';
import { loadNosanaDeploymentFactory } from './nosana/deployment-factory-loader.js';
import { NosanaDeploymentAdapter } from './nosana/deployment-adapter.js';
import { DeploymentEnforcementWorker } from './enforcement/deployment-worker.js';
import { loadCredentialRevocationAdapter } from './revocation/factory-loader.js';
import { CredentialRevocationWorker } from './revocation/worker.js';

const app=await buildApp(pool);
const apiHealthTicker=startApiHealthTicker(pool,config.m3.apiHealthTickMs);
const heartbeatMonitor=config.m3.heartbeatMonitorEnabled?new HeartbeatMonitor(pool,config):undefined;
let jobWorker:EnforcementWorker|undefined;
let deploymentWorker:DeploymentEnforcementWorker|undefined;
let revocationWorker:CredentialRevocationWorker|undefined;
const tasks:Promise<void>[]=[];

if(config.enforcementMode==='live'&&config.m2.jobAuthorityConfirmed){
 const jobFactory=await loadNosanaClientFactory();
 jobWorker=new EnforcementWorker(pool,new NosanaJobAdapter(jobFactory),config.m2.worker);
 tasks.push(jobWorker.run());
 app.log.warn('LIVE JOB ENFORCEMENT ENABLED. Registered Nosana jobs may be terminated by matched policies.');
}
if(config.m3.deploymentEnabled){
 const factory=await loadNosanaDeploymentFactory();
 deploymentWorker=new DeploymentEnforcementWorker(pool,new NosanaDeploymentAdapter(factory),config.m3.worker);
 tasks.push(deploymentWorker.run());
 app.log.warn('LIVE DEPLOYMENT ENFORCEMENT ENABLED. Registered Nosana deployments may be stopped by matched policies.');
}
if(config.m3.credentialRevocationEnabled){
 const adapter=await loadCredentialRevocationAdapter();
 revocationWorker=new CredentialRevocationWorker(pool,adapter,config.m3.worker);
 tasks.push(revocationWorker.run());
 app.log.warn('LIVE CREDENTIAL REVOCATION ENABLED. Issuer-managed delegated credentials may be revoked by matched policies.');
}
if(heartbeatMonitor)tasks.push(heartbeatMonitor.run());
if(config.enforcementMode==='dry_run')app.log.info('Enforcement mode is dry_run. Job, deployment and credential actions are recorded only unless their separately gated live features are enabled.');

try{await app.listen({host:config.host,port:config.port});}
catch(error){jobWorker?.stop();deploymentWorker?.stop();revocationWorker?.stop();heartbeatMonitor?.stop();apiHealthTicker.stop();app.log.error(error);await pool.end();process.exit(1);}

const shutdown=async(signal:string)=>{
 app.log.info({signal},'Shutting down');
 jobWorker?.stop();deploymentWorker?.stop();revocationWorker?.stop();heartbeatMonitor?.stop();apiHealthTicker.stop();
 await app.close();
 await Promise.allSettled(tasks);
 await pool.end();
 process.exit(0);
};
process.once('SIGINT',()=>void shutdown('SIGINT'));
process.once('SIGTERM',()=>void shutdown('SIGTERM'));
