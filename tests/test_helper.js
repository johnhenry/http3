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

// Selective interval tracking for test cleanup
const testIntervals = new Set();
let intervalTrackingEnabled = false;

// Enable interval tracking only during test execution
export function enableIntervalTracking() {
  intervalTrackingEnabled = true;
}

// Disable interval tracking
export function disableIntervalTracking() {
  intervalTrackingEnabled = false;
}

const originalSetInterval = globalThis.setInterval;
const originalClearInterval = globalThis.clearInterval;

// Override setInterval to track only when enabled
globalThis.setInterval = function(callback, delay, ...args) {
  const intervalId = originalSetInterval.call(this, callback, delay, ...args);
  if (intervalTrackingEnabled) {
    testIntervals.add(intervalId);
  }
  return intervalId;
};

// Override clearInterval to untrack intervals
globalThis.clearInterval = function(intervalId) {
  testIntervals.delete(intervalId);
  return originalClearInterval.call(this, intervalId);
};

/**
 * Cleanup function to close any hanging resources
 * Call this in afterEach or after hooks to prevent test hanging
 */
export async function cleanupTestResources() {
  try {
    // Clean up fetch API global connection pool
    const fetchModule = await import('../src/lib/http3_fetch.js');
    if (fetchModule.cleanup) {
      fetchModule.cleanup();
    }
  } catch (error) {
    // Ignore cleanup errors
  }

  try {
    // Clean up main http3 library global services
    const http3Module = await import('../src/lib/http3.js');
    if (http3Module.cleanup) {
      http3Module.cleanup();
    }
  } catch (error) {
    // Ignore cleanup errors
  }

  // Clear any remaining test intervals
  for (const intervalId of testIntervals) {
    try {
      originalClearInterval.call(globalThis, intervalId);
    } catch (error) {
      // Ignore errors clearing intervals
    }
  }
  testIntervals.clear();
}

// Auto-cleanup on process exit
process.on('exit', () => {
  // Clear any remaining intervals on exit
  for (const intervalId of testIntervals) {
    try {
      originalClearInterval.call(globalThis, intervalId);
    } catch (error) {
      // Ignore errors clearing intervals
    }
  }
});

// Auto-cleanup on SIGINT and SIGTERM
process.on('SIGINT', async () => {
  await cleanupTestResources();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  await cleanupTestResources();
  process.exit(0);
});