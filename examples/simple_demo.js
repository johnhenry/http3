#!/usr/bin/env node

/**
 * Simple HTTP/3 Demonstration
 * Shows basic module functionality and API structure
 */

import http3 from '../src/lib/http3.js';

console.log('🚀 HTTP/3 Module Demonstration\n');

// 1. Show capabilities
console.log('📋 HTTP/3 Capabilities:');
const capabilities = http3.getCapabilities();
console.log(JSON.stringify(capabilities, null, 2));

// 2. Test server creation
console.log('\n🖥️  Testing Server Creation:');
try {
  const server = http3.createServer({
    cert: Buffer.from('mock-cert'),
    key: Buffer.from('mock-key')
  }, (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Hello HTTP/3!');
  });
  
  console.log('✅ Server created successfully');
  console.log('✅ Server has listen method:', typeof server.listen === 'function');
  console.log('✅ Server has close method:', typeof server.close === 'function');
  console.log('✅ Server has address method:', typeof server.address === 'function');
  console.log('✅ Server has settings:', JSON.stringify(server.settings));
  console.log('✅ Server has priorityScheduler:', !!server.priorityScheduler);
  
} catch (error) {
  console.error('❌ Server creation failed:', error.message);
}

// 3. Test API exports
console.log('\n🔌 API Functions:');
console.log('✅ createServer:', typeof http3.createServer === 'function');
console.log('✅ request:', typeof http3.request === 'function');
console.log('✅ get:', typeof http3.get === 'function');
console.log('✅ connect:', typeof http3.connect === 'function');
console.log('✅ getCapabilities:', typeof http3.getCapabilities === 'function');

// 4. Test model classes
console.log('\n🏗️  Model Classes:');
console.log('✅ HTTP3Server:', typeof http3.HTTP3Server === 'function');
console.log('✅ HTTP3Session:', typeof http3.HTTP3Session === 'function');
console.log('✅ HTTP3Stream:', typeof http3.HTTP3Stream === 'function');
console.log('✅ HTTP3ClientRequest:', typeof http3.HTTP3ClientRequest === 'function');
console.log('✅ HTTP3ServerResponse:', typeof http3.HTTP3ServerResponse === 'function');
console.log('✅ HTTP3IncomingMessage:', typeof http3.HTTP3IncomingMessage === 'function');

// 5. Test service classes
console.log('\n⚙️  Service Classes:');
console.log('✅ QuicIntegrationService:', typeof http3.QuicIntegrationService === 'function');
console.log('✅ HTTP3ProtocolHandler:', typeof http3.HTTP3ProtocolHandler === 'function');
console.log('✅ QPACKCompressionService:', typeof http3.QPACKCompressionService === 'function');
console.log('✅ StreamMultiplexerService:', typeof http3.StreamMultiplexerService === 'function');
console.log('✅ PriorityManagerService:', typeof http3.PriorityManagerService === 'function');

// 6. Test constants
console.log('\n📊 Constants:');
console.log('✅ Frame constants:', typeof http3.constants.HTTP3_FRAME_DATA === 'number');
console.log('✅ Settings constants:', typeof http3.constants.HTTP3_SETTINGS_MAX_HEADER_LIST_SIZE === 'number');
console.log('✅ Error constants:', typeof http3.constants.HTTP3_NO_ERROR === 'number');

// 7. Test priority service
console.log('\n🎯 Testing Priority Service:');
try {
  const priorityService = new http3.PriorityManagerService();
  priorityService.setPriority(1, { urgency: 0, incremental: false });
  priorityService.setPriority(3, { urgency: 7, incremental: true });
  
  const priorities = priorityService.getAllPriorities();
  console.log('✅ Priority service working:', priorities.length, 'priorities set');
  
  const streams = [
    { streamId: 1, data: 'high-priority' },
    { streamId: 3, data: 'low-priority' }
  ];
  
  const scheduled = priorityService.schedule(streams);
  console.log('✅ Stream scheduling works:', scheduled[0].streamId === 1 ? 'High priority first' : 'Scheduling issue');
  
} catch (error) {
  console.error('❌ Priority service error:', error.message);
}

// 8. Test session connection
console.log('\n🔗 Testing Session Connection:');
try {
  const session = http3.connect('https://localhost:8443');
  console.log('✅ Session created successfully');
  console.log('✅ Session has request method:', typeof session.request === 'function');
  console.log('✅ Session has close method:', typeof session.close === 'function');
  console.log('✅ Session has ping method:', typeof session.ping === 'function');
  
  // Wait for connect event
  session.on('connect', () => {
    console.log('✅ Session connect event fired');
  });
  
  session.on('error', (error) => {
    console.log('ℹ️  Session error (expected for demo):', error.message);
  });
  
} catch (error) {
  console.error('❌ Session connection error:', error.message);
}

console.log('\n🎉 HTTP/3 Module Demonstration Complete!');
console.log('📝 The module provides a complete HTTP/3 API structure compatible with Node.js HTTP patterns.');
console.log('🚧 Note: This is a demonstration/prototype. Real QUIC integration requires Node.js 18+ with --experimental-quic flag.');