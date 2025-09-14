import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert';
import { cleanupTestResources } from '../test_helper.js';
import { EventEmitter } from 'events';
import { HTTP3IncomingMessage } from '../../src/models/http3_incoming_message.js';

describe('HTTP3IncomingMessage Unit Tests', () => {
  
  // Helper function to create a mock stream
  function createMockStream() {
    return new EventEmitter();
  }
  
  test('should initialize with basic headers', () => {
    const headers = {
      ':method': 'GET',
      ':path': '/test',
      ':scheme': 'https',
      ':authority': 'example.com',
      'content-type': 'application/json',
      'user-agent': 'HTTP3-Client/1.0'
    };
    
    const mockStream = createMockStream();
    const message = new HTTP3IncomingMessage(mockStream, headers);
    
    assert.ok(message);
    assert.strictEqual(message.stream, mockStream);
    assert.strictEqual(message.method, 'GET');
    assert.strictEqual(message.url, '/test');
    assert.strictEqual(message.headers['content-type'], 'application/json');
    assert.strictEqual(message.headers['user-agent'], 'HTTP3-Client/1.0');
    assert.strictEqual(message.httpVersion, '3.0');
    assert.strictEqual(message.httpVersionMajor, 3);
    assert.strictEqual(message.httpVersionMinor, 0);
    assert.strictEqual(message.complete, false);
    assert.strictEqual(message.aborted, false);
  });
  
  test('should initialize with response headers including status', () => {
    const headers = {
      ':status': '200',
      'content-type': 'text/html',
      'content-length': '1024'
    };
    
    const mockStream = createMockStream();
    const message = new HTTP3IncomingMessage(mockStream, headers);
    
    assert.strictEqual(message.statusCode, 200);
    assert.strictEqual(message.statusMessage, 'OK');
    assert.strictEqual(message.headers['content-type'], 'text/html');
    assert.strictEqual(message.headers['content-length'], '1024');
    assert.strictEqual(message.method, 'GET'); // default
    assert.strictEqual(message.url, '/'); // default
  });
  
  test('should initialize with empty headers', () => {
    const mockStream = createMockStream();
    const message = new HTTP3IncomingMessage(mockStream);
    
    assert.strictEqual(message.method, 'GET');
    assert.strictEqual(message.url, '/');
    assert.strictEqual(message.statusCode, undefined);
    assert.strictEqual(message.statusMessage, '');
    assert.deepStrictEqual(message.headers, {});
    assert.deepStrictEqual(message.rawHeaders, []);
    assert.deepStrictEqual(message.trailers, {});
    assert.deepStrictEqual(message.rawTrailers, []);
  });
  
  test('should initialize without stream', () => {
    const headers = { ':method': 'POST', ':path': '/api' };
    const message = new HTTP3IncomingMessage(null, headers);
    
    assert.strictEqual(message.stream, null);
    assert.strictEqual(message.method, 'POST');
    assert.strictEqual(message.url, '/api');
    assert.strictEqual(message.connection, null);
    assert.strictEqual(message.socket, null);
  });
  
  test('should parse headers correctly filtering pseudo-headers', () => {
    const headers = {
      ':method': 'POST',
      ':path': '/api/users',
      ':scheme': 'https',
      ':authority': 'api.example.com',
      'content-type': 'application/json',
      'authorization': 'Bearer token123',
      'x-custom-header': 'custom-value'
    };
    
    const mockStream = createMockStream();
    const message = new HTTP3IncomingMessage(mockStream, headers);
    
    // Regular headers should be present (lowercased)
    assert.strictEqual(message.headers['content-type'], 'application/json');
    assert.strictEqual(message.headers['authorization'], 'Bearer token123');
    assert.strictEqual(message.headers['x-custom-header'], 'custom-value');
    
    // Pseudo-headers should not be in headers object
    assert.ok(!(':method' in message.headers));
    assert.ok(!(':path' in message.headers));
    assert.ok(!(':scheme' in message.headers));
    assert.ok(!(':authority' in message.headers));
    
    // But should be available as separate properties
    assert.strictEqual(message.method, 'POST');
    assert.strictEqual(message.url, '/api/users');
  });
  
  test('should create raw headers array correctly', () => {
    const headers = {
      ':method': 'GET',
      ':path': '/test',
      'Content-Type': 'text/plain',
      'User-Agent': 'Test-Agent',
      'X-Test-Header': 'test-value'
    };
    
    const mockStream = createMockStream();
    const message = new HTTP3IncomingMessage(mockStream, headers);
    
    // Raw headers should be flat array of [name, value, name, value, ...]
    assert.ok(Array.isArray(message.rawHeaders));
    assert.strictEqual(message.rawHeaders.length, 6); // 3 headers * 2 (name + value)
    
    // Check that pseudo-headers are excluded
    assert.ok(!message.rawHeaders.includes(':method'));
    assert.ok(!message.rawHeaders.includes(':path'));
    
    // Check that regular headers are included
    assert.ok(message.rawHeaders.includes('Content-Type'));
    assert.ok(message.rawHeaders.includes('text/plain'));
    assert.ok(message.rawHeaders.includes('User-Agent'));
    assert.ok(message.rawHeaders.includes('Test-Agent'));
  });
  
  test('should get correct status messages for common status codes', () => {
    const testCases = [
      { status: 100, message: 'Continue' },
      { status: 200, message: 'OK' },
      { status: 201, message: 'Created' },
      { status: 204, message: 'No Content' },
      { status: 301, message: 'Moved Permanently' },
      { status: 400, message: 'Bad Request' },
      { status: 401, message: 'Unauthorized' },
      { status: 404, message: 'Not Found' },
      { status: 500, message: 'Internal Server Error' }
    ];
    
    testCases.forEach(({ status, message }) => {
      const headers = { ':status': status.toString() };
      const mockStream = createMockStream();
      const incomingMsg = new HTTP3IncomingMessage(mockStream, headers);
      
      assert.strictEqual(incomingMsg.statusCode, status);
      assert.strictEqual(incomingMsg.statusMessage, message);
    });
  });
  
  test('should return empty status message for unknown status codes', () => {
    const headers = { ':status': '999' };
    const mockStream = createMockStream();
    const message = new HTTP3IncomingMessage(mockStream, headers);
    
    assert.strictEqual(message.statusCode, 999);
    assert.strictEqual(message.statusMessage, '');
  });
  
  test('should implement _read method', () => {
    const mockStream = createMockStream();
    const message = new HTTP3IncomingMessage(mockStream);
    
    // _read should not throw (it's a no-op in this implementation)
    assert.doesNotThrow(() => {
      message._read(1024);
    });
  });
  
  test('should handle setTimeout with stream support', () => {
    const mockStream = createMockStream();
    let timeoutCalled = false;
    
    mockStream.setTimeout = (timeout, callback) => {
      timeoutCalled = true;
      return mockStream;
    };
    
    const message = new HTTP3IncomingMessage(mockStream);
    
    const result = message.setTimeout(5000, () => {
      // callback
    });
    
    assert.strictEqual(result, message); // Should return this for chaining
    assert.strictEqual(timeoutCalled, true);
  });
  
  test('should handle setTimeout without stream support', () => {
    const mockStream = createMockStream();
    // Don't add setTimeout method to mock
    
    const message = new HTTP3IncomingMessage(mockStream);
    
    const result = message.setTimeout(5000, () => {});
    assert.strictEqual(result, message); // Should still return this
  });
  
  test('should handle setTimeout with null stream', () => {
    const message = new HTTP3IncomingMessage(null);
    
    const result = message.setTimeout(5000, () => {});
    assert.strictEqual(result, message); // Should still return this
  });
  
  test('should handle destroy with stream support', () => {
    const mockStream = createMockStream();
    let destroyCalled = false;
    
    mockStream.destroy = () => {
      destroyCalled = true;
    };
    
    const message = new HTTP3IncomingMessage(mockStream);
    
    const result = message.destroy();
    
    assert.strictEqual(destroyCalled, true);
    assert.strictEqual(result, message);
  });
  
  test('should handle destroy without stream support', () => {
    const mockStream = createMockStream();
    // Don't add destroy method to mock
    
    const message = new HTTP3IncomingMessage(mockStream);
    
    assert.doesNotThrow(() => {
      const result = message.destroy();
      assert.strictEqual(result, message);
    });
  });
  
  test('should handle destroy with null stream', () => {
    const message = new HTTP3IncomingMessage(null);
    
    assert.doesNotThrow(() => {
      const result = message.destroy();
      assert.strictEqual(result, message);
    });
  });
  
  test('should report readable status correctly', () => {
    const mockStream = createMockStream();
    const message = new HTTP3IncomingMessage(mockStream);
    
    // Initially readable
    assert.strictEqual(message.readable, true);
    
    // After completion
    message.complete = true;
    assert.strictEqual(message.readable, false);
    
    // Reset and check aborted
    message.complete = false;
    message.aborted = true;
    assert.strictEqual(message.readable, false);
    
    // Both false
    message.complete = true;
    message.aborted = true;
    assert.strictEqual(message.readable, false);
  });
  
  test('should report readableEnded status correctly', () => {
    const mockStream = createMockStream();
    const message = new HTTP3IncomingMessage(mockStream);
    
    assert.strictEqual(message.readableEnded, false);
    
    message.complete = true;
    assert.strictEqual(message.readableEnded, true);
  });
  
  test('should provide comprehensive stats', () => {
    const headers = {
      ':method': 'POST',
      ':path': '/api/users',
      ':status': '201',
      'content-type': 'application/json',
      'authorization': 'Bearer token',
      'x-custom': 'value'
    };
    
    const mockStream = createMockStream();
    const message = new HTTP3IncomingMessage(mockStream, headers);
    
    // Add some trailers
    message.trailers = { 'x-trailer': 'trailer-value' };
    message.complete = true;
    
    const stats = message.stats;
    
    assert.strictEqual(stats.method, 'POST');
    assert.strictEqual(stats.url, '/api/users');
    assert.strictEqual(stats.statusCode, 201);
    assert.strictEqual(stats.httpVersion, '3.0');
    assert.strictEqual(stats.headersCount, 3); // Excluding pseudo-headers
    assert.strictEqual(stats.trailersCount, 1);
    assert.strictEqual(stats.complete, true);
    assert.strictEqual(stats.aborted, false);
    assert.strictEqual(stats.readable, false); // complete = true makes it not readable
  });
  
  test('should handle case-sensitive header names properly', () => {
    const headers = {
      'Content-Type': 'application/json',
      'AUTHORIZATION': 'Bearer token',
      'x-Custom-Header': 'custom-value'
    };
    
    const mockStream = createMockStream();
    const message = new HTTP3IncomingMessage(mockStream, headers);
    
    // Headers should be lowercased
    assert.strictEqual(message.headers['content-type'], 'application/json');
    assert.strictEqual(message.headers['authorization'], 'Bearer token');
    assert.strictEqual(message.headers['x-custom-header'], 'custom-value');
    
    // Original case should not exist
    assert.ok(!('Content-Type' in message.headers));
    assert.ok(!('AUTHORIZATION' in message.headers));
    assert.ok(!('x-Custom-Header' in message.headers));
  });
  
  test('should test all status message mappings', () => {
    // Test all status codes in the _getStatusMessage method
    const statusCodes = [
      100, 101, 200, 201, 202, 204, 301, 302, 304, 
      400, 401, 403, 404, 405, 500, 501, 502, 503
    ];
    
    statusCodes.forEach(code => {
      const headers = { ':status': code.toString() };
      const message = new HTTP3IncomingMessage(null, headers);
      assert.ok(message.statusMessage.length > 0, `Status ${code} should have a message`);
    });
  });
  
  test('should handle edge case with no status code', () => {
    const headers = {}; // No :status header
    const message = new HTTP3IncomingMessage(null, headers);
    
    assert.strictEqual(message.statusCode, undefined);
    assert.strictEqual(message.statusMessage, '');
  });
  
  test('should handle stream event setup with null stream', () => {
    // This should not throw and should handle the null stream gracefully
    const message = new HTTP3IncomingMessage(null, {});
    
    assert.strictEqual(message.stream, null);
    assert.strictEqual(message.complete, false);
    assert.strictEqual(message.aborted, false);
  });
  
  test('should test private parseHeaders method with empty object', () => {
    const mockStream = createMockStream();
    const message = new HTTP3IncomingMessage(mockStream, {});
    
    // Verify that _parseHeaders handled empty headers correctly
    assert.deepStrictEqual(message.headers, {});
    assert.deepStrictEqual(message.rawHeaders, []);
  });
  
  test('should test private getRawHeaders method with pseudo-headers only', () => {
    const headers = {
      ':method': 'GET',
      ':path': '/test',
      ':authority': 'example.com'
    };
    
    const mockStream = createMockStream();
    const message = new HTTP3IncomingMessage(mockStream, headers);
    
    // Should have empty rawHeaders since all are pseudo-headers
    assert.deepStrictEqual(message.rawHeaders, []);
  });
  
  test('should handle status message edge cases', () => {
    // Test that _getStatusMessage handles all code paths
    const testCases = [
      { status: null, expected: '' },
      { status: undefined, expected: '' },
      { status: 0, expected: '' },
      { status: 999, expected: '' } // Unknown status
    ];
    
    testCases.forEach(({ status, expected }) => {
      const headers = status ? { ':status': status.toString() } : {};
      const message = new HTTP3IncomingMessage(null, headers);
      
      if (status) {
        assert.strictEqual(message.statusMessage, expected);
      } else {
        assert.strictEqual(message.statusMessage, expected);
      }
    });
  });

  // Global cleanup after all tests
  afterEach(async () => {
    await cleanupTestResources();
  });
});