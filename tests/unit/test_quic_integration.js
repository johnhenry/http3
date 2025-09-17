import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert';
import { cleanupTestResources } from '../test_helper.js';
import { QuicIntegrationService } from '../../src/services/quic_integration.js';

describe('QuicIntegrationService Unit Tests', () => {
  
  test('should initialize with default options', () => {
    const service = new QuicIntegrationService();
    
    assert.ok(service);
    assert.ok(service.options);
    assert.strictEqual(typeof service.quicSupported, 'boolean');
  });
  
  test('should initialize with custom options', () => {
    const customOptions = {
      timeout: 30000,
      retries: 3
    };
    
    const service = new QuicIntegrationService(customOptions);
    
    assert.deepStrictEqual(service.options, customOptions);
  });
  
  test('should check QUIC support', () => {
    const service = new QuicIntegrationService();

    // QUIC support detection should return a boolean
    assert.strictEqual(typeof service.quicSupported, 'boolean');

    // With lazy loading, service.quic starts as null regardless of support detection
    assert.strictEqual(service.quic, null);

    // If QUIC is supported by flag detection but module loading fails, that's handled in getQuicModule()
  });
  
  test('should throw error when creating server socket without QUIC support', async () => {
    const service = new QuicIntegrationService();

    if (!service.quicSupported) {
      await assert.rejects(async () => {
        await service.createServerSocket();
      }, /QUIC not supported/);
    }
  });
  
  test('should throw error when creating client socket without QUIC support', async () => {
    const service = new QuicIntegrationService();

    if (!service.quicSupported) {
      await assert.rejects(async () => {
        await service.createClientSocket();
      }, /QUIC not supported/);
    }
  });
  
  test('should return capabilities', async () => {
    const service = new QuicIntegrationService();

    const capabilities = await service.getCapabilities();
    
    assert.ok(capabilities);
    assert.strictEqual(typeof capabilities.supported, 'boolean');
    assert.ok('features' in capabilities);
    assert.ok('connectionMigration' in capabilities.features);
    assert.ok('zeroRttData' in capabilities.features);
    assert.ok('serverPush' in capabilities.features);
    
    if (service.quicSupported) {
      assert.ok(capabilities.version);
    } else {
      assert.strictEqual(capabilities.version, null);
      assert.strictEqual(capabilities.features.connectionMigration, false);
      assert.strictEqual(capabilities.features.zeroRttData, false);
      assert.strictEqual(capabilities.features.serverPush, false);
    }
  });
  
  test('should handle QUIC version detection', async () => {
    const service = new QuicIntegrationService();

    const version = await service._getQuicVersion();

    if (service.quicSupported) {
      assert.ok(typeof version === 'string');
    } else {
      assert.strictEqual(version, null);
    }
  });
  
  test('should mock QUIC support for testing', async () => {
    const service = new QuicIntegrationService();

    // Mock QUIC support
    service.quicSupported = true;
    service.quic = {
      createQuicSocket: () => ({
        on: () => {},
        listen: () => {},
        close: () => {}
      }),
      constants: {
        QUIC_VERSION: '1.0'
      }
    };

    const capabilities = await service.getCapabilities();
    assert.strictEqual(capabilities.supported, true);
    assert.strictEqual(capabilities.version, '1.0');
    assert.strictEqual(capabilities.features.connectionMigration, true);

    const version = await service._getQuicVersion();
    assert.strictEqual(version, '1.0');
  });
  
  test('should handle server socket creation with mock QUIC', async () => {
    const service = new QuicIntegrationService();

    // Mock QUIC support and socket
    service.quicSupported = true;
    service.quic = {
      createQuicSocket: (options) => ({
        on: () => {},
        listen: () => {},
        close: () => {},
        address: () => ({ address: '::1', port: 4433 }),
        _options: options
      })
    };

    const options = {
      address: '127.0.0.1',
      port: 4433,
      cert: 'test-cert',
      key: 'test-key'
    };

    const socketWrapper = await service.createServerSocket(options);
    
    assert.ok(socketWrapper);
    assert.strictEqual(socketWrapper.type, 'server');
    assert.ok(socketWrapper.socket);
    assert.ok(socketWrapper.sessions instanceof Map);
  });
  
  test('should handle client socket creation with mock QUIC', async () => {
    const service = new QuicIntegrationService();

    // Mock QUIC support and socket
    service.quicSupported = true;
    service.quic = {
      createQuicSocket: (options) => ({
        on: () => {},
        connect: () => {},
        close: () => {},
        _options: options
      })
    };

    const options = {
      clientOptions: {
        alpn: 'h3'
      }
    };

    const socketWrapper = await service.createClientSocket(options);
    
    assert.ok(socketWrapper);
    assert.strictEqual(socketWrapper.type, 'client');
    assert.ok(socketWrapper.socket);
    assert.ok(socketWrapper.sessions instanceof Map);
  });
  
  test('should handle socket creation errors', async () => {
    const service = new QuicIntegrationService();

    // Mock QUIC support but make createQuicSocket throw
    service.quicSupported = true;
    service.quic = {
      createQuicSocket: () => {
        throw new Error('Mock socket creation error');
      }
    };

    await assert.rejects(async () => {
      await service.createServerSocket();
    }, /Failed to create QUIC server socket: Mock socket creation error/);

    await assert.rejects(async () => {
      await service.createClientSocket();
    }, /Failed to create QUIC client socket: Mock socket creation error/);
  });
  
  test('should handle missing QUIC version gracefully', async () => {
    const service = new QuicIntegrationService();

    // Mock QUIC support but without version constants
    service.quicSupported = true;
    service.quic = {};

    const version = await service._getQuicVersion();
    assert.strictEqual(version, '1.0'); // Should fallback to '1.0'
  });
});

describe('QuicSocketWrapper Unit Tests', () => {
  
  test('should wrap socket correctly', async () => {
    const mockSocket = {
      on: () => {},
      address: () => ({ address: '::1', port: 4433 }),
      close: () => {},
      listen: () => {}
    };

    // Access the QuicSocketWrapper through the service
    const service = new QuicIntegrationService();
    service.quicSupported = true;
    service.quic = {
      createQuicSocket: () => mockSocket
    };

    const wrapper = await service.createServerSocket();
    
    assert.strictEqual(wrapper.type, 'server');
    assert.strictEqual(wrapper.socket, mockSocket);
    assert.ok(wrapper.sessions instanceof Map);
  });
  
  test('should handle socket address method', async () => {
    const mockSocket = {
      on: () => {},
      address: () => ({ address: '127.0.0.1', port: 8080 }),
      close: () => {},
      listen: () => {}
    };

    const service = new QuicIntegrationService();
    service.quicSupported = true;
    service.quic = {
      createQuicSocket: () => mockSocket
    };

    const wrapper = await service.createServerSocket();
    const address = wrapper.address();
    
    assert.deepStrictEqual(address, { address: '127.0.0.1', port: 8080 });
  });
  
  test('should handle socket without address method', async () => {
    const mockSocket = {
      on: () => {},
      close: () => {},
      listen: () => {}
    };

    const service = new QuicIntegrationService();
    service.quicSupported = true;
    service.quic = {
      createQuicSocket: () => mockSocket
    };

    const wrapper = await service.createServerSocket();
    const address = wrapper.address();
    
    assert.strictEqual(address, null);
  });
  
  test('should handle close method', async (t) => {
    let closeCalled = false;
    const mockSocket = {
      on: () => {},
      close: (callback) => {
        closeCalled = true;
        if (callback) callback();
      },
      listen: () => {}
    };

    const service = new QuicIntegrationService();
    service.quicSupported = true;
    service.quic = {
      createQuicSocket: () => mockSocket
    };

    const wrapper = await service.createServerSocket();
    await new Promise((resolve) => {
      wrapper.close(() => {
        assert.strictEqual(closeCalled, true);
        resolve();
      });
    });
  });
  
  test('should handle close method without callback', async () => {
    let closeCalled = false;
    const mockSocket = {
      on: () => {},
      close: () => {
        closeCalled = true;
      },
      listen: () => {}
    };

    const service = new QuicIntegrationService();
    service.quicSupported = true;
    service.quic = {
      createQuicSocket: () => mockSocket
    };

    const wrapper = await service.createServerSocket();
    wrapper.close();
    assert.strictEqual(closeCalled, true);
  });
  
  test('should handle connect method for client socket', async () => {
    let connectCalled = false;
    let connectOptions = null;
    const mockSession = {
      id: 'test-session',
      on: () => {}
    };

    const mockSocket = {
      on: () => {},
      connect: (options) => {
        connectCalled = true;
        connectOptions = options;
        return mockSession;
      },
      close: () => {}
    };

    const service = new QuicIntegrationService();
    service.quicSupported = true;
    service.quic = {
      createQuicSocket: () => mockSocket
    };

    const wrapper = await service.createClientSocket();
    const options = { hostname: 'example.com', port: 443 };
    const sessionWrapper = wrapper.connect(options);
    
    assert.strictEqual(connectCalled, true);
    assert.deepStrictEqual(connectOptions, options);
    assert.ok(sessionWrapper);
    assert.strictEqual(wrapper.sessions.size, 1);
  });
  
  test('should throw error when calling connect on server socket', async () => {
    const mockSocket = {
      on: () => {},
      listen: () => {},
      close: () => {}
    };

    const service = new QuicIntegrationService();
    service.quicSupported = true;
    service.quic = {
      createQuicSocket: () => mockSocket
    };

    const wrapper = await service.createServerSocket();
    
    assert.throws(() => {
      wrapper.connect({ hostname: 'example.com' });
    }, /connect\(\) is only available for client sockets/);
  });
  
  test('should handle listen method for server socket', async () => {
    let listenCalled = false;
    const mockSocket = {
      on: () => {},
      listen: (callback) => {
        listenCalled = true;
        if (callback) callback();
      },
      close: () => {}
    };

    const service = new QuicIntegrationService();
    service.quicSupported = true;
    service.quic = {
      createQuicSocket: () => mockSocket
    };

    const wrapper = await service.createServerSocket();
    wrapper.listen();
    
    assert.strictEqual(listenCalled, true);
  });
  
  test('should throw error when calling listen on client socket', async () => {
    const mockSocket = {
      on: () => {},
      connect: () => {},
      close: () => {}
    };

    const service = new QuicIntegrationService();
    service.quicSupported = true;
    service.quic = {
      createQuicSocket: () => mockSocket
    };

    const wrapper = await service.createClientSocket();
    
    assert.throws(() => {
      wrapper.listen();
    }, /listen\(\) is only available for server sockets/);
  });
  
  test('should handle socket events', async () => {
    let sessionEmitted = false;
    let errorEmitted = false;
    let closeEmitted = false;
    let listeningEmitted = false;

    const mockSession = {
      id: 'test-session',
      on: () => {}
    };

    const mockSocket = {
      on: (event, handler) => {
        // Simulate events
        setTimeout(() => {
          if (event === 'session') {
            handler(mockSession);
          } else if (event === 'error') {
            handler(new Error('test error'));
          } else if (event === 'close') {
            handler();
          } else if (event === 'listening') {
            handler();
          }
        }, 5);
      },
      listen: () => {},
      close: () => {}
    };

    const service = new QuicIntegrationService();
    service.quicSupported = true;
    service.quic = {
      createQuicSocket: () => mockSocket
    };

    const wrapper = await service.createServerSocket();

    wrapper.on('session', (session) => {
      sessionEmitted = true;
      assert.ok(session);
    });

    wrapper.on('error', (error) => {
      errorEmitted = true;
      assert.ok(error instanceof Error);
    });

    wrapper.on('close', () => {
      closeEmitted = true;
    });

    wrapper.on('listening', () => {
      listeningEmitted = true;
    });

    // Wait for events to be emitted
    await new Promise((resolve) => {
      setTimeout(() => {
        assert.strictEqual(sessionEmitted, true);
        assert.strictEqual(errorEmitted, true);
        assert.strictEqual(closeEmitted, true);
        assert.strictEqual(listeningEmitted, true);
        resolve();
      }, 20);
    });
  });

  // Global cleanup after all tests
  afterEach(async () => {
    await cleanupTestResources();
  });
});