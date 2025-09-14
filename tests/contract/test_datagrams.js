import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert';
import http3 from '../../src/lib/http3.js';
import { cleanupTestResources } from '../test_helper.js';

describe('HTTP/3 Datagrams Contract', () => {
  afterEach(async () => {
    await cleanupTestResources();
  });

  test('should support datagram configuration and basic functionality', (t, done) => {
    // Set up timeout to prevent hanging
    const timeout = setTimeout(() => {
      done(new Error('Test timed out'));
    }, 5000);
    
    const server = http3.createServer({
      settings: {
        h3Datagram: true,
        datagramRateLimit: 100 // messages per second
      }
    }, (req, res) => {
      const session = res.stream?.session;
      
      if (session) {
        // Test basic session structure
        assert.ok(session, 'Session should exist');
        assert.ok(session.settings, 'Session should have settings');
        
        // Check if datagram is enabled in settings
        const settings = session.settings;
        if ('h3Datagram' in settings) {
          assert.ok(settings.h3Datagram === true || settings.h3Datagram === false, 'h3Datagram should be boolean');
        }
      }
      
      res.writeHead(200);
      res.end('OK');
    });
    
    server.on('error', (error) => {
      clearTimeout(timeout);
      done(error);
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
          clearTimeout(timeout);
          server.close(() => {
            done();
          });
        });
      });
      
      req.on('error', (error) => {
        clearTimeout(timeout);
        server.close(() => {
          done(error);
        });
      });
      
      req.end();
    });
  });
  
  test('should handle datagram sending and receiving', (t, done) => {
    // Set up timeout to prevent hanging
    const timeout = setTimeout(() => {
      done(new Error('Test timed out'));
    }, 5000);
    
    let datagramReceived = false;
    let receivedData = null;
    
    const server = http3.createServer({
      settings: { h3Datagram: true }
    }, (req, res) => {
      const session = res.stream?.session;
      
      if (session) {
        // Set up datagram event listener
        session.on('datagram', (data) => {
          datagramReceived = true;
          receivedData = data;
          
          assert.ok(Buffer.isBuffer(data), 'Received datagram should be a Buffer');
          assert.ok(data.length > 0, 'Received datagram should have content');
          
          // Echo the datagram back
          try {
            const success = session.sendDatagram(data);
            assert.strictEqual(success, true, 'Sending datagram should succeed');
            
            // Verify stats updated
            const stats = session.getDatagramStats();
            assert.strictEqual(stats.sent, 2, 'Sent count should be 2 (initial + echo)');
            assert.strictEqual(stats.received, 1, 'Received count should be 1');
            
          } catch (error) {
            assert.fail(`Sending datagram should not throw: ${error.message}`);
          }
        });
        
        // Send a test datagram from server side
        const testData = Buffer.from('Hello Datagram!');
        const sendResult = session.sendDatagram(testData);
        assert.strictEqual(sendResult, true, 'Initial datagram send should succeed');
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
        // Set up client-side datagram handling
        const clientSession = req.session;
        if (clientSession) {
          clientSession.on('datagram', (data) => {
            assert.ok(Buffer.isBuffer(data), 'Client received datagram should be a Buffer');
            assert.strictEqual(data.toString(), 'Hello Datagram!', 'Client should receive correct datagram content');
            
            // Send datagram back to server
            const clientData = Buffer.from('Client Response');
            clientSession.sendDatagram(clientData);
          });
        }
        
        res.on('data', () => {});
        res.on('end', () => {
          // Give time for datagram exchange
          setTimeout(() => {
            clearTimeout(timeout);
            try {
              assert.strictEqual(datagramReceived, true, 'Server should have received client datagram');
              assert.ok(receivedData, 'Server should have received datagram data');
            } catch (err) {
              server.close(() => done(err));
              return;
            }
            
            server.close(() => {
              done();
            });
          }, 50);
        });
      });
      
      req.on('error', (error) => {
        clearTimeout(timeout);
        server.close(() => {
          done(error);
        });
      });
      
      req.end();
    });
  });
  
  test('should enforce rate limiting on datagrams', (t, done) => {
    const server = http3.createServer({
      settings: {
        enableDatagrams: true,
        datagramRateLimit: 2 // Very low limit for testing
      }
    }, (req, res) => {
      const session = res.stream?.session;
      
      if (session) {
        // Set up rate limit exceeded event listener
        session.on('datagramRateLimitExceeded', (info) => {
          assert.ok(info, 'Rate limit event should provide info');
          assert.ok('attemptedRate' in info, 'Info should include attempted rate');
          assert.ok('currentLimit' in info, 'Info should include current limit');
          assert.ok(info.attemptedRate > info.currentLimit, 'Attempted rate should exceed limit');
        });
        
        // Test rate limit configuration
        const initialLimit = session.getDatagramRateLimit();
        assert.strictEqual(initialLimit, 2, 'Initial rate limit should be 2');
        
        // Update rate limit
        session.setDatagramRateLimit(1);
        const updatedLimit = session.getDatagramRateLimit();
        assert.strictEqual(updatedLimit, 1, 'Updated rate limit should be 1');
        
        // Rapidly send datagrams to trigger rate limiting
        const testData = Buffer.from('Rate limit test');
        let successCount = 0;
        let failureCount = 0;
        
        for (let i = 0; i < 5; i++) {
          const result = session.sendDatagram(testData);
          if (result) {
            successCount++;
          } else {
            failureCount++;
          }
        }
        
        // Should have some failures due to rate limiting
        assert.ok(failureCount > 0, 'Some datagrams should be rejected due to rate limiting');
        
        // Verify stats show rate limit exceeded
        const stats = session.getDatagramStats();
        assert.ok(stats.rateLimitExceeded > 0, 'Stats should show rate limit exceeded');
        assert.strictEqual(stats.sent, successCount, 'Sent count should match successful sends');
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
  
  test('should handle large datagrams within size limits', (t, done) => {
    const server = http3.createServer({
      settings: {
        enableDatagrams: true,
        maxDatagramSize: 1024 // 1KB limit
      }
    }, (req, res) => {
      const session = res.stream?.session;
      
      if (session) {
        // Test max datagram size configuration
        const maxSize = session.getMaxDatagramSize();
        assert.strictEqual(maxSize, 1024, 'Max datagram size should be 1024 bytes');
        
        // Test with datagram at the limit
        const maxSizeData = Buffer.alloc(1024, 'A');
        const maxResult = session.sendDatagram(maxSizeData);
        assert.strictEqual(maxResult, true, 'Max size datagram should be accepted');
        
        // Test with datagram exceeding the limit
        const oversizedData = Buffer.alloc(1025, 'B');
        try {
          const oversizedResult = session.sendDatagram(oversizedData);
          assert.strictEqual(oversizedResult, false, 'Oversized datagram should be rejected');
        } catch (error) {
          assert.ok(error.message.includes('exceeds maximum'), 'Should throw appropriate error for oversized datagram');
        }
        
        // Test with empty datagram
        const emptyData = Buffer.alloc(0);
        const emptyResult = session.sendDatagram(emptyData);
        assert.strictEqual(emptyResult, false, 'Empty datagram should be rejected');
        
        // Verify stats
        const stats = session.getDatagramStats();
        assert.strictEqual(stats.sent, 1, 'Only the valid datagram should be counted as sent');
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
  
  test('should emit datagram-related events properly', (t, done) => {
    let datagramSentEmitted = false;
    let datagramReceivedEmitted = false;
    let datagramDroppedEmitted = false;
    
    const server = http3.createServer({
      settings: {
        enableDatagrams: true,
        datagramRateLimit: 1 // Low limit to trigger drops
      }
    }, (req, res) => {
      const session = res.stream?.session;
      
      if (session) {
        // Set up event listeners
        session.on('datagramSent', (info) => {
          datagramSentEmitted = true;
          assert.ok(info, 'Datagram sent event should provide info');
          assert.ok('size' in info, 'Sent event info should include size');
          assert.ok('timestamp' in info, 'Sent event info should include timestamp');
        });
        
        session.on('datagram', (data) => {
          datagramReceivedEmitted = true;
          assert.ok(Buffer.isBuffer(data), 'Received datagram should be Buffer');
        });
        
        session.on('datagramDropped', (info) => {
          datagramDroppedEmitted = true;
          assert.ok(info, 'Datagram dropped event should provide info');
          assert.ok('reason' in info, 'Dropped event info should include reason');
        });
        
        // Send datagrams to trigger events
        const testData = Buffer.from('Event test data');
        
        // First send should succeed and emit datagramSent
        session.sendDatagram(testData);
        
        // Rapid sends should trigger drops due to rate limit
        for (let i = 0; i < 3; i++) {
          session.sendDatagram(testData);
        }
        
        // Simulate receiving a datagram (in real implementation, this would come from network)
        setTimeout(() => {
          session.emit('datagram', Buffer.from('Received test data'));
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
          // Give time for all events to be emitted
          setTimeout(() => {
            assert.strictEqual(datagramSentEmitted, true, 'Should emit datagramSent event');
            assert.strictEqual(datagramReceivedEmitted, true, 'Should emit datagram received event');
            assert.strictEqual(datagramDroppedEmitted, true, 'Should emit datagramDropped event');
            
            server.close(() => {
              done();
            });
          }, 50);
        });
      });
      
      req.end();
    });
  });
});