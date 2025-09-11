/**
 * HTTP3ClientRequest model - Client-side HTTP request
 * Compatible with Node.js http.ClientRequest API
 */

import { Writable } from 'stream';
import { HTTP3Stream } from './http3_stream.js';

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
    
    // Initialize stream
    this._initializeStream();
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
      this._handleResponse(headers);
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
    // Create response object (placeholder - will be HTTP3IncomingMessage)
    this.response = {
      statusCode: parseInt(headers[':status']) || 200,
      statusMessage: this._getStatusMessage(headers[':status']),
      headers: this._filterHeaders(headers),
      httpVersion: '3.0',
      push: (chunk) => {
        // Stream interface for response data
        this.emit('data', chunk);
      }
    };
    
    this.emit('response', this.response);
    
    if (this.responseCallback) {
      this.responseCallback(this.response);
    }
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
  
  /**
   * Get HTTP status message from status code
   */
  _getStatusMessage(status) {
    const statusMessages = {
      200: 'OK',
      201: 'Created',
      204: 'No Content',
      400: 'Bad Request',
      401: 'Unauthorized',
      403: 'Forbidden',
      404: 'Not Found',
      500: 'Internal Server Error'
    };
    return statusMessages[status] || '';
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
    
    if (this.timeoutId) {
      clearTimeout(this.timeoutId);
    }
    
    if (this.stream) {
      this.stream.close();
    }
    
    this.emit('abort');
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
}

export default HTTP3ClientRequest;