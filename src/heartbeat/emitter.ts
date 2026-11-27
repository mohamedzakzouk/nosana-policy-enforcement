import { randomUUID } from 'node:crypto';

export type HeartbeatEvent={
  schema_version:'1';
  event_id:string;
  event_type:'agent.heartbeat';
  occurred_at:string;
  agent_id:string;
  metadata:{sequence:number;component:string};
};

export function createHeartbeatEvent(agentId:string,sequence:number,now=new Date()):HeartbeatEvent{
  return {
    schema_version:'1',
    event_id:randomUUID(),
    event_type:'agent.heartbeat',
    occurred_at:now.toISOString(),
    agent_id:agentId,
    metadata:{sequence,component:'nosana-policy-heartbeat'}
  };
}

export type HeartbeatEmitterOptions={
  ingestionUrl:string;
  producerToken:string;
  agentId:string;
  intervalMs?:number;
  maxRetries?:number;
  retryDelayMs?:number;
  fetcher?:typeof fetch;
  onError?:(error:Error)=>void;
};

/**
 * Minimal agent-side heartbeat helper. Retries for one logical heartbeat reuse
 * the same event ID, so M1's canonical deduplication prevents double counting.
 */
export class HeartbeatEmitter{
  private timer:ReturnType<typeof setInterval>|undefined;
  private sequence=0;
  private sending=false;
  private stopped=false;
  private readonly intervalMs:number;
  private readonly maxRetries:number;
  private readonly retryDelayMs:number;
  private readonly fetcher:typeof fetch;
  constructor(private readonly options:HeartbeatEmitterOptions){
    if(!options.ingestionUrl.startsWith('https://')&&!options.ingestionUrl.startsWith('http://127.0.0.1')&&!options.ingestionUrl.startsWith('http://localhost'))throw new Error('Heartbeat ingestion URL must use HTTPS (HTTP is permitted only for localhost development)');
    if(!options.producerToken||options.producerToken.length<32)throw new Error('A valid producer token is required');
    this.intervalMs=options.intervalMs??30_000;
    this.maxRetries=options.maxRetries??2;
    this.retryDelayMs=options.retryDelayMs??1_000;
    this.fetcher=options.fetcher??fetch;
  }
  start():void{
    if(this.timer||this.stopped)return;
    void this.sendOnce();
    this.timer=setInterval(()=>void this.sendOnce(),this.intervalMs);
    this.timer.unref?.();
  }
  async sendOnce():Promise<void>{
    if(this.stopped||this.sending)return;
    this.sending=true;
    const event=createHeartbeatEvent(this.options.agentId,++this.sequence);
    const body=JSON.stringify(event);
    try{
      let lastError:Error|undefined;
      for(let attempt=0;attempt<=this.maxRetries;attempt++){
        try{
          const response=await this.fetcher(this.options.ingestionUrl,{method:'POST',headers:{authorization:`Bearer ${this.options.producerToken}`,'content-type':'application/json'},body});
          if(response.ok)return;
          if(response.status<500&&response.status!==429)throw new Error(`Heartbeat rejected with HTTP ${response.status}`);
          lastError=new Error(`Heartbeat delivery returned HTTP ${response.status}`);
        }catch(error){lastError=error instanceof Error?error:new Error(String(error));}
        if(attempt<this.maxRetries)await new Promise(resolve=>setTimeout(resolve,this.retryDelayMs*Math.max(1,attempt+1)));
      }
      throw lastError??new Error('Heartbeat delivery failed');
    }catch(error){this.options.onError?.(error instanceof Error?error:new Error(String(error)));}
    finally{this.sending=false;}
  }
  stop():void{this.stopped=true;if(this.timer)clearInterval(this.timer);this.timer=undefined;}
}
