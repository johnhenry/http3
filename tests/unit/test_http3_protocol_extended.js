import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert';
import { cleanupTestResources } from '../test_helper.js';
import { HTTP3ProtocolHandler } from '../../src/services/http3_protocol.js';

describe('HTTP3ProtocolHandler Extended Coverage Tests', () => {
  
  test('should create DATA frame correctly', () => {
    const handler = new HTTP3ProtocolHandler();
    const data = Buffer.from('Hello World');
    
    const frame = handler.createDataFrame(1, data);
    
    assert.ok(Buffer.isBuffer(frame), 'Should return a Buffer');
    assert.ok(frame.length > 0, 'Should have content');
    
    // Verify frame structure - simplified encoding format
    assert.strictEqual(frame[0], handler.frameTypes.DATA, 'Should have DATA frame type');
  });
  
  test('should create HEADERS frame correctly', () => {
    const handler = new HTTP3ProtocolHandler();
    const headers = {
      ':method': 'GET',
      ':path': '/test'
    };
    
    const frame = handler.createHeadersFrame(2, headers);
    
    assert.ok(Buffer.isBuffer(frame), 'Should return a Buffer');
    assert.ok(frame.length > 0, 'Should have content');
    assert.strictEqual(frame[0], handler.frameTypes.HEADERS, 'Should have HEADERS frame type');
  });
  
  test('should create SETTINGS frame correctly', () => {
    const handler = new HTTP3ProtocolHandler();
    const customSettings = {
      maxHeaderListSize: 32768,
      maxTableCapacity: 8192
    };
    
    const frame = handler.createSettingsFrame(customSettings);
    
    assert.ok(Buffer.isBuffer(frame), 'Should return a Buffer');
    assert.ok(frame.length > 0, 'Should have content');
    assert.strictEqual(frame[0], handler.frameTypes.SETTINGS, 'Should have SETTINGS frame type');
  });
  
  test('should create SETTINGS frame with default settings', () => {
    const handler = new HTTP3ProtocolHandler();
    
    const frame = handler.createSettingsFrame(); // No parameters - should use defaults
    
    assert.ok(Buffer.isBuffer(frame), 'Should return a Buffer');
    assert.ok(frame.length > 0, 'Should have content');
    assert.strictEqual(frame[0], handler.frameTypes.SETTINGS, 'Should have SETTINGS frame type');
  });
  
  test('should create generic frame correctly', () => {
    const handler = new HTTP3ProtocolHandler();
    const payload = Buffer.from('test payload');
    
    const frame = handler.createFrame(handler.frameTypes.DATA, 3, payload);
    
    assert.ok(Buffer.isBuffer(frame), 'Should return a Buffer');
    assert.strictEqual(frame[0], handler.frameTypes.DATA, 'Should have correct frame type');
  });
  
  test('should create frame with null payload', () => {
    const handler = new HTTP3ProtocolHandler();
    
    const frame = handler.createFrame(handler.frameTypes.SETTINGS, 0, null);
    
    assert.ok(Buffer.isBuffer(frame), 'Should return a Buffer');
    assert.strictEqual(frame[0], handler.frameTypes.SETTINGS, 'Should have SETTINGS frame type');
  });
  
  test('should decode headers with empty payload', () => {
    const handler = new HTTP3ProtocolHandler();
    const emptyPayload = Buffer.alloc(0);
    
    const headers = handler._decodeHeaders(emptyPayload);
    
    assert.deepStrictEqual(headers, {}, 'Should return empty object for empty payload');
  });
  
  test('should decode headers with simple format fallback', () => {
    const handler = new HTTP3ProtocolHandler();
    const simpleHeaders = 'Host: example.com\r\nContent-Type: text/html\r\n';
    const payload = Buffer.from(simpleHeaders);
    
    const headers = handler._decodeHeaders(payload);
    
    assert.strictEqual(headers.host, 'example.com', 'Should parse host header');
    assert.strictEqual(headers['content-type'], 'text/html', 'Should parse content-type header');
  });
  
  test('should parse simple headers with malformed lines', () => {
    const handler = new HTTP3ProtocolHandler();
    const malformedHeaders = 'ValidHeader: value\r\nInvalidLine\r\nAnother: header\r\n';
    const payload = Buffer.from(malformedHeaders);
    
    const headers = handler._parseSimpleHeaders(payload);
    
    assert.strictEqual(headers.validheader, 'value', 'Should parse valid header');
    assert.strictEqual(headers.another, 'header', 'Should parse another valid header');
    assert.strictEqual(headers.invalidline, undefined, 'Should skip malformed lines');
  });
  
  test('should parse simple headers with colon at beginning', () => {
    const handler = new HTTP3ProtocolHandler();
    const edgeCaseHeaders = ':invalidheader: value\r\nValid: header\r\n';
    const payload = Buffer.from(edgeCaseHeaders);
    
    const headers = handler._parseSimpleHeaders(payload);
    
    assert.strictEqual(headers.valid, 'header', 'Should parse valid header');
    assert.strictEqual(headers[':invalidheader'], undefined, 'Should skip headers with colon at position 0');
  });
  
  test('should encode headers correctly', () => {
    const handler = new HTTP3ProtocolHandler();
    const headers = {
      ':method': 'POST',
      ':path': '/api/test',
      'content-type': 'application/json'
    };
    
    const encoded = handler._encodeHeaders(headers);
    
    assert.ok(Buffer.isBuffer(encoded), 'Should return a Buffer');
    
    // Verify it can be decoded back
    const decoded = JSON.parse(encoded.toString('utf8'));
    assert.deepStrictEqual(decoded, headers, 'Should encode/decode correctly');
  });
  
  test('should decode settings with correct format', () => {
    const handler = new HTTP3ProtocolHandler();
    
    // Create valid settings payload: 2 settings * 8 bytes each
    const settingsBuffer = Buffer.alloc(24); // 3 settings
    
    // Setting 1: maxHeaderListSize (0x01) = 16384
    settingsBuffer.writeUInt32BE(0x01, 0);
    settingsBuffer.writeUInt32BE(16384, 4);
    
    // Setting 2: maxTableCapacity (0x02) = 4096
    settingsBuffer.writeUInt32BE(0x02, 8);
    settingsBuffer.writeUInt32BE(4096, 12);
    
    // Setting 3: blockedStreams (0x03) = 100
    settingsBuffer.writeUInt32BE(0x03, 16);
    settingsBuffer.writeUInt32BE(100, 20);
    
    const settings = handler._decodeSettings(settingsBuffer);
    
    assert.strictEqual(settings.maxHeaderListSize, 16384);
    assert.strictEqual(settings.maxTableCapacity, 4096);
    assert.strictEqual(settings.blockedStreams, 100);
  });
  
  test('should decode settings with unknown setting IDs', () => {
    const handler = new HTTP3ProtocolHandler();
    
    // Create settings with unknown ID
    const settingsBuffer = Buffer.alloc(8);
    settingsBuffer.writeUInt32BE(0xFF, 0); // Unknown ID
    settingsBuffer.writeUInt32BE(12345, 4); // Value
    
    const settings = handler._decodeSettings(settingsBuffer);
    
    assert.strictEqual(settings.unknown_255, 12345, 'Should handle unknown setting IDs');
  });
  
  test('should decode settings with partial data', () => {
    const handler = new HTTP3ProtocolHandler();
    
    // Create incomplete settings payload (less than 8 bytes)
    const settingsBuffer = Buffer.alloc(7);
    settingsBuffer.writeUInt32BE(0x01, 0);
    // Missing the value part (4 bytes)
    
    const settings = handler._decodeSettings(settingsBuffer);
    
    // Should not include the incomplete setting
    assert.strictEqual(Object.keys(settings).length, 0, 'Should skip incomplete settings');
  });
  
  test('should encode settings correctly', () => {
    const handler = new HTTP3ProtocolHandler();
    const settingsToEncode = {
      maxHeaderListSize: 32768,
      maxTableCapacity: 8192,
      blockedStreams: 200,
      unknownSetting: 12345 // Should be ignored
    };
    
    const encoded = handler._encodeSettings(settingsToEncode);
    
    assert.ok(Buffer.isBuffer(encoded), 'Should return a Buffer');
    assert.strictEqual(encoded.length, 24, 'Should have 3 settings * 8 bytes each');
    
    // Verify by decoding back
    const decoded = handler._decodeSettings(encoded);
    assert.strictEqual(decoded.maxHeaderListSize, 32768);
    assert.strictEqual(decoded.maxTableCapacity, 8192);
    assert.strictEqual(decoded.blockedStreams, 200);
    assert.strictEqual(decoded.unknownSetting, undefined, 'Should ignore unknown settings');
  });
  
  test('should decode PUSH_PROMISE frame payload correctly', () => {
    const handler = new HTTP3ProtocolHandler();
    
    // Create push promise payload: pushId (4 bytes) + encoded headers
    const headers = { ':method': 'GET', ':path': '/resource' };
    const headersBuffer = Buffer.from(JSON.stringify(headers), 'utf8');
    const pushIdBuffer = Buffer.alloc(4);
    pushIdBuffer.writeUInt32BE(42, 0);
    
    const payload = Buffer.concat([pushIdBuffer, headersBuffer]);
    
    const decoded = handler._decodePushPromise(payload);
    
    assert.strictEqual(decoded.pushId, 42, 'Should decode push ID correctly');
    assert.deepStrictEqual(decoded.headers, headers, 'Should decode headers correctly');
  });
  
  test('should decode GOAWAY frame payload correctly', () => {
    const handler = new HTTP3ProtocolHandler();
    
    // Create GOAWAY payload: streamId (4 bytes) + errorCode (4 bytes)
    const payload = Buffer.alloc(8);
    payload.writeUInt32BE(123, 0); // Stream ID
    payload.writeUInt32BE(456, 4); // Error code
    
    const decoded = handler._decodeGoAway(payload);
    
    assert.strictEqual(decoded.streamId, 123, 'Should decode stream ID correctly');
    assert.strictEqual(decoded.errorCode, 456, 'Should decode error code correctly');
  });
  
  test('should decode varint correctly', () => {
    const handler = new HTTP3ProtocolHandler();
    
    const buffer = Buffer.alloc(4);
    buffer.writeUInt32BE(12345, 0);
    
    const decoded = handler._decodeVarint(buffer);
    
    assert.strictEqual(decoded, 12345, 'Should decode varint correctly');
  });
  
  test('should handle varint with insufficient data', () => {
    const handler = new HTTP3ProtocolHandler();
    
    const shortBuffer = Buffer.alloc(2);
    shortBuffer.writeUInt16BE(123, 0);
    
    const decoded = handler._decodeVarint(shortBuffer);
    
    assert.strictEqual(decoded, 0, 'Should return 0 for insufficient data');
  });
  
  test('should encode frame with all components', () => {
    const handler = new HTTP3ProtocolHandler();
    const frame = {
      type: handler.frameTypes.DATA,
      streamId: 42,
      payload: Buffer.from('test data'),
      length: 9
    };
    
    const encoded = handler._encodeFrame(frame);
    
    assert.ok(Buffer.isBuffer(encoded), 'Should return a Buffer');
    assert.strictEqual(encoded[0], handler.frameTypes.DATA, 'Should have correct frame type');
    assert.ok(encoded.length > 9, 'Should be larger than just payload');
  });
  
  test('should encode frame without payload', () => {
    const handler = new HTTP3ProtocolHandler();
    const frame = {
      type: handler.frameTypes.SETTINGS,
      streamId: 0,
      payload: null,
      length: 0
    };
    
    const encoded = handler._encodeFrame(frame);
    
    assert.ok(Buffer.isBuffer(encoded), 'Should return a Buffer');
    assert.strictEqual(encoded[0], handler.frameTypes.SETTINGS, 'Should have SETTINGS frame type');
  });
  
  test('should update settings correctly', () => {
    const handler = new HTTP3ProtocolHandler();
    const initialMaxHeaderListSize = handler.settings.maxHeaderListSize;
    
    let settingsUpdateEmitted = false;
    let emittedSettings = null;
    
    handler.on('settingsUpdate', (settings) => {
      settingsUpdateEmitted = true;
      emittedSettings = settings;
    });
    
    const newSettings = {
      maxHeaderListSize: 65536,
      newSetting: 12345
    };
    
    handler.updateSettings(newSettings);
    
    assert.strictEqual(handler.settings.maxHeaderListSize, 65536, 'Should update existing setting');
    assert.strictEqual(handler.settings.newSetting, 12345, 'Should add new setting');
    assert.ok(settingsUpdateEmitted, 'Should emit settingsUpdate event');
    assert.deepStrictEqual(emittedSettings, handler.settings, 'Should emit updated settings');
  });
  
  test('should reset stream state correctly', () => {
    const handler = new HTTP3ProtocolHandler();
    
    // Add a stream state
    handler.streamStates.set(99, { state: 'open' });
    assert.ok(handler.streamStates.has(99), 'Stream should exist before reset');
    
    let streamResetEmitted = false;
    let emittedStreamId = null;
    
    handler.on('streamReset', (streamId) => {
      streamResetEmitted = true;
      emittedStreamId = streamId;
    });
    
    handler.resetStream(99);
    
    assert.strictEqual(handler.streamStates.has(99), false, 'Stream should be removed');
    assert.ok(streamResetEmitted, 'Should emit streamReset event');
    assert.strictEqual(emittedStreamId, 99, 'Should emit correct stream ID');
  });
  
  test('should provide comprehensive stats', () => {
    const handler = new HTTP3ProtocolHandler();
    
    // Add some stream states
    handler.streamStates.set(1, { state: 'open' });
    handler.streamStates.set(2, { state: 'closed' });
    handler.state = 'active';
    
    const stats = handler.stats;
    
    assert.strictEqual(stats.state, 'active', 'Should include handler state');
    assert.deepStrictEqual(stats.settings, handler.settings, 'Should include settings');
    assert.deepStrictEqual(stats.remoteSettings, handler.remoteSettings, 'Should include remote settings');
    assert.strictEqual(stats.activeStreams, 2, 'Should count active streams');
    assert.deepStrictEqual(stats.frameTypes, handler.frameTypes, 'Should include frame types');
  });
  
  test('should handle stream state transitions correctly', () => {
    const handler = new HTTP3ProtocolHandler();
    const payload = Buffer.from('data');
    
    // Process data on new stream (should transition idle -> open)
    handler.processFrame(100, handler.frameTypes.DATA, payload);
    
    const streamState = handler.streamStates.get(100);
    assert.strictEqual(streamState.state, 'open', 'Stream should transition to open state');
    assert.strictEqual(streamState.id, 100, 'Should store stream ID');
    assert.strictEqual(streamState.headersReceived, false, 'Should initialize headers flag');
    assert.strictEqual(streamState.dataReceived, false, 'Should initialize data flag');
    assert.strictEqual(streamState.endReceived, false, 'Should initialize end flag');
  });

  // Global cleanup after all tests
  afterEach(async () => {
    await cleanupTestResources();
  });
});