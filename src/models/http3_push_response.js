/**
 * HTTP3PushResponse - Server Push response wrapper
 * Provides HTTP response-like interface for push streams
 */

import { Writable } from 'stream';

export class HTTP3PushResponse extends Writable {
  constructor(pushStream, pushPromise) {
    super();
    
    this.pushStream = pushStream;
    this.pushPromise = pushPromise;
    
    // Push response properties
    this.pushId = pushPromise ? pushPromise.id : null;
    this.pushPromised = true;
    this.isPushStream = true;
    
    // Response properties
    this.statusCode = 200;
    this.statusMessage = 'OK';
    this.headers = {};
    this.trailers = {};
    
    // State flags
    this.headersSent = false;
    this.finished = false;
    this._writableEnded = false;
    this.cancelled = false;
  }
  
  /**
   * Set response status code and headers
   */
  writeHead(statusCode, statusMessage, headers) {
    if (this.headersSent) {
      throw new Error('Cannot set headers after they are sent to the client');
    }
    
    if (this.cancelled) {
      throw new Error('Cannot write to cancelled push stream');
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
    
    if (this.cancelled) {
      throw new Error('Cannot set headers on cancelled push stream');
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
   * Cancel the push stream
   */
  cancel(reason = 'CANCEL') {
    if (this.cancelled) {
      return false;
    }
    
    this.cancelled = true;
    this.finished = true;
    
    // Update push promise state
    if (this.pushPromise) {
      this.pushPromise.state = 'cancelled';
    }
    
    // Emit cancel event
    this.emit('cancel', { reason });
    
    // Close the underlying stream
    if (this.pushStream && typeof this.pushStream.close === 'function') {
      this.pushStream.close();
    }
    
    return true;
  }
  
  /**
   * Write response headers to stream
   */
  _writeHead() {
    if (this.headersSent || this.cancelled) return;
    
    const responseHeaders = {
      ':status': this.statusCode.toString(),
      ...this.headers
    };
    
    // Send headers through push stream
    if (this.pushStream && typeof this.pushStream.sendHeaders === 'function') {
      this.pushStream.sendHeaders(responseHeaders);
    }
    
    this.headersSent = true;
    this.emit('headersSent');
  }
  
  /**
   * Write data to push stream
   */
  _write(chunk, encoding, callback) {
    if (this.cancelled) {
      const error = new Error('Cannot write to cancelled push stream');
      if (callback) callback(error);
      return false;
    }
    
    if (!this.headersSent) {
      this._writeHead();
    }
    
    // Write to underlying push stream
    if (this.pushStream && typeof this.pushStream.write === 'function') {
      return this.pushStream.write(chunk, encoding, callback);
    }
    
    // Fallback - just acknowledge the write
    if (callback) process.nextTick(callback);
    return true;
  }
  
  /**
   * End the push stream
   */
  end(data, encoding, callback) {
    if (typeof data === 'function') {
      callback = data;
      data = null;
      encoding = null;
    } else if (typeof encoding === 'function') {
      callback = encoding;
      encoding = null;
    }
    
    if (this.cancelled) {
      const error = new Error('Cannot end cancelled push stream');
      if (callback) process.nextTick(() => callback(error));
      return this;
    }
    
    if (data) {
      this.write(data, encoding);
    }
    
    if (!this.headersSent) {
      this._writeHead();
    }
    
    // Send trailers if any
    if (Object.keys(this.trailers).length > 0) {
      if (this.pushStream && typeof this.pushStream.sendTrailers === 'function') {
        this.pushStream.sendTrailers(this.trailers);
      }
    }
    
    this.finished = true;
    this._writableEnded = true;
    
    // End the underlying push stream
    if (this.pushStream && typeof this.pushStream.end === 'function') {
      this.pushStream.end();
    }
    
    this.emit('finish');
    
    if (callback) process.nextTick(callback);
    return this;
  }
}