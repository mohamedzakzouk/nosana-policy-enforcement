import { describe, expect, it } from 'vitest';
import { evaluateDeploymentContainment, isChildJobTerminal, isDeploymentStopped } from '../src/nosana/deployment-types.js';
import { isHeartbeatStale } from '../src/heartbeat/monitor.js';

describe('deployment child-job reconciliation',()=>{
 it('confirms only when deployment and all tracked child jobs are terminal',()=>{
  expect(evaluateDeploymentContainment('STOPPED',['STOPPED','ENDED','DELISTED'])).toBe('CONFIRMED');
 });
 it('reports partial when deployment stopped but one child remains running',()=>{
  expect(evaluateDeploymentContainment('STOPPED',['STOPPED','RUNNING'])).toBe('PARTIAL');
 });
 it('does not claim partial containment when deployment and children are all active',()=>{
  expect(evaluateDeploymentContainment('RUNNING',['RUNNING','QUEUED'])).toBe('PENDING');
 });
 it('reports partial when a child has stopped but deployment remains active',()=>{
  expect(evaluateDeploymentContainment('STOPPING',['STOPPED'])).toBe('PARTIAL');
 });
 it('treats supported string terminal states consistently',()=>{
  expect(isChildJobTerminal('FINISHED')).toBe(true);
  expect(isChildJobTerminal('RUNNING')).toBe(false);
  expect(isDeploymentStopped('STOPPED')).toBe(true);
  expect(isDeploymentStopped('STOPPING')).toBe(false);
 });
});

describe('heartbeat stale threshold',()=>{
 const now=Date.parse('2026-11-24T09:00:00.000Z');
 it('does not mark a heartbeat stale before interval plus grace',()=>{
  expect(isHeartbeatStale(new Date(now-29_000),20,10,now)).toBe(false);
 });
 it('marks a heartbeat stale after interval plus grace',()=>{
  expect(isHeartbeatStale(new Date(now-30_001),20,10,now)).toBe(true);
 });
});
