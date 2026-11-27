import { describe, expect, it } from 'vitest';
import { PolicyDefinitionSchema } from '../src/policies/schema.js';

describe('M3 policy action schema',()=>{
  it('accepts deployment stop as a policy response',()=>{
    const policy={api_version:'policy.nosana.example/v1',version:3,rules:[{type:'rate_limit',rule_id:'stop-deployment',event_type:'tool.invoked',window_seconds:60,max_events:10,action:'stop_deployment'}]};
    expect(PolicyDefinitionSchema.safeParse(policy).success).toBe(true);
  });
  it('accepts issuer-managed credential revocation as a policy response',()=>{
    const policy={api_version:'policy.nosana.example/v1',version:3,rules:[{type:'forbidden_tool',rule_id:'revoke-session',tools:['drain_wallet'],action:'revoke_credentials'}]};
    expect(PolicyDefinitionSchema.safeParse(policy).success).toBe(true);
  });
  it('does not accept arbitrary action names',()=>{
    const policy={api_version:'policy.nosana.example/v1',version:3,rules:[{type:'forbidden_tool',rule_id:'bad',tools:['x'],action:'run_shell'}]};
    expect(PolicyDefinitionSchema.safeParse(policy).success).toBe(false);
  });
});
