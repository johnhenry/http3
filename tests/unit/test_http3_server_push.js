/**
 * HTTP/3 Server Push Service Tests
 */

import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert';
import { HTTP3ServerPushService } from '../../src/services/http3_server_push.js';
import { EventEmitter } from 'events';

describe('HTTP3ServerPushService', () => {
  const createdServices = [];

  // Helper to create and track services
  function createService(options) {
    const service = new HTTP3ServerPushService(options);
    createdServices.push(service);
    return service;
  }

  afterEach(() => {
    // Close all services created in tests
    for (const service of createdServices) {
      try {
        service.close();
      } catch (error) {
        // Ignore errors during cleanup
      }
    }
    createdServices.length = 0; // Clear array
  });

  it('should initialize with default options', () => {
    const service = createService();

    assert.strictEqual(service.pushEnabled, true);
    assert.strictEqual(service.maxPushPromises, 100);
    assert.strictEqual(service.pushTimeout, 30000);
    assert.strictEqual(service.nextPushId, 0);
    assert.ok(service.pushPromises instanceof Map);
    assert.ok(service.pushStreams instanceof Map);
  });

  it('should initialize with custom options', () => {
    const options = {
      pushEnabled: false,
      maxPushPromises: 50,
      pushTimeout: 15000,
      maxPushPerRequest: 5
    };

    const service = createService(options);

    assert.strictEqual(service.pushEnabled, false);
    assert.strictEqual(service.maxPushPromises, 50);
    assert.strictEqual(service.pushTimeout, 15000);
    assert.strictEqual(service.pushPolicies.maxPushPerRequest, 5);
  });

  it('should initialize with session and control stream', () => {
    const service = createService();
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

  it('should create push promise', async () => {
    const service = createService();
    const mockSession = new EventEmitter();
    const mockControlStream = new EventEmitter();

    service.initialize(mockSession, mockControlStream);

    const requestHeaders = {
      ':method': 'GET',
      ':path': '/style.css',
      ':scheme': 'https',
      ':authority': 'example.com'
    };

    let pushPromiseCreated = false;
    service.on('pushPromiseCreated', (pushPromise) => {
      pushPromiseCreated = true;
      assert.strictEqual(pushPromise.id, 0);
      assert.strictEqual(pushPromise.originStreamId, 4);
      assert.strictEqual(pushPromise.state, 'promised');
    });

    const pushPromise = await service.createPushPromise(4, requestHeaders);

    assert.ok(pushPromiseCreated);
    assert.strictEqual(pushPromise.id, 0);
    assert.strictEqual(pushPromise.state, 'promised');
    assert.ok(service.pushPromises.has(0));
  });

  it('should reject push promise when push disabled', async () => {
    const service = createService({ pushEnabled: false });

    const requestHeaders = {
      ':method': 'GET',
      ':path': '/style.css',
      ':scheme': 'https',
      ':authority': 'example.com'
    };

    await assert.rejects(
      () => service.createPushPromise(4, requestHeaders),
      /Server push is disabled/
    );
  });

  it('should reject push promise when limit exceeded', async () => {
    const service = createService({ maxPushPromises: 1 });
    const mockSession = new EventEmitter();
    const mockControlStream = new EventEmitter();

    service.initialize(mockSession, mockControlStream);

    // Fill up the push promises
    service.pushPromises.set(0, { id: 0 });

    const requestHeaders = {
      ':method': 'GET',
      ':path': '/style.css',
      ':scheme': 'https',
      ':authority': 'example.com'
    };

    await assert.rejects(
      () => service.createPushPromise(4, requestHeaders),
      /Maximum push promises exceeded/
    );
  });

  it('should validate push request headers', async () => {
    const service = createService();
    const mockSession = new EventEmitter();
    const mockControlStream = new EventEmitter();

    service.initialize(mockSession, mockControlStream);

    // Missing required headers
    await assert.rejects(
      () => service.createPushPromise(4, {}),
      /Missing required header/
    );

    // Non-GET method
    await assert.rejects(
      () => service.createPushPromise(4, {
        ':method': 'POST',
        ':path': '/api',
        ':scheme': 'https',
        ':authority': 'example.com'
      }),
      /Only GET requests can be pushed/
    );
  });

  it('should create push stream', async () => {
    const service = createService();
    const mockSession = new EventEmitter();
    const mockControlStream = new EventEmitter();

    service.initialize(mockSession, mockControlStream);

    // First create a push promise
    const requestHeaders = {
      ':method': 'GET',
      ':path': '/style.css',
      ':scheme': 'https',
      ':authority': 'example.com'
    };

    const pushPromise = await service.createPushPromise(4, requestHeaders);

    let pushStreamCreated = false;
    service.on('pushStreamCreated', (streamId, pushResponse) => {
      pushStreamCreated = true;
      assert.strictEqual(typeof streamId, 'number');
      assert.ok(pushResponse);
      assert.ok(pushResponse.isPushStream);
    });

    const pushResponse = await service.createPushStream(pushPromise.id);

    assert.ok(pushStreamCreated);
    assert.ok(pushResponse.isPushStream);
    assert.strictEqual(pushPromise.state, 'active');
  });

  it('should push resource', async () => {
    const service = createService();
    const mockSession = new EventEmitter();
    const mockControlStream = new EventEmitter();

    service.initialize(mockSession, mockControlStream);

    let pushPromiseCreated = false;
    service.on('pushPromiseCreated', () => {
      pushPromiseCreated = true;
    });

    let pushStreamCreated = false;
    service.on('pushStreamCreated', () => {
      pushStreamCreated = true;
    });

    const pushResponse = await service.pushResource(4, '/style.css', {
      scheme: 'https',
      authority: 'example.com'
    });

    assert.ok(pushPromiseCreated);
    assert.ok(pushStreamCreated);
    assert.ok(pushResponse);
    assert.ok(pushResponse.isPushStream);
  });

  it('should reject non-pushable resources', async () => {
    const service = createService();
    const mockSession = new EventEmitter();
    mockSession.remoteAddress = { address: 'example.com', port: 443 };
    const mockControlStream = new EventEmitter();

    service.initialize(mockSession, mockControlStream);

    await assert.rejects(
      () => service.pushResource(4, '/api/data.json'),
      /Resource \/api\/data\.json cannot be pushed/
    );
  });

  it('should cancel push promise', async () => {
    const service = createService();
    const mockSession = new EventEmitter();
    const mockControlStream = new EventEmitter();

    service.initialize(mockSession, mockControlStream);

    // Create push promise first
    const requestHeaders = {
      ':method': 'GET',
      ':path': '/style.css',
      ':scheme': 'https',
      ':authority': 'example.com'
    };

    const pushPromise = await service.createPushPromise(4, requestHeaders);

    let pushPromiseCancelled = false;
    service.on('pushPromiseCancelled', (pushId, reason) => {
      pushPromiseCancelled = true;
      assert.strictEqual(pushId, pushPromise.id);
      assert.strictEqual(reason, 'SERVER_CANCELLED');
    });

    const cancelled = await service.cancelPushPromise(pushPromise.id);

    assert.ok(cancelled);
    assert.ok(pushPromiseCancelled);
    assert.strictEqual(pushPromise.state, 'cancelled');
  });

  it('should handle MAX_PUSH_ID frame', () => {
    const service = createService();

    // Create some push promises
    service.pushPromises.set(1, { id: 1 });
    service.pushPromises.set(5, { id: 5 });
    service.pushPromises.set(10, { id: 10 });

    let maxPushIdUpdated = false;
    service.on('maxPushIdUpdated', (maxPushId) => {
      maxPushIdUpdated = true;
      assert.strictEqual(maxPushId, 7);
    });

    service._handleMaxPushId(7);

    assert.ok(maxPushIdUpdated);
    // Push promises with ID > 7 should be cancelled
    assert.ok(service.pushPromises.has(1));
    assert.ok(service.pushPromises.has(5));
    // Promise 10 should be cancelled (async)
  });

  it('should check if resource can be pushed', () => {
    const service = createService();

    const validHeaders = {
      ':method': 'GET',
      ':path': '/style.css',
      ':scheme': 'https',
      ':authority': 'example.com'
    };

    assert.strictEqual(service._canPushResource('/style.css', validHeaders), true);
    assert.strictEqual(service._canPushResource('/script.js', validHeaders), true);
    assert.strictEqual(service._canPushResource('', validHeaders), false);
    assert.strictEqual(service._canPushResource('/data.txt', validHeaders), false);
  });

  it('should guess content type from path', () => {
    const service = createService();

    assert.strictEqual(service._guessContentType('/style.css'), 'text/css');
    assert.strictEqual(service._guessContentType('/script.js'), 'application/javascript');
    assert.strictEqual(service._guessContentType('/image.png'), 'image/png');
    assert.strictEqual(service._guessContentType('/font.woff2'), 'font/woff2');
    assert.strictEqual(service._guessContentType('/unknown.xyz'), 'application/octet-stream');
  });

  it('should enable/disable push', () => {
    const service = createService();

    let pushEnabledChanged = false;
    service.on('pushEnabledChanged', (enabled) => {
      pushEnabledChanged = true;
      assert.strictEqual(enabled, false);
    });

    service.setPushEnabled(false);

    assert.ok(pushEnabledChanged);
    assert.strictEqual(service.pushEnabled, false);
  });

  it('should get statistics', () => {
    const service = createService();
    const stats = service.getStats();

    assert.strictEqual(typeof stats.pushPromisesCreated, 'number');
    assert.strictEqual(typeof stats.pushStreamsSent, 'number');
    assert.strictEqual(typeof stats.pushPromisesCancelled, 'number');
    assert.strictEqual(typeof stats.pushEnabled, 'boolean');
    assert.strictEqual(typeof stats.activePushPromises, 'number');
    assert.strictEqual(typeof stats.activePushStreams, 'number');
  });

  it('should get active push promises info', async () => {
    const service = createService();
    const mockSession = new EventEmitter();
    const mockControlStream = new EventEmitter();

    service.initialize(mockSession, mockControlStream);

    const requestHeaders = {
      ':method': 'GET',
      ':path': '/style.css',
      ':scheme': 'https',
      ':authority': 'example.com'
    };

    await service.createPushPromise(4, requestHeaders);

    const activePushPromises = service.getActivePushPromises();
    assert.strictEqual(activePushPromises.length, 1);
    assert.strictEqual(activePushPromises[0].id, 0);
    assert.strictEqual(activePushPromises[0].path, '/style.css');
    assert.strictEqual(activePushPromises[0].state, 'promised');
  });

  it('should handle push timeout', (t, done) => {
    const service = createService({ pushTimeout: 100 });
    const mockSession = new EventEmitter();
    const mockControlStream = new EventEmitter();

    service.initialize(mockSession, mockControlStream);

    const requestHeaders = {
      ':method': 'GET',
      ':path': '/style.css',
      ':scheme': 'https',
      ':authority': 'example.com'
    };

    service.on('pushPromiseCancelled', (pushId, reason) => {
      assert.strictEqual(pushId, 0);
      assert.strictEqual(reason, 'TIMEOUT');
      // Clean up service
      service.close();
      done();
    });

    service.createPushPromise(4, requestHeaders).catch(() => {
      // Ignore the error, we're testing the timeout
    });
  });

  it('should close service', async () => {
    const service = createService();
    const mockSession = new EventEmitter();
    const mockControlStream = new EventEmitter();

    service.initialize(mockSession, mockControlStream);

    // Create a push promise
    const requestHeaders = {
      ':method': 'GET',
      ':path': '/style.css',
      ':scheme': 'https',
      ':authority': 'example.com'
    };

    await service.createPushPromise(4, requestHeaders);

    let closed = false;
    service.on('closed', () => {
      closed = true;
    });

    service.close();

    assert.ok(closed);
    assert.strictEqual(service.pushPromises.size, 0);
    assert.strictEqual(service.pushStreams.size, 0);
  });
});