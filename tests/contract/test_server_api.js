/**
 * Contract tests for HTTP/3 Server creation API
 * These tests define the expected API contract and MUST FAIL initially
 */

import { test, afterEach } from 'node:test';
import assert from 'node:assert';
import { loadTestCertificates, cleanupTestResources } from '../test_helper.js';

test('HTTP/3 Server Creation API Contract', async (t) => {
  await t.test('should export createServer function', async () => {
    try {
      const http3 = await import('../../src/lib/http3.js');
      assert.ok(typeof http3.createServer === 'function', 'createServer should be a function');
    } catch (error) {
      assert.fail(`Failed to import http3 module: ${error.message}`);
    }
  });

  await t.test('should create server with certificates', async () => {
    try {
      const http3 = await import('../../src/lib/http3.js');
      const certs = loadTestCertificates();
      const server = http3.createServer({
        cert: certs.cert,
        key: certs.key
      });
      
      assert.ok(server, 'Server should be created');
      assert.ok(typeof server.listen === 'function', 'Server should have listen method');
      assert.ok(typeof server.close === 'function', 'Server should have close method');
      assert.ok(typeof server.address === 'function', 'Server should have address method');
    } catch (error) {
      assert.fail(`Failed to create server: ${error.message}`);
    }
  });

  await t.test('should create server with request handler', async () => {
    try {
      const http3 = await import('../../src/lib/http3.js');
      const certs = loadTestCertificates();
      let handlerCalled = false;
      
      const server = http3.createServer({
        cert: certs.cert,
        key: certs.key
      }, (req, res) => {
        handlerCalled = true;
      });
      
      assert.ok(server, 'Server with handler should be created');
      // Handler function should be stored for later use
    } catch (error) {
      assert.fail(`Failed to create server with handler: ${error.message}`);
    }
  });

  await t.test('server should emit events', async () => {
    try {
      const http3 = await import('../../src/lib/http3.js');
      const certs = loadTestCertificates();
      const server = http3.createServer({
        cert: certs.cert,
        key: certs.key
      });
      
      // EventEmitter interface
      assert.ok(typeof server.on === 'function', 'Server should have on method');
      assert.ok(typeof server.once === 'function', 'Server should have once method');
      assert.ok(typeof server.emit === 'function', 'Server should have emit method');
      assert.ok(typeof server.removeListener === 'function', 'Server should have removeListener method');
    } catch (error) {
      assert.fail(`Server should be EventEmitter: ${error.message}`);
    }
  });

  await t.test('server should have HTTP/3 specific properties', async () => {
    try {
      const http3 = await import('../../src/lib/http3.js');
      const certs = loadTestCertificates();
      const server = http3.createServer({
        cert: certs.cert,
        key: certs.key
      });
      
      // HTTP/3 specific properties
      assert.ok('settings' in server, 'Server should have settings property');
      assert.ok(typeof server.enablePush === 'function', 'Server should have enablePush method');
    } catch (error) {
      assert.fail(`Server should have HTTP/3 properties: ${error.message}`);
    }
  });

  // Global cleanup after all tests
  afterEach(async () => {
    await cleanupTestResources();
  });
});