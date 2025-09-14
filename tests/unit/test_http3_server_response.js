import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert';
import { cleanupTestResources } from '../test_helper.js';
import { EventEmitter } from 'events';
import { HTTP3ServerResponse, HTTP3PushResponse } from '../../src/models/http3_server_response.js';

describe('HTTP3ServerResponse Unit Tests', () => {
  
  // Helper function to create a mock stream
  function createMockStream() {
    const stream = new EventEmitter();
    stream.sendHeaders = () => {};
    stream.write = (chunk, encoding, callback) => {
      if (callback) process.nextTick(callback);
    };
    stream.end = (data, encoding, callback) => {
      if (typeof data === 'function') callback = data;
      if (typeof encoding === 'function') callback = encoding;
      if (callback) process.nextTick(callback);
    };
    stream.addTrailers = () => {};
    stream.setTimeout = () => {};
    stream.setPriority = () => {};
    return stream;
  }
  
  test('should initialize with default properties', () => {
    const mockStream = createMockStream();
    const response = new HTTP3ServerResponse(mockStream);
    
    assert.ok(response);
    assert.strictEqual(response.stream, mockStream);
    assert.strictEqual(response.statusCode, 200);
    assert.strictEqual(response.statusMessage, 'OK');
    assert.deepStrictEqual(response.headers, {});
    assert.deepStrictEqual(response.trailers, {});
    assert.strictEqual(response.headersSent, false);
    assert.strictEqual(response.finished, false);
    assert.strictEqual(response._writableEnded, false);
    assert.ok(response.pushStreams instanceof Map);
    assert.strictEqual(response.pushStreams.size, 0);
  });
  
  test('should set header correctly', () => {
    const mockStream = createMockStream();
    const response = new HTTP3ServerResponse(mockStream);
    
    const result = response.setHeader('Content-Type', 'application/json');
    
    assert.strictEqual(result, response); // Should return this for chaining
    assert.strictEqual(response.headers['content-type'], 'application/json');
  });
  
  test('should get header correctly', () => {
    const mockStream = createMockStream();
    const response = new HTTP3ServerResponse(mockStream);
    
    response.setHeader('Content-Type', 'text/html');
    response.setHeader('X-Custom-Header', 'custom-value');
    
    assert.strictEqual(response.getHeader('content-type'), 'text/html');
    assert.strictEqual(response.getHeader('Content-Type'), 'text/html'); // Case insensitive
    assert.strictEqual(response.getHeader('x-custom-header'), 'custom-value');
    assert.strictEqual(response.getHeader('non-existent'), undefined);
  });
  
  test('should get all headers correctly', () => {
    const mockStream = createMockStream();
    const response = new HTTP3ServerResponse(mockStream);
    
    response.setHeader('Content-Type', 'application/json');
    response.setHeader('Authorization', 'Bearer token');
    
    const headers = response.getHeaders();
    
    assert.deepStrictEqual(headers, {
      'content-type': 'application/json',
      'authorization': 'Bearer token'
    });
    
    // Should be a copy, not reference
    headers['new-header'] = 'value';
    assert.strictEqual(response.getHeader('new-header'), undefined);
  });
  
  test('should remove header correctly', () => {
    const mockStream = createMockStream();
    const response = new HTTP3ServerResponse(mockStream);
    
    response.setHeader('Content-Type', 'application/json');
    response.setHeader('Authorization', 'Bearer token');
    
    const result = response.removeHeader('content-type');
    
    assert.strictEqual(result, response); // Should return this for chaining
    assert.strictEqual(response.getHeader('content-type'), undefined);
    assert.strictEqual(response.getHeader('authorization'), 'Bearer token'); // Should not affect other headers
  });
  
  test('should check if header exists', () => {
    const mockStream = createMockStream();
    const response = new HTTP3ServerResponse(mockStream);
    
    response.setHeader('Content-Type', 'application/json');
    
    assert.strictEqual(response.hasHeader('content-type'), true);
    assert.strictEqual(response.hasHeader('Content-Type'), true); // Case insensitive
    assert.strictEqual(response.hasHeader('authorization'), false);
  });
  
  test('should get header names', () => {
    const mockStream = createMockStream();
    const response = new HTTP3ServerResponse(mockStream);
    
    response.setHeader('Content-Type', 'application/json');
    response.setHeader('Authorization', 'Bearer token');
    
    const headerNames = response.getHeaderNames();
    
    assert.ok(Array.isArray(headerNames));
    assert.strictEqual(headerNames.length, 2);
    assert.ok(headerNames.includes('content-type'));
    assert.ok(headerNames.includes('authorization'));
  });
  
  test('should add trailers correctly', () => {
    const mockStream = createMockStream();
    const response = new HTTP3ServerResponse(mockStream);
    
    const trailers = {
      'X-Trailer-1': 'value1',
      'X-Trailer-2': 'value2'
    };
    
    const result = response.addTrailers(trailers);
    
    assert.strictEqual(result, response); // Should return this for chaining
    assert.strictEqual(response.trailers['x-trailer-1'], 'value1');
    assert.strictEqual(response.trailers['x-trailer-2'], 'value2');
  });
  
  test('should write head with status code only', () => {
    const mockStream = createMockStream();
    let headersSent = false;
    
    mockStream.sendHeaders = (headers) => {
      assert.strictEqual(headers[':status'], '404');
      headersSent = true;
    };
    
    const response = new HTTP3ServerResponse(mockStream);
    
    const result = response.writeHead(404);
    
    assert.strictEqual(result, response); // Should return this for chaining
    assert.strictEqual(response.statusCode, 404);
    assert.strictEqual(response.headersSent, true);
    assert.strictEqual(headersSent, true);
  });
  
  test('should write head with status code and status message', () => {
    const mockStream = createMockStream();
    let headersSent = false;
    
    mockStream.sendHeaders = (headers) => {
      assert.strictEqual(headers[':status'], '201');
      headersSent = true;
    };
    
    const response = new HTTP3ServerResponse(mockStream);
    
    response.writeHead(201, 'Created');
    
    assert.strictEqual(response.statusCode, 201);
    assert.strictEqual(response.statusMessage, 'Created');
    assert.strictEqual(headersSent, true);
  });
  
  test('should write head with status code and headers object', () => {
    const mockStream = createMockStream();
    let sentHeaders = null;
    
    mockStream.sendHeaders = (headers) => {
      sentHeaders = headers;
    };
    
    const response = new HTTP3ServerResponse(mockStream);
    const headersObj = {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-cache'
    };
    
    response.writeHead(200, headersObj);
    
    assert.strictEqual(response.statusCode, 200);
    assert.strictEqual(response.getHeader('content-type'), 'application/json');
    assert.strictEqual(response.getHeader('cache-control'), 'no-cache');
    assert.strictEqual(sentHeaders[':status'], '200');
    assert.strictEqual(sentHeaders['content-type'], 'application/json');
  });
  
  test('should write head with status code, status message, and headers', () => {
    const mockStream = createMockStream();
    const response = new HTTP3ServerResponse(mockStream);
    
    const headersObj = {
      'Content-Type': 'text/plain'
    };
    
    response.writeHead(201, 'Created', headersObj);
    
    assert.strictEqual(response.statusCode, 201);
    assert.strictEqual(response.statusMessage, 'Created');
    assert.strictEqual(response.getHeader('content-type'), 'text/plain');
  });
  
  test('should throw error when setting headers after they are sent', () => {
    const mockStream = createMockStream();
    const response = new HTTP3ServerResponse(mockStream);
    
    response.writeHead(200);
    
    assert.throws(() => {
      response.setHeader('Content-Type', 'application/json');
    }, /Cannot set headers after they are sent to the client/);
    
    assert.throws(() => {
      response.writeHead(201);
    }, /Cannot set headers after they are sent to the client/);
    
    assert.throws(() => {
      response.removeHeader('content-type');
    }, /Cannot remove headers after they are sent to the client/);
  });
  
  test('should flush headers', () => {
    const mockStream = createMockStream();
    let headersSent = false;
    
    mockStream.sendHeaders = () => {
      headersSent = true;
    };
    
    const response = new HTTP3ServerResponse(mockStream);
    
    response.flushHeaders();
    
    assert.strictEqual(response.headersSent, true);
    assert.strictEqual(headersSent, true);
  });
  
  test('should set priority', () => {
    const mockStream = createMockStream();
    let prioritySet = false;
    let setPriorityValue = null;
    
    mockStream.setPriority = (priority) => {
      prioritySet = true;
      setPriorityValue = priority;
    };
    
    const response = new HTTP3ServerResponse(mockStream);
    const priority = { urgency: 1, incremental: false };
    
    const result = response.setPriority(priority);
    
    assert.strictEqual(result, response); // Should return this for chaining
    assert.strictEqual(prioritySet, true);
    assert.deepStrictEqual(setPriorityValue, priority);
  });
  
  test('should handle set priority with no stream support', () => {
    const mockStream = createMockStream();
    delete mockStream.setPriority; // Remove the method
    
    const response = new HTTP3ServerResponse(mockStream);
    
    // Should not throw
    const result = response.setPriority({ urgency: 1, incremental: false });
    assert.strictEqual(result, response);
  });
  
  test('should set timeout', () => {
    const mockStream = createMockStream();
    let timeoutSet = false;
    let timeoutValue = null;
    let timeoutCallback = null;
    
    mockStream.setTimeout = (timeout, callback) => {
      timeoutSet = true;
      timeoutValue = timeout;
      timeoutCallback = callback;
    };
    
    const response = new HTTP3ServerResponse(mockStream);
    const callback = () => {};
    
    const result = response.setTimeout(5000, callback);
    
    assert.strictEqual(result, response); // Should return this for chaining
    assert.strictEqual(timeoutSet, true);
    assert.strictEqual(timeoutValue, 5000);
    assert.strictEqual(timeoutCallback, callback);
  });
  
  test('should handle timeout with no stream support', () => {
    const mockStream = createMockStream();
    delete mockStream.setTimeout; // Remove the method
    
    const response = new HTTP3ServerResponse(mockStream);
    
    // Should not throw
    const result = response.setTimeout(5000, () => {});
    assert.strictEqual(result, response);
  });
  
  test('should provide comprehensive stats', () => {
    const mockStream = createMockStream();
    const response = new HTTP3ServerResponse(mockStream);
    
    response.statusCode = 201;
    response.statusMessage = 'Created';
    response.setHeader('Content-Type', 'application/json');
    response.addTrailers({ 'X-Trailer': 'value' });
    response.finished = true;
    
    const stats = response.stats;
    
    assert.strictEqual(stats.statusCode, 201);
    assert.strictEqual(stats.statusMessage, 'Created');
    assert.strictEqual(stats.headersSent, false);
    assert.strictEqual(stats.finished, true);
    assert.strictEqual(stats.headersCount, 1);
    assert.strictEqual(stats.trailersCount, 1);
    assert.strictEqual(stats.pushStreams, 0);
  });
  
  test('should handle _write method', async () => {
    const mockStream = createMockStream();
    let writeCalled = false;
    let writeChunk = null;
    let writeEncoding = null;
    
    mockStream.write = (chunk, encoding, callback) => {
      writeCalled = true;
      writeChunk = chunk;
      writeEncoding = encoding;
      process.nextTick(callback);
    };
    
    const response = new HTTP3ServerResponse(mockStream);
    const testChunk = Buffer.from('Hello World');
    
    return new Promise((resolve, reject) => {
      response._write(testChunk, 'utf8', (error) => {
        if (error) {
          reject(error);
        } else {
          assert.strictEqual(writeCalled, true);
          assert.deepStrictEqual(writeChunk, testChunk);
          assert.strictEqual(writeEncoding, 'utf8');
          assert.strictEqual(response.headersSent, true); // Should send headers first
          resolve();
        }
      });
    });
  });
  
  test('should handle _write method with stream error', async () => {
    const mockStream = createMockStream();
    const testError = new Error('Stream write error');
    
    mockStream.write = (chunk, encoding, callback) => {
      process.nextTick(() => callback(testError));
    };
    
    const response = new HTTP3ServerResponse(mockStream);
    const testChunk = Buffer.from('Hello World');
    
    return new Promise((resolve) => {
      response._write(testChunk, 'utf8', (error) => {
        assert.strictEqual(error, testError);
        resolve();
      });
    });
  });
  
  test('should handle _write method without stream', async () => {
    const mockStream = createMockStream();
    delete mockStream.write; // Remove the method
    
    const response = new HTTP3ServerResponse(mockStream);
    const testChunk = Buffer.from('Hello World');
    
    return new Promise((resolve) => {
      response._write(testChunk, 'utf8', (error) => {
        assert.ok(error instanceof Error);
        assert.ok(error.message.includes('Stream not available'));
        resolve();
      });
    });
  });
  
  test('should handle _final method', async () => {
    const mockStream = createMockStream();
    let streamEnded = false;
    
    mockStream.end = (data, encoding, callback) => {
      streamEnded = true;
      process.nextTick(callback);
    };
    
    const response = new HTTP3ServerResponse(mockStream);
    
    return new Promise((resolve) => {
      response._final((error) => {
        assert.strictEqual(error, undefined);
        assert.strictEqual(streamEnded, true);
        assert.strictEqual(response.finished, true);
        resolve();
      });
    });
  });
  
  test('should handle _final method without stream', async () => {
    const response = new HTTP3ServerResponse(null);
    
    return new Promise((resolve) => {
      response._final((error) => {
        assert.strictEqual(error, undefined);
        assert.strictEqual(response.finished, true);
        resolve();
      });
    });
  });
  
  test('should handle end method with data', () => {
    const mockStream = createMockStream();
    const response = new HTTP3ServerResponse(mockStream);
    
    const testData = 'Response body';
    let callbackCalled = false;
    
    const result = response.end(testData, 'utf8', () => {
      callbackCalled = true;
    });
    
    assert.strictEqual(result, response);
    assert.strictEqual(response.finished, true);
    assert.strictEqual(response._writableEnded, true);
    
    // Give time for async operations
    setTimeout(() => {
      assert.strictEqual(callbackCalled, true);
    }, 10);
  });
  
  test('should handle end method with callback as first parameter', () => {
    const mockStream = createMockStream();
    const response = new HTTP3ServerResponse(mockStream);
    
    let callbackCalled = false;
    
    response.end(() => {
      callbackCalled = true;
    });
    
    assert.strictEqual(response.finished, true);
    
    setTimeout(() => {
      assert.strictEqual(callbackCalled, true);
    }, 10);
  });
  
  test('should handle end method with encoding as second parameter callback', () => {
    const mockStream = createMockStream();
    const response = new HTTP3ServerResponse(mockStream);
    
    let callbackCalled = false;
    
    response.end('test data', () => {
      callbackCalled = true;
    });
    
    assert.strictEqual(response.finished, true);
    
    setTimeout(() => {
      assert.strictEqual(callbackCalled, true);
    }, 10);
  });
  
  test('should send trailers on end', () => {
    const mockStream = createMockStream();
    let trailersAdded = false;
    let addedTrailers = null;
    
    mockStream.addTrailers = (trailers) => {
      trailersAdded = true;
      addedTrailers = trailers;
    };
    
    const response = new HTTP3ServerResponse(mockStream);
    response.addTrailers({ 'X-Final': 'trailer-value' });
    
    response.end();
    
    assert.strictEqual(trailersAdded, true);
    assert.deepStrictEqual(addedTrailers, { 'x-final': 'trailer-value' });
  });
  
  test('should not send trailers if none exist', () => {
    const mockStream = createMockStream();
    let trailersAdded = false;
    
    mockStream.addTrailers = () => {
      trailersAdded = true;
    };
    
    const response = new HTTP3ServerResponse(mockStream);
    
    response.end();
    
    assert.strictEqual(trailersAdded, false);
  });
  
  test('should handle end when already finished', () => {
    const mockStream = createMockStream();
    const response = new HTTP3ServerResponse(mockStream);
    
    response.finished = true;
    
    const result = response.end('more data');
    
    assert.strictEqual(result, response); // Should still return this
  });
  
  test('should throw error when writing head without stream', () => {
    const response = new HTTP3ServerResponse(null);
    
    assert.throws(() => {
      response.writeHead(200);
    }, /Cannot write headers - stream not available/);
  });
  
  test('should throw error when writing head with stream missing sendHeaders', () => {
    const mockStream = createMockStream();
    delete mockStream.sendHeaders;
    
    const response = new HTTP3ServerResponse(mockStream);
    
    assert.throws(() => {
      response.writeHead(200);
    }, /Cannot write headers - stream not available/);
  });
  
  test('should handle _writeHead when headers already sent', () => {
    const mockStream = createMockStream();
    let sendHeadersCalled = 0;
    
    mockStream.sendHeaders = () => {
      sendHeadersCalled++;
    };
    
    const response = new HTTP3ServerResponse(mockStream);
    
    response._writeHead();
    response._writeHead(); // Should not send again
    
    assert.strictEqual(sendHeadersCalled, 1);
    assert.strictEqual(response.headersSent, true);
  });

  // Global cleanup after all tests
  afterEach(async () => {
    await cleanupTestResources();
  });
});