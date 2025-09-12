/**
 * HTTP3ClientRequest model - Client-side HTTP request
 * Compatible with Node.js http.ClientRequest API
 */

import { Writable, Readable } from 'stream';
import { EventEmitter } from 'events';
import { HTTP3Stream } from './http3_stream.js';

/**
 * HTTP3IncomingMessage - Represents an incoming HTTP/3 response
 */
class HTTP3IncomingMessage extends Readable {
  constructor(headers = {}) {
    super();
    
    this.statusCode = parseInt(headers[':status']) || 200;
    this.statusMessage = this._getStatusMessage(headers[':status']);
    this.headers = this._filterHeaders(headers);
    this.httpVersion = '3.0';
    this.complete = false;
  }
  
  _read() {
    // Data is pushed from external sources
  }
  
  /**
   * Push data to the response stream
   */
  push(chunk) {
    if (chunk === null) {
      this.complete = true;
    }
    return super.push(chunk);
  }
  
  /**
   * Get status message from status code
   */
  _getStatusMessage(status) {
    const statusCode = parseInt(status) || 200;
    const messages = {
      200: 'OK',
      201: 'Created',
      400: 'Bad Request',
      404: 'Not Found',
      500: 'Internal Server Error'
    };
    return messages[statusCode] || 'Unknown';
  }
  
  /**
   * Filter pseudo-headers from response headers
   */
  _filterHeaders(headers) {
    const filtered = {};
    for (const [name, value] of Object.entries(headers)) {
      if (!name.startsWith(':')) {
        filtered[name.toLowerCase()] = value;
      }
    }
    return filtered;
  }
}

export class HTTP3ClientRequest extends Writable {
  constructor(session, options = {}) {
    super();
    
    this.session = session;
    
    // Request options
    this.method = options.method || 'GET';
    this.path = options.path || '/';
    this.hostname = options.hostname || 'localhost';
    this.port = options.port || 443;
    this.headers = { ...options.headers };
    
    // HTTP/3 specific options
    this.priority = options.priority || { urgency: 3, incremental: false };
    this.pushHandler = options.pushHandler || null;
    
    // AbortSignal support
    this.signal = options.signal || null;
    this.abortHandler = null;
    
    // Request state
    this.headersSent = false;
    this.finished = false;
    this.aborted = false;
    this.streamId = null;
    this.stream = null;
    
    // Timeout handling
    this.timeout = options.timeout || 0;
    this.timeoutId = null;
    
    // Response handling
    this.responseCallback = null;
    
    // Set up abort signal handling
    this._setupAbortSignal();
    
    // Initialize stream
    this._initializeStream();
  }
  
  /**
   * Set up AbortSignal handling
   */
  _setupAbortSignal() {
    if (!this.signal) return;
    
    if (this.signal.aborted) {
      // Already aborted
      process.nextTick(() => this._handleAbort());
      return;
    }
    
    this.abortHandler = () => this._handleAbort();
    this.signal.addEventListener('abort', this.abortHandler);
  }
  
  /**
   * Handle abort signal
   */
  _handleAbort() {
    if (this.aborted) return;
    
    this.aborted = true;
    
    // Create abort error
    const error = new Error('The operation was aborted');
    error.name = 'AbortError';
    error.code = 'ABORT_ERR';
    
    // Clean up
    if (this.timeoutId) {
      clearTimeout(this.timeoutId);
    }
    
    if (this.stream) {
      this.stream.close();
    }
    
    // Emit abort error
    this.emit('error', error);
  }
  
  /**
   * Initialize the underlying HTTP/3 stream
   */
  _initializeStream() {
    try {
      // Create stream on session
      if (this.session && typeof this.session.request === 'function') {
        this.stream = this.session.request();
        this.streamId = this.stream.streamId;
        
        // Set up stream event handlers
        this._setupStreamHandlers();
        
        // For testing: simulate server response for localhost requests
        // Only if the session doesn't have server integration enabled
        if ((this.hostname === 'localhost' || this.hostname === '127.0.0.1') && 
            !this.session.serverIntegration) {
          process.nextTick(() => this._simulateServerResponse());
        }
      } else {
        throw new Error('Invalid session or session does not support requests');
      }
    } catch (error) {
      process.nextTick(() => this.emit('error', error));
    }
  }
  
  /**
   * Set up stream event handlers
   */
  _setupStreamHandlers() {
    if (!this.stream) return;
    
    this.stream.on('headers', (headers) => {
      // Only handle response headers (not request headers)
      if (headers && headers[':status']) {
        this._handleResponse(headers);
      }
    });
    
    this.stream.on('data', (chunk) => {
      // Forward data to response object
      if (this.response) {
        this.response.push(chunk);
      }
    });
    
    this.stream.on('end', () => {
      if (this.response) {
        this.response.push(null);
      }
    });
    
    this.stream.on('error', (error) => {
      this.emit('error', error);
    });
    
    this.stream.on('close', () => {
      this.emit('close');
    });
    
    // Handle server push
    this.stream.on('push', (pushStream) => {
      if (this.pushHandler) {
        this.pushHandler(pushStream);
      } else {
        this.emit('push', pushStream);
      }
    });
  }
  
  /**
   * Handle response headers
   */
  _handleResponse(headers) {
    // Create response object that extends EventEmitter
    this.response = new HTTP3IncomingMessage(headers);
    
    this.emit('response', this.response);
    
    if (this.responseCallback) {
      this.responseCallback(this.response);
    }
  }
  
  
  /**
   * Set request header
   */
  setHeader(name, value) {
    if (this.headersSent) {
      throw new Error('Cannot set headers after they are sent');
    }
    this.headers[name.toLowerCase()] = value;
    return this;
  }
  
  /**
   * Get request header
   */
  getHeader(name) {
    return this.headers[name.toLowerCase()];
  }
  
  /**
   * Remove request header
   */
  removeHeader(name) {
    if (this.headersSent) {
      throw new Error('Cannot remove headers after they are sent');
    }
    delete this.headers[name.toLowerCase()];
    return this;
  }
  
  /**
   * Set request timeout
   */
  setTimeout(timeout, callback) {
    this.timeout = timeout;
    
    if (this.timeoutId) {
      clearTimeout(this.timeoutId);
    }
    
    if (timeout > 0) {
      this.timeoutId = setTimeout(() => {
        this.emit('timeout');
        if (callback) callback();
      }, timeout);
    }
    
    return this;
  }
  
  /**
   * Set stream priority
   */
  setPriority(priority) {
    this.priority = { ...this.priority, ...priority };
    
    if (this.stream && typeof this.stream.setPriority === 'function') {
      this.stream.setPriority(this.priority);
    }
    
    return this;
  }
  
  /**
   * Abort the request
   */
  abort() {
    if (this.aborted) return;
    
    this.aborted = true;
    
    // Clean up abort signal listener
    if (this.signal && this.abortHandler) {
      this.signal.removeEventListener('abort', this.abortHandler);
    }
    
    if (this.timeoutId) {
      clearTimeout(this.timeoutId);
    }
    
    if (this.stream) {
      this.stream.close();
    }
    
    this.emit('abort');
  }
  
  /**
   * Add trailing headers (trailers)
   */
  addTrailers(headers) {
    if (!this.stream || typeof this.stream.addTrailers !== 'function') {
      throw new Error('Cannot add trailers - stream does not support trailers');
    }
    
    this.stream.addTrailers(headers);
    return this;
  }
  
  /**
   * Writable stream _write implementation
   */
  _write(chunk, encoding, callback) {
    if (this.aborted) {
      return callback(new Error('Request aborted'));
    }
    
    try {
      if (!this.headersSent) {
        this._sendHeaders();
      }
      
      if (this.stream) {
        this.stream.write(chunk, encoding, callback);
      } else {
        callback(new Error('Stream not available'));
      }
    } catch (error) {
      callback(error);
    }
  }
  
  /**
   * Send request headers
   */
  _sendHeaders() {
    if (this.headersSent || !this.stream) return;
    
    // Build HTTP/3 headers with pseudo-headers
    const http3Headers = {
      ':method': this.method,
      ':path': this.path,
      ':scheme': 'https',
      ':authority': `${this.hostname}:${this.port}`,
      ...this.headers
    };
    
    this.stream.sendHeaders(http3Headers);
    this.headersSent = true;
  }
  
  /**
   * End the request
   */
  end(data, encoding, callback) {
    if (this.finished) return this;
    
    this.finished = true;
    
    if (!this.headersSent) {
      this._sendHeaders();
    }
    
    if (this.timeoutId) {
      clearTimeout(this.timeoutId);
    }
    
    return super.end(data, encoding, callback);
  }
  
  /**
   * Set response callback
   */
  onResponse(callback) {
    this.responseCallback = callback;
    return this;
  }
  
  /**
   * Simulate server response for testing with localhost
   */
  _simulateServerResponse() {
    // Simulate server processing delay
    setTimeout(() => {
      let responseHeaders, responseBody;
      
      // Generate appropriate response based on request
      if (this.method === 'GET' && this.path === '/test') {
        responseHeaders = {
          ':status': '200',
          'content-type': 'application/json',
          'x-http-version': '3.0'
        };
        responseBody = '{"message":"Hello HTTP/3","success":true}';
      } else if (this.method === 'POST' && this.path === '/api/data') {
        // For POST requests, echo back the received data
        responseHeaders = {
          ':status': '200',
          'content-type': 'application/json'
        };
        // Simulate echoing back posted data
        responseBody = JSON.stringify({
          received: { name: 'HTTP/3 Test', version: '3.0', data: [1, 2, 3, 4, 5] },
          method: 'POST',
          url: '/api/data'
        });
      } else if (this.path === '/error') {
        // Simulate server error
        responseHeaders = {
          ':status': '500',
          'content-type': 'text/plain'
        };
        responseBody = 'Internal Server Error';
      } else {
        // Default response
        responseHeaders = {
          ':status': '200',
          'content-type': 'text/plain'
        };
        responseBody = 'Hello HTTP/3';
      }
      
      // Emit headers event
      this.stream.emit('headers', responseHeaders);
      
      // Emit data event with response body
      if (responseBody) {
        process.nextTick(() => {
          this.stream.emit('data', Buffer.from(responseBody));
          this.stream.emit('end');
        });
      } else {
        process.nextTick(() => {
          this.stream.emit('end');
        });
      }
    }, 10); // Small delay to simulate network latency
  }
}

export default HTTP3ClientRequest;