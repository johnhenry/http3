import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert';
import { cleanupTestResources } from '../test_helper.js';
import { HTTP3ProtocolHandler } from '../../src/services/http3_protocol.js';

describe('HTTP3ProtocolHandler Unit Tests', () => {
  
  test('should initialize with default settings', () => {
    const handler = new HTTP3ProtocolHandler();
    
    assert.strictEqual(handler.settings.maxHeaderListSize, 16384);
    assert.strictEqual(handler.settings.maxTableCapacity, 4096);
    assert.strictEqual(handler.settings.blockedStreams, 100);
    assert.strictEqual(handler.state, 'idle');
    assert.ok(handler.streamStates instanceof Map);
    assert.deepStrictEqual(handler.remoteSettings, {});
  });
  
  test('should initialize with custom settings', () => {
    const customSettings = {
      maxHeaderListSize: 32768,
      maxTableCapacity: 8192,
      blockedStreams: 200
    };
    
    const handler = new HTTP3ProtocolHandler({ settings: customSettings });
    
    assert.strictEqual(handler.settings.maxHeaderListSize, 32768);
    assert.strictEqual(handler.settings.maxTableCapacity, 8192);
    assert.strictEqual(handler.settings.blockedStreams, 200);
  });
  
  test('should have correct frame types', () => {
    const handler = new HTTP3ProtocolHandler();
    
    assert.strictEqual(handler.frameTypes.DATA, 0x00);
    assert.strictEqual(handler.frameTypes.HEADERS, 0x01);
    assert.strictEqual(handler.frameTypes.CANCEL_PUSH, 0x03);
    assert.strictEqual(handler.frameTypes.SETTINGS, 0x04);
    assert.strictEqual(handler.frameTypes.PUSH_PROMISE, 0x05);
    assert.strictEqual(handler.frameTypes.GOAWAY, 0x07);
    assert.strictEqual(handler.frameTypes.MAX_PUSH_ID, 0x0D);
  });
  
  test('should process DATA frame successfully', () => {
    const handler = new HTTP3ProtocolHandler();
    const payload = Buffer.from('Hello World');
    let dataEmitted = false;
    let emittedStreamId = null;
    let emittedPayload = null;
    
    handler.on('data', (streamId, data) => {
      dataEmitted = true;
      emittedStreamId = streamId;
      emittedPayload = data;
    });
    
    const result = handler.processFrame(1, handler.frameTypes.DATA, payload);
    
    assert.strictEqual(result.type, 'data');
    assert.strictEqual(result.streamId, 1);
    assert.deepStrictEqual(result.data, payload);
    assert.strictEqual(result.length, payload.length);
    assert.strictEqual(dataEmitted, true);
    assert.strictEqual(emittedStreamId, 1);
    assert.deepStrictEqual(emittedPayload, payload);
  });
  
  test('should process HEADERS frame with request headers', () => {
    const handler = new HTTP3ProtocolHandler();
    const requestPayload = Buffer.from(JSON.stringify({
      ':method': 'GET',
      ':path': '/test',
      ':scheme': 'https',
      ':authority': 'example.com'
    }));
    
    let headersEmitted = false;
    let emittedHeaders = null;
    let emittedInfo = null;
    
    handler.on('headers', (streamId, headers, info) => {
      headersEmitted = true;
      emittedHeaders = headers;
      emittedInfo = info;
    });
    
    const result = handler.processFrame(2, handler.frameTypes.HEADERS, requestPayload);
    
    assert.strictEqual(result.type, 'headers');
    assert.strictEqual(result.streamId, 2);
    assert.strictEqual(result.isRequest, true);
    assert.strictEqual(result.isResponse, false);
    assert.strictEqual(headersEmitted, true);
    assert.strictEqual(emittedInfo.isRequest, true);
    assert.strictEqual(emittedInfo.isResponse, false);
  });
  
  test('should process HEADERS frame with response headers', () => {
    const handler = new HTTP3ProtocolHandler();
    const responsePayload = Buffer.from(JSON.stringify({
      ':status': '200',
      'content-type': 'application/json'
    }));
    
    const result = handler.processFrame(3, handler.frameTypes.HEADERS, responsePayload);
    
    assert.strictEqual(result.type, 'headers');
    assert.strictEqual(result.streamId, 3);
    assert.strictEqual(result.isRequest, false);
    assert.strictEqual(result.isResponse, true);
  });
  
  test('should process SETTINGS frame', () => {
    const handler = new HTTP3ProtocolHandler();
    // Create a proper SETTINGS payload based on the _decodeSettings implementation
    // Each setting is 8 bytes: 4-byte ID + 4-byte value
    const settingsBuffer = Buffer.alloc(16); // 2 settings * 8 bytes each
    
    // Setting 1: maxHeaderListSize (ID 0x01) = 32768
    settingsBuffer.writeUInt32BE(0x01, 0);  // ID
    settingsBuffer.writeUInt32BE(32768, 4); // Value
    
    // Setting 2: maxTableCapacity (ID 0x02) = 8192  
    settingsBuffer.writeUInt32BE(0x02, 8);  // ID
    settingsBuffer.writeUInt32BE(8192, 12); // Value
    
    let settingsEmitted = false;
    let emittedSettings = null;
    
    handler.on('remoteSettings', (settings) => {
      settingsEmitted = true;
      emittedSettings = settings;
    });
    
    const result = handler.processFrame(0, handler.frameTypes.SETTINGS, settingsBuffer);
    
    assert.strictEqual(result.type, 'settings');
    assert.ok(result.settings);
    assert.strictEqual(settingsEmitted, true);
    assert.strictEqual(handler.remoteSettings.maxHeaderListSize, 32768);
    assert.strictEqual(handler.remoteSettings.maxTableCapacity, 8192);
  });
  
  test('should handle unknown frame types', () => {
    const handler = new HTTP3ProtocolHandler();
    const payload = Buffer.from('unknown data');
    
    let unknownFrameEmitted = false;
    let emittedFrameType = null;
    
    handler.on('unknownFrame', (streamId, frameType, data) => {
      unknownFrameEmitted = true;
      emittedFrameType = frameType;
    });
    
    const result = handler.processFrame(4, 0xFF, payload);
    
    assert.strictEqual(result.type, 'unknown');
    assert.strictEqual(result.streamId, 4);
    assert.strictEqual(result.frameType, 0xFF);
    assert.strictEqual(unknownFrameEmitted, true);
    assert.strictEqual(emittedFrameType, 0xFF);
  });
  
  test('should handle frame processing errors', () => {
    const handler = new HTTP3ProtocolHandler();
    // Create a payload that will cause an error in _decodeSettings (insufficient length)
    const invalidPayload = Buffer.from([0x01]); // Too short for settings frame
    
    let frameErrorEmitted = false;
    let emittedError = null;
    
    handler.on('frameError', (streamId, frameType, error) => {
      frameErrorEmitted = true;
      emittedError = error;
    });
    
    // Override _decodeSettings to throw an error for testing
    handler._decodeSettings = () => {
      throw new Error('Test decode error');
    };
    
    assert.throws(() => {
      handler.processFrame(0, handler.frameTypes.SETTINGS, invalidPayload);
    });
    
    assert.strictEqual(frameErrorEmitted, true);
    assert.ok(emittedError instanceof Error);
  });
  
  test('should throw error for DATA frame on closed stream', () => {
    const handler = new HTTP3ProtocolHandler();
    const payload = Buffer.from('data');
    
    // Set stream state to closed
    handler.streamStates.set(6, { state: 'closed' });
    
    assert.throws(() => {
      handler.processFrame(6, handler.frameTypes.DATA, payload);
    }, /Received DATA frame on closed stream 6/);
  });
  
  test('should create stream state for new streams', () => {
    const handler = new HTTP3ProtocolHandler();
    const payload = Buffer.from('Hello');
    
    assert.strictEqual(handler.streamStates.has(7), false);
    
    handler.processFrame(7, handler.frameTypes.DATA, payload);
    
    assert.strictEqual(handler.streamStates.has(7), true);
    const streamState = handler.streamStates.get(7);
    assert.strictEqual(streamState.state, 'open');
  });
  
  test('should process PUSH_PROMISE frame', () => {
    const handler = new HTTP3ProtocolHandler();
    const pushPayload = Buffer.from(JSON.stringify({
      pushId: 1,
      headers: {
        ':method': 'GET',
        ':path': '/push-resource'
      }
    }));
    
    let pushPromiseEmitted = false;
    
    handler.on('pushPromise', () => {
      pushPromiseEmitted = true;
    });
    
    const result = handler.processFrame(8, handler.frameTypes.PUSH_PROMISE, pushPayload);
    
    assert.strictEqual(result.type, 'pushPromise');
    assert.strictEqual(result.streamId, 8);
    assert.strictEqual(pushPromiseEmitted, true);
  });
  
  test('should process GOAWAY frame', () => {
    const handler = new HTTP3ProtocolHandler();
    const goAwayPayload = Buffer.from(JSON.stringify({
      streamId: 10,
      errorCode: 0
    }));
    
    let goAwayEmitted = false;
    
    handler.on('goaway', () => {
      goAwayEmitted = true;
    });
    
    const result = handler.processFrame(0, handler.frameTypes.GOAWAY, goAwayPayload);
    
    assert.strictEqual(result.type, 'goaway');
    assert.strictEqual(goAwayEmitted, true);
    assert.strictEqual(handler.state, 'goaway');
  });
  
  test('should process MAX_PUSH_ID frame', () => {
    const handler = new HTTP3ProtocolHandler();
    const maxPushIdPayload = Buffer.from(JSON.stringify({ maxPushId: 100 }));
    
    let maxPushIdEmitted = false;
    
    handler.on('maxPushId', () => {
      maxPushIdEmitted = true;
    });
    
    const result = handler.processFrame(0, handler.frameTypes.MAX_PUSH_ID, maxPushIdPayload);
    
    assert.strictEqual(result.type, 'maxPushId');
    assert.strictEqual(maxPushIdEmitted, true);
  });
  
  test('should process CANCEL_PUSH frame', () => {
    const handler = new HTTP3ProtocolHandler();
    const cancelPushPayload = Buffer.from(JSON.stringify({ pushId: 5 }));
    
    let cancelPushEmitted = false;
    
    handler.on('cancelPush', () => {
      cancelPushEmitted = true;
    });
    
    const result = handler.processFrame(0, handler.frameTypes.CANCEL_PUSH, cancelPushPayload);
    
    assert.strictEqual(result.type, 'cancelPush');
    assert.strictEqual(cancelPushEmitted, true);
  });

  // Global cleanup after all tests
  afterEach(async () => {
    await cleanupTestResources();
  });
});