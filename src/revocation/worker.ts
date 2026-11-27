import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import type { CredentialRevocationAdapter, CredentialRevocationResult } from './types.js';

export type RevocationWorkerConfig = { pollMs: number; leaseSeconds: number; maxAttempts: number; retryBaseMs: number; retryMaxMs: number };
const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
const msg=(e:unknown)=>e instanceof Error?e.message:String(e);

type Claimed={outbox_id:string;lock_token:string;tenant_id:string;action_id:string;attempts:number;agent_id:string;};

export class CredentialRevocationWorker {
  private stopped=false;
  constructor(private readonly pool:Pool,private readonly adapter:CredentialRevocationAdapter,private readonly config:RevocationWorkerConfig){}
  stop(){this.stopped=true;}
  async run(signal?:AbortSignal):Promise<void>{
    while(!this.stopped&&!signal?.aborted){let did=false;try{did=await this.processOne();}catch(e){console.error('Credential revocation worker iteration failed:',msg(e));}if(!did)await sleep(this.config.pollMs);}
  }
  async processOne():Promise<boolean>{const action=await this.claim();if(!action)return false;await this.execute(action);return true;}
  private async claim():Promise<Claimed|null>{
    const client=await this.pool.connect();const token=randomUUID();
    try{
      await client.query('BEGIN');
      const result=await client.query<Claimed>(
        `WITH candidate AS (
          SELECT o.id FROM credential_revocation_outbox o
          WHERE ((o.status='PENDING' AND o.available_at<=NOW()) OR (o.status='PROCESSING' AND o.locked_at<NOW()-($1*INTERVAL '1 second')))
          ORDER BY o.available_at,o.created_at FOR UPDATE SKIP LOCKED LIMIT 1
        )
        UPDATE credential_revocation_outbox o SET status='PROCESSING',locked_at=NOW(),lock_token=$2,attempts=attempts+1,updated_at=NOW()
        FROM candidate c,enforcement_actions a
        WHERE o.id=c.id AND a.id=o.action_id AND a.tenant_id=o.tenant_id
        RETURNING o.id AS outbox_id,o.lock_token,o.tenant_id,o.action_id,o.attempts,a.action_payload->>'agent_id' AS agent_id`,
        [this.config.leaseSeconds,token]);
      await client.query('COMMIT');return result.rows[0]??null;
    }catch(e){await client.query('ROLLBACK').catch(()=>undefined);throw e;}finally{client.release();}
  }
  private async execute(action:Claimed):Promise<void>{
    const {rows:credentials}=await this.pool.query<{id:string;issuer:string;credential_id:string;metadata:Record<string,unknown>;status:string}>(
      `SELECT id,issuer,credential_id,metadata,status FROM managed_delegated_credentials WHERE tenant_id=$1 AND agent_id=$2 ORDER BY registered_at`,
      [action.tenant_id,action.agent_id]);
    if(!credentials.length){await this.finalize(action,'FAILED','FAILED',[],'NO_MANAGED_CREDENTIALS','No issuer-managed delegated credentials are registered for this agent');return;}

    const results:Array<{credential_id:string;issuer:string;status:string;evidence?:Record<string,unknown>}>=[];
    for(const credential of credentials){
      if(credential.status==='REVOKED'){
        const result={credential_id:credential.credential_id,issuer:credential.issuer,status:'ALREADY_REVOKED'};
        await this.pool.query(`INSERT INTO credential_revocation_results(tenant_id,action_id,managed_credential_id,issuer,credential_id,result,evidence) VALUES($1,$2,$3,$4,$5,'ALREADY_REVOKED',$6::jsonb) ON CONFLICT(action_id,managed_credential_id) DO NOTHING`,[action.tenant_id,action.action_id,credential.id,credential.issuer,credential.credential_id,JSON.stringify({source:'already_marked_revoked_in_registry'})]);
        results.push(result);
        continue;
      }
      if(credential.status==='UNSUPPORTED'){
        results.push({credential_id:credential.credential_id,issuer:credential.issuer,status:'UNSUPPORTED'});
        continue;
      }
      let result:CredentialRevocationResult;
      try{result=await this.adapter.revoke({issuer:credential.issuer,credentialId:credential.credential_id,metadata:credential.metadata??{}});}
      catch(error){result={status:'UNKNOWN',evidence:{error:msg(error)}};}
      await this.pool.query(
        `INSERT INTO credential_revocation_results(tenant_id,action_id,managed_credential_id,issuer,credential_id,result,evidence)
         VALUES($1,$2,$3,$4,$5,$6,$7::jsonb)
         ON CONFLICT(action_id,managed_credential_id) DO UPDATE SET result=EXCLUDED.result,evidence=EXCLUDED.evidence,created_at=NOW()`,
        [action.tenant_id,action.action_id,credential.id,credential.issuer,credential.credential_id,result.status,JSON.stringify(result.evidence??{})]);
      if(result.status==='REVOKED'||result.status==='ALREADY_REVOKED'){
        await this.pool.query(`UPDATE managed_delegated_credentials SET status='REVOKED',revoked_at=COALESCE(revoked_at,NOW()),updated_at=NOW() WHERE id=$1`,[credential.id]);
      }else if(result.status==='UNSUPPORTED'){
        await this.pool.query(`UPDATE managed_delegated_credentials SET status='UNSUPPORTED',updated_at=NOW() WHERE id=$1`,[credential.id]);
      }else if(result.status==='UNKNOWN'){
        await this.pool.query(`UPDATE managed_delegated_credentials SET status='UNKNOWN',updated_at=NOW() WHERE id=$1`,[credential.id]);
      }
      results.push({credential_id:credential.credential_id,issuer:credential.issuer,status:result.status,...(result.evidence!==undefined?{evidence:result.evidence}:{})});
    }
    const success=results.filter(r=>r.status==='REVOKED'||r.status==='ALREADY_REVOKED').length;
    const unknown=results.filter(r=>r.status==='UNKNOWN').length;
    const failed=results.length-success-unknown;
    if(unknown>0 && action.attempts<this.config.maxAttempts){await this.retry(action,`Issuer returned UNKNOWN for ${unknown} credential(s)`);return;}
    if(success===results.length){await this.finalize(action,'CONFIRMED','CONTAINED',results,null,null);}
    else if(success>0){await this.finalize(action,'PARTIAL','PARTIALLY_CONTAINED',results,'REVOCATION_PARTIAL',`${success}/${results.length} credentials confirmed revoked; ${failed} failed/unsupported; ${unknown} unknown`);}
    else if(unknown>0){await this.finalize(action,'UNKNOWN','PARTIALLY_CONTAINED',results,'REVOCATION_UNKNOWN',`No credential revocation was confirmed; ${unknown} credential(s) remain unknown`);}
    else{await this.finalize(action,'FAILED','FAILED',results,'REVOCATION_FAILED','No registered credential was confirmed revoked');}
  }
  private async finalize(action:Claimed,state:'CONFIRMED'|'PARTIAL'|'FAILED'|'UNKNOWN',incidentState:string,results:Array<Record<string,unknown>>,code:string|null,message:string|null):Promise<void>{
    const client=await this.pool.connect();
    try{
      await client.query('BEGIN');
      await client.query(`UPDATE enforcement_actions SET state=$2,provider_name='credential_issuer',provider_response=$3::jsonb,last_error=$4,confirmed_at=CASE WHEN $2='CONFIRMED' THEN NOW() ELSE confirmed_at END,updated_at=NOW() WHERE id=$1`,[action.action_id,state,JSON.stringify({results}),message]);
      await client.query(`UPDATE incidents SET state=$2,updated_at=NOW() WHERE id=(SELECT incident_id FROM enforcement_actions WHERE id=$1)`,[action.action_id,incidentState]);
      const out=await client.query(`UPDATE credential_revocation_outbox SET status=$2,lock_token=NULL,locked_at=NULL,last_error=$3,updated_at=NOW() WHERE id=$1 AND lock_token=$4`,[action.outbox_id,state==='CONFIRMED'?'COMPLETED':'DEAD',message,action.lock_token]);
      if(out.rowCount!==1)throw new Error('REVOCATION_OUTBOX_LEASE_LOST');
      await client.query(`INSERT INTO audit_events(tenant_id,entity_type,entity_id,event_type,payload) VALUES($1,'enforcement_action',$2,$3,$4::jsonb)`,[action.tenant_id,action.action_id,`credential.${state.toLowerCase()}`,JSON.stringify({agent_id:action.agent_id,results,code,message})]);
      await client.query('COMMIT');
    }catch(e){await client.query('ROLLBACK').catch(()=>undefined);throw e;}finally{client.release();}
  }
  private async retry(action:Claimed,message:string):Promise<void>{
    const delay=Math.min(this.config.retryBaseMs*2**Math.max(0,action.attempts-1),this.config.retryMaxMs);const client=await this.pool.connect();
    try{
      await client.query('BEGIN');
      await client.query(`UPDATE enforcement_actions SET state='UNKNOWN',last_error=$2,updated_at=NOW() WHERE id=$1`,[action.action_id,message]);
      const out=await client.query(`UPDATE credential_revocation_outbox SET status='PENDING',available_at=NOW()+($2*INTERVAL '1 millisecond'),lock_token=NULL,locked_at=NULL,last_error=$3,updated_at=NOW() WHERE id=$1 AND lock_token=$4`,[action.outbox_id,delay,message,action.lock_token]);
      if(out.rowCount!==1)throw new Error('REVOCATION_OUTBOX_LEASE_LOST');
      await client.query('INSERT INTO enforcement_attempts(tenant_id,action_id,attempt_number,phase,outcome,error_message,finished_at) VALUES($1,$2,$3,\'RECONCILIATION\',\'UNKNOWN\',$4,NOW()) ON CONFLICT DO NOTHING',[action.tenant_id,action.action_id,action.attempts,message]);
      await client.query('COMMIT');
    }catch(e){await client.query('ROLLBACK').catch(()=>undefined);throw e;}finally{client.release();}
  }
}
