#!/usr/bin/env node
/**
 * HTTP/3 Dynamic QPACK Demo
 * Demonstrates dynamic table compression and decompression
 */

import { QPACKCompressionService } from '../src/services/qpack_compression.js';

console.log('🔗 HTTP/3 Dynamic QPACK Demo (RFC 9204)');
console.log('======================================\n');

// Demo 1: Basic Dynamic QPACK functionality
function demo1BasicDynamicQPACK() {
  console.log('📝 Demo 1: Basic Dynamic QPACK Functionality');
  
  // Create QPACK service with dynamic table enabled
  const qpack = new QPACKCompressionService({
    maxTableCapacity: 4096, // 4KB dynamic table
    maxBlockedStreams: 10
  });
  
  console.log('🔧 QPACK service initialized:');
  console.log(`   Max table capacity: ${qpack.maxTableCapacity} bytes`);
  console.log(`   Max blocked streams: ${qpack.maxBlockedStreams}\n`);
  
  // Test headers (typical HTTP response)
  const testHeaders = {
    ':status': '200',
    'content-type': 'application/json',
    'cache-control': 'max-age=3600',
    'content-length': '1024',
    'server': 'HTTP3-Server/1.0',
    'date': 'Wed, 15 Jan 2025 10:00:00 GMT',
    'x-custom-header': 'custom-value-123',
    'x-request-id': 'req-abc123def456'
  };
  
  console.log('📋 Test headers:');
  console.log(JSON.stringify(testHeaders, null, 2));
  
  // Encode headers
  const encoded = qpack.encode(testHeaders, 'stream-1');
  console.log(`\n📤 Encoded size: ${encoded.length} bytes`);
  
  // Show QPACK stats after encoding
  const stats1 = qpack.getStats();
  console.log('\n📊 QPACK stats after encoding:');
  console.log(`   Dynamic table size: ${stats1.dynamicTableSize} entries`);
  console.log(`   Table capacity used: ${stats1.currentTableCapacity}/${stats1.maxTableCapacity} bytes (${(stats1.tableUtilization * 100).toFixed(1)}%)`);
  console.log(`   Dynamic insertions: ${stats1.dynamicInsertions}`);
  console.log(`   Compression ratio: ${(stats1.compressionRatio * 100).toFixed(1)}%`);
  
  // Decode headers
  const decoded = qpack.decode(encoded, 'stream-1');
  console.log('\n📥 Decoded headers:');
  console.log(JSON.stringify(decoded, null, 2));
  
  // Verify match
  const matches = JSON.stringify(testHeaders) === JSON.stringify(decoded);
  console.log(`\n✅ Headers match: ${matches}\n`);
  
  return qpack;
}

// Demo 2: Compression benefits with repeated headers
function demo2CompressionBenefits(qpack) {
  console.log('📝 Demo 2: Compression Benefits with Repeated Headers');
  
  const baseHeaders = {
    ':status': '200',
    'content-type': 'application/json',
    'server': 'HTTP3-Server/1.0',
    'cache-control': 'max-age=3600'
  };
  
  const originalSize = JSON.stringify(baseHeaders).length;
  console.log(`📏 Original headers size: ${originalSize} bytes`);
  
  // Encode the same headers multiple times to show compression improvement
  const iterations = 5;
  let totalEncodedSize = 0;
  
  for (let i = 1; i <= iterations; i++) {
    const headers = {
      ...baseHeaders,
      'x-request-id': `req-${i.toString().padStart(6, '0')}`,
      'date': new Date().toISOString()
    };
    
    const encoded = qpack.encode(headers, `stream-${i}`);
    totalEncodedSize += encoded.length;
    
    console.log(`   Request ${i}: encoded ${encoded.length} bytes`);
  }
  
  const averageEncodedSize = totalEncodedSize / iterations;
  const compressionRatio = (averageEncodedSize / originalSize) * 100;
  
  console.log(`\n📊 Compression results:`);
  console.log(`   Average encoded size: ${averageEncodedSize.toFixed(1)} bytes`);
  console.log(`   Compression ratio: ${compressionRatio.toFixed(1)}%`);
  console.log(`   Space savings: ${(100 - compressionRatio).toFixed(1)}%`);
  
  const finalStats = qpack.getStats();
  console.log(`\n🗂️  Final dynamic table:`);
  console.log(`   Entries: ${finalStats.dynamicTableSize}`);
  console.log(`   Capacity used: ${finalStats.currentTableCapacity}/${finalStats.maxTableCapacity} bytes`);
  console.log(`   Total insertions: ${finalStats.dynamicInsertions}`);
  console.log(`   Total evictions: ${finalStats.dynamicEvictions}\n`);
  
  return qpack;
}

// Demo 3: Table eviction and capacity management
function demo3TableEviction() {
  console.log('📝 Demo 3: Table Eviction and Capacity Management');
  
  // Create QPACK service with small table for demo
  const qpack = new QPACKCompressionService({
    maxTableCapacity: 512, // Very small table to force evictions
    maxBlockedStreams: 5
  });
  
  console.log(`🔧 Small table capacity: ${qpack.maxTableCapacity} bytes\n`);
  
  // Add many headers to trigger evictions
  const largeHeaders = {
    'x-very-long-header-name-that-takes-lots-of-space': 'very-long-header-value-that-also-takes-lots-of-space',
    'x-another-large-header-name-for-testing': 'another-large-header-value-for-testing-purposes',
    'x-third-large-header-name': 'third-large-header-value',
    'content-type': 'application/json',
    ':status': '200'
  };
  
  console.log('📤 Encoding large headers (will trigger evictions):');
  
  for (let i = 1; i <= 3; i++) {
    const headers = {
      ...largeHeaders,
      'x-sequence': `${i}`,
      'x-timestamp': Date.now().toString()
    };
    
    const statsBefore = qpack.getStats();
    qpack.encode(headers, `stream-evict-${i}`);
    const statsAfter = qpack.getStats();
    
    console.log(`   Iteration ${i}:`);
    console.log(`     Table entries: ${statsBefore.dynamicTableSize} → ${statsAfter.dynamicTableSize}`);
    console.log(`     Capacity used: ${statsBefore.currentTableCapacity} → ${statsAfter.currentTableCapacity} bytes`);
    console.log(`     Evictions: ${statsAfter.dynamicEvictions - statsBefore.dynamicEvictions}`);
  }
  
  const finalStats = qpack.getStats();
  console.log(`\n📈 Final eviction stats:`);
  console.log(`   Total evictions: ${finalStats.dynamicEvictions}`);
  console.log(`   Current table utilization: ${(finalStats.tableUtilization * 100).toFixed(1)}%\n`);
}

// Demo 4: Blocked streams handling
function demo4BlockedStreams() {
  console.log('📝 Demo 4: Blocked Streams Handling');
  
  const qpack = new QPACKCompressionService({
    maxTableCapacity: 2048,
    maxBlockedStreams: 3
  });
  
  // Simulate scenario where decoder is missing some dynamic entries
  // (In real implementation, this would happen due to network conditions)
  
  console.log('🚧 Simulating blocked stream scenario...');
  
  // First, add some entries to encoder's dynamic table
  const baseHeaders = { 'x-session-id': 'session-123', 'content-type': 'application/json' };
  qpack.encode(baseHeaders, 'stream-setup');
  
  console.log(`   Encoder dynamic table has ${qpack.getStats().dynamicTableSize} entries`);
  
  // Create a decoder that's "behind" (missing some entries)
  const decoder = new QPACKCompressionService({
    maxTableCapacity: 2048,
    maxBlockedStreams: 3
  });
  
  // Encode with encoder (has dynamic entries)
  const newHeaders = { 'x-session-id': 'session-123', 'x-new-data': 'some-data' };
  const encoded = qpack.encodeWithDynamicTable(newHeaders, 'stream-blocked-1');
  
  try {
    // Try to decode with decoder (missing entries) - this should handle blocking
    const decoded = decoder.decodeWithDynamicTable(encoded, 'stream-blocked-1');
    console.log('   Decoded headers:', Object.keys(decoded).length, 'headers');
    
    const decoderStats = decoder.getStats();
    console.log(`   Blocked operations: ${decoderStats.blockedOperations}`);
    console.log(`   Blocked streams: ${decoderStats.blockedStreamsCount}`);
    
  } catch (error) {
    console.log(`   ⚠️  Expected blocking scenario: ${error.message}`);
  }
  
  console.log();
}

// Demo 5: Performance comparison
function demo5PerformanceComparison() {
  console.log('📝 Demo 5: Static vs Dynamic QPACK Performance');
  
  // Static table only
  const staticQpack = new QPACKCompressionService({
    maxTableCapacity: 0 // Disable dynamic table
  });
  
  // Dynamic table enabled
  const dynamicQpack = new QPACKCompressionService({
    maxTableCapacity: 4096
  });
  
  // Test with repeating headers (common in HTTP)
  const commonHeaders = {
    ':status': '200',
    'content-type': 'application/json',
    'server': 'HTTP3-Server/1.0',
    'cache-control': 'max-age=3600',
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET, POST, PUT, DELETE'
  };
  
  const iterations = 10;
  let staticTotalSize = 0;
  let dynamicTotalSize = 0;
  
  console.log(`🏁 Testing ${iterations} iterations of the same headers...\n`);
  
  for (let i = 1; i <= iterations; i++) {
    const headers = {
      ...commonHeaders,
      'x-request-id': `req-${i.toString().padStart(3, '0')}`
    };
    
    // Static encoding
    const staticEncoded = staticQpack.encode(headers);
    staticTotalSize += staticEncoded.length;
    
    // Dynamic encoding  
    const dynamicEncoded = dynamicQpack.encode(headers);
    dynamicTotalSize += dynamicEncoded.length;
    
    if (i <= 3 || i === iterations) {
      console.log(`   Iteration ${i}: Static=${staticEncoded.length}b, Dynamic=${dynamicEncoded.length}b`);
    } else if (i === 4) {
      console.log('   ...');
    }
  }
  
  const staticAvg = staticTotalSize / iterations;
  const dynamicAvg = dynamicTotalSize / iterations;
  const improvement = ((staticAvg - dynamicAvg) / staticAvg * 100);
  
  console.log(`\n📊 Performance Results:`);
  console.log(`   Static QPACK average: ${staticAvg.toFixed(1)} bytes per request`);
  console.log(`   Dynamic QPACK average: ${dynamicAvg.toFixed(1)} bytes per request`);
  console.log(`   Improvement: ${improvement.toFixed(1)}% smaller with dynamic table`);
  console.log(`   Total savings: ${(staticTotalSize - dynamicTotalSize)} bytes over ${iterations} requests\n`);
}

// Run all demos
console.log('🚀 Starting Dynamic QPACK demonstrations...\n');

try {
  const qpack1 = demo1BasicDynamicQPACK();
  const qpack2 = demo2CompressionBenefits(qpack1);
  demo3TableEviction();
  demo4BlockedStreams();
  demo5PerformanceComparison();
  
  console.log('✅ All Dynamic QPACK demos completed successfully!');
  console.log('\n🎯 Key Benefits Demonstrated:');
  console.log('   • Reduced header overhead through dynamic table');
  console.log('   • Automatic table capacity management with eviction');
  console.log('   • Blocked streams handling for out-of-order scenarios');
  console.log('   • Significant compression improvements for repeated headers');
  console.log('   • RFC 9204 compliant implementation');
  
} catch (error) {
  console.error('💥 Demo error:', error);
  process.exit(1);
}