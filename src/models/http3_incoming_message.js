/**
 * HTTP3IncomingMessage model - Incoming HTTP request/response
 * Compatible with Node.js http.IncomingMessage API
 */

import { Readable } from 'stream';

export class HTTP3IncomingMessage extends Readable {
  constructor(stream, headers = {}) {
    super();
    
    this.stream = stream;
    
    // Parse headers
    this.headers = this._parseHeaders(headers);
    this.rawHeaders = this._getRawHeaders(headers);
    this.trailers = {};
    this.rawTrailers = [];
    
    // HTTP version
    this.httpVersion = '3.0';
    this.httpVersionMajor = 3;
    this.httpVersionMinor = 0;
    
    // Request/response properties (extracted from headers)
    this.method = headers[':method'] || 'GET';
    this.url = headers[':path'] || '/';
    this.statusCode = headers[':status'] ? parseInt(headers[':status']) : undefined;
    this.statusMessage = this._getStatusMessage(this.statusCode);
    
    // Connection info
    this.connection = null; // HTTP/3 doesn't have persistent connections
    this.socket = null;     // HTTP/3 uses QUIC streams
    
    // Stream properties
    this.complete = false;
    this.aborted = false;
    
    // Set up stream event handlers
    this._setupStreamHandlers();
  }
  
  /**
   * Parse HTTP/3 headers, filtering out pseudo-headers
   */
  _parseHeaders(rawHeaders) {
    const headers = {};
    
    for (const [name, value] of Object.entries(rawHeaders)) {
      // Skip pseudo-headers (they're handled separately)
      if (!name.startsWith(':')) {
        headers[name.toLowerCase()] = value;
      }
    }
    
    return headers;
  }
  
  /**
   * Get raw headers array (for compatibility)
   */
  _getRawHeaders(rawHeaders) {
    const rawArray = [];
    
    for (const [name, value] of Object.entries(rawHeaders)) {
      if (!name.startsWith(':')) {
        rawArray.push(name, value);
      }
    }
    
    return rawArray;
  }
  
  /**
   * Get HTTP status message from status code
   */
  _getStatusMessage(statusCode) {
    if (!statusCode) return '';
    
    const statusMessages = {
      100: 'Continue',
      101: 'Switching Protocols',
      200: 'OK',
      201: 'Created',
      202: 'Accepted',
      204: 'No Content',
      301: 'Moved Permanently',
      302: 'Found',
      304: 'Not Modified',
      400: 'Bad Request',
      401: 'Unauthorized',
      403: 'Forbidden',
      404: 'Not Found',
      405: 'Method Not Allowed',
      500: 'Internal Server Error',
      501: 'Not Implemented',
      502: 'Bad Gateway',
      503: 'Service Unavailable'
    };
    
    return statusMessages[statusCode] || '';
  }
  
  /**
   * Set up event handlers for the underlying stream
   */
  _setupStreamHandlers() {
    if (!this.stream) return;
    
    this.stream.on('data', (chunk) => {
      this.push(chunk);
    });
    
    this.stream.on('end', () => {
      this.complete = true;
      this.push(null);
    });
    
    this.stream.on('close', () => {
      this.emit('close');
    });
    
    this.stream.on('error', (error) => {
      this.emit('error', error);
    });
    
    this.stream.on('aborted', () => {
      this.aborted = true;
      this.emit('aborted');
    });
    
    // Handle trailers
    this.stream.on('trailers', (trailers) => {
      this.trailers = this._parseHeaders(trailers);
      this.rawTrailers = this._getRawHeaders(trailers);
      this.emit('trailers', this.trailers);
    });
  }
  
  /**
   * Readable stream _read implementation
   */
  _read(size) {
    // Data is pushed via stream events
    // This is called when the stream is ready for more data
  }
  
  /**
   * Set message timeout
   */
  setTimeout(timeout, callback) {
    if (this.stream && typeof this.stream.setTimeout === 'function') {
      this.stream.setTimeout(timeout, callback);
    }
    
    return this;
  }
  
  /**
   * Destroy the message stream
   */
  destroy(error) {
    if (this.stream && typeof this.stream.destroy === 'function') {
      this.stream.destroy();
    }
    
    return super.destroy(error);
  }
  
  /**
   * Get the underlying stream
   */
  get readable() {
    return !this.complete && !this.aborted;
  }
  
  /**
   * Check if message is complete
   */
  get readableEnded() {
    return this.complete;
  }
  
  /**
   * Get message statistics
   */
  get stats() {
    return {
      method: this.method,
      url: this.url,
      statusCode: this.statusCode,
      httpVersion: this.httpVersion,
      headersCount: Object.keys(this.headers).length,
      trailersCount: Object.keys(this.trailers).length,
      complete: this.complete,
      aborted: this.aborted,
      readable: this.readable
    };
  }
}

export default HTTP3IncomingMessage;