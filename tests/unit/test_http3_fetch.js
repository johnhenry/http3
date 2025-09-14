/**
 * HTTP/3 Fetch API Tests
 */

import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert';
import {
  fetch,
  HTTP3Request,
  HTTP3Response,
  HTTP3Headers,
  AbortController
} from '../../src/lib/http3_fetch.js';

describe('HTTP3Headers', () => {
  it('should create empty headers', () => {
    const headers = new HTTP3Headers();
    assert.strictEqual(headers.get('content-type'), null);
    assert.strictEqual(headers.has('content-type'), false);
  });

  it('should create headers from object', () => {
    const headers = new HTTP3Headers({
      'Content-Type': 'application/json',
      'User-Agent': 'Test/1.0'
    });

    assert.strictEqual(headers.get('content-type'), 'application/json');
    assert.strictEqual(headers.get('user-agent'), 'Test/1.0');
  });

  it('should create headers from array', () => {
    const headers = new HTTP3Headers([
      ['Content-Type', 'text/html'],
      ['Cache-Control', 'no-cache']
    ]);

    assert.strictEqual(headers.get('content-type'), 'text/html');
    assert.strictEqual(headers.get('cache-control'), 'no-cache');
  });

  it('should set and get headers', () => {
    const headers = new HTTP3Headers();

    headers.set('Content-Type', 'application/json');
    assert.strictEqual(headers.get('content-type'), 'application/json');
    assert.strictEqual(headers.has('content-type'), true);
  });

  it('should append headers', () => {
    const headers = new HTTP3Headers();

    headers.set('Accept', 'text/html');
    headers.append('Accept', 'application/json');

    assert.strictEqual(headers.get('accept'), 'text/html, application/json');
  });

  it('should delete headers', () => {
    const headers = new HTTP3Headers({
      'Content-Type': 'application/json'
    });

    assert.strictEqual(headers.has('content-type'), true);
    headers.delete('content-type');
    assert.strictEqual(headers.has('content-type'), false);
  });

  it('should iterate over headers', () => {
    const headers = new HTTP3Headers({
      'Content-Type': 'application/json',
      'User-Agent': 'Test/1.0'
    });

    const entries = Array.from(headers.entries());
    assert.strictEqual(entries.length, 2);
    assert.deepStrictEqual(entries[0], ['content-type', 'application/json']);
    assert.deepStrictEqual(entries[1], ['user-agent', 'Test/1.0']);
  });

  it('should convert to JSON', () => {
    const headers = new HTTP3Headers({
      'Content-Type': 'application/json',
      'User-Agent': 'Test/1.0'
    });

    const json = headers.toJSON();
    assert.deepStrictEqual(json, {
      'content-type': 'application/json',
      'user-agent': 'Test/1.0'
    });
  });
});

describe('HTTP3Request', () => {
  it('should create request from URL string', () => {
    const request = new HTTP3Request('https://example.com/api');

    assert.strictEqual(request.url.toString(), 'https://example.com/api');
    assert.strictEqual(request.method, 'GET');
    assert.ok(request.headers instanceof HTTP3Headers);
  });

  it('should create request from URL object', () => {
    const url = new URL('https://example.com/api');
    const request = new HTTP3Request(url);

    assert.strictEqual(request.url.toString(), 'https://example.com/api');
    assert.strictEqual(request.method, 'GET');
  });

  it('should create request with options', () => {
    const request = new HTTP3Request('https://example.com/api', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: '{"test": true}'
    });

    assert.strictEqual(request.method, 'POST');
    assert.strictEqual(request.headers.get('content-type'), 'application/json');
    assert.strictEqual(request.body, '{"test": true}');
  });

  it('should validate request method', () => {
    assert.throws(() => {
      new HTTP3Request('https://example.com', { method: 'invalid-method' });
    }, TypeError);
  });

  it('should validate body for GET requests', () => {
    assert.throws(() => {
      new HTTP3Request('https://example.com', {
        method: 'GET',
        body: 'not allowed'
      });
    }, TypeError);
  });

  it('should clone request', () => {
    const original = new HTTP3Request('https://example.com/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });

    const cloned = original.clone();

    assert.strictEqual(cloned.url.toString(), original.url.toString());
    assert.strictEqual(cloned.method, original.method);
    assert.strictEqual(cloned.headers.get('content-type'), 'application/json');
  });

  it('should convert to JSON', () => {
    const request = new HTTP3Request('https://example.com/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });

    const json = request.json();
    assert.strictEqual(json.url, 'https://example.com/api');
    assert.strictEqual(json.method, 'POST');
    assert.ok(json.headers);
  });
});

describe('HTTP3Response', () => {
  it('should create response with default values', () => {
    const response = new HTTP3Response();

    assert.strictEqual(response.status, 200);
    assert.strictEqual(response.statusText, 'OK');
    assert.strictEqual(response.ok, true);
    assert.ok(response.headers instanceof HTTP3Headers);
  });

  it('should create response with custom values', () => {
    const response = new HTTP3Response('{"result": "success"}', {
      status: 201,
      statusText: 'Created',
      headers: { 'Content-Type': 'application/json' }
    });

    assert.strictEqual(response.status, 201);
    assert.strictEqual(response.statusText, 'Created');
    assert.strictEqual(response.ok, true);
    assert.strictEqual(response.headers.get('content-type'), 'application/json');
  });

  it('should determine ok status correctly', () => {
    const okResponse = new HTTP3Response(null, { status: 200 });
    const errorResponse = new HTTP3Response(null, { status: 404 });

    assert.strictEqual(okResponse.ok, true);
    assert.strictEqual(errorResponse.ok, false);
  });

  it('should read text body', async () => {
    const response = new HTTP3Response('Hello, World!');
    const text = await response.text();
    assert.strictEqual(text, 'Hello, World!');
  });

  it('should read JSON body', async () => {
    const response = new HTTP3Response('{"message": "Hello"}');
    const json = await response.json();
    assert.deepStrictEqual(json, { message: 'Hello' });
  });

  it('should read array buffer', async () => {
    const response = new HTTP3Response('Hello');
    const buffer = await response.arrayBuffer();
    assert.ok(buffer instanceof ArrayBuffer);
    assert.strictEqual(buffer.byteLength, 5);
  });

  it('should clone response', () => {
    const original = new HTTP3Response('test', {
      status: 201,
      headers: { 'Content-Type': 'text/plain' }
    });

    const cloned = original.clone();

    assert.strictEqual(cloned.status, 201);
    assert.strictEqual(cloned.headers.get('content-type'), 'text/plain');
  });

  it('should get correct status text', () => {
    const response = new HTTP3Response();

    assert.strictEqual(response._getStatusText(200), 'OK');
    assert.strictEqual(response._getStatusText(404), 'Not Found');
    assert.strictEqual(response._getStatusText(999), 'Unknown');
  });
});

describe('AbortController', () => {
  it('should create controller with signal', () => {
    const controller = new AbortController();

    assert.ok(controller.signal);
    assert.strictEqual(controller.signal.aborted, false);
  });

  it('should abort signal', () => {
    const controller = new AbortController();

    let abortEventFired = false;
    controller.signal.addEventListener('abort', () => {
      abortEventFired = true;
    });

    controller.abort();

    assert.strictEqual(controller.signal.aborted, true);
    assert.ok(abortEventFired);
  });

  it('should create pre-aborted signal', () => {
    const signal = AbortSignal.abort();
    assert.strictEqual(signal.aborted, true);
  });

  it('should create timeout signal', (t, done) => {
    const signal = AbortSignal.timeout(100);

    signal.addEventListener('abort', () => {
      assert.strictEqual(signal.aborted, true);
      done();
    });
  });
});

describe('fetch', () => {
  afterEach(async () => {
    // Clean up global connection pool to prevent hanging
    const fetchModule = await import('../../src/lib/http3_fetch.js');
    if (fetchModule.cleanup) {
      fetchModule.cleanup();
    }
  });

  it('should create request from string URL', async () => {
    // Note: This test would require a mock server setup
    // For now, we test that the function doesn't throw on creation
    assert.doesNotThrow(() => {
      fetch('https://example.com/api');
    });
  });

  it('should handle AbortSignal', async () => {
    const controller = new AbortController();
    controller.abort();

    await assert.rejects(
      () => fetch('https://example.com', { signal: controller.signal }),
      /The operation was aborted/
    );
  });

  it('should handle Request object input', async () => {
    const request = new HTTP3Request('https://example.com/api', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    });

    // This would normally make the request, but for testing we just ensure it doesn't throw
    assert.doesNotThrow(() => {
      fetch(request);
    });
  });

  it('should validate URL input', async () => {
    await assert.rejects(
      () => fetch('invalid-url'),
      /Invalid URL/
    );
  });
});

describe('ConnectionPool', () => {
  it('should create connection pool with default options', async () => {
    const { ConnectionPool } = await import('../../src/lib/http3_fetch.js');
    const pool = new ConnectionPool();

    assert.strictEqual(pool.maxConnectionsPerOrigin, 6);
    assert.strictEqual(pool.connectionTimeout, 30000);
    assert.ok(pool.connections instanceof Map);

    // Clean up
    pool.close();
  });

  it('should create connection pool with custom options', async () => {
    const { ConnectionPool } = await import('../../src/lib/http3_fetch.js');
    const pool = new ConnectionPool({
      maxConnectionsPerOrigin: 4,
      connectionTimeout: 15000
    });

    assert.strictEqual(pool.maxConnectionsPerOrigin, 4);
    assert.strictEqual(pool.connectionTimeout, 15000);

    // Clean up
    pool.close();
  });

  it('should close connection pool', async () => {
    const { ConnectionPool } = await import('../../src/lib/http3_fetch.js');
    const pool = new ConnectionPool();

    assert.doesNotThrow(() => {
      pool.close();
    });

    assert.strictEqual(pool.connections.size, 0);
  });
});