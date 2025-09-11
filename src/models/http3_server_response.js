/**
 * HTTP3ServerResponse model - Server-side HTTP response
 * Compatible with Node.js http.ServerResponse API
 */

import { Writable } from 'stream';

export class HTTP3ServerResponse extends Writable {
  constructor(stream) {
    super();
    
    this.stream = stream;
    
    // Response properties
    this.statusCode = 200;
    this.statusMessage = 'OK';
    this.headers = {};
    this.trailers = {};
    
    // State flags
    this.headersSent = false;
    this.finished = false;
    this._writableEnded = false;
    
    // HTTP/3 specific
    this.pushStreams = new Map();
  }
  
  /**
   * Set response status code
   */
  writeHead(statusCode, statusMessage, headers) {
    if (this.headersSent) {
      throw new Error('Cannot set headers after they are sent to the client');
    }
    
    if (typeof statusMessage === 'object') {
      headers = statusMessage;
      statusMessage = undefined;
    }
    
    this.statusCode = statusCode;
    if (statusMessage) {
      this.statusMessage = statusMessage;
    }
    
    if (headers) {
      for (const [name, value] of Object.entries(headers)) {
        this.setHeader(name, value);
      }
    }
    
    this._writeHead();
    return this;
  }
  
  /**
   * Set response header
   */
  setHeader(name, value) {
    if (this.headersSent) {
      throw new Error('Cannot set headers after they are sent to the client');
    }
    
    this.headers[name.toLowerCase()] = value;
    return this;
  }
  
  /**
   * Get response header
   */
  getHeader(name) {
    return this.headers[name.toLowerCase()];
  }
  
  /**
   * Get all response headers
   */
  getHeaders() {
    return { ...this.headers };
  }
  
  /**
   * Remove response header
   */
  removeHeader(name) {
    if (this.headersSent) {
      throw new Error('Cannot remove headers after they are sent to the client');
    }
    
    delete this.headers[name.toLowerCase()];
    return this;
  }
  
  /**
   * Check if header exists
   */
  hasHeader(name) {
    return name.toLowerCase() in this.headers;
  }
  
  /**
   * Get header names
   */
  getHeaderNames() {
    return Object.keys(this.headers);
  }
  
  /**
   * Add trailing headers
   */
  addTrailers(headers) {
    for (const [name, value] of Object.entries(headers)) {
      this.trailers[name.toLowerCase()] = value;
    }
    return this;
  }
  
  /**
   * Create server push stream
   */
  push(path, headers = {}, callback) {
    if (!this.stream || !this.stream.session) {
      throw new Error('Push not available - no active session');
    }
    
    try {
      // Create push promise headers
      const pushHeaders = {
        ':method': 'GET',
        ':path': path,
        ':scheme': 'https',
        ':authority': headers[':authority'] || headers['host'] || 'localhost',
        ...headers
      };
      
      // Create push stream (placeholder implementation)
      const pushStream = {
        path,
        headers: pushHeaders,
        writeHead: (status, headers) => ({ status, headers }),
        write: (data) => data,
        end: (data) => data,
        on: () => {},
        emit: () => {}
      };
      
      this.pushStreams.set(path, pushStream);
      
      if (callback) {
        process.nextTick(() => callback(null, pushStream));
      }
      
      return pushStream;
      
    } catch (error) {
      if (callback) {
        process.nextTick(() => callback(error));
      } else {
        throw error;
      }
    }
  }
  
  /**
   * Create push response (alternative API)
   */
  createPushResponse(headers, callback) {
    const path = headers[':path'] || '/';
    return this.push(path, headers, callback);
  }
  
  /**
   * Set response priority
   */
  setPriority(priority) {
    if (this.stream && typeof this.stream.setPriority === 'function') {
      this.stream.setPriority(priority);
    }
    return this;
  }
  
  /**
   * Write response headers to stream
   */
  _writeHead() {
    if (this.headersSent) return;
    
    if (!this.stream || typeof this.stream.sendHeaders !== 'function') {
      throw new Error('Cannot write headers - stream not available');
    }
    
    // Build HTTP/3 headers with status pseudo-header
    const http3Headers = {
      ':status': String(this.statusCode),
      ...this.headers
    };
    
    this.stream.sendHeaders(http3Headers);
    this.headersSent = true;
  }
  
  /**
   * Writable stream _write implementation
   */
  _write(chunk, encoding, callback) {
    try {
      if (!this.headersSent) {
        this._writeHead();
      }
      
      if (this.stream && typeof this.stream.write === 'function') {
        this.stream.write(chunk, encoding, callback);
      } else {
        callback(new Error('Stream not available'));
      }
    } catch (error) {
      callback(error);
    }
  }
  
  /**
   * End the response
   */
  end(data, encoding, callback) {
    if (this.finished) return this;
    
    if (typeof data === 'function') {
      callback = data;
      data = null;
      encoding = null;
    } else if (typeof encoding === 'function') {
      callback = encoding;
      encoding = null;
    }
    
    this.finished = true;
    this._writableEnded = true;
    
    if (!this.headersSent) {
      this._writeHead();
    }
    
    // Send trailers if any
    if (Object.keys(this.trailers).length > 0 && this.stream) {
      if (typeof this.stream.addTrailers === 'function') {
        this.stream.addTrailers(this.trailers);
      }
    }
    
    return super.end(data, encoding, callback);
  }
  
  /**
   * Flush response (no-op in HTTP/3)
   */
  flushHeaders() {
    if (!this.headersSent) {
      this._writeHead();
    }
  }
  
  /**
   * Set response timeout
   */
  setTimeout(timeout, callback) {
    if (this.stream && typeof this.stream.setTimeout === 'function') {
      this.stream.setTimeout(timeout, callback);
    }
    return this;
  }
  
  /**
   * Get response statistics
   */
  get stats() {
    return {
      statusCode: this.statusCode,
      statusMessage: this.statusMessage,
      headersSent: this.headersSent,
      finished: this.finished,
      headersCount: Object.keys(this.headers).length,
      trailersCount: Object.keys(this.trailers).length,
      pushStreams: this.pushStreams.size
    };
  }
}

export default HTTP3ServerResponse;