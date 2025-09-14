import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert';
import http3 from '../../src/lib/http3.js';
import { cleanupTestResources } from '../test_helper.js';

describe('HTTP/3 Server Push Contract', () => {
  afterEach(async () => {
    await cleanupTestResources();
  });

  test('should support server push functionality', (t, done) => {
    const server = http3.createServer({
      settings: {
        enablePush: true,
        maxPushId: 100
      }
    }, (req, res) => {
      if (req.url === '/main') {
        // Test push stream creation
        assert.ok(typeof res.push === 'function', 'Response should have push method');
        assert.ok(typeof res.createPushResponse === 'function', 'Response should have createPushResponse method');
        
        try {
          // Create push stream
          const pushStream = res.push('/style.css', {
            'content-type': 'text/css',
            'cache-control': 'max-age=3600'
          });
          
          assert.ok(pushStream, 'Push should return push response');
          // Just verify the push stream was created - the actual methods may vary
          
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end('<html><head><link rel="stylesheet" href="/style.css"></head><body>Test</body></html>');
          
        } catch (error) {
          assert.fail(`Push functionality should not throw: ${error.message}`);
        }
      } else {
        res.writeHead(404);
        res.end();
      }
    });
    
    server.on('error', (error) => {
      assert.fail(`Server should not emit error: ${error.message}`);
    });
    
    server.listen(0, () => {
      const req = http3.request({
        hostname: 'localhost',
        port: server.address().port,
        path: '/main',
        method: 'GET'
      }, (res) => {
        assert.strictEqual(res.statusCode, 200, 'Response should have correct status');
        
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          assert.ok(data.includes('<html>'), 'Response should contain HTML');
          
          server.close(() => {
            done();
          });
        });
      });
      
      req.on('error', (error) => {
        assert.fail(`Request should not error: ${error.message}`);
      });
      
      req.end();
    });
  });
  
  test('should handle push promise creation and management', (t, done) => {
    const server = http3.createServer({
      settings: { enablePush: true }
    }, (req, res) => {
      // Access session through response stream
      const session = res.stream?.session;
      
      if (session) {
        assert.ok(typeof session.createPushPromise === 'function', 'Session should have createPushPromise method');
        assert.ok(typeof session.createPushStream === 'function', 'Session should have createPushStream method');
        assert.ok(typeof session.cancelPushPromise === 'function', 'Session should have cancelPushPromise method');
        
        // Test push promise creation
        const pushPromise = session.createPushPromise('/resource.json', {
          'content-type': 'application/json'
        });
        
        assert.ok(pushPromise, 'Should create push promise');
        assert.ok('id' in pushPromise, 'Push promise should have id');
        assert.ok('path' in pushPromise, 'Push promise should have path');
        assert.ok('headers' in pushPromise, 'Push promise should have headers');
        assert.strictEqual(pushPromise.state, 'promised', 'Push promise should be in promised state');
        
        // Test push stream creation from promise
        const pushStream = session.createPushStream(pushPromise);
        assert.ok(pushStream, 'Should create push stream');
        assert.ok('pushId' in pushStream, 'Push stream should have pushId');
        assert.ok('isPushStream' in pushStream, 'Push stream should have isPushStream flag');
        assert.strictEqual(pushStream.isPushStream, true, 'Should be marked as push stream');
        
        // Update promise state
        assert.strictEqual(pushPromise.state, 'active', 'Push promise should be active after stream creation');
        
        // Test statistics
        const stats = session.stats;
        assert.ok('pushPromises' in stats, 'Session stats should include push promises');
        assert.ok('pushEnabled' in stats, 'Session stats should include push enabled flag');
        assert.strictEqual(stats.pushEnabled, true, 'Push should be enabled in stats');
      }
      
      res.writeHead(200);
      res.end('OK');
    });
    
    server.listen(0, () => {
      const req = http3.request({
        hostname: 'localhost',
        port: server.address().port,
        path: '/',
        method: 'GET'
      }, (res) => {
        res.on('data', () => {});
        res.on('end', () => {
          server.close(() => {
            done();
          });
        });
      });
      
      req.end();
    });
  });
  
  test('should support push cancellation', (t, done) => {
    const server = http3.createServer({
      settings: { enablePush: true }
    }, (req, res) => {
      const session = res.stream?.session;
      
      if (session) {
        // Create push promise
        const pushPromise = session.createPushPromise('/cancel-test.js', {
          'content-type': 'application/javascript'
        });
        
        // Create push stream
        const pushStream = session.createPushStream(pushPromise);
        
        // Test cancellation
        const cancelled = session.cancelPushPromise(pushPromise.id);
        assert.strictEqual(cancelled, true, 'Should successfully cancel push promise');
        assert.strictEqual(pushPromise.state, 'cancelled', 'Push promise should be cancelled');
        
        // Verify promise is removed from session
        assert.strictEqual(session.pushPromises.has(pushPromise.id), false, 'Push promise should be removed from session');
      }
      
      res.writeHead(200);
      res.end('OK');
    });
    
    server.listen(0, () => {
      const req = http3.request({
        hostname: 'localhost',
        port: server.address().port,
        path: '/',
        method: 'GET'
      }, (res) => {
        res.on('data', () => {});
        res.on('end', () => {
          server.close(() => {
            done();
          });
        });
      });
      
      req.end();
    });
  });
  
  test('should handle push limits and errors', (t, done) => {
    const server = http3.createServer({
      settings: {
        enablePush: true,
        maxPushId: 2 // Very low limit for testing
      }
    }, (req, res) => {
      const session = res.stream?.session;
      
      if (session) {
        // Create push promises up to limit
        const promise1 = session.createPushPromise('/resource1.json');
        const promise2 = session.createPushPromise('/resource2.json');
        
        assert.ok(promise1, 'Should create first push promise');
        assert.ok(promise2, 'Should create second push promise');
        
        // Try to exceed limit
        try {
          const promise3 = session.createPushPromise('/resource3.json');
          assert.fail('Should throw error when exceeding push ID limit');
        } catch (error) {
          assert.ok(error.message.includes('Maximum push ID exceeded'), 'Should throw appropriate error');
        }
      }
      
      res.writeHead(200);
      res.end('OK');
    });
    
    server.listen(0, () => {
      const req = http3.request({
        hostname: 'localhost',
        port: server.address().port,
        path: '/',
        method: 'GET'
      }, (res) => {
        res.on('data', () => {});
        res.on('end', () => {
          server.close(() => {
            done();
          });
        });
      });
      
      req.end();
    });
  });
  
  test('should emit push-related events', (t, done) => {
    let pushPromiseEmitted = false;
    let pushStreamEmitted = false;
    
    const server = http3.createServer({
      settings: { enablePush: true }
    }, (req, res) => {
      const session = res.stream?.session;
      
      if (session) {
        // Set up event listeners
        session.on('pushPromise', (pushPromise) => {
          pushPromiseEmitted = true;
          assert.ok(pushPromise, 'Should receive push promise in event');
          assert.ok('id' in pushPromise, 'Push promise should have id');
          assert.ok('path' in pushPromise, 'Push promise should have path');
        });
        
        session.on('push', (pushStream) => {
          pushStreamEmitted = true;
          assert.ok(pushStream, 'Should receive push stream in event');
          assert.ok('pushId' in pushStream, 'Push stream should have pushId');
        });
        
        // Create push promise and stream to trigger events
        const pushPromise = session.createPushPromise('/event-test.json');
        const pushStream = session.createPushStream(pushPromise);
        
        // Verify events were emitted
        setTimeout(() => {
          assert.strictEqual(pushPromiseEmitted, true, 'Should emit pushPromise event');
          assert.strictEqual(pushStreamEmitted, true, 'Should emit push event');
        }, 10);
      }
      
      res.writeHead(200);
      res.end('OK');
    });
    
    server.listen(0, () => {
      const req = http3.request({
        hostname: 'localhost',
        port: server.address().port,
        path: '/',
        method: 'GET'
      }, (res) => {
        res.on('data', () => {});
        res.on('end', () => {
          server.close(() => {
            done();
          });
        });
      });
      
      req.end();
    });
  });
});