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
  
  test('should initialize with QUIC stream', () => {
    const mockSession = createMockSession();
    const mockQuicStream = createMockQuicStream();
    const stream = new HTTP3Stream(mockSession, mockQuicStream, {});
    
    assert.strictEqual(stream.quicStream, mockQuicStream);
    assert.ok(stream.streamId);
  });
  
  test('should send headers to QUIC stream if available', () => {
    const mockSession = createMockSession();
    const mockQuicStream = createMockQuicStream();
    const stream = new HTTP3Stream(mockSession, mockQuicStream, {});
    
    const headers = { ':method': 'GET', ':path': '/' };
    stream.sendHeaders(headers);
    
    assert.deepStrictEqual(mockQuicStream.sentHeaders, headers);
  });
  
  test('should throw error when sending headers twice', () => {
    const mockSession = createMockSession();
    const stream = new HTTP3Stream(mockSession, {});
    
    stream.sendHeaders({ ':method': 'GET' });
    
    assert.throws(() => {
      stream.sendHeaders({ ':path': '/' });
    }, /Headers already sent/);
  });
  
  test('should merge trailers correctly', () => {
    const mockSession = createMockSession();
    const stream = new HTTP3Stream(mockSession, {});
    
    stream.addTrailers({ 'x-trailer1': 'value1' });
    stream.addTrailers({ 'x-trailer2': 'value2' });
    
    assert.deepStrictEqual(stream.trailers, { 
      'x-trailer1': 'value1', 
      'x-trailer2': 'value2' 
    });
  });
  
  test('should notify session of priority changes', () => {
    const mockSession = createMockSession();
    const stream = new HTTP3Stream(mockSession, { streamId: 123 });
    
    stream.setPriority({ urgency: 2, incremental: true });
    
    assert.deepStrictEqual(mockSession.lastPriority, {
      streamId: 123,
      priority: { urgency: 2, incremental: true }
    });
  });
  
  test('should handle partial priority updates', () => {
    const mockSession = createMockSession();
    const stream = new HTTP3Stream(mockSession, {});
    
    stream.setPriority({ urgency: 1 });
    assert.strictEqual(stream.priority.urgency, 1);
    assert.strictEqual(stream.priority.incremental, false);
    
    stream.setPriority({ incremental: true });
    assert.strictEqual(stream.priority.urgency, 1);
    assert.strictEqual(stream.priority.incremental, true);
  });
  
  test('should handle isBlocked correctly', () => {
    const mockSession = createMockSession();
    const stream = new HTTP3Stream(mockSession, {});
    
    assert.strictEqual(stream.isBlocked(), false);
    
    stream._setBlocked(true);
    assert.strictEqual(stream.isBlocked(), true);
    
    stream._setBlocked(false);
    stream.sendWindow = 0;
    assert.strictEqual(stream.isBlocked(), true);
  });
  
  test('should return error when writing to closed stream', () => {
    const mockSession = createMockSession();
    const stream = new HTTP3Stream(mockSession, {});
    
    stream._setState('closed');
    
    const chunk = Buffer.from('test');
    let callbackError = null;
    
    stream._write(chunk, 'utf8', (error) => {
      callbackError = error;
    });
    
    assert.ok(callbackError);
    assert.strictEqual(callbackError.message, 'Stream is closed');
  });
  
  test('should set state and clean up when closed', () => {
    const mockSession = createMockSession();
    const stream = new HTTP3Stream(mockSession, {});
    
    stream.sendBuffer.push({ chunk: Buffer.from('test'), encoding: 'utf8', callback: () => {} });
    stream.headers = { 'test': 'value' };
    stream.trailers = { 'trailer': 'value' };
    
    stream._setState('closed');
    
    assert.strictEqual(stream.state, 'closed');
    assert.strictEqual(stream.closed, true);
    assert.strictEqual(stream.sendBuffer.length, 0);
    assert.deepStrictEqual(stream.headers, {});
    assert.deepStrictEqual(stream.trailers, {});
  });
  
  test('should not emit state change event for same state', () => {
    const mockSession = createMockSession();
    const stream = new HTTP3Stream(mockSession, {});
    
    let eventCount = 0;
    stream.on('stateChange', () => eventCount++);
    
    stream._setState('idle');
    
    assert.strictEqual(eventCount, 0);
  });
  
  test('should not close stream twice', () => {
    const mockSession = createMockSession();
    const stream = new HTTP3Stream(mockSession, {});
    
    stream.close();
    const firstState = stream.state;
    
    stream.close();
    
    assert.strictEqual(stream.state, firstState);
  });
  
  test('should destroy QUIC stream when closing', () => {
    const mockSession = createMockSession();
    const mockQuicStream = createMockQuicStream();
    const stream = new HTTP3Stream(mockSession, mockQuicStream, {});
    
    stream.close();
    
    assert.strictEqual(mockQuicStream.destroyed, true);
  });
  
  test('should handle _final without QUIC stream', () => {
    const mockSession = createMockSession();
    const stream = new HTTP3Stream(mockSession, {});
    stream.quicStream = null;
    
    let callbackCalled = false;
    
    stream._final((error) => {
      assert.ok(!error);
      callbackCalled = true;
    });
    
    assert.strictEqual(callbackCalled, true);
  });

  // Global cleanup after all tests
  afterEach(async () => {
    await cleanupTestResources();
  });
});