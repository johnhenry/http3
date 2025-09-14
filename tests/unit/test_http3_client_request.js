import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert';
import { cleanupTestResources } from '../test_helper.js';
import { EventEmitter } from 'events';
import { HTTP3ClientRequest } from '../../src/models/http3_client_request.js';

describe('HTTP3ClientRequest Core Functionality Tests', () => {
  
  // Helper function to create a controlled mock session that prevents localhost simulation
  function createMockSession(options = {}) {
    const mockSession = new EventEmitter();
    
    // Always set serverIntegration to true to prevent localhost simulation
    mockSession.serverIntegration = true;
    
    mockSession.request = function() {
      const mockStream = new EventEmitter();
      mockStream.streamId = options.streamId || 1;
      
      mockStream.write = function(chunk, encoding, callback) {
        if (callback) process.nextTick(callback);
        return true;
      };
      
      mockStream.sendHeaders = function(headers) {
        this.headers = headers;
        return true;
      };
      
      mockStream.close = function() {
        process.nextTick(() => this.emit('close'));
      };
      
      mockStream.setPriority = function(priority) {
        this.priority = priority;
      };
      
      mockStream.addTrailers = function(headers) {
        this.trailers = headers;
      };
      
      return mockStream;
    };
    
    return mockSession;
  }
  
  test('should initialize with basic options', () => {
    const mockSession = createMockSession();
    // Use non-localhost hostname to avoid simulation
    const options = { hostname: 'api.example.com' };
    const request = new HTTP3ClientRequest(mockSession, options);
    
    assert.ok(request);
    assert.strictEqual(request.session, mockSession);
    assert.strictEqual(request.method, 'GET');
    assert.strictEqual(request.hostname, 'api.example.com');
    assert.strictEqual(request.headersSent, false);
    assert.strictEqual(request.finished, false);
    assert.strictEqual(request.aborted, false);
  });
  
  test('should initialize with custom options', () => {
    const mockSession = createMockSession();
    const options = {
      method: 'POST',
      path: '/api/test',
      hostname: 'api.example.com',
      port: 8443,
      headers: { 'content-type': 'application/json' },
      priority: { urgency: 1, incremental: true },
      timeout: 5000
    };
    
    const request = new HTTP3ClientRequest(mockSession, options);
    
    assert.strictEqual(request.method, 'POST');
    assert.strictEqual(request.path, '/api/test');
    assert.strictEqual(request.hostname, 'api.example.com');
    assert.strictEqual(request.port, 8443);
    assert.strictEqual(request.headers['content-type'], 'application/json');
    assert.strictEqual(request.priority.urgency, 1);
    assert.strictEqual(request.priority.incremental, true);
    assert.strictEqual(request.timeout, 5000);
  });
  
  test('should set and get headers correctly', () => {
    const mockSession = createMockSession();
    const request = new HTTP3ClientRequest(mockSession, { hostname: 'api.example.com' });
    
    const result = request.setHeader('Content-Type', 'application/json');
    
    assert.strictEqual(result, request);
    assert.strictEqual(request.getHeader('Content-Type'), 'application/json');
    assert.strictEqual(request.getHeader('content-type'), 'application/json');
  });
  
  test('should remove headers correctly', () => {
    const mockSession = createMockSession();
    const request = new HTTP3ClientRequest(mockSession, { hostname: 'api.example.com' });
    
    request.setHeader('Content-Type', 'application/json');
    const result = request.removeHeader('Content-Type');
    
    assert.strictEqual(result, request);
    assert.strictEqual(request.getHeader('Content-Type'), undefined);
  });
  
  test('should throw error when modifying headers after sent', () => {
    const mockSession = createMockSession();
    const request = new HTTP3ClientRequest(mockSession, { hostname: 'api.example.com' });
    
    request.headersSent = true;
    
    assert.throws(() => {
      request.setHeader('Content-Type', 'application/json');
    }, /Cannot set headers after they are sent/);
    
    assert.throws(() => {
      request.removeHeader('Content-Type');
    }, /Cannot remove headers after they are sent/);
  });
  
  test('should set priority correctly', () => {
    const mockSession = createMockSession();
    const request = new HTTP3ClientRequest(mockSession, { hostname: 'api.example.com' });
    
    const result = request.setPriority({ urgency: 0, incremental: true });
    
    assert.strictEqual(result, request);
    assert.strictEqual(request.priority.urgency, 0);
    assert.strictEqual(request.priority.incremental, true);
  });
  
  test('should handle abort correctly', () => {
    const mockSession = createMockSession();
    const request = new HTTP3ClientRequest(mockSession, { hostname: 'api.example.com' });
    
    request.abort();
    
    assert.strictEqual(request.aborted, true);
  });
  
  test('should emit abort event', (t, done) => {
    const mockSession = createMockSession();
    const request = new HTTP3ClientRequest(mockSession, { hostname: 'api.example.com' });
    
    request.on('abort', () => {
      assert.strictEqual(request.aborted, true);
      done();
    });
    
    request.abort();
  });
  
  test('should handle trailers correctly', () => {
    const mockSession = createMockSession();
    const request = new HTTP3ClientRequest(mockSession, { hostname: 'api.example.com' });
    
    const trailers = { 'x-trailer': 'trailer-value' };
    const result = request.addTrailers(trailers);
    
    assert.strictEqual(result, request);
    assert.strictEqual(request.stream.trailers, trailers);
  });
  
  test('should throw error when adding trailers without support', () => {
    const mockSession = createMockSession();
    const request = new HTTP3ClientRequest(mockSession, { hostname: 'api.example.com' });
    
    // Remove addTrailers method
    delete request.stream.addTrailers;
    
    assert.throws(() => {
      request.addTrailers({ 'x-trailer': 'value' });
    }, /Cannot add trailers - stream does not support trailers/);
  });
  
  test('should handle _write method', (t, done) => {
    const mockSession = createMockSession();
    const request = new HTTP3ClientRequest(mockSession, { hostname: 'api.example.com' });
    
    const chunk = Buffer.from('test data');
    
    request._write(chunk, 'utf8', (error) => {
      assert.ok(!error);
      assert.strictEqual(request.headersSent, true);
      done();
    });
  });
  
  test('should handle _write when aborted', (t, done) => {
    const mockSession = createMockSession();
    const request = new HTTP3ClientRequest(mockSession, { hostname: 'api.example.com' });
    
    request.aborted = true;
    const chunk = Buffer.from('test data');
    
    request._write(chunk, 'utf8', (error) => {
      assert.ok(error);
      assert.strictEqual(error.message, 'Request aborted');
      done();
    });
  });
  
  test('should end request correctly', () => {
    const mockSession = createMockSession();
    const request = new HTTP3ClientRequest(mockSession, { hostname: 'api.example.com' });
    
    const result = request.end();
    
    assert.strictEqual(result, request);
    assert.strictEqual(request.finished, true);
    assert.strictEqual(request.headersSent, true);
  });
  
  test('should not end request twice', () => {
    const mockSession = createMockSession();
    const request = new HTTP3ClientRequest(mockSession, { hostname: 'api.example.com' });
    
    request.end();
    assert.strictEqual(request.finished, true);
    
    const result = request.end();
    assert.strictEqual(result, request);
  });
  
  test('should set response callback', () => {
    const mockSession = createMockSession();
    const request = new HTTP3ClientRequest(mockSession, { hostname: 'api.example.com' });
    
    const callback = () => {};
    const result = request.onResponse(callback);
    
    assert.strictEqual(result, request);
    assert.strictEqual(request.responseCallback, callback);
  });
  
  test('should send correct HTTP/3 headers', () => {
    const mockSession = createMockSession();
    const options = {
      method: 'POST',
      path: '/api/test',
      hostname: 'api.example.com',
      port: 8443,
      headers: { 'content-type': 'application/json' }
    };
    
    const request = new HTTP3ClientRequest(mockSession, options);
    request._sendHeaders();
    
    assert.ok(request.stream.headers);
    assert.strictEqual(request.stream.headers[':method'], 'POST');
    assert.strictEqual(request.stream.headers[':path'], '/api/test');
    assert.strictEqual(request.stream.headers[':scheme'], 'https');
    assert.strictEqual(request.stream.headers[':authority'], 'api.example.com:8443');
    assert.strictEqual(request.stream.headers['content-type'], 'application/json');
    assert.strictEqual(request.headersSent, true);
  });
  
  test('should handle invalid session', (t, done) => {
    const invalidSession = {};
    const request = new HTTP3ClientRequest(invalidSession, { hostname: 'api.example.com' });
    
    request.on('error', (error) => {
      assert.ok(error);
      assert.strictEqual(error.message, 'Invalid session or session does not support requests');
      done();
    });
  });
  
  test('should handle response creation', (t, done) => {
    const mockSession = createMockSession();
    const request = new HTTP3ClientRequest(mockSession, { hostname: 'api.example.com' });
    
    request.on('response', (response) => {
      assert.ok(response);
      assert.strictEqual(response.statusCode, 200);
      assert.strictEqual(response.statusMessage, 'OK');
      assert.strictEqual(response.headers['content-type'], 'application/json');
      done();
    });
    
    // Manually trigger response
    const headers = {
      ':status': '200',
      'content-type': 'application/json'
    };
    
    request._handleResponse(headers);
  });
  
  test('should call response callback', (t, done) => {
    const mockSession = createMockSession();
    const request = new HTTP3ClientRequest(mockSession, { hostname: 'api.example.com' });
    
    request.onResponse((response) => {
      assert.ok(response);
      assert.strictEqual(response.statusCode, 201);
      done();
    });
    
    const headers = {
      ':status': '201',
      'content-type': 'application/json'
    };
    
    request._handleResponse(headers);
  });

  // Global cleanup after all tests
  afterEach(async () => {
    await cleanupTestResources();
  });
});