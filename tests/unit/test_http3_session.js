import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert';
import { cleanupTestResources } from '../test_helper.js';
import { EventEmitter } from 'events';
import { HTTP3Session } from '../../src/models/http3_session.js';

describe('HTTP3Session Unit Tests', () => {
  
  // Helper function to create a mock QUIC session
  function createMockQuicSession(options = {}) {
    const mockQuicSession = new EventEmitter();
    mockQuicSession.id = options.id || 'test-session-123';
    mockQuicSession.remoteAddress = options.remoteAddress || '192.168.1.100';
    mockQuicSession.localAddress = options.localAddress || '127.0.0.1';
    
    mockQuicSession.openStream = function(opts) {
      const mockStream = new EventEmitter();
      mockStream.id = `stream-${Date.now()}`;
      mockStream.bidirectional = opts?.bidirectional !== false;
      mockStream.pushId = opts?.pushId;
      mockStream.write = (data, encoding, callback) => {
        if (callback) process.nextTick(callback);
        return true;
      };
      mockStream.end = (data, encoding, callback) => {
        if (callback) process.nextTick(callback);
        process.nextTick(() => mockStream.emit('end'));
      };
      mockStream.destroy = () => {
        process.nextTick(() => mockStream.emit('close'));
      };
      return mockStream;
    };
    
    mockQuicSession.updateSettings = function(settings) {
      this.settings = { ...this.settings, ...settings };
    };
    
    mockQuicSession.ping = function(payload, callback) {
      setTimeout(() => callback(null, 50), 10);
    };
    
    mockQuicSession.sendDatagram = function(buffer) {
      // Mock successful send
    };
    
    mockQuicSession.migrate = function(newAddress) {
      this.remoteAddress = newAddress;
      return true;
    };
    
    mockQuicSession.close = function() {
      process.nextTick(() => this.emit('close'));
    };
    
    return mockQuicSession;
  }
  
  test('should initialize with default options', () => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    
    assert.ok(session);
    assert.strictEqual(session.quicSession, mockQuicSession);
    assert.strictEqual(session.id, 'test-session-123');
    assert.strictEqual(session.state, 'connecting');
    assert.ok(session.streams instanceof Map);
    assert.strictEqual(session.nextStreamId, 1);
    assert.strictEqual(session.settings.enablePush, true);
    assert.strictEqual(session.settings.h3Datagram, false);
    assert.strictEqual(session.settings.maxHeaderListSize, 16384);
    assert.strictEqual(session.remoteAddress, '192.168.1.100');
    assert.strictEqual(session.localAddress, '127.0.0.1');
  });
  
  test('should initialize with custom options', () => {
    const mockQuicSession = createMockQuicSession();
    const options = {
      settings: {
        enablePush: false,
        h3Datagram: true,
        maxHeaderListSize: 32768,
        maxDatagramSize: 1024,
        datagramRateLimit: 500
      }
    };
    
    const session = new HTTP3Session(mockQuicSession, options);
    
    assert.strictEqual(session.settings.enablePush, false);
    assert.strictEqual(session.settings.h3Datagram, true);
    assert.strictEqual(session.settings.maxHeaderListSize, 32768);
    assert.strictEqual(session.settings.maxDatagramSize, 1024);
    assert.strictEqual(session.settings.datagramRateLimit, 500);
  });
  
  test('should normalize settings with different naming conventions', () => {
    const mockQuicSession = createMockQuicSession();
    const options = {
      settings: {
        enableDatagrams: true,
        enablePush: false
      }
    };
    
    const session = new HTTP3Session(mockQuicSession, options);
    
    assert.strictEqual(session.settings.h3Datagram, true);
    assert.strictEqual(session.settings.enablePush, false);
    assert.ok(!session.settings.enableDatagrams); // Should be removed
  });
  
  test('should handle QUIC session ready event', (t, done) => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    
    session.on('connect', () => {
      assert.strictEqual(session.state, 'connected');
      done();
    });
    
    mockQuicSession.emit('ready');
  });
  
  test('should handle QUIC session close event', (t, done) => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    
    session.on('close', () => {
      assert.strictEqual(session.state, 'closed');
      done();
    });
    
    mockQuicSession.emit('close');
  });
  
  test('should handle QUIC session error event', (t, done) => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    
    session.on('error', (error) => {
      assert.ok(error);
      assert.strictEqual(error.message, 'Test error');
      done();
    });
    
    mockQuicSession.emit('error', new Error('Test error'));
  });
  
  test('should handle path validation event', (t, done) => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    
    session.on('pathValidation', (validation) => {
      assert.ok(validation);
      assert.strictEqual(validation.path, '/new/path');
      done();
    });
    
    mockQuicSession.emit('pathValidation', { path: '/new/path', valid: true });
  });
  
  test('should handle migration event', (t, done) => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    
    session.on('migration', (migration) => {
      assert.ok(migration);
      assert.strictEqual(session.remoteAddress, '10.0.0.1');
      done();
    });
    
    mockQuicSession.emit('migration', { newAddress: '10.0.0.1' });
  });
  
  test('should create request stream successfully', () => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    session.state = 'connected';
    
    const headers = { ':method': 'GET', ':path': '/test' };
    const stream = session.request(headers);
    
    assert.ok(stream);
    assert.strictEqual(session.nextStreamId, 3); // Should increment by 2
    assert.strictEqual(session.streams.size, 1);
  });
  
  test('should handle request stream creation error', () => {
    const mockQuicSession = createMockQuicSession();
    delete mockQuicSession.openStream; // Remove openStream to trigger mock stream creation
    const session = new HTTP3Session(mockQuicSession);
    
    // Mock _createMockStream to throw error
    session._createMockStream = () => {
      throw new Error('Stream creation failed');
    };
    
    assert.throws(() => {
      session.request({});
    }, /Failed to create request stream/);
  });
  
  test('should handle new incoming stream', (t, done) => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    
    session.on('stream', (stream) => {
      assert.ok(stream);
      assert.strictEqual(session.streams.size, 1);
      done();
    });
    
    const mockIncomingStream = new EventEmitter();
    mockIncomingStream.id = 'incoming-stream';
    mockQuicSession.emit('stream', mockIncomingStream);
  });
  
  test('should create mock stream correctly', () => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    
    const mockStream = session._createMockStream();
    
    assert.ok(mockStream);
    assert.ok(mockStream.id);
    assert.ok(typeof mockStream.write === 'function');
    assert.ok(typeof mockStream.end === 'function');
    assert.ok(typeof mockStream.destroy === 'function');
  });
  
  test('should update settings correctly', (t, done) => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    
    session.on('settingsUpdate', (settings) => {
      assert.ok(settings);
      assert.strictEqual(settings.enablePush, false);
      assert.strictEqual(settings.maxHeaderListSize, 32768);
      done();
    });
    
    session.updateSettings({
      enablePush: false,
      maxHeaderListSize: 32768
    });
  });
  
  test('should get current settings', () => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    
    const settings = session.getSettings();
    
    assert.ok(settings);
    assert.strictEqual(typeof settings, 'object');
    assert.strictEqual(settings.enablePush, true);
    assert.strictEqual(settings.maxHeaderListSize, 16384);
    
    // Should be a copy, not reference
    settings.enablePush = false;
    assert.strictEqual(session.settings.enablePush, true);
  });
  
  test('should handle ping with QUIC session support', async () => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    session.state = 'connected';
    
    const duration = await session.ping();
    
    assert.ok(typeof duration === 'number');
    assert.ok(duration > 0);
  });
  
  test('should handle ping fallback without QUIC support', async () => {
    const mockQuicSession = createMockQuicSession();
    delete mockQuicSession.ping;
    const session = new HTTP3Session(mockQuicSession);
    session.state = 'connected';
    
    const duration = await session.ping();
    
    assert.ok(typeof duration === 'number');
    assert.ok(duration >= 0);
  });
  
  test('should reject ping when not connected', async () => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    session.state = 'connecting';
    
    try {
      await session.ping();
      assert.fail('Should have thrown an error');
    } catch (error) {
      assert.strictEqual(error.message, 'Session not connected');
    }
  });
  
  test('should update session window', (t, done) => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    
    session.on('windowUpdate', (increment) => {
      assert.strictEqual(increment, 1000);
      assert.strictEqual(session.sessionSendWindow, 15728640 + 1000);
      done();
    });
    
    session.updateSessionWindow(1000);
  });
  
  test('should get available window correctly', () => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    
    const window = session.getAvailableWindow();
    
    assert.strictEqual(window, 15728640);
    
    // Test with negative window
    session.sessionSendWindow = -1000;
    const negativeWindow = session.getAvailableWindow();
    assert.strictEqual(negativeWindow, 0);
  });
  
  test('should set stream priority', (t, done) => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    
    // Create a stream first
    session.state = 'connected';
    const stream = session.request();
    const streamId = stream.streamId;
    
    session.on('priority', (id, priority) => {
      assert.strictEqual(id, streamId);
      assert.deepStrictEqual(priority, { urgency: 0, incremental: true });
      done();
    });
    
    session.setPriority(streamId, { urgency: 0, incremental: true });
  });
  
  test('should get stream priorities', () => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    session.state = 'connected';
    
    // Create streams
    const stream1 = session.request();
    const stream2 = session.request();
    
    stream1.priority = { urgency: 1, incremental: false };
    stream2.priority = { urgency: 3, incremental: true };
    
    const priorities = session.getStreamPriorities();
    
    assert.strictEqual(priorities.length, 2);
    assert.ok(priorities.some(p => p.streamId === stream1.streamId));
    assert.ok(priorities.some(p => p.streamId === stream2.streamId));
  });
  
  test('should create push promise successfully', (t, done) => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    
    session.on('pushPromise', (pushPromise) => {
      assert.ok(pushPromise);
      assert.strictEqual(pushPromise.path, '/style.css');
      assert.strictEqual(pushPromise.state, 'promised');
      assert.strictEqual(pushPromise.headers[':method'], 'GET');
      assert.strictEqual(pushPromise.headers[':path'], '/style.css');
      done();
    });
    
    const pushPromise = session.createPushPromise('/style.css');
    
    assert.ok(pushPromise);
    assert.strictEqual(session.nextPushId, 1);
    assert.strictEqual(session.pushPromises.size, 1);
  });
  
  test('should reject push promise when push disabled', () => {
    const mockQuicSession = createMockQuicSession();
    const options = { settings: { enablePush: false } };
    const session = new HTTP3Session(mockQuicSession, options);
    
    assert.throws(() => {
      session.createPushPromise('/style.css');
    }, /Server Push is disabled/);
  });
  
  test('should reject push promise when max push ID exceeded', () => {
    const mockQuicSession = createMockQuicSession();
    const options = { settings: { maxPushId: 1 } };
    const session = new HTTP3Session(mockQuicSession, options);
    
    // Create first push promise (should succeed)
    session.createPushPromise('/first.css');
    
    // Second should fail
    assert.throws(() => {
      session.createPushPromise('/second.css');
    }, /Maximum push ID exceeded/);
  });
  
  test('should create push stream successfully', (t, done) => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    
    session.on('push', (pushStream) => {
      assert.ok(pushStream);
      assert.ok(pushStream.isPushStream);
      assert.strictEqual(typeof pushStream.pushId, 'number');
      done();
    });
    
    const pushPromise = session.createPushPromise('/style.css');
    const pushStream = session.createPushStream(pushPromise);
    
    assert.ok(pushStream);
    assert.strictEqual(pushPromise.state, 'active');
    assert.strictEqual(pushPromise.stream, pushStream);
    assert.strictEqual(session.streams.size, 1);
  });
  
  test('should reject invalid push stream creation', () => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    
    assert.throws(() => {
      session.createPushStream(null);
    }, /Invalid push promise/);
    
    assert.throws(() => {
      session.createPushStream({ state: 'active' });
    }, /Invalid push promise/);
  });
  
  test('should cancel push promise successfully', (t, done) => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    
    session.on('pushCancel', (pushId, errorCode) => {
      assert.strictEqual(pushId, 0);
      assert.strictEqual(errorCode, 0x8);
      done();
    });
    
    const pushPromise = session.createPushPromise('/style.css');
    const result = session.cancelPushPromise(pushPromise.id);
    
    assert.strictEqual(result, true);
    assert.strictEqual(pushPromise.state, 'cancelled');
    assert.strictEqual(session.pushPromises.size, 0);
  });
  
  test('should handle canceling non-existent push promise', () => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    
    const result = session.cancelPushPromise(999);
    
    assert.strictEqual(result, false);
  });
  
  test('should create mock push stream correctly', () => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    
    const pushStream = session._createMockPushStream(123);
    
    assert.ok(pushStream);
    assert.strictEqual(pushStream.pushId, 123);
    assert.strictEqual(pushStream.isPushStream, true);
  });
  
  test('should send datagram successfully', (t, done) => {
    const mockQuicSession = createMockQuicSession();
    const options = { settings: { h3Datagram: true } };
    const session = new HTTP3Session(mockQuicSession, options);
    
    session.on('datagramSent', (event) => {
      assert.ok(event);
      assert.ok(event.size > 0);
      assert.ok(event.timestamp);
      assert.strictEqual(session.datagramStats.sent, 1);
      done();
    });
    
    const result = session.sendDatagram('Hello World');
    
    assert.strictEqual(result, true);
  });
  
  test('should reject datagram when disabled', () => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    
    assert.throws(() => {
      session.sendDatagram('Hello World');
    }, /HTTP\/3 Datagrams not enabled/);
  });
  
  test('should reject empty datagram', () => {
    const mockQuicSession = createMockQuicSession();
    const options = { settings: { h3Datagram: true } };
    const session = new HTTP3Session(mockQuicSession, options);
    
    const result = session.sendDatagram('');
    
    assert.strictEqual(result, false);
  });
  
  test('should reject oversized datagram', () => {
    const mockQuicSession = createMockQuicSession();
    const options = { settings: { h3Datagram: true, maxDatagramSize: 10 } };
    const session = new HTTP3Session(mockQuicSession, options);
    
    assert.throws(() => {
      session.sendDatagram('This is too long');
    }, /exceeds maximum/);
  });
  
  test('should enforce datagram rate limiting', (t, done) => {
    const mockQuicSession = createMockQuicSession();
    const options = { 
      settings: { 
        h3Datagram: true, 
        datagramRateLimit: 1 
      } 
    };
    const session = new HTTP3Session(mockQuicSession, options);
    
    let rateLimitExceeded = false;
    session.on('datagramRateLimitExceeded', () => {
      rateLimitExceeded = true;
    });
    
    session.on('datagramDropped', (event) => {
      assert.strictEqual(event.reason, 'rate-limit');
      assert.strictEqual(rateLimitExceeded, true);
      assert.strictEqual(session.datagramStats.dropped, 1);
      assert.strictEqual(session.datagramStats.rateLimitExceeded, 1);
      done();
    });
    
    // Send first datagram (should succeed)
    const result1 = session.sendDatagram('First');
    assert.strictEqual(result1, true);
    
    // Send second datagram immediately (should be rate limited)
    const result2 = session.sendDatagram('Second');
    assert.strictEqual(result2, false);
  });
  
  test('should subscribe to datagram events', (t, done) => {
    const mockQuicSession = createMockQuicSession();
    const options = { settings: { h3Datagram: true } };
    const session = new HTTP3Session(mockQuicSession, options);
    
    const unsubscribe = session.onDatagram((event) => {
      assert.ok(event);
      assert.ok(event.data);
      assert.ok(event.size > 0);
      assert.ok(event.timestamp);
      done();
    });
    
    assert.ok(typeof unsubscribe === 'function');
    
    // Simulate receiving a datagram
    session._handleDatagramReceived(Buffer.from('Test Data'));
  });
  
  test('should throw error for invalid datagram callback', () => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    
    assert.throws(() => {
      session.onDatagram('not a function');
    }, /callback must be a function/);
  });
  
  test('should unsubscribe from datagram events', () => {
    const mockQuicSession = createMockQuicSession();
    const options = { settings: { h3Datagram: true } };
    const session = new HTTP3Session(mockQuicSession, options);
    
    let callbackCalled = false;
    const callback = () => { callbackCalled = true; };
    
    const unsubscribe = session.onDatagram(callback);
    unsubscribe();
    
    // Simulate receiving a datagram - callback should not be called
    session._handleDatagramReceived(Buffer.from('Test Data'));
    
    assert.strictEqual(callbackCalled, false);
  });
  
  test('should check if datagrams are enabled', () => {
    const mockQuicSession = createMockQuicSession();
    
    // Test disabled
    const session1 = new HTTP3Session(mockQuicSession);
    assert.strictEqual(session1.datagramsEnabled, false);
    
    // Test enabled
    const options = { settings: { h3Datagram: true } };
    const session2 = new HTTP3Session(mockQuicSession, options);
    assert.strictEqual(session2.datagramsEnabled, true);
  });
  
  test('should get datagram statistics', () => {
    const mockQuicSession = createMockQuicSession();
    const options = { settings: { h3Datagram: true, datagramRateLimit: 100 } };
    const session = new HTTP3Session(mockQuicSession, options);
    
    const stats = session.getDatagramStats();
    
    assert.ok(stats);
    assert.strictEqual(stats.sent, 0);
    assert.strictEqual(stats.received, 0);
    assert.strictEqual(stats.dropped, 0);
    assert.strictEqual(stats.rateLimitEnabled, true);
    assert.strictEqual(stats.currentRate, 0);
  });
  
  test('should enable/disable datagrams at runtime', (t, done) => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    
    session.on('settingsUpdate', (settings) => {
      assert.strictEqual(settings.h3Datagram, true);
      assert.strictEqual(session.settings.h3Datagram, true);
      done();
    });
    
    session.setDatagramEnabled(true);
  });
  
  test('should get/set datagram rate limit', (t, done) => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    
    session.on('settingsUpdate', (settings) => {
      assert.strictEqual(settings.datagramRateLimit, 500);
      done();
    });
    
    assert.strictEqual(session.getDatagramRateLimit(), 1000); // Default
    
    session.setDatagramRateLimit(500);
    assert.strictEqual(session.getDatagramRateLimit(), 500);
  });
  
  test('should get maximum datagram size', () => {
    const mockQuicSession = createMockQuicSession();
    const options = { settings: { maxDatagramSize: 1024 } };
    const session = new HTTP3Session(mockQuicSession, options);
    
    assert.strictEqual(session.getMaxDatagramSize(), 1024);
  });
  
  test('should handle connection migration', () => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    
    const result = session.migrate('10.0.0.2');
    
    assert.strictEqual(result, true);
    assert.strictEqual(mockQuicSession.remoteAddress, '10.0.0.2');
  });
  
  test('should handle migration not supported', () => {
    const mockQuicSession = createMockQuicSession();
    delete mockQuicSession.migrate;
    const session = new HTTP3Session(mockQuicSession);
    
    assert.throws(() => {
      session.migrate('10.0.0.2');
    }, /Migration not supported/);
  });
  
  test('should close session correctly', (t, done) => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    session.state = 'connected';
    
    // Create some streams
    const stream1 = session.request();
    const stream2 = session.request();
    
    let closeCount = 0;
    stream1.close = () => { closeCount++; };
    stream2.close = () => { closeCount++; };
    
    session.close();
    
    // Check state immediately after close is called
    assert.strictEqual(session.state, 'closing');
    assert.strictEqual(closeCount, 2);
    
    // Set up close handler to verify final cleanup
    mockQuicSession.on('close', () => {
      // State will be 'closed' by the time this event fires due to _cleanup
      assert.strictEqual(session.state, 'closed');
      done();
    });
  });
  
  test('should not close session twice', () => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    session.state = 'closed';
    
    // Should not throw or cause issues
    session.close();
    
    assert.strictEqual(session.state, 'closed');
  });
  
  test('should provide session statistics', () => {
    const mockQuicSession = createMockQuicSession();
    const options = { settings: { h3Datagram: true } };
    const session = new HTTP3Session(mockQuicSession, options);
    
    // Create some streams and push promises
    session.state = 'connected';
    const stream = session.request();
    const pushPromise = session.createPushPromise('/style.css');
    
    const stats = session.stats;
    
    assert.ok(stats);
    assert.strictEqual(stats.id, 'test-session-123');
    assert.strictEqual(stats.state, 'connected');
    assert.strictEqual(stats.streamCount, 1);
    assert.strictEqual(stats.pushPromises, 1);
    assert.strictEqual(stats.pushEnabled, true);
    assert.strictEqual(stats.datagramsEnabled, true);
    assert.ok(stats.datagramStats);
  });
  
  test('should handle datagram callback errors gracefully', (t, done) => {
    const mockQuicSession = createMockQuicSession();
    const options = { settings: { h3Datagram: true } };
    const session = new HTTP3Session(mockQuicSession, options);
    
    session.on('error', (error) => {
      assert.ok(error.message.includes('Datagram callback error'));
      done();
    });
    
    // Subscribe with a callback that throws
    session.onDatagram(() => {
      throw new Error('Callback error');
    });
    
    // Simulate receiving a datagram
    session._handleDatagramReceived(Buffer.from('Test'));
  });
  
  test('should handle datagram events when disabled', () => {
    const mockQuicSession = createMockQuicSession();
    const session = new HTTP3Session(mockQuicSession);
    
    let eventEmitted = false;
    session.on('datagram', () => {
      eventEmitted = true;
    });
    
    // Should be ignored since datagrams are disabled
    session._handleDatagramReceived(Buffer.from('Test'));
    
    assert.strictEqual(eventEmitted, false);
    assert.strictEqual(session.datagramStats.received, 0);
  });
  
  test('should handle rate limit check with no limit', () => {
    const mockQuicSession = createMockQuicSession();
    const options = { settings: { h3Datagram: true, datagramRateLimit: 0 } };
    const session = new HTTP3Session(mockQuicSession, options);
    
    // Should allow unlimited sending
    const result = session._checkDatagramRateLimit();
    assert.strictEqual(result, true);
  });
  
  test('should clean up old rate window entries', () => {
    const mockQuicSession = createMockQuicSession();
    const options = { settings: { h3Datagram: true } };
    const session = new HTTP3Session(mockQuicSession, options);
    
    // Add some old entries
    const oldTime = Date.now() - 2000; // 2 seconds ago
    session.datagramStats.rateWindow = [oldTime, oldTime + 100];
    
    // Check rate limit should clean old entries
    const result = session._checkDatagramRateLimit();
    
    assert.strictEqual(result, true);
    assert.strictEqual(session.datagramStats.rateWindow.length, 0);
  });

  // Global cleanup after all tests
  afterEach(async () => {
    await cleanupTestResources();
  });
});