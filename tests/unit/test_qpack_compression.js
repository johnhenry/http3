import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert';
import { cleanupTestResources } from '../test_helper.js';
import { QPACKCompressionService } from '../../src/services/qpack_compression.js';

describe('QPACK Compression Service Unit Tests', () => {
  
  test('should initialize with default options', () => {
    const qpack = new QPACKCompressionService();
    
    assert.ok(qpack.staticTable, 'Should have static table');
    assert.strictEqual(qpack.maxTableCapacity, 4096, 'Should have default max table capacity');
    assert.strictEqual(qpack.maxBlockedStreams, 100, 'Should have default max blocked streams');
    assert.strictEqual(qpack.dynamicTableCapacity, 0, 'Should start with zero capacity used');
    assert.deepStrictEqual(qpack.dynamicTable, [], 'Should start with empty dynamic table');
    assert.strictEqual(qpack.insertionCount, 0, 'Should start with zero insertion count');
    assert.ok(qpack.blockedStreams instanceof Map, 'Should have blocked streams map');
    assert.strictEqual(qpack.duplicateBase, 0, 'Should start with zero duplicate base');
    assert.ok(qpack.stats, 'Should have stats object');
  });
  
  test('should initialize with custom options', () => {
    const options = {
      maxTableCapacity: 2048,
      maxBlockedStreams: 50
    };
    const qpack = new QPACKCompressionService(options);
    
    assert.strictEqual(qpack.maxTableCapacity, 2048, 'Should use custom max table capacity');
    assert.strictEqual(qpack.maxBlockedStreams, 50, 'Should use custom max blocked streams');
  });
  
  test('should have correctly initialized static table', () => {
    const qpack = new QPACKCompressionService();
    
    assert.strictEqual(qpack.staticTable.get(':authority'), 0, 'Should have :authority header');
    assert.strictEqual(qpack.staticTable.get(':path'), 1, 'Should have :path header');
    assert.strictEqual(qpack.staticTable.get(':method'), 2, 'Should have :method header');
    assert.strictEqual(qpack.staticTable.get(':scheme'), 3, 'Should have :scheme header');
    assert.strictEqual(qpack.staticTable.get(':status'), 4, 'Should have :status header');
    assert.ok(qpack.staticTable.size > 10, 'Should have multiple static headers');
  });
  
  test('should encode basic headers using static table', () => {
    const qpack = new QPACKCompressionService();
    
    const headers = {
      ':method': 'GET',
      ':path': '/test',
      ':scheme': 'https'
    };
    
    const encoded = qpack.encode(headers);
    assert.ok(Buffer.isBuffer(encoded), 'Encoded result should be Buffer');
    assert.ok(encoded.length > 0, 'Encoded result should have content');
    
    const stats = qpack.getStats();
    assert.strictEqual(stats.encodedHeaders, 1, 'Should increment encoded headers count');
  });
  
  test('should decode basic headers', () => {
    const qpack = new QPACKCompressionService();
    
    const headers = {
      ':method': 'GET',
      ':path': '/test'
    };
    
    const encoded = qpack.encode(headers);
    const decoded = qpack.decode(encoded);
    
    assert.ok(typeof decoded === 'object', 'Decoded result should be object');
    assert.strictEqual(decoded[':method'], 'GET', 'Should decode :method correctly');
    assert.strictEqual(decoded[':path'], '/test', 'Should decode :path correctly');
    
    const stats = qpack.getStats();
    assert.strictEqual(stats.decodedHeaders, 1, 'Should increment decoded headers count');
  });
  
  test('should get header name by index', () => {
    const qpack = new QPACKCompressionService();
    
    assert.strictEqual(qpack._getHeaderNameByIndex(0), ':authority', 'Should get :authority by index 0');
    assert.strictEqual(qpack._getHeaderNameByIndex(1), ':path', 'Should get :path by index 1');
    assert.strictEqual(qpack._getHeaderNameByIndex(2), ':method', 'Should get :method by index 2');
    assert.strictEqual(qpack._getHeaderNameByIndex(999), null, 'Should return null for invalid index');
  });
  
  test('should calculate entry size correctly', () => {
    const qpack = new QPACKCompressionService();
    
    // Test entry size calculation 
    const size1 = qpack._calculateEntrySize('test', 'value');
    assert.strictEqual(size1, 41, 'Should calculate entry size correctly'); 
    
    const size2 = qpack._calculateEntrySize('x-custom-header', 'some-long-value');
    assert.strictEqual(size2, 62, 'Should calculate larger entry size correctly');
  });
  
  test('should insert dynamic entries', () => {
    const qpack = new QPACKCompressionService({ maxTableCapacity: 200 });
    
    qpack.insertDynamicEntry('x-custom', 'test-value');
    
    assert.strictEqual(qpack.dynamicTable.length, 1, 'Should have one entry in dynamic table');
    assert.strictEqual(qpack.dynamicTable[0].name, 'x-custom', 'Should store entry name');
    assert.strictEqual(qpack.dynamicTable[0].value, 'test-value', 'Should store entry value');
    assert.strictEqual(qpack.insertionCount, 1, 'Should increment insertion count');
    assert.ok(qpack.dynamicTableCapacity > 0, 'Should update capacity usage');
    
    const stats = qpack.getStats();
    assert.strictEqual(stats.dynamicInsertions, 1, 'Should increment dynamic insertions stat');
  });
  
  test('should evict entries when table is full', () => {
    const qpack = new QPACKCompressionService({ maxTableCapacity: 100 });
    
    // Insert multiple entries to force eviction
    qpack.insertDynamicEntry('header1', 'value1');
    qpack.insertDynamicEntry('header2', 'value2');
    qpack.insertDynamicEntry('header3', 'value3');
    
    assert.ok(qpack.dynamicTable.length > 0, 'Should have entries in table');
    assert.ok(qpack.dynamicTableCapacity <= qpack.maxTableCapacity, 'Should not exceed capacity');
    
    const stats = qpack.getStats();
    assert.ok(stats.dynamicEvictions > 0, 'Should have evicted some entries');
  });
  
  test('should evict oldest entry correctly', () => {
    const qpack = new QPACKCompressionService({ maxTableCapacity: 200 });
    
    qpack.insertDynamicEntry('first', 'value1');
    qpack.insertDynamicEntry('second', 'value2');
    
    const initialLength = qpack.dynamicTable.length;
    const initialCapacity = qpack.dynamicTableCapacity;
    
    qpack._evictOldestEntry();
    
    assert.strictEqual(qpack.dynamicTable.length, initialLength - 1, 'Should remove one entry');
    assert.ok(qpack.dynamicTableCapacity < initialCapacity, 'Should reduce capacity usage');
  });
  
  test('should find headers in static table', () => {
    const qpack = new QPACKCompressionService();
    
    const result1 = qpack.findHeader(':method', 'GET');
    assert.ok(result1.found, 'Should find :method header');
    assert.strictEqual(result1.table, 'static', 'Should identify as static table');
    assert.ok(typeof result1.index === 'number', 'Should provide index');
    
    const result2 = qpack.findHeader('nonexistent', 'value');
    assert.strictEqual(result2.found, false, 'Should not find nonexistent header');
  });
  
  test('should find headers in dynamic table', () => {
    const qpack = new QPACKCompressionService();
    
    qpack.insertDynamicEntry('x-custom', 'test-value');
    
    const result = qpack.findHeader('x-custom', 'test-value');
    assert.ok(result.found, 'Should find dynamic header');
    assert.strictEqual(result.table, 'dynamic', 'Should identify as dynamic table');
    assert.ok(result.exactMatch, 'Should be exact match');
    assert.ok(typeof result.index === 'number', 'Should provide index');
  });
  
  test('should update table capacity', () => {
    const qpack = new QPACKCompressionService({ maxTableCapacity: 1000 });
    
    qpack.insertDynamicEntry('test', 'value');
    const initialEntries = qpack.dynamicTable.length;
    
    // Reduce capacity to force evictions
    qpack.updateTableCapacity(50);
    
    assert.strictEqual(qpack.maxTableCapacity, 50, 'Should update max table capacity');
    assert.ok(qpack.dynamicTable.length <= initialEntries, 'Should evict entries if needed');
    assert.ok(qpack.dynamicTableCapacity <= 50, 'Should respect new capacity limit');
  });
  
  test('should get statistics', () => {
    const qpack = new QPACKCompressionService();
    
    const stats = qpack.getStats();
    
    assert.ok(typeof stats === 'object', 'Stats should be object');
    assert.ok('encodedHeaders' in stats, 'Should have encodedHeaders');
    assert.ok('decodedHeaders' in stats, 'Should have decodedHeaders');
    assert.ok('dynamicInsertions' in stats, 'Should have dynamicInsertions');
    assert.ok('dynamicEvictions' in stats, 'Should have dynamicEvictions');
    assert.ok('blockedOperations' in stats, 'Should have blockedOperations');
    assert.ok('compressionRatio' in stats, 'Should have compressionRatio');
    assert.ok('dynamicTableSize' in stats, 'Should have dynamicTableSize');
    assert.ok('currentTableCapacity' in stats, 'Should have currentTableCapacity');
    assert.ok('tableUtilization' in stats, 'Should have tableUtilization');
  });
  
  test('should clear dynamic table', () => {
    const qpack = new QPACKCompressionService();
    
    qpack.insertDynamicEntry('test1', 'value1');
    qpack.insertDynamicEntry('test2', 'value2');
    
    assert.ok(qpack.dynamicTable.length > 0, 'Should have entries before clear');
    
    qpack.clearDynamicTable();
    
    assert.strictEqual(qpack.dynamicTable.length, 0, 'Should clear dynamic table');
    assert.strictEqual(qpack.dynamicTableCapacity, 0, 'Should reset capacity usage');
    assert.strictEqual(qpack.insertionCount, 0, 'Should reset insertion count');
  });
  
  test('should encode with stream ID when dynamic table enabled', () => {
    const qpack = new QPACKCompressionService({ maxTableCapacity: 1000 });
    
    const headers = {
      ':method': 'POST',
      'content-type': 'application/json',
      'x-custom': 'value'
    };
    
    const encoded = qpack.encode(headers, 'stream-123');
    assert.ok(Buffer.isBuffer(encoded), 'Should encode with stream ID');
    assert.ok(encoded.length > 0, 'Should have encoded content');
  });
  
  test('should decode with stream ID when dynamic table enabled', () => {
    const qpack = new QPACKCompressionService({ maxTableCapacity: 1000 });
    
    const headers = {
      ':method': 'POST',
      'content-type': 'application/json'
    };
    
    const encoded = qpack.encode(headers, 'stream-123');
    const decoded = qpack.decode(encoded, 'stream-123');
    
    assert.ok(typeof decoded === 'object', 'Should decode with stream ID');
    assert.strictEqual(decoded[':method'], 'POST', 'Should decode method correctly');
    assert.strictEqual(decoded['content-type'], 'application/json', 'Should decode content-type');
  });
  
  test('should use legacy encoding when no table capacity', () => {
    const qpack = new QPACKCompressionService({ maxTableCapacity: 0 });
    
    const headers = { ':method': 'GET', ':path': '/test' };
    
    const encoded = qpack.encode(headers);
    assert.ok(Buffer.isBuffer(encoded), 'Should use legacy encoding');
    
    const decoded = qpack.decode(encoded);
    assert.strictEqual(decoded[':method'], 'GET', 'Should decode using legacy method');
    assert.strictEqual(decoded[':path'], '/test', 'Should decode path using legacy method');
  });
  
  test('should handle empty headers', () => {
    const qpack = new QPACKCompressionService();
    
    const encoded = qpack.encode({});
    assert.ok(Buffer.isBuffer(encoded), 'Should handle empty headers');
    
    const decoded = qpack.decode(encoded);
    assert.ok(typeof decoded === 'object', 'Should decode empty headers');
    assert.strictEqual(Object.keys(decoded).length, 0, 'Decoded should be empty object');
  });
  
  test('should handle null and undefined values', () => {
    const qpack = new QPACKCompressionService();
    
    // Test that null values throw an error
    const headersWithNull = {
      ':method': 'GET',
      'null-header': null
    };
    
    assert.throws(() => {
      qpack.encode(headersWithNull);
    }, /Invalid header value.*null or undefined values not allowed/, 'Should throw for null values');
    
    // Test that undefined values throw an error
    const headersWithUndefined = {
      ':method': 'GET',
      'undefined-header': undefined
    };
    
    assert.throws(() => {
      qpack.encode(headersWithUndefined);
    }, /Invalid header value.*null or undefined values not allowed/, 'Should throw for undefined values');
    
    // Test that valid headers still work
    const validHeaders = {
      ':method': 'GET',
      'valid-header': 'value'
    };
    
    const encoded = qpack.encode(validHeaders);
    const decoded = qpack.decode(encoded);
    
    assert.strictEqual(decoded[':method'], 'GET', 'Should encode valid headers');
    assert.strictEqual(decoded['valid-header'], 'value', 'Should encode valid headers');
  });

  // Global cleanup after all tests
  afterEach(async () => {
    await cleanupTestResources();
  });
});