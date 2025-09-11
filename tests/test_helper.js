/**
 * Test helper utilities for HTTP/3 testing
 * Provides common setup and teardown functions
 */

import { readFileSync } from 'fs';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const require = createRequire(import.meta.url);

export const QUIC_TEST_CONFIG = {
  // Test certificates for QUIC
  cert: join(__dirname, 'fixtures', 'cert.pem'),
  key: join(__dirname, 'fixtures', 'key.pem'),
  
  // Test ports
  serverPort: 0, // Let OS assign available port
  
  // QUIC settings
  settings: {
    maxIdleTimeout: 30000,
    maxUdpPayloadSize: 1200,
    initialMaxData: 10000000,
    initialMaxStreamDataBidiLocal: 1000000,
    initialMaxStreamDataBidiRemote: 1000000,
    initialMaxStreamsBidi: 100,
    initialMaxStreamsUni: 100
  }
};

/**
 * Load test certificates if they exist
 */
export function loadTestCertificates() {
  try {
    return {
      cert: readFileSync(QUIC_TEST_CONFIG.cert),
      key: readFileSync(QUIC_TEST_CONFIG.key)
    };
  } catch (error) {
    throw new Error('Test certificates not found. Run setup first.');
  }
}

/**
 * Check if QUIC is available in current Node.js
 */
export function checkQuicSupport() {
  try {
    require('node:quic');
    return true;
  } catch (error) {
    return false;
  }
}

/**
 * Skip test if QUIC is not available
 */
export function skipIfNoQuic(test) {
  if (!checkQuicSupport()) {
    test.skip('QUIC not available in this Node.js version');
  }
}