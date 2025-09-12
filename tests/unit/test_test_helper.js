import { test, describe } from 'node:test';
import assert from 'node:assert';
import { QUIC_TEST_CONFIG, loadTestCertificates, checkQuicSupport, skipIfNoQuic } from '../test_helper.js';

describe('Test Helper Utilities', () => {
  
  test('should export QUIC_TEST_CONFIG with correct structure', () => {
    assert.ok(QUIC_TEST_CONFIG, 'QUIC_TEST_CONFIG should exist');
    assert.ok(QUIC_TEST_CONFIG.cert, 'QUIC_TEST_CONFIG should have cert path');
    assert.ok(QUIC_TEST_CONFIG.key, 'QUIC_TEST_CONFIG should have key path');
    assert.strictEqual(QUIC_TEST_CONFIG.serverPort, 0, 'serverPort should be 0 for OS assignment');
    assert.ok(QUIC_TEST_CONFIG.settings, 'QUIC_TEST_CONFIG should have settings');
    
    // Verify settings structure
    const settings = QUIC_TEST_CONFIG.settings;
    assert.ok(typeof settings.maxIdleTimeout === 'number', 'maxIdleTimeout should be number');
    assert.ok(typeof settings.maxUdpPayloadSize === 'number', 'maxUdpPayloadSize should be number');
    assert.ok(typeof settings.initialMaxData === 'number', 'initialMaxData should be number');
    assert.ok(typeof settings.initialMaxStreamDataBidiLocal === 'number', 'initialMaxStreamDataBidiLocal should be number');
    assert.ok(typeof settings.initialMaxStreamDataBidiRemote === 'number', 'initialMaxStreamDataBidiRemote should be number');
    assert.ok(typeof settings.initialMaxStreamsBidi === 'number', 'initialMaxStreamsBidi should be number');
    assert.ok(typeof settings.initialMaxStreamsUni === 'number', 'initialMaxStreamsUni should be number');
  });
  
  test('should check QUIC support', () => {
    const hasQuicSupport = checkQuicSupport();
    assert.ok(typeof hasQuicSupport === 'boolean', 'checkQuicSupport should return boolean');
    
    // QUIC support depends on Node.js version and experimental flags
    // The function should work regardless of the result
    // We just test that it returns a boolean without crashing
  });
  
  test('should handle loadTestCertificates correctly', () => {
    // Test certificates exist, so this should work
    try {
      const certs = loadTestCertificates();
      assert.ok(certs, 'loadTestCertificates should return certificates object');
      assert.ok(certs.cert, 'certificates should have cert property');
      assert.ok(certs.key, 'certificates should have key property');
      assert.ok(Buffer.isBuffer(certs.cert), 'cert should be Buffer');
      assert.ok(Buffer.isBuffer(certs.key), 'key should be Buffer');
    } catch (error) {
      // If certificates don't exist, should throw expected error
      assert.ok(error.message.includes('Test certificates not found'), 'Should throw expected error message');
    }
  });
  
  test('should handle skipIfNoQuic function', () => {
    // Test skipIfNoQuic with mock test object
    let skipCalled = false;
    const mockTest = {
      skip: function(message) {
        skipCalled = true;
        assert.ok(typeof message === 'string', 'Skip message should be string');
        assert.ok(message.includes('QUIC not available'), 'Skip message should mention QUIC');
      }
    };
    
    // Since QUIC support is false in this environment, skip should be called
    skipIfNoQuic(mockTest);
    assert.strictEqual(skipCalled, true, 'Skip should be called when QUIC is not available');
  });
});