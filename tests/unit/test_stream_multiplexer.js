import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert';
import { cleanupTestResources } from '../test_helper.js';
import { StreamMultiplexerService } from '../../src/services/stream_multiplexer.js';

describe('StreamMultiplexerService Unit Tests', () => {
  
  test('should initialize with default options', () => {
    const multiplexer = new StreamMultiplexerService();
    
    assert.ok(multiplexer);
    assert.ok(multiplexer.options);
    assert.strictEqual(multiplexer.nextStreamId, 1);
    assert.ok(multiplexer.streams instanceof Map);
    assert.strictEqual(multiplexer.streams.size, 0);
  });
  
  test('should initialize with custom options', () => {
    const customOptions = {
      maxStreams: 100,
      timeout: 30000
    };
    
    const multiplexer = new StreamMultiplexerService(customOptions);
    
    assert.deepStrictEqual(multiplexer.options, customOptions);
    assert.strictEqual(multiplexer.nextStreamId, 1);
  });
  
  test('should create stream with basic properties', () => {
    const multiplexer = new StreamMultiplexerService();
    const sessionId = 'session-123';
    
    let streamCreatedEmitted = false;
    let emittedStream = null;
    
    multiplexer.on('streamCreated', (stream) => {
      streamCreatedEmitted = true;
      emittedStream = stream;
    });
    
    const stream = multiplexer.createStream(sessionId);
    
    assert.ok(stream);
    assert.strictEqual(stream.id, 1);
    assert.strictEqual(stream.sessionId, sessionId);
    assert.strictEqual(stream.state, 'idle');
    assert.deepStrictEqual(stream.priority, { urgency: 3, incremental: false });
    assert.strictEqual(streamCreatedEmitted, true);
    assert.deepStrictEqual(emittedStream, stream);
    assert.strictEqual(multiplexer.nextStreamId, 3); // Incremented by 2
  });
  
  test('should create stream with custom options', () => {
    const multiplexer = new StreamMultiplexerService();
    const sessionId = 'session-456';
    const streamOptions = {
      priority: { urgency: 1, incremental: true },
      headers: { ':method': 'GET', ':path': '/test' },
      customProperty: 'test-value'
    };
    
    const stream = multiplexer.createStream(sessionId, streamOptions);
    
    assert.strictEqual(stream.id, 1);
    assert.strictEqual(stream.sessionId, sessionId);
    assert.strictEqual(stream.state, 'idle');
    assert.deepStrictEqual(stream.priority, { urgency: 1, incremental: true });
    assert.deepStrictEqual(stream.headers, { ':method': 'GET', ':path': '/test' });
    assert.strictEqual(stream.customProperty, 'test-value');
  });
  
  test('should create multiple streams with incrementing IDs', () => {
    const multiplexer = new StreamMultiplexerService();
    const sessionId = 'session-multi';
    
    const stream1 = multiplexer.createStream(sessionId);
    const stream2 = multiplexer.createStream(sessionId);
    const stream3 = multiplexer.createStream(sessionId);
    
    assert.strictEqual(stream1.id, 1);
    assert.strictEqual(stream2.id, 3);
    assert.strictEqual(stream3.id, 5);
    assert.strictEqual(multiplexer.nextStreamId, 7);
    assert.strictEqual(multiplexer.streams.size, 3);
  });
  
  test('should get existing stream by ID', () => {
    const multiplexer = new StreamMultiplexerService();
    const sessionId = 'session-get';
    
    const createdStream = multiplexer.createStream(sessionId, { 
      customData: 'retrieve-test' 
    });
    
    const retrievedStream = multiplexer.getStream(createdStream.id);
    
    assert.ok(retrievedStream);
    assert.strictEqual(retrievedStream.id, createdStream.id);
    assert.strictEqual(retrievedStream.sessionId, sessionId);
    assert.strictEqual(retrievedStream.customData, 'retrieve-test');
    assert.deepStrictEqual(retrievedStream, createdStream);
  });
  
  test('should return undefined for non-existent stream', () => {
    const multiplexer = new StreamMultiplexerService();
    
    const nonExistentStream = multiplexer.getStream(999);
    
    assert.strictEqual(nonExistentStream, undefined);
  });
  
  test('should remove existing stream', () => {
    const multiplexer = new StreamMultiplexerService();
    const sessionId = 'session-remove';
    
    let streamRemovedEmitted = false;
    let removedStream = null;
    
    multiplexer.on('streamRemoved', (stream) => {
      streamRemovedEmitted = true;
      removedStream = stream;
    });
    
    const createdStream = multiplexer.createStream(sessionId, { 
      testData: 'remove-me' 
    });
    const streamId = createdStream.id;
    
    assert.strictEqual(multiplexer.streams.size, 1);
    
    multiplexer.removeStream(streamId);
    
    assert.strictEqual(multiplexer.streams.size, 0);
    assert.strictEqual(multiplexer.getStream(streamId), undefined);
    assert.strictEqual(streamRemovedEmitted, true);
    assert.deepStrictEqual(removedStream, createdStream);
  });
  
  test('should handle removal of non-existent stream silently', () => {
    const multiplexer = new StreamMultiplexerService();
    
    let streamRemovedEmitted = false;
    
    multiplexer.on('streamRemoved', () => {
      streamRemovedEmitted = true;
    });
    
    // Should not throw error
    multiplexer.removeStream(999);
    
    assert.strictEqual(streamRemovedEmitted, false);
    assert.strictEqual(multiplexer.streams.size, 0);
  });
  
  test('should get all streams as array', () => {
    const multiplexer = new StreamMultiplexerService();
    const sessionId = 'session-list';
    
    // Initially empty
    const emptyStreams = multiplexer.getStreams();
    assert.ok(Array.isArray(emptyStreams));
    assert.strictEqual(emptyStreams.length, 0);
    
    // Create some streams
    const stream1 = multiplexer.createStream(sessionId, { name: 'stream1' });
    const stream2 = multiplexer.createStream(sessionId, { name: 'stream2' });
    const stream3 = multiplexer.createStream(sessionId, { name: 'stream3' });
    
    const allStreams = multiplexer.getStreams();
    
    assert.ok(Array.isArray(allStreams));
    assert.strictEqual(allStreams.length, 3);
    
    // Check that all created streams are in the array
    const streamIds = allStreams.map(s => s.id);
    assert.ok(streamIds.includes(stream1.id));
    assert.ok(streamIds.includes(stream2.id));
    assert.ok(streamIds.includes(stream3.id));
    
    // Check specific stream properties
    const retrievedStream1 = allStreams.find(s => s.id === stream1.id);
    assert.strictEqual(retrievedStream1.name, 'stream1');
    assert.strictEqual(retrievedStream1.sessionId, sessionId);
  });
  
  test('should maintain stream state correctly', () => {
    const multiplexer = new StreamMultiplexerService();
    const sessionId = 'session-state';
    
    const stream = multiplexer.createStream(sessionId);
    
    // Initial state
    assert.strictEqual(stream.state, 'idle');
    
    // Modify state
    stream.state = 'open';
    const retrievedStream = multiplexer.getStream(stream.id);
    assert.strictEqual(retrievedStream.state, 'open');
    
    // State persists in the map
    stream.state = 'half-closed';
    const allStreams = multiplexer.getStreams();
    const foundStream = allStreams.find(s => s.id === stream.id);
    assert.strictEqual(foundStream.state, 'half-closed');
  });
  
  test('should handle EventEmitter functionality', () => {
    const multiplexer = new StreamMultiplexerService();
    
    let customEventEmitted = false;
    let eventData = null;
    
    multiplexer.on('customEvent', (data) => {
      customEventEmitted = true;
      eventData = data;
    });
    
    const testData = { message: 'test event' };
    multiplexer.emit('customEvent', testData);
    
    assert.strictEqual(customEventEmitted, true);
    assert.deepStrictEqual(eventData, testData);
  });
  
  test('should maintain separate stream collections per instance', () => {
    const multiplexer1 = new StreamMultiplexerService();
    const multiplexer2 = new StreamMultiplexerService();
    
    const stream1 = multiplexer1.createStream('session1');
    const stream2 = multiplexer2.createStream('session2');
    
    // Both instances should have their own separate streams
    assert.strictEqual(multiplexer1.streams.size, 1);
    assert.strictEqual(multiplexer2.streams.size, 1);
    
    // Each instance should only have access to its own streams
    assert.strictEqual(multiplexer1.getStream(stream1.id), stream1);
    assert.strictEqual(multiplexer2.getStream(stream2.id), stream2);
    
    // Even though both streams might have the same ID (both start at 1),
    // they should be separate instances with different session IDs
    assert.strictEqual(stream1.sessionId, 'session1');
    assert.strictEqual(stream2.sessionId, 'session2');
    assert.notEqual(stream1, stream2); // Different object references
  });
  
  test('should handle edge cases with empty session ID', () => {
    const multiplexer = new StreamMultiplexerService();
    
    const streamWithEmptySession = multiplexer.createStream('');
    const streamWithNullSession = multiplexer.createStream(null);
    const streamWithUndefinedSession = multiplexer.createStream(undefined);
    
    assert.strictEqual(streamWithEmptySession.sessionId, '');
    assert.strictEqual(streamWithNullSession.sessionId, null);
    assert.strictEqual(streamWithUndefinedSession.sessionId, undefined);
    assert.strictEqual(multiplexer.streams.size, 3);
  });
  
  test('should preserve all stream properties through lifecycle', () => {
    const multiplexer = new StreamMultiplexerService();
    const sessionId = 'session-lifecycle';
    
    const originalStreamData = {
      priority: { urgency: 2, incremental: true },
      headers: { ':method': 'POST', ':path': '/api/test', 'content-type': 'application/json' },
      body: 'test-body-data',
      metadata: { timestamp: Date.now(), source: 'test' }
    };
    
    // Create stream
    const createdStream = multiplexer.createStream(sessionId, originalStreamData);
    
    // Verify all properties are preserved
    assert.strictEqual(createdStream.sessionId, sessionId);
    assert.deepStrictEqual(createdStream.priority, originalStreamData.priority);
    assert.deepStrictEqual(createdStream.headers, originalStreamData.headers);
    assert.strictEqual(createdStream.body, originalStreamData.body);
    assert.deepStrictEqual(createdStream.metadata, originalStreamData.metadata);
    
    // Retrieve and verify
    const retrievedStream = multiplexer.getStream(createdStream.id);
    assert.deepStrictEqual(retrievedStream.priority, originalStreamData.priority);
    assert.deepStrictEqual(retrievedStream.headers, originalStreamData.headers);
    assert.strictEqual(retrievedStream.body, originalStreamData.body);
    assert.deepStrictEqual(retrievedStream.metadata, originalStreamData.metadata);
    
    // Verify in streams list
    const allStreams = multiplexer.getStreams();
    const foundStream = allStreams.find(s => s.id === createdStream.id);
    assert.deepStrictEqual(foundStream.metadata, originalStreamData.metadata);
  });

  // Global cleanup after all tests
  afterEach(async () => {
    await cleanupTestResources();
  });
});