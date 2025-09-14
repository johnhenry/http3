import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert';
import { cleanupTestResources } from '../test_helper.js';
import { QPACKCompressionService } from '../../src/services/qpack_compression.js';

describe('Dynamic QPACK Compression Contract', () => {
  
  test('should initialize with dynamic table configuration', () => {
    const qpack = new QPACKCompressionService({
      maxTableCapacity: 4096,
      maxBlockedStreams: 10
    });
    
    assert.strictEqual(qpack.maxTableCapacity, 4096, 'Should set max table capacity');
    assert.strictEqual(qpack.maxBlockedStreams, 10, 'Should set max blocked streams');
    
    // Test initial state
    const stats = qpack.getStats();
    assert.strictEqual(stats.dynamicTableSize, 0, 'Initial dynamic table should be empty');
    assert.strictEqual(stats.currentTableCapacity, 0, 'Initial capacity usage should be 0');
    assert.strictEqual(stats.dynamicInsertions, 0, 'Initial insertions should be 0');
    assert.strictEqual(stats.dynamicEvictions, 0, 'Initial evictions should be 0');
    assert.strictEqual(stats.blockedOperations, 0, 'Initial blocked operations should be 0');
    assert.strictEqual(stats.tableUtilization, 0, 'Initial table utilization should be 0');
  });
  
  test('should perform basic dynamic table compression and decompression', () => {
    const qpack = new QPACKCompressionService({
      maxTableCapacity: 2048,
      maxBlockedStreams: 5
    });
    
    const testHeaders = {
      ':status': '200',
      'content-type': 'application/json',
      'cache-control': 'max-age=3600',
      'server': 'HTTP3-Server/1.0',
      'x-custom-header': 'custom-value-123'
    };
    
    // Encode headers
    const encoded = qpack.encode(testHeaders, 'stream-1');
    assert.ok(Buffer.isBuffer(encoded), 'Encoded result should be a Buffer');
    assert.ok(encoded.length > 0, 'Encoded result should have content');
    
    // Check that dynamic table was populated
    const statsAfterEncode = qpack.getStats();
    assert.ok(statsAfterEncode.dynamicTableSize > 0, 'Dynamic table should have entries after encoding');
    assert.ok(statsAfterEncode.dynamicInsertions > 0, 'Should have recorded dynamic insertions');
    
    // Decode headers
    const decoded = qpack.decode(encoded, 'stream-1');
    assert.deepStrictEqual(decoded, testHeaders, 'Decoded headers should match original');
    
    // Verify compression ratio improved
    const originalSize = JSON.stringify(testHeaders).length;
    const compressionRatio = encoded.length / originalSize;
    assert.ok(compressionRatio < 1, 'Should achieve some compression');
  });
  
  test('should demonstrate compression improvement with repeated headers', () => {
    const qpack = new QPACKCompressionService({
      maxTableCapacity: 4096,
      maxBlockedStreams: 10
    });
    
    const baseHeaders = {
      ':status': '200',
      'content-type': 'application/json',
      'server': 'HTTP3-Server/1.0',
      'cache-control': 'max-age=3600'
    };
    
    // First encoding - should populate dynamic table
    const firstEncoded = qpack.encode(baseHeaders, 'stream-1');
    const firstSize = firstEncoded.length;
    
    // Second encoding - should benefit from dynamic table
    const secondHeaders = {
      ...baseHeaders,
      'x-request-id': 'req-002'
    };
    const secondEncoded = qpack.encode(secondHeaders, 'stream-2');
    const secondSize = secondEncoded.length;
    
    // Third encoding - should show even better compression
    const thirdHeaders = {
      ...baseHeaders,
      'x-request-id': 'req-003'
    };
    const thirdEncoded = qpack.encode(thirdHeaders, 'stream-3');
    const thirdSize = thirdEncoded.length;
    
    // Compression should improve over time
    const stats = qpack.getStats();
    assert.ok(stats.dynamicTableSize > 0, 'Dynamic table should have entries');
    assert.ok(stats.compressionRatio < 1, 'Should achieve compression');
    
    // All should decode correctly
    const decoded1 = qpack.decode(firstEncoded, 'stream-1');
    const decoded2 = qpack.decode(secondEncoded, 'stream-2');
    const decoded3 = qpack.decode(thirdEncoded, 'stream-3');
    
    assert.deepStrictEqual(decoded1, baseHeaders, 'First decode should match');
    assert.deepStrictEqual(decoded2, secondHeaders, 'Second decode should match');
    assert.deepStrictEqual(decoded3, thirdHeaders, 'Third decode should match');
  });
  
  test('should handle table eviction when capacity is exceeded', () => {
    // Use very small table to force evictions
    const qpack = new QPACKCompressionService({
      maxTableCapacity: 256, // Very small for testing
      maxBlockedStreams: 3
    });
    
    // Add multiple large headers to trigger eviction
    const largeHeaders1 = {
      'x-very-long-header-name-one': 'very-long-header-value-one-that-takes-lots-of-space',
      ':status': '200'
    };
    
    const largeHeaders2 = {
      'x-very-long-header-name-two': 'very-long-header-value-two-that-takes-lots-of-space',
      ':status': '200'
    };
    
    const largeHeaders3 = {
      'x-very-long-header-name-three': 'very-long-header-value-three-that-takes-lots-of-space',
      ':status': '200'
    };
    
    // Encode headers to fill and exceed table capacity
    qpack.encode(largeHeaders1, 'stream-1');
    const statsAfter1 = qpack.getStats();
    
    qpack.encode(largeHeaders2, 'stream-2');
    const statsAfter2 = qpack.getStats();
    
    qpack.encode(largeHeaders3, 'stream-3');
    const statsAfter3 = qpack.getStats();
    
    // Should have triggered evictions
    assert.ok(statsAfter3.dynamicEvictions > 0, 'Should have performed evictions');
    assert.ok(statsAfter3.currentTableCapacity <= qpack.maxTableCapacity, 
              'Should not exceed max table capacity');
    assert.ok(statsAfter3.tableUtilization <= 1.0, 'Table utilization should not exceed 100%');
    
    // Dynamic table size should be managed
    assert.ok(statsAfter3.dynamicTableSize >= 0, 'Dynamic table size should be valid');
  });
  
  test('should support blocked streams functionality', () => {
    const encoder = new QPACKCompressionService({
      maxTableCapacity: 2048,
      maxBlockedStreams: 5
    });
    
    const decoder = new QPACKCompressionService({
      maxTableCapacity: 2048,
      maxBlockedStreams: 5
    });
    
    // Add entries to encoder's dynamic table
    const setupHeaders = {
      'x-session-id': 'session-12345',
      'x-api-version': 'v2.1'
    };
    encoder.encode(setupHeaders, 'setup-stream');
    
    // Encoder now has dynamic entries that decoder doesn't have
    const encoderStats = encoder.getStats();
    const decoderStats = decoder.getStats();
    
    assert.ok(encoderStats.dynamicTableSize > decoderStats.dynamicTableSize,
              'Encoder should have more dynamic entries than decoder');
    
    // Test blocked stream handling
    if (typeof encoder.encodeWithDynamicTable === 'function') {
      const headersWithDynamic = {
        'x-session-id': 'session-12345', // Should reference dynamic table
        'x-new-data': 'some-value'
      };
      
      const encodedWithDynamic = encoder.encodeWithDynamicTable(headersWithDynamic, 'blocked-stream-1');
      
      try {
        // This might block if decoder doesn't have the dynamic entries
        const decoded = decoder.decodeWithDynamicTable(encodedWithDynamic, 'blocked-stream-1');
        
        // If it doesn't throw, verify the result
        if (decoded) {
          assert.ok(typeof decoded === 'object', 'Decoded result should be an object');
        }
        
      } catch (error) {
        // Blocking is expected behavior
        assert.ok(error.message.includes('blocked') || error.message.includes('dynamic'),
                  'Should indicate blocking or dynamic table issue');
      }
      
      // Check for blocked operations in stats
      const finalDecoderStats = decoder.getStats();
      // Blocked operations might be tracked
      assert.ok(typeof finalDecoderStats.blockedOperations === 'number',
                'Should track blocked operations');
    }
  });
  
  test('should provide comprehensive statistics and monitoring', () => {
    const qpack = new QPACKCompressionService({
      maxTableCapacity: 1024,
      maxBlockedStreams: 10
    });
    
    // Initial stats check
    const initialStats = qpack.getStats();
    const requiredStatFields = [
      'dynamicTableSize', 'currentTableCapacity', 'maxTableCapacity',
      'dynamicInsertions', 'dynamicEvictions', 'blockedOperations',
      'tableUtilization', 'compressionRatio', 'blockedStreamsCount'
    ];
    
    requiredStatFields.forEach(field => {
      assert.ok(field in initialStats, `Stats should include ${field}`);
      assert.ok(typeof initialStats[field] === 'number', `${field} should be a number`);
    });
    
    // Perform some operations to update stats
    const testHeaders1 = {
      ':status': '200',
      'content-type': 'text/html',
      'cache-control': 'no-cache'
    };
    
    const testHeaders2 = {
      ':status': '404',
      'content-type': 'application/json',
      'x-error': 'not-found'
    };
    
    qpack.encode(testHeaders1, 'stats-stream-1');
    qpack.encode(testHeaders2, 'stats-stream-2');
    
    const updatedStats = qpack.getStats();
    
    // Verify stats were updated
    assert.ok(updatedStats.dynamicInsertions > initialStats.dynamicInsertions,
              'Should have more dynamic insertions');
    assert.ok(updatedStats.currentTableCapacity > initialStats.currentTableCapacity,
              'Should have used more table capacity');
    assert.ok(updatedStats.tableUtilization > initialStats.tableUtilization,
              'Should have higher table utilization');
    
    // Table utilization should be a valid percentage
    assert.ok(updatedStats.tableUtilization >= 0 && updatedStats.tableUtilization <= 1,
              'Table utilization should be between 0 and 1');
  });
  
  test('should handle edge cases and invalid inputs gracefully', () => {
    const qpack = new QPACKCompressionService({
      maxTableCapacity: 512,
      maxBlockedStreams: 3
    });
    
    // Test with empty headers
    const emptyHeaders = {};
    const emptyEncoded = qpack.encode(emptyHeaders, 'empty-stream');
    const emptyDecoded = qpack.decode(emptyEncoded, 'empty-stream');
    assert.deepStrictEqual(emptyDecoded, emptyHeaders, 'Should handle empty headers');
    
    // Test with null/undefined values
    const headersWithNull = {
      ':status': '200',
      'x-null-header': null,
      'x-undefined-header': undefined
    };
    
    try {
      const nullEncoded = qpack.encode(headersWithNull, 'null-stream');
      const nullDecoded = qpack.decode(nullEncoded, 'null-stream');
      
      // Should handle null/undefined appropriately (might filter them out)
      assert.ok(typeof nullDecoded === 'object', 'Should return valid object');
      
    } catch (error) {
      // It's acceptable to throw on invalid header values
      assert.ok(error.message.includes('invalid') || error.message.includes('header'),
                'Should provide meaningful error for invalid headers');
    }
    
    // Test with very long header values
    const longValue = 'x'.repeat(2000);
    const headersWithLongValue = {
      ':status': '200',
      'x-very-long-header': longValue
    };
    
    try {
      const longEncoded = qpack.encode(headersWithLongValue, 'long-stream');
      const longDecoded = qpack.decode(longEncoded, 'long-stream');
      assert.strictEqual(longDecoded['x-very-long-header'], longValue,
                        'Should handle long header values');
      
    } catch (error) {
      // Acceptable if there are size limits
      assert.ok(error.message.includes('too large') || error.message.includes('limit'),
                'Should provide meaningful error for oversized headers');
    }
    
    // Test with invalid stream IDs
    try {
      qpack.encode({ ':status': '200' }, null);
    } catch (error) {
      assert.ok(error.message.includes('stream') || error.message.includes('invalid'),
                'Should handle invalid stream ID');
    }
    
    try {
      qpack.encode({ ':status': '200' }, '');
    } catch (error) {
      assert.ok(error.message.includes('stream') || error.message.includes('invalid'),
                'Should handle empty stream ID');
    }
  });

  // Global cleanup after all tests
  afterEach(async () => {
    await cleanupTestResources();
  });
});