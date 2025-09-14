#!/usr/bin/env node
/**
 * Test runner wrapper that ensures proper cleanup
 * This addresses the hanging test issue by forcing cleanup after all tests complete
 */

import { spawn } from 'child_process';
import { cleanupTestResources } from './tests/test_helper.js';

// Run the actual test command
const testProcess = spawn('node', [
  '--experimental-quic',
  '--test',
  '--experimental-test-coverage',
  'tests/**/*.js'
], {
  stdio: 'inherit',
  shell: false
});

// Handle test completion
testProcess.on('close', async (code) => {
  console.log(`\nTests completed with exit code: ${code}`);

  try {
    console.log('Running cleanup...');
    await cleanupTestResources();
    console.log('Cleanup completed successfully');
  } catch (error) {
    console.error('Cleanup error:', error.message);
  }

  process.exit(code);
});

// Handle process termination
process.on('SIGINT', async () => {
  console.log('\nReceived SIGINT, cleaning up...');
  testProcess.kill('SIGINT');
  await cleanupTestResources();
  process.exit(130);
});

process.on('SIGTERM', async () => {
  console.log('\nReceived SIGTERM, cleaning up...');
  testProcess.kill('SIGTERM');
  await cleanupTestResources();
  process.exit(143);
});