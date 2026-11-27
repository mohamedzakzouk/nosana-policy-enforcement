import { describe,expect,it,vi } from 'vitest';
import { createHeartbeatEvent,HeartbeatEmitter } from '../src/heartbeat/emitter.js';

describe('heartbeat event contract',()=>{
 it('creates a canonical heartbeat event with a stable UUID',()=>{
  const event=createHeartbeatEvent('agent-1',9,new Date('2026-11-24T09:00:00.000Z'));
  expect(event.event_type).toBe('agent.heartbeat');
  expect(event.agent_id).toBe('agent-1');
  expect(event.metadata.sequence).toBe(9);
  expect(event.event_id).toMatch(/^[0-9a-f-]{36}$/i);
 });
 it('retries the same logical heartbeat with the same event ID',async()=>{
  const bodies:string[]=[];
  const fetcher=vi.fn(async(_url:RequestInfo|URL,init?:RequestInit)=>{
   bodies.push(String(init?.body));
   return new Response('',{status:bodies.length===1?503:202});
  });
  const emitter=new HeartbeatEmitter({ingestionUrl:'http://127.0.0.1:3000/v1/events',producerToken:'x'.repeat(48),agentId:'agent-1',maxRetries:1,retryDelayMs:1,fetcher});
  await emitter.sendOnce();
  emitter.stop();
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(JSON.parse(bodies[0]!).event_id).toBe(JSON.parse(bodies[1]!).event_id);
 });
});
