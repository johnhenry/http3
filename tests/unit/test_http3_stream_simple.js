import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert';
import { cleanupTestResources } from '../test_helper.js';
import { EventEmitter } from 'events';
import { HTTP3Stream } from '../../src/models/http3_stream.js';

describe('HTTP3Stream Simple Tests', () => {
  
  // Helper function to create a mock session
  function createMockSession() {
    const mockSession = new EventEmitter();
    mockSession.id = 'mock-session';
    mockSession.setPriority = function(streamId, priority) {
      this.lastPriority = { streamId, priority };
    };
    return mockSession;
  }
  
  // Helper function to create a mock QUIC stream
  function createMockQuicStream() {
    const mockStream = new EventEmitter();
    mockStream.id = 'mock-quic-stream';
    mockStream.write = function(data, encoding, callback) {
      if (callback) process.nextTick(callback);
      return true;
    };
    mockStream.end = function(data, encoding, callback) {
      if (callback) process.nextTick(callback);
      process.nextTick(() => this.emit('end'));
    };
    mockStream.destroy = function() {
      this.destroyed = true;
      process.nextTick(() => this.emit('close'));
    };
    mockStream.sendHeaders = function(headers) {
      this.sentHeaders = headers;
    };
    return mockStream;
  }
  
  test('should initialize with basic options (mock mode)', () => {
    const mockSession = createMockSession();
    const stream = new HTTP3Stream(mockSession, {});
    
    assert.ok(stream);
    assert.strictEqual(stream.session, mockSession);
    assert.strictEqual(stream.state, 'idle');
    assert.strictEqual(stream.priority.urgency, 3);
    assert.strictEqual(stream.priority.incremental, false);
    assert.strictEqual(stream.headersSent, false);
    assert.strictEqual(stream.sendWindow, 65535);
    assert.strictEqual(stream.receiveWindow, 65535);
    assert.deepStrictEqual(stream.headers, {});
    assert.deepStrictEqual(stream.trailers, {});
    assert.strictEqual(stream.blocked, false);
    assert.strictEqual(stream.closed, false);
  });
  
  test('should initialize with custom options', () => {
    const mockSession = createMockSession();
    const stream = new HTTP3Stream(mockSession, {
      streamId: 42,
      priority: { urgency: 1, incremental: true },
      initialWindowSize: 32768
    });
    
    assert.strictEqual(stream.streamId, 42);
    assert.strictEqual(stream.priority.urgency, 1);
    assert.strictEqual(stream.priority.incremental, true);
    assert.strictEqual(stream.sendWindow, 32768);
    assert.strictEqual(stream.receiveWindow, 32768);
  });
  
  test('should send headers correctly', () => {
    const mockSession = createMockSession();
    const stream = new HTTP3Stream(mockSession, {});
    
    const headers = { ':method': 'GET', ':path': '/' };
    const result = stream.sendHeaders(headers);
    
    assert.strictEqual(result, stream);
    assert.deepStrictEqual(stream.headers, headers);
    assert.strictEqual(stream.headersSent, true);
    assert.strictEqual(stream.state, 'open');
  });
  
  test('should add trailers correctly', () => {
    const mockSession = createMockSession();
    const stream = new HTTP3Stream(mockSession, {});
    
    const trailers = { 'x-trailer': 'value' };
    const result = stream.addTrailers(trailers);
    
    assert.strictEqual(result, stream);
    assert.deepStrictEqual(stream.trailers, trailers);
  });
  
  test('should set priority with valid values', () => {
    const mockSession = createMockSession();
    const stream = new HTTP3Stream(mockSession, {});
    
    const result = stream.setPriority({ urgency: 0, incremental: true });
    
    assert.strictEqual(result, stream);
    assert.strictEqual(stream.priority.urgency, 0);
    assert.strictEqual(stream.priority.incremental, true);
  });
  
  test('should throw error for invalid urgency values', () => {
    const mockSession = createMockSession();
    const stream = new HTTP3Stream(mockSession, {});
    
    assert.throws(() => {
      stream.setPriority({ urgency: -1 });
    }, /Invalid urgency: must be 0-7/);
    
    assert.throws(() => {
      stream.setPriority({ urgency: 8 });
    }, /Invalid urgency: must be 0-7/);
  });
  
  test('should handle canSend correctly', () => {
    const mockSession = createMockSession();
    const stream = new HTTP3Stream(mockSession, { initialWindowSize: 1000 });
    
    assert.strictEqual(stream.canSend(500), true);
    assert.strictEqual(stream.canSend(1000), true);
    assert.strictEqual(stream.canSend(1001), false);
    
    stream._setState('closed');
    assert.strictEqual(stream.canSend(500), false);
  });
  
  test('should update send window', () => {
    const mockSession = createMockSession();
    const stream = new HTTP3Stream(mockSession, { initialWindowSize: 1000 });
    
    stream.updateSendWindow(500);
    
    assert.strictEqual(stream.sendWindow, 1500);
    assert.strictEqual(stream.sendWindowSize, 1500);
  });
  
  test('should update receive window', () => {
    const mockSession = createMockSession();
    const stream = new HTTP3Stream(mockSession, { initialWindowSize: 1000 });
    
    stream.updateReceiveWindow(300);
    
    assert.strictEqual(stream.receiveWindow, 1300);
    assert.strictEqual(stream.receiveWindowSize, 1300);
  });
  
  test('should close stream correctly', () => {
    const mockSession = createMockSession();
    const stream = new HTTP3Stream(mockSession, {});
    
    stream.close();
    
    assert.strictEqual(stream.state, 'closed');
    assert.strictEqual(stream.closed, true);
  });
  
  test('should get stream statistics', () => {
    const mockSession = createMockSession();
    const stream = new HTTP3Stream(mockSession, { 
      streamId: 123,
      initialWindowSize: 2048
    });
    
    stream.sendHeaders({ ':method': 'GET' });
    stream._setBlocked(true);
    
    const stats = stream.stats;
    
    assert.strictEqual(stats.streamId, 123);
    assert.strictEqual(stats.state, 'open');
    assert.deepStrictEqual(stats.priority, { urgency: 3, incremental: false });
    assert.strictEqual(stats.sendWindow, 2048);
    assert.strictEqual(stats.receiveWindow, 2048);
    assert.strictEqual(stats.blocked, true);
    assert.strictEqual(stats.headersSent, true);
    assert.strictEqual(stats.bufferedAmount, 0);
  });
  
  test('should handle _read method', () => {
    const mockSession = createMockSession();
    const stream = new HTTP3Stream(mockSession, {});
    
    // _read should not throw
    assert.doesNotThrow(() => {
      stream._read(1024);
    });
  });
  
  test('should generate unique stream IDs', () => {
    const mockSession = createMockSession();
    const stream1 = new HTTP3Stream(mockSession, {});
    const stream2 = new HTTP3Stream(mockSession, {});
    
    assert.notStrictEqual(stream1.streamId, stream2.streamId);
  });
  
  test('should get priority copy', () => {
    const mockSession = createMockSession();
    const stream = new HTTP3Stream(mockSession, {});
    
    const priority = stream.getPriority();
    priority.urgency = 7;
    
    assert.strictEqual(stream.priority.urgency, 3);
  });
  
  test('should increase window through increaseWindow method', () => {
    const mockSession = createMockSession();
    const stream = new HTTP3Stream(mockSession, { initialWindowSize: 1000 });
    
    stream.increaseWindow(200);
    
    assert.strictEqual(stream.receiveWindow, 1200);
    assert.strictEqual(stream.receiveWindowSize, 1200);
  });

  // Global cleanup after all tests
  afterEach(async () => {
    await cleanupTestResources();
  });
});