import { EventEmitter } from 'events';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { ALLOWED_PIPELINES, DEFAULT_HOST, createRunnerServer, isAllowedOrigin } from './local_runner.js';

function createMockChild() {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stderr = new EventEmitter();
  return child;
}

async function startTestServer(options = {}) {
  const server = createRunnerServer({ port: 0, ...options });
  await new Promise(resolve => server.listen(0, DEFAULT_HOST, resolve));
  const address = server.address();
  const baseUrl = `http://${DEFAULT_HOST}:${address.port}`;
  return { server, baseUrl };
}

describe('local_runner HTTP+SSE server', () => {
  const activeServers = [];
  const tempDirs = [];

  afterEach(async () => {
    while (activeServers.length > 0) {
      const srv = activeServers.pop();
      await new Promise(resolve => srv.close(resolve));
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('enforces strict CORS allowlist and Access-Control-Allow-Private-Network header', async () => {
    expect(isAllowedOrigin('http://localhost:5173')).toBe(true);
    expect(isAllowedOrigin('http://127.0.0.1:4177')).toBe(true);
    expect(isAllowedOrigin('https://anindita-sa.github.io')).toBe(true);
    expect(isAllowedOrigin('https://evil.example.com')).toBe(false);

    const { server, baseUrl } = await startTestServer({
      fetchWorkloadSnapshotFn: async () => null
    });
    activeServers.push(server);

    const allowedOrigins = [
      'http://localhost:5173',
      'http://127.0.0.1:4177',
      'https://anindita-sa.github.io'
    ];

    for (const origin of allowedOrigins) {
      const optRes = await fetch(`${baseUrl}/api/run`, {
        method: 'OPTIONS',
        headers: {
          Origin: origin,
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Private-Network': 'true'
        }
      });
      expect(optRes.status).toBe(204);
      expect(optRes.headers.get('access-control-allow-origin')).toBe(origin);
      expect(optRes.headers.get('access-control-allow-private-network')).toBe('true');

      const getRes = await fetch(`${baseUrl}/api/status`, {
        headers: { Origin: origin }
      });
      expect(getRes.status).toBe(200);
      expect(getRes.headers.get('access-control-allow-origin')).toBe(origin);
      expect(getRes.headers.get('access-control-allow-private-network')).toBe('true');
    }

    const evilOptRes = await fetch(`${baseUrl}/api/run`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example.com' }
    });
    expect(evilOptRes.status).toBe(403);
    expect(evilOptRes.headers.get('access-control-allow-origin')).toBeNull();

    const evilGetRes = await fetch(`${baseUrl}/api/status`, {
      headers: { Origin: 'https://evil.example.com' }
    });
    expect(evilGetRes.status).toBe(200);
    expect(evilGetRes.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('rejects non-whitelisted pipelines with 400 and never spawns', async () => {
    expect(Object.keys(ALLOWED_PIPELINES)).toEqual(['daily_audit', 'rate_workload', 'full_pipeline']);

    let spawnCount = 0;
    const { server, baseUrl } = await startTestServer({
      spawnFn: () => {
        spawnCount += 1;
        return createMockChild();
      }
    });
    activeServers.push(server);

    const badRes = await fetch(`${baseUrl}/api/run?stream=0`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pipeline: 'rm -rf /' })
    });
    expect(badRes.status).toBe(400);
    const body = await badRes.json();
    expect(body.ok).toBe(false);
    expect(spawnCount).toBe(0);
  });

  it('enforces single-flight lock returning 409 while a pipeline is running', async () => {
    const spawnedChildren = [];
    const { server, baseUrl } = await startTestServer({
      spawnFn: () => {
        const child = createMockChild();
        spawnedChildren.push(child);
        return child;
      }
    });
    activeServers.push(server);

    const firstRunPromise = fetch(`${baseUrl}/api/run?stream=0`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pipeline: 'rate_workload' })
    });

    // Wait briefly until spawnFn has been invoked
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(spawnedChildren).toHaveLength(1);

    const statusWhileRunning = await (await fetch(`${baseUrl}/api/status`)).json();
    expect(statusWhileRunning.running).toBe(true);
    expect(statusWhileRunning.active_run.pipeline).toBe('rate_workload');

    const conflictRes = await fetch(`${baseUrl}/api/run?stream=0`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pipeline: 'daily_audit' })
    });
    expect(conflictRes.status).toBe(409);

    spawnedChildren[0].stdout.emit('data', Buffer.from('rate_workload done\n'));
    spawnedChildren[0].emit('close', 0);

    const firstRes = await firstRunPromise;
    expect(firstRes.status).toBe(200);
    const firstJson = await firstRes.json();
    expect(firstJson.ok).toBe(true);
    expect(firstJson.exit_code).toBe(0);
    expect(firstJson.logs[0].line).toBe('rate_workload done');

    const statusAfter = await (await fetch(`${baseUrl}/api/status`)).json();
    expect(statusAfter.running).toBe(false);
  });

  it('serves /api/status, /api/report, SSE /api/run, and clean HTML control panel', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'polaris-runner-'));
    tempDirs.push(tmpRoot);
    fs.mkdirSync(path.join(tmpRoot, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(tmpRoot, 'docs', 'task_audit_report.md'), '# Sample Audit Report\nAll clear.\n', 'utf8');

    const { server, baseUrl } = await startTestServer({
      projectRoot: tmpRoot,
      fetchWorkloadSnapshotFn: async () => ({
        snapshot_date: '2026-12-08',
        day_mode: 'hyperfocus',
        burst_streak: 0,
        pressure_ratio: 0.45
      }),
      spawnFn: () => {
        const child = createMockChild();
        setTimeout(() => {
          child.stdout.emit('data', Buffer.from('step output line\n'));
          child.emit('close', 0);
        }, 10);
        return child;
      }
    });
    activeServers.push(server);

    const statusRes = await fetch(`${baseUrl}/api/status`);
    expect(statusRes.status).toBe(200);
    const statusJson = await statusRes.json();
    expect(statusJson.host).toBe('127.0.0.1');
    expect(statusJson.running).toBe(false);
    expect(statusJson.allowed_pipelines).toEqual(['daily_audit', 'rate_workload', 'full_pipeline']);

    const reportRes = await fetch(`${baseUrl}/api/report`);
    expect(reportRes.status).toBe(200);
    const reportJson = await reportRes.json();
    expect(reportJson.report_exists).toBe(true);
    expect(reportJson.report_markdown).toContain('# Sample Audit Report');
    expect(reportJson.workload_snapshot.day_mode).toBe('hyperfocus');

    const sseRes = await fetch(`${baseUrl}/api/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pipeline: 'rate_workload' })
    });
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers.get('content-type')).toContain('text/event-stream');
    const sseBody = await sseRes.text();
    expect(sseBody).toContain('event: start');
    expect(sseBody).toContain('step output line');
    expect(sseBody).toContain('event: done');

    const htmlRes = await fetch(`${baseUrl}/`);
    expect(htmlRes.status).toBe(200);
    const html = await htmlRes.text();
    expect(html).toContain('Polaris Local Agent Runner');
    expect(html).not.toMatch(/[\u2014\u2013]/);
    expect(html).not.toMatch(/linear-gradient|radial-gradient/i);
  });
});
