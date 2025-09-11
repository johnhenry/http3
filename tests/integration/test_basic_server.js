/**
 * Integration tests for basic HTTP/3 server setup and operation
 * Tests complete server lifecycle and basic request handling
 */

import { test } from 'node:test';
import assert from 'node:assert';
import { loadTestCertificates, QUIC_TEST_CONFIG } from '../test_helper.js';

test('HTTP/3 Basic Server Integration', async (t) => {
  await t.test('should create and start HTTP/3 server', async () => {
    try {
      const http3 = await import('../../src/lib/http3.js');
      const certs = loadTestCertificates();
      
      const server = http3.createServer({
        cert: certs.cert,
        key: certs.key,
        settings: QUIC_TEST_CONFIG.settings
      }, (req, res) => {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        res.end('Hello HTTP/3');
      });
      
      // Start server
      await new Promise((resolve, reject) => {
        server.listen(QUIC_TEST_CONFIG.serverPort, (error) => {
          if (error) reject(error);
          else resolve();
        });
      });
      
      // Verify server is listening
      const address = server.address();
      assert.ok(address, 'Server should have address');
      assert.ok(address.port > 0, 'Server should have valid port');
      assert.strictEqual(address.family, 'UDP', 'HTTP/3 should use UDP');
      
      // Clean up
      await new Promise((resolve) => {
        server.close(resolve);
      });
      
      assert.fail('This test should fail until basic server is implemented');
    } catch (error) {
      assert.ok(error.message.includes('Cannot resolve module'), 'Module should not exist yet');
    }
  });

  await t.test('should handle simple GET request', async () => {
    try {
      const http3 = await import('../../src/lib/http3.js');
      const certs = loadTestCertificates();
      
      let requestReceived = false;
      let responseData = '';
      
      // Create server
      const server = http3.createServer({
        cert: certs.cert,
        key: certs.key
      }, (req, res) => {
        requestReceived = true;
        
        // Verify request properties
        assert.strictEqual(req.method, 'GET', 'Method should be GET');
        assert.strictEqual(req.url, '/test', 'URL should be /test');
        assert.strictEqual(req.httpVersion, '3.0', 'HTTP version should be 3.0');
        
        // Send response
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'X-HTTP-Version': '3.0'
        });
        res.end('{"message":"Hello HTTP/3","success":true}');
      });
      
      // Start server
      const serverPort = await new Promise((resolve, reject) => {
        server.listen(0, (error) => {
          if (error) reject(error);
          else resolve(server.address().port);
        });
      });
      
      // Make request
      const req = http3.request({
        hostname: 'localhost',
        port: serverPort,
        path: '/test',
        method: 'GET',
        rejectUnauthorized: false
      }, (res) => {
        assert.strictEqual(res.statusCode, 200, 'Status code should be 200');
        assert.strictEqual(res.headers['content-type'], 'application/json', 'Content-Type should be correct');
        assert.strictEqual(res.headers['x-http-version'], '3.0', 'Custom header should be present');
        
        res.on('data', (chunk) => {
          responseData += chunk.toString();
        });
        
        res.on('end', () => {
          const data = JSON.parse(responseData);
          assert.strictEqual(data.message, 'Hello HTTP/3', 'Response message should be correct');
          assert.strictEqual(data.success, true, 'Response success should be true');
        });
      });
      
      req.on('error', (error) => {
        assert.fail(`Request failed: ${error.message}`);
      });
      
      req.end();
      
      // Wait for completion and verify
      await new Promise((resolve) => setTimeout(resolve, 1000));
      
      assert.ok(requestReceived, 'Server should have received request');
      assert.ok(responseData.length > 0, 'Response data should be received');
      
      // Clean up
      await new Promise((resolve) => server.close(resolve));
      
      assert.fail('This test should fail until request handling is implemented');
    } catch (error) {
      assert.ok(error.message.includes('Cannot resolve module'), 'Module should not exist yet');
    }
  });

  await t.test('should handle POST request with body', async () => {
    try {
      const http3 = await import('../../src/lib/http3.js');
      const certs = loadTestCertificates();
      
      let receivedBody = '';
      
      const server = http3.createServer({
        cert: certs.cert,
        key: certs.key
      }, (req, res) => {
        assert.strictEqual(req.method, 'POST', 'Method should be POST');
        
        // Collect request body
        req.on('data', (chunk) => {
          receivedBody += chunk.toString();
        });
        
        req.on('end', () => {
          const requestData = JSON.parse(receivedBody);
          
          // Echo back the received data
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            received: requestData,
            method: req.method,
            url: req.url
          }));
        });
      });
      
      const serverPort = await new Promise((resolve, reject) => {
        server.listen(0, (error) => {
          if (error) reject(error);
          else resolve(server.address().port);
        });
      });
      
      // Send POST request
      const postData = JSON.stringify({
        name: 'HTTP/3 Test',
        version: '3.0',
        data: [1, 2, 3, 4, 5]
      });
      
      const req = http3.request({
        hostname: 'localhost',
        port: serverPort,
        path: '/api/data',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': postData.length
        },
        rejectUnauthorized: false
      }, (res) => {
        let responseBody = '';
        
        res.on('data', (chunk) => {
          responseBody += chunk.toString();
        });
        
        res.on('end', () => {
          const response = JSON.parse(responseBody);
          assert.deepStrictEqual(response.received, JSON.parse(postData), 'Server should receive correct data');
          assert.strictEqual(response.method, 'POST', 'Method should be echoed correctly');
          assert.strictEqual(response.url, '/api/data', 'URL should be echoed correctly');
        });
      });
      
      req.write(postData);
      req.end();
      
      // Wait for completion
      await new Promise((resolve) => setTimeout(resolve, 1000));
      
      // Clean up
      await new Promise((resolve) => server.close(resolve));
      
      assert.fail('This test should fail until POST handling is implemented');
    } catch (error) {
      assert.ok(error.message.includes('Cannot resolve module'), 'Module should not exist yet');
    }
  });

  await t.test('should handle server errors gracefully', async () => {
    try {
      const http3 = await import('../../src/lib/http3.js');
      const certs = loadTestCertificates();
      
      let errorEventFired = false;
      
      const server = http3.createServer({
        cert: certs.cert,
        key: certs.key
      }, (req, res) => {
        // Intentionally throw error
        throw new Error('Intentional server error');
      });
      
      server.on('error', (error) => {
        errorEventFired = true;
        assert.ok(error instanceof Error, 'Error should be Error instance');
      });
      
      const serverPort = await new Promise((resolve, reject) => {
        server.listen(0, (error) => {
          if (error) reject(error);
          else resolve(server.address().port);
        });
      });
      
      // Make request that will cause error
      const req = http3.request({
        hostname: 'localhost',
        port: serverPort,
        path: '/error',
        method: 'GET',
        rejectUnauthorized: false
      }, (res) => {
        // Should receive error response
        assert.ok(res.statusCode >= 500, 'Should receive server error status');
      });
      
      req.on('error', (error) => {
        // Client should also receive error
        assert.ok(error instanceof Error, 'Client should receive error');
      });
      
      req.end();
      
      await new Promise((resolve) => setTimeout(resolve, 1000));
      
      assert.ok(errorEventFired, 'Server error event should be fired');
      
      // Clean up
      await new Promise((resolve) => server.close(resolve));
      
      assert.fail('This test should fail until error handling is implemented');
    } catch (error) {
      assert.ok(error.message.includes('Cannot resolve module'), 'Module should not exist yet');
    }
  });
});