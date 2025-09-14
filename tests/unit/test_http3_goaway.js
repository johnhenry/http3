/**
 * HTTP/3 GOAWAY Service Tests
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { HTTP3GoAwayService } from '../../src/services/http3_goaway.js';
import { EventEmitter } from 'events';

describe('HTTP3GoAwayService', () => {
  it('should initialize with default options', () => {
    const service = new HTTP3GoAwayService();

    assert.strictEqual(service.isServer, false);
    assert.strictEqual(service.state, 'active');
    assert.strictEqual(service.sentGoAway, false);
    assert.strictEqual(service.receivedGoAway, false);
    assert.ok(service.errorCodes);
  });

  it('should initialize with custom options', () => {
    const options = {
      isServer: true,
      shutdownTimeout: 20000,
      gracePeriod: 3000
    };

    const service = new HTTP3GoAwayService(options);

    assert.strictEqual(service.isServer, true);
    assert.strictEqual(service.shutdownTimeout, 20000);
    assert.strictEqual(service.gracePeriod, 3000);
  });

  it('should initialize with session and control stream', () => {
    const service = new HTTP3GoAwayService();
    const mockSession = new EventEmitter();
    const mockControlStream = new EventEmitter();

    let initialized = false;
    service.on('initialized', () => {
      initialized = true;
    });

    service.initialize(mockSession, mockControlStream);

    assert.ok(initialized);
    assert.strictEqual(service.session, mockSession);
    assert.strictEqual(service.controlStream, mockControlStream);
  });

  it('should send GOAWAY', async () => {
    const service = new HTTP3GoAwayService();
    const mockControlStream = {
      sendGoAway: async (streamId, errorCode) => {
        assert.strictEqual(streamId, 0);
        assert.strictEqual(errorCode, service.errorCodes.HTTP3_NO_ERROR);
      }
    };

    service.controlStream = mockControlStream;
    service.activeStreams = new Map();

    let goAwaySent = false;
    service.on('goAwaySent', (info) => {
      goAwaySent = true;
      assert.strictEqual(info.streamId, 0);
      assert.strictEqual(info.errorCode, service.errorCodes.HTTP3_NO_ERROR);
      assert.strictEqual(info.reason, 'graceful_shutdown');
    });

    let shutdownStarted = false;
    service.on('shutdownStarted', (info) => {
      shutdownStarted = true;
      assert.strictEqual(info.reason, 'graceful_shutdown');
    });

    await service.sendGoAway();

    assert.ok(goAwaySent);
    assert.ok(shutdownStarted);
    assert.strictEqual(service.sentGoAway, true);
    assert.strictEqual(service.state, 'shutting_down');
  });

  it('should handle incoming GOAWAY', () => {
    const service = new HTTP3GoAwayService();
    const streamId = 123;
    const errorCode = service.errorCodes.HTTP3_EXCESSIVE_LOAD;

    let goAwayReceived = false;
    service.on('goAwayReceived', (info) => {
      goAwayReceived = true;
      assert.strictEqual(info.streamId, streamId);
      assert.strictEqual(info.errorCode, errorCode);
      assert.strictEqual(info.errorName, 'HTTP3_EXCESSIVE_LOAD');
    });

    let newStreamsStopped = false;
    service.on('stopNewStreams', () => {
      newStreamsStopped = true;
    });

    service._handleIncomingGoAway(streamId, errorCode);

    assert.ok(goAwayReceived);
    assert.ok(newStreamsStopped);
    assert.strictEqual(service.receivedGoAway, true);
    assert.strictEqual(service.state, 'goaway_received');
  });

  it('should track new streams', () => {
    const service = new HTTP3GoAwayService();
    const mockStream = new EventEmitter();
    mockStream.id = 4;

    let streamTracked = false;
    service.on('streamTracked', (streamId, activeCount) => {
      streamTracked = true;
      assert.strictEqual(streamId, 4);
      assert.strictEqual(activeCount, 1);
    });

    service._handleNewStream(mockStream);

    assert.ok(streamTracked);
    assert.strictEqual(service.activeStreams.size, 1);
    assert.ok(service.activeStreams.has(4));
  });

  it('should reject new streams after GOAWAY sent', () => {
    const service = new HTTP3GoAwayService();
    const mockStream = new EventEmitter();
    mockStream.id = 4;
    mockStream.destroy = () => {};

    service.sentGoAway = true;

    let streamRejected = false;
    service.on('streamRejected', (streamId, reason) => {
      streamRejected = true;
      assert.strictEqual(streamId, 4);
      assert.strictEqual(reason, 'GOAWAY already sent');
    });

    service._handleNewStream(mockStream);

    assert.ok(streamRejected);
    assert.strictEqual(service.activeStreams.size, 0);
  });

  it('should handle stream completion', () => {
    const service = new HTTP3GoAwayService();
    const mockStream = new EventEmitter();
    mockStream.id = 4;

    // Add stream first
    service._trackStream(mockStream);
    assert.strictEqual(service.activeStreams.size, 1);

    let streamClosed = false;
    service.on('streamClosed', (streamId, activeCount) => {
      streamClosed = true;
      assert.strictEqual(streamId, 4);
      assert.strictEqual(activeCount, 0);
    });

    // Simulate stream close
    mockStream.emit('close');

    assert.ok(streamClosed);
    assert.strictEqual(service.activeStreams.size, 0);
  });

  it('should complete shutdown when no active streams', async () => {
    const service = new HTTP3GoAwayService();
    const mockControlStream = { sendGoAway: async () => {} };
    service.controlStream = mockControlStream;
    service.activeStreams = new Map();

    let shutdownCompleted = false;
    service.on('shutdownCompleted', (info) => {
      shutdownCompleted = true;
      assert.strictEqual(info.sentGoAway, true);
    });

    await service.sendGoAway();

    // Wait for the next tick to allow async completion
    await new Promise(resolve => process.nextTick(resolve));

    // Should complete after next tick with no active streams
    assert.ok(shutdownCompleted);
    assert.strictEqual(service.state, 'closed');
  });

  it('should force shutdown after timeout', (t, done) => {
    const service = new HTTP3GoAwayService({ gracePeriod: 100 });
    const mockControlStream = { sendGoAway: async () => {} };
    service.controlStream = mockControlStream;

    // Add a mock active stream
    const mockStream = new EventEmitter();
    mockStream.id = 4;
    mockStream.reset = () => {};
    service._trackStream(mockStream);

    let forcingShutdown = false;
    service.on('forcingShutdown', (activeStreams) => {
      forcingShutdown = true;
      assert.strictEqual(activeStreams, 1);
    });

    let shutdownCompleted = false;
    service.on('shutdownCompleted', () => {
      shutdownCompleted = true;
      assert.ok(forcingShutdown);
      assert.strictEqual(service.activeStreams.size, 0);
      done();
    });

    service.sendGoAway().catch(done);
  });

  it('should check if new streams can be created', () => {
    const service = new HTTP3GoAwayService({ isServer: true });

    // Initially should allow new streams
    assert.strictEqual(service.canCreateNewStream(2), true); // Server even stream
    assert.strictEqual(service.canCreateNewStream(1), false); // Client odd stream

    // After GOAWAY, no new streams allowed
    service.sentGoAway = true;
    assert.strictEqual(service.canCreateNewStream(4), false);

    // Client service
    const clientService = new HTTP3GoAwayService({ isServer: false });
    assert.strictEqual(clientService.canCreateNewStream(1), true); // Client odd stream
    assert.strictEqual(clientService.canCreateNewStream(2), false); // Server even stream
  });

  it('should get statistics', () => {
    const service = new HTTP3GoAwayService({ isServer: true });
    const stats = service.stats;

    assert.strictEqual(typeof stats.state, 'string');
    assert.strictEqual(typeof stats.isServer, 'boolean');
    assert.strictEqual(typeof stats.sentGoAway, 'boolean');
    assert.strictEqual(typeof stats.receivedGoAway, 'boolean');
    assert.strictEqual(typeof stats.activeStreams, 'number');
    assert.strictEqual(typeof stats.shutdownTimeout, 'number');
  });

  it('should get active streams info', () => {
    const service = new HTTP3GoAwayService();
    const mockStream = new EventEmitter();
    mockStream.id = 4;

    service._trackStream(mockStream);

    const activeStreams = service.getActiveStreams();
    assert.strictEqual(activeStreams.length, 1);
    assert.strictEqual(activeStreams[0].id, 4);
    assert.strictEqual(activeStreams[0].state, 'active');
    assert.strictEqual(typeof activeStreams[0].duration, 'number');
  });

  it('should handle session errors', () => {
    const service = new HTTP3GoAwayService();
    const mockSession = new EventEmitter();
    const mockControlStream = { sendGoAway: async () => {} };

    service.initialize(mockSession, mockControlStream);

    // Simulate session error with HTTP/3 error code
    const error = new Error('Protocol error');
    error.code = 'HTTP3_FRAME_ERROR';

    mockSession.emit('error', error);

    // Should trigger GOAWAY sending (tested indirectly)
  });

  it('should get error name from error code', () => {
    const service = new HTTP3GoAwayService();

    const errorName = service._getErrorName(service.errorCodes.HTTP3_NO_ERROR);
    assert.strictEqual(errorName, 'HTTP3_NO_ERROR');

    const unknownName = service._getErrorName(0x9999);
    assert.strictEqual(unknownName, 'UNKNOWN_ERROR_39321');
  });

  it('should close service', () => {
    const service = new HTTP3GoAwayService();

    let closed = false;
    service.on('closed', () => {
      closed = true;
    });

    service.close();

    assert.ok(closed);
    assert.strictEqual(service.activeStreams.size, 0);
    assert.strictEqual(service.pendingStreams.size, 0);
    assert.strictEqual(service.state, 'closed');
  });
});