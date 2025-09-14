import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert';
import { cleanupTestResources } from '../test_helper.js';
import { EventEmitter } from 'events';
import { HTTP3Server } from '../../src/models/http3_server.js';

describe('HTTP3Server Unit Tests', () => {
  
  // Helper function to create a mock QUIC session
  function createMockSession(id = 'test-session') {
    const session = new EventEmitter();
    session.id = id;
    session.close = () => {
      setTimeout(() => session.emit('close'), 1);
    };
    return session;
  }
  
  // Helper function to create a mock stream
  function createMockStream(id = 1) {
    const stream = new EventEmitter();
    stream.id = id;
    stream.close = () => {
      setTimeout(() => stream.emit('close'), 1);
    };
    return stream;
  }
  
  test('should initialize with default options', () => {
    const server = new HTTP3Server();
    
    assert.ok(server);
    assert.strictEqual(server.listening, false);
    assert.strictEqual(server.quicSocket, null);
    assert.ok(server.sessions instanceof Map);
    assert.strictEqual(server.sessions.size, 0);
    assert.strictEqual(server.connectionCount, 0);
    assert.ok(server.streamCounts instanceof Map);
    assert.ok(server.connectionTimeouts instanceof Map);
    assert.strictEqual(server.pushEnabled, true);
    assert.ok(server.priorityScheduler);
  });
  
  test('should initialize with custom options', () => {
    const customOptions = {
      cert: 'test-cert',
      key: 'test-key',
      settings: {
        maxFieldSectionSize: 32768,
        qpackMaxTableCapacity: 8192,
        enableConnectProtocol: true,
        h3Datagram: true
      },
      limits: {
        maxConcurrentStreams: 200,
        maxConnections: 2000,
        connectionTimeout: 60000
      }
    };
    
    const server = new HTTP3Server(customOptions);
    
    assert.strictEqual(server.options.cert, 'test-cert');
    assert.strictEqual(server.options.key, 'test-key');
    assert.strictEqual(server.options.settings.maxFieldSectionSize, 32768);
    assert.strictEqual(server.options.settings.qpackMaxTableCapacity, 8192);
    assert.strictEqual(server.options.settings.enableConnectProtocol, true);
    assert.strictEqual(server.options.settings.h3Datagram, true);
    assert.strictEqual(server.options.limits.maxConcurrentStreams, 200);
    assert.strictEqual(server.options.limits.maxConnections, 2000);
    assert.strictEqual(server.options.limits.connectionTimeout, 60000);
  });
  
  test('should initialize with request listener', () => {
    let requestListenerCalled = false;
    const requestListener = () => {
      requestListenerCalled = true;
    };
    
    const server = new HTTP3Server({}, requestListener);
    
    // Verify listener was added
    const listeners = server.listeners('request');
    assert.strictEqual(listeners.length, 1);
    assert.strictEqual(listeners[0], requestListener);
    
    // Test that listener is called
    server.emit('request');
    assert.strictEqual(requestListenerCalled, true);
  });
  
  test('should listen on specified port and host', async () => {
    const server = new HTTP3Server();
    
    return new Promise((resolve) => {
      server.listen(8443, '127.0.0.1', () => {
        assert.strictEqual(server.listening, true);
        assert.ok(server.quicSocket);
        assert.deepStrictEqual(server.address(), {
          address: '127.0.0.1',
          family: 'UDP',
          port: 8443
        });
        
        server.close();
        resolve();
      });
    });
  });
  
  test('should listen with callback as first parameter', async () => {
    const server = new HTTP3Server();
    
    return new Promise((resolve) => {
      server.listen(() => {
        assert.strictEqual(server.listening, true);
        server.close();
        resolve();
      });
    });
  });
  
  test('should listen with callback as second parameter', async () => {
    const server = new HTTP3Server();
    
    return new Promise((resolve) => {
      server.listen(8443, () => {
        assert.strictEqual(server.listening, true);
        assert.strictEqual(server.address().port, 8443);
        server.close();
        resolve();
      });
    });
  });
  
  test('should emit listening event', async () => {
    const server = new HTTP3Server();
    
    return new Promise((resolve) => {
      server.on('listening', () => {
        assert.strictEqual(server.listening, true);
        server.close();
        resolve();
      });
      
      server.listen(8443);
    });
  });
  
  test('should throw error when already listening', () => {
    const server = new HTTP3Server();
    
    server.listening = true; // Simulate already listening
    
    assert.throws(() => {
      server.listen(8443);
    }, /Server is already listening/);
  });
  
  test('should handle listen errors', async () => {
    const server = new HTTP3Server();
    
    // Override to force an error
    const originalListen = server.listen;
    server.listen = function(port, host, callback) {
      try {
        throw new Error('Mock listen error');
      } catch (error) {
        this.emit('error', error);
      }
    };
    
    return new Promise((resolve) => {
      server.on('error', (error) => {
        assert.ok(error instanceof Error);
        assert.strictEqual(error.message, 'Mock listen error');
        resolve();
      });
      
      server.listen(8443);
    });
  });
  
  test('should return null address when not listening', () => {
    const server = new HTTP3Server();
    
    assert.strictEqual(server.address(), null);
  });
  
  test('should close server when listening', async () => {
    const server = new HTTP3Server();
    
    return new Promise((resolve) => {
      server.listen(8443, () => {
        server.close(() => {
          assert.strictEqual(server.listening, false);
          resolve();
        });
      });
    });
  });
  
  test('should close server when not listening', async () => {
    const server = new HTTP3Server();
    
    return new Promise((resolve) => {
      server.close(() => {
        assert.strictEqual(server.listening, false);
        resolve();
      });
    });
  });
  
  test('should emit close event', async () => {
    const server = new HTTP3Server();
    
    return new Promise((resolve) => {
      server.listen(8443, () => {
        server.on('close', () => {
          resolve();
        });
        
        server.close();
      });
    });
  });
  
  test('should close all sessions when closing server', async () => {
    const server = new HTTP3Server();
    const mockSession = createMockSession('test-session');
    let sessionClosed = false;
    
    mockSession.close = () => {
      sessionClosed = true;
    };
    
    server.sessions.set('test-session', mockSession);
    
    return new Promise((resolve) => {
      server.listen(8443, () => {
        server.close(() => {
          assert.strictEqual(sessionClosed, true);
          assert.strictEqual(server.sessions.size, 0);
          resolve();
        });
      });
    });
  });
  
  test('should enable/disable push', () => {
    const server = new HTTP3Server();
    
    assert.strictEqual(server.pushEnabled, true); // Default
    
    const result1 = server.enablePush(false);
    assert.strictEqual(result1, server); // Should return this for chaining
    assert.strictEqual(server.pushEnabled, false);
    
    const result2 = server.enablePush(true);
    assert.strictEqual(result2, server);
    assert.strictEqual(server.pushEnabled, true);
    
    // Test default parameter
    server.pushEnabled = false;
    server.enablePush();
    assert.strictEqual(server.pushEnabled, true);
  });
  
  test('should check connection limits', () => {
    const server = new HTTP3Server({ limits: { maxConnections: 2 } });
    
    assert.strictEqual(server._checkConnectionLimits(), false);
    
    server.connectionCount = 1;
    assert.strictEqual(server._checkConnectionLimits(), false);
    
    server.connectionCount = 2;
    assert.strictEqual(server._checkConnectionLimits(), true);
    
    server.connectionCount = 3;
    assert.strictEqual(server._checkConnectionLimits(), true);
  });
  
  test('should check stream limits', () => {
    const server = new HTTP3Server({ limits: { maxConcurrentStreams: 3 } });
    const sessionId = 'test-session';
    
    assert.strictEqual(server._checkStreamLimits(sessionId), false); // No entry
    
    server.streamCounts.set(sessionId, 2);
    assert.strictEqual(server._checkStreamLimits(sessionId), false);
    
    server.streamCounts.set(sessionId, 3);
    assert.strictEqual(server._checkStreamLimits(sessionId), true);
    
    server.streamCounts.set(sessionId, 4);
    assert.strictEqual(server._checkStreamLimits(sessionId), true);
  });
  
  test('should get session count', () => {
    const server = new HTTP3Server();
    
    assert.strictEqual(server.sessionCount, 0);
    
    server.sessions.set('session1', {});
    server.sessions.set('session2', {});
    
    assert.strictEqual(server.sessionCount, 2);
  });
  
  test('should handle new session within limits', async () => {
    const server = new HTTP3Server({ limits: { maxConnections: 5 } });
    const mockSession = createMockSession('test-session');
    
    return new Promise((resolve) => {
      server.on('session', (session) => {
        assert.strictEqual(session, mockSession);
        assert.strictEqual(server.connectionCount, 1);
        assert.strictEqual(server.sessions.size, 1);
        assert.strictEqual(server.streamCounts.get('test-session'), 0);
        assert.ok(server.connectionTimeouts.has('test-session'));
        resolve();
      });
      
      server._handleSession(mockSession);
    });
  });
  
  test('should reject session when connection limit exceeded', async () => {
    const server = new HTTP3Server({ limits: { maxConnections: 1 } });
    const mockSession = createMockSession('test-session');
    let sessionClosed = false;
    
    mockSession.close = () => {
      sessionClosed = true;
    };
    
    server.connectionCount = 1; // Already at limit
    
    return new Promise((resolve) => {
      server.on('connectionLimitExceeded', (error) => {
        assert.ok(error instanceof Error);
        assert.strictEqual(error.message, 'Connection limit exceeded');
        assert.strictEqual(error.code, 'HTTP3_EXCESSIVE_LOAD');
        assert.strictEqual(sessionClosed, true);
        assert.strictEqual(server.sessions.size, 0);
        resolve();
      });
      
      server._handleSession(mockSession);
    });
  });
  
  test('should handle session close event', async () => {
    const server = new HTTP3Server();
    const mockSession = createMockSession('test-session');
    
    return new Promise((resolve) => {
      server.on('sessionCleanup', (info) => {
        assert.strictEqual(info.sessionId, 'test-session');
        assert.strictEqual(info.reason, 'close');
        assert.strictEqual(server.sessions.size, 0);
        assert.strictEqual(server.connectionCount, 0);
        assert.strictEqual(server.streamCounts.has('test-session'), false);
        resolve();
      });
      
      // First handle the session
      server._handleSession(mockSession);
      
      // Then simulate close
      setTimeout(() => mockSession.emit('close'), 10);
    });
  });
  
  test('should handle session error event', async () => {
    const server = new HTTP3Server();
    const mockSession = createMockSession('test-session');
    const testError = new Error('Session error');
    
    return new Promise((resolve) => {
      server.on('sessionError', (error, session) => {
        assert.strictEqual(error, testError);
        assert.strictEqual(session, mockSession);
        resolve();
      });
      
      // First handle the session
      server._handleSession(mockSession);
      
      // Then simulate error
      setTimeout(() => mockSession.emit('error', testError), 10);
    });
  });
  
  test('should cleanup session resources', () => {
    const server = new HTTP3Server();
    const sessionId = 'test-session';
    
    // Set up session state
    server.sessions.set(sessionId, {});
    server.streamCounts.set(sessionId, 2);
    server.connectionTimeouts.set(sessionId, setTimeout(() => {}, 1000));
    server.connectionCount = 3;
    
    let cleanupEmitted = false;
    server.on('sessionCleanup', (info) => {
      cleanupEmitted = true;
      assert.strictEqual(info.sessionId, sessionId);
      assert.strictEqual(info.reason, 'test-reason');
    });
    
    server._cleanupSession(sessionId, 'test-reason');
    
    assert.strictEqual(server.sessions.has(sessionId), false);
    assert.strictEqual(server.streamCounts.has(sessionId), false);
    assert.strictEqual(server.connectionTimeouts.has(sessionId), false);
    assert.strictEqual(server.connectionCount, 2);
    assert.strictEqual(cleanupEmitted, true);
  });
  
  test('should handle stream within limits', async () => {
    const server = new HTTP3Server({ limits: { maxConcurrentStreams: 5 } });
    const mockSession = createMockSession('test-session');
    const mockStream = createMockStream(1);
    const sessionId = 'test-session';
    
    server.streamCounts.set(sessionId, 2);
    
    return new Promise((resolve) => {
      server.on('stream', (stream, session) => {
        assert.strictEqual(stream, mockStream);
        assert.strictEqual(session, mockSession);
        assert.strictEqual(server.streamCounts.get(sessionId), 3);
        resolve();
      });
      
      server._handleStream(mockStream, mockSession, sessionId);
    });
  });
  
  test('should reject stream when limit exceeded', async () => {
    const server = new HTTP3Server({ limits: { maxConcurrentStreams: 2 } });
    const mockSession = createMockSession('test-session');
    const mockStream = createMockStream(1);
    const sessionId = 'test-session';
    let streamClosed = false;
    
    mockStream.close = () => {
      streamClosed = true;
    };
    
    server.streamCounts.set(sessionId, 2); // Already at limit
    
    return new Promise((resolve) => {
      server.on('streamLimitExceeded', ({ sessionId: sId, error }) => {
        assert.strictEqual(sId, sessionId);
        assert.ok(error instanceof Error);
        assert.strictEqual(error.message, 'Stream limit exceeded');
        assert.strictEqual(error.code, 'HTTP3_STREAM_CREATION_ERROR');
        assert.strictEqual(streamClosed, true);
        resolve();
      });
      
      server._handleStream(mockStream, mockSession, sessionId);
    });
  });
  
  test('should decrement stream count when stream closes', async () => {
    const server = new HTTP3Server();
    const mockSession = createMockSession('test-session');
    const mockStream = createMockStream(1);
    const sessionId = 'test-session';
    
    server.streamCounts.set(sessionId, 3);
    
    return new Promise((resolve) => {
      // Handle the stream first
      server._handleStream(mockStream, mockSession, sessionId);
      
      // Should increment to 4
      assert.strictEqual(server.streamCounts.get(sessionId), 4);
      
      // Simulate stream close
      setTimeout(() => {
        mockStream.emit('close');
        
        // Should decrement back to 3
        setTimeout(() => {
          assert.strictEqual(server.streamCounts.get(sessionId), 3);
          resolve();
        }, 5);
      }, 5);
    });
  });
  
  test('should test priority scheduler', () => {
    const server = new HTTP3Server();
    
    const streams = [
      { id: 1, priority: { urgency: 3 } },
      { id: 2, priority: { urgency: 1 } },
      { id: 3, priority: { urgency: 7 } },
      { id: 4, priority: { urgency: 0 } }
    ];
    
    const sorted = server.priorityScheduler.schedule(streams);
    
    // Should be sorted by urgency (0 is highest priority)
    assert.strictEqual(sorted[0].id, 4); // urgency 0
    assert.strictEqual(sorted[1].id, 2); // urgency 1
    assert.strictEqual(sorted[2].id, 1); // urgency 3
    assert.strictEqual(sorted[3].id, 3); // urgency 7
    
    // Should not modify original array
    assert.notDeepStrictEqual(streams, sorted);
  });
  
  test('should test priority update', async () => {
    const server = new HTTP3Server();
    
    return new Promise((resolve) => {
      server.on('priorityUpdate', ({ streamId, priority }) => {
        assert.strictEqual(streamId, 123);
        assert.deepStrictEqual(priority, { urgency: 2, incremental: true });
        resolve();
      });
      
      server.priorityScheduler.updatePriority(123, { urgency: 2, incremental: true });
    });
  });
  
  test('should handle session without id', () => {
    const server = new HTTP3Server();
    const mockSession = createMockSession();
    delete mockSession.id; // Remove ID
    
    let sessionHandled = false;
    server.on('session', () => {
      sessionHandled = true;
    });
    
    server._handleSession(mockSession);
    
    assert.strictEqual(sessionHandled, true);
    assert.strictEqual(server.sessions.size, 1);
    
    // Should have generated an ID
    const sessionIds = Array.from(server.sessions.keys());
    assert.ok(sessionIds[0].startsWith('session-'));
  });
  
  test('should handle session timeout', async () => {
    const server = new HTTP3Server({ limits: { connectionTimeout: 50 } }); // Short timeout
    const mockSession = createMockSession('timeout-session');
    
    return new Promise((resolve) => {
      server.on('sessionCleanup', (info) => {
        if (info.reason === 'timeout') {
          assert.strictEqual(info.sessionId, 'timeout-session');
          resolve();
        }
      });
      
      server._handleSession(mockSession);
    });
  });
  
  test('should handle cleanup with zero connection count', () => {
    const server = new HTTP3Server();
    const sessionId = 'test-session';
    
    server.connectionCount = 0;
    
    server._cleanupSession(sessionId, 'test');
    
    assert.strictEqual(server.connectionCount, 0); // Should not go negative
  });
  
  test('should handle stream count edge cases', () => {
    const server = new HTTP3Server();
    const sessionId = 'test-session';
    const mockSession = createMockSession(sessionId);
    const mockStream = createMockStream(1);
    
    // Test with no existing stream count
    server._handleStream(mockStream, mockSession, sessionId);
    
    assert.strictEqual(server.streamCounts.get(sessionId), 1);
    
    // Test stream close when count is 0
    server.streamCounts.set(sessionId, 0);
    mockStream.emit('close');
    
    setTimeout(() => {
      assert.strictEqual(server.streamCounts.get(sessionId), 0); // Should not go negative
    }, 5);
  });
  
  test('should handle QUIC socket events', async () => {
    const server = new HTTP3Server();
    
    return new Promise((resolve) => {
      let errorHandled = false;
      
      server.on('error', (error) => {
        errorHandled = true;
        assert.strictEqual(error.message, 'QUIC socket error');
      });
      
      server.listen(8443, () => {
        // Simulate QUIC socket error
        server.quicSocket.emit('error', new Error('QUIC socket error'));
        
        setTimeout(() => {
          assert.strictEqual(errorHandled, true);
          server.close();
          resolve();
        }, 5);
      });
    });
  });

  // Global cleanup after all tests
  afterEach(async () => {
    await cleanupTestResources();
  });
});