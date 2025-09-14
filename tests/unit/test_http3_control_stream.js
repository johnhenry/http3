/**
 * HTTP/3 Control Stream Service Tests
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { HTTP3ControlStreamService } from '../../src/services/http3_control_stream.js';
import { EventEmitter } from 'events';

describe('HTTP3ControlStreamService', () => {
  it('should initialize with default options', () => {
    const service = new HTTP3ControlStreamService();

    assert.strictEqual(service.isServer, false);
    assert.strictEqual(service.state, 'idle');
    assert.strictEqual(service.settingsSent, false);
    assert.strictEqual(service.settingsReceived, false);
    assert.ok(service.localSettings);
    assert.ok(service.errorCodes);
  });

  it('should initialize with custom options', () => {
    const options = {
      isServer: true,
      settings: {
        maxFieldSectionSize: 32768,
        qpackMaxTableCapacity: 8192
      }
    };

    const service = new HTTP3ControlStreamService(options);

    assert.strictEqual(service.isServer, true);
    assert.strictEqual(service.localSettings.maxFieldSectionSize, 32768);
    assert.strictEqual(service.localSettings.qpackMaxTableCapacity, 8192);
  });

  it('should initialize for server', async () => {
    const service = new HTTP3ControlStreamService({ isServer: true });
    const mockSession = new EventEmitter();

    let controlStreamCreated = false;
    service.on('controlStreamCreated', (direction, streamId) => {
      controlStreamCreated = true;
      assert.strictEqual(direction, 'outbound');
      assert.strictEqual(streamId, 2); // Server control stream ID
    });

    await service.initialize(mockSession);

    assert.strictEqual(service.state, 'ready');
    assert.ok(controlStreamCreated);
  });

  it('should initialize for client', async () => {
    const service = new HTTP3ControlStreamService({ isServer: false });
    const mockSession = new EventEmitter();

    let controlStreamCreated = false;
    service.on('controlStreamCreated', (direction, streamId) => {
      controlStreamCreated = true;
      assert.strictEqual(direction, 'outbound');
      assert.strictEqual(streamId, 3); // Client control stream ID
    });

    await service.initialize(mockSession);

    assert.strictEqual(service.state, 'ready');
    assert.ok(controlStreamCreated);
  });

  it('should handle incoming control stream', () => {
    const service = new HTTP3ControlStreamService();
    const mockStream = new EventEmitter();
    mockStream.id = 4;

    let streamCreated = false;
    service.on('controlStreamCreated', (direction, streamId) => {
      streamCreated = true;
      assert.strictEqual(direction, 'inbound');
      assert.strictEqual(streamId, 4);
    });

    service.handleIncomingControlStream(mockStream);

    assert.ok(streamCreated);
    assert.strictEqual(service.remoteControlStream, mockStream);
  });

  it('should send GOAWAY frame', async () => {
    const service = new HTTP3ControlStreamService({ isServer: true });
    service.controlStream = {
      write: (data) => {
        assert.ok(data instanceof Buffer);
        assert.ok(data.length > 0);
      }
    };

    let goAwaySent = false;
    service.on('goAwaySent', (streamId, errorCode) => {
      goAwaySent = true;
      assert.strictEqual(streamId, 123);
      assert.strictEqual(errorCode, service.errorCodes.HTTP3_NO_ERROR);
    });

    await service.sendGoAway(123);

    assert.ok(goAwaySent);
    assert.strictEqual(service.state, 'closing');
  });

  it('should send MAX_PUSH_ID frame', async () => {
    const service = new HTTP3ControlStreamService({ isServer: true });
    service.controlStream = {
      write: (data) => {
        assert.ok(data instanceof Buffer);
      }
    };

    let maxPushIdSent = false;
    service.on('maxPushIdSent', (maxPushId) => {
      maxPushIdSent = true;
      assert.strictEqual(maxPushId, 42);
    });

    await service.sendMaxPushId(42);

    assert.ok(maxPushIdSent);
  });

  it('should update settings', async () => {
    const service = new HTTP3ControlStreamService();
    const newSettings = {
      maxFieldSectionSize: 32768,
      qpackMaxTableCapacity: 8192
    };

    let settingsUpdated = false;
    service.on('settingsUpdated', (settings) => {
      settingsUpdated = true;
      assert.strictEqual(settings.maxFieldSectionSize, 32768);
      assert.strictEqual(settings.qpackMaxTableCapacity, 8192);
    });

    await service.updateSettings(newSettings);

    assert.ok(settingsUpdated);
    assert.strictEqual(service.localSettings.maxFieldSectionSize, 32768);
  });

  it('should validate settings', () => {
    const service = new HTTP3ControlStreamService();

    // Valid settings should not throw
    assert.doesNotThrow(() => {
      service._validateSettings({
        maxFieldSectionSize: 16384,
        qpackMaxTableCapacity: 4096
      });
    });

    // Invalid settings should throw
    assert.throws(() => {
      service._validateSettings({
        maxFieldSectionSize: -1
      });
    });

    assert.throws(() => {
      service._validateSettings({
        maxFieldSectionSize: 'invalid'
      });
    });
  });

  it('should create and parse SETTINGS frame', () => {
    const service = new HTTP3ControlStreamService();
    const settings = {
      maxFieldSectionSize: 16384,
      qpackMaxTableCapacity: 4096,
      qpackBlockedStreams: 100
    };

    const frame = service._createSettingsFrame(settings);
    assert.ok(frame instanceof Buffer);
    assert.ok(frame.length > 0);

    // Parse the frame back
    const parsed = service._parseFrame(frame);
    assert.strictEqual(parsed.type, service.controlFrameTypes.SETTINGS);

    const parsedSettings = service._parseSettingsFrame(parsed.payload);
    assert.strictEqual(parsedSettings.maxFieldSectionSize, 16384);
    assert.strictEqual(parsedSettings.qpackMaxTableCapacity, 4096);
  });

  it('should create and parse GOAWAY frame', () => {
    const service = new HTTP3ControlStreamService();
    const streamId = 123;
    const errorCode = service.errorCodes.HTTP3_INTERNAL_ERROR;

    const frame = service._createGoAwayFrame(streamId, errorCode);
    assert.ok(frame instanceof Buffer);

    const parsed = service._parseFrame(frame);
    assert.strictEqual(parsed.type, service.controlFrameTypes.GOAWAY);

    const { streamId: parsedStreamId, errorCode: parsedErrorCode } =
      service._parseGoAwayFrame(parsed.payload);
    assert.strictEqual(parsedStreamId, streamId);
    assert.strictEqual(parsedErrorCode, errorCode);
  });

  it('should get statistics', () => {
    const service = new HTTP3ControlStreamService({ isServer: true });
    const stats = service.stats;

    assert.strictEqual(typeof stats.state, 'string');
    assert.strictEqual(typeof stats.isServer, 'boolean');
    assert.strictEqual(typeof stats.settingsSent, 'boolean');
    assert.strictEqual(typeof stats.settingsReceived, 'boolean');
    assert.ok(stats.localSettings);
    assert.ok(stats.remoteSettings);
  });

  it('should close service', () => {
    const service = new HTTP3ControlStreamService();
    service.controlStream = { destroy: () => {} };
    service.remoteControlStream = { destroy: () => {} };

    let closed = false;
    service.on('closed', () => {
      closed = true;
    });

    service.close();

    assert.ok(closed);
    assert.strictEqual(service.state, 'closed');
    assert.strictEqual(service.controlStream, null);
    assert.strictEqual(service.remoteControlStream, null);
  });

  it('should handle control stream data processing', () => {
    const service = new HTTP3ControlStreamService();

    // Mock a SETTINGS frame
    const settingsFrame = service._createSettingsFrame({
      maxFieldSectionSize: 32768
    });

    let settingsReceived = false;
    service.on('settingsReceived', (settings) => {
      settingsReceived = true;
      assert.strictEqual(settings.maxFieldSectionSize, 32768);
    });

    service._processControlStreamData(settingsFrame);

    assert.ok(settingsReceived);
  });

  it('should handle unknown control frame types', () => {
    const service = new HTTP3ControlStreamService();

    // Create frame with unknown type
    const unknownFrame = Buffer.alloc(5);
    unknownFrame.writeUInt8(0xFF, 0); // Unknown frame type
    unknownFrame.writeUInt32BE(0, 1); // Length 0

    let unknownFrameReceived = false;
    service.on('unknownControlFrame', (type, payload) => {
      unknownFrameReceived = true;
      assert.strictEqual(type, 0xFF);
    });

    service._processControlStreamData(unknownFrame);

    assert.ok(unknownFrameReceived);
  });
});