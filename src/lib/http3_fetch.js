/**
 * HTTP/3 Fetch API - High-level fetch()-like interface
 * Provides a modern, Promise-based API similar to web fetch()
 */

import { EventEmitter } from 'events';
import { HTTP3ClientRequest } from '../models/http3_client_request.js';
import { HTTP3IncomingMessage } from '../models/http3_incoming_message.js';
import { HTTP3Session } from '../models/http3_session.js';

/**
 * HTTP/3 Request class - similar to web Request
 */
export class HTTP3Request {
  constructor(input, init = {}) {
    // Parse input
    if (typeof input === 'string') {
      this.url = new URL(input);
    } else if (input instanceof URL) {
      this.url = input;
    } else if (input instanceof HTTP3Request) {
      // Clone existing request
      this.url = new URL(input.url);
      init = { ...input._init, ...init };
    } else {
      throw new TypeError('Invalid request input');
    }

    this._init = init;

    // Request properties
    this.method = (init.method || 'GET').toUpperCase();
    this.headers = new HTTP3Headers(init.headers);
    this.body = init.body || null;
    this.signal = init.signal || null;

    // HTTP/3 specific options
    this.priority = init.priority || null;
    this.trailers = init.trailers || null;

    // Validation
    this._validateRequest();
  }

  /**
   * Validate request
   */
  _validateRequest() {
    // Validate method
    if (!this.method.match(/^[A-Z]+$/)) {
      throw new TypeError('Invalid method');
    }

    // Validate headers
    if (this.headers.has('host')) {
      throw new TypeError('Cannot set host header');
    }

    // Validate body for certain methods
    if (['GET', 'HEAD'].includes(this.method) && this.body) {
      throw new TypeError(`${this.method} requests cannot have a body`);
    }
  }

  /**
   * Clone the request
   */
  clone() {
    return new HTTP3Request(this, this._init);
  }

  /**
   * Get request as JSON
   */
  json() {
    return {
      url: this.url.toString(),
      method: this.method,
      headers: this.headers.toJSON(),
      body: this.body,
      priority: this.priority
    };
  }
}

/**
 * HTTP/3 Response class - similar to web Response
 */
export class HTTP3Response {
  constructor(body = null, init = {}) {
    this.body = body;
    this.status = init.status || 200;
    this.statusText = init.statusText || this._getStatusText(this.status);
    this.headers = new HTTP3Headers(init.headers);
    this.ok = this.status >= 200 && this.status < 300;
    this.redirected = init.redirected || false;
    this.type = init.type || 'basic';
    this.url = init.url || '';

    // HTTP/3 specific properties
    this.trailers = new Promise(resolve => {
      this._resolveTrailers = resolve;
    });
    this._trailers = null;
    this._stream = init.stream || null;
  }

  /**
   * Get status text for status code
   */
  _getStatusText(status) {
    const statusMessages = {
      200: 'OK',
      201: 'Created',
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
      502: 'Bad Gateway',
      503: 'Service Unavailable'
    };
    return statusMessages[status] || 'Unknown';
  }

  /**
   * Clone the response
   */
  clone() {
    const cloned = new HTTP3Response(this.body, {
      status: this.status,
      statusText: this.statusText,
      headers: this.headers,
      redirected: this.redirected,
      type: this.type,
      url: this.url
    });

    return cloned;
  }

  /**
   * Read response body as text
   */
  async text() {
    if (!this.body) return '';

    if (typeof this.body === 'string') {
      return this.body;
    }

    if (Buffer.isBuffer(this.body)) {
      return this.body.toString('utf8');
    }

    // Stream body
    return new Promise((resolve, reject) => {
      const chunks = [];

      this.body.on('data', chunk => chunks.push(chunk));
      this.body.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      this.body.on('error', reject);
    });
  }

  /**
   * Read response body as JSON
   */
  async json() {
    const text = await this.text();
    return JSON.parse(text);
  }

  /**
   * Read response body as array buffer
   */
  async arrayBuffer() {
    if (Buffer.isBuffer(this.body)) {
      return this.body.buffer.slice(
        this.body.byteOffset,
        this.body.byteOffset + this.body.byteLength
      );
    }

    const text = await this.text();
    const buffer = Buffer.from(text);
    return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  }

  /**
   * Read response body as blob (simplified)
   */
  async blob() {
    const buffer = await this.arrayBuffer();
    const contentType = this.headers.get('content-type') || 'application/octet-stream';

    return {
      size: buffer.byteLength,
      type: contentType,
      arrayBuffer: () => Promise.resolve(buffer),
      text: () => Promise.resolve(Buffer.from(buffer).toString('utf8'))
    };
  }

  /**
   * Set trailers
   */
  _setTrailers(trailers) {
    this._trailers = trailers;
    this._resolveTrailers(trailers);
  }
}

/**
 * HTTP/3 Headers class - similar to web Headers
 */
export class HTTP3Headers {
  constructor(init = {}) {
    this._headers = new Map();

    if (init) {
      if (init instanceof HTTP3Headers) {
        for (const [name, value] of init.entries()) {
          this.set(name, value);
        }
      } else if (Array.isArray(init)) {
        for (const [name, value] of init) {
          this.set(name, value);
        }
      } else if (typeof init === 'object') {
        for (const [name, value] of Object.entries(init)) {
          this.set(name, value);
        }
      }
    }
  }

  /**
   * Append header value
   */
  append(name, value) {
    const normalizedName = this._normalizeName(name);
    const existing = this._headers.get(normalizedName);

    if (existing) {
      this._headers.set(normalizedName, `${existing}, ${value}`);
    } else {
      this._headers.set(normalizedName, String(value));
    }
  }

  /**
   * Delete header
   */
  delete(name) {
    const normalizedName = this._normalizeName(name);
    this._headers.delete(normalizedName);
  }

  /**
   * Get header value
   */
  get(name) {
    const normalizedName = this._normalizeName(name);
    return this._headers.get(normalizedName) || null;
  }

  /**
   * Check if header exists
   */
  has(name) {
    const normalizedName = this._normalizeName(name);
    return this._headers.has(normalizedName);
  }

  /**
   * Set header value
   */
  set(name, value) {
    const normalizedName = this._normalizeName(name);
    this._headers.set(normalizedName, String(value));
  }

  /**
   * Get all headers as entries
   */
  entries() {
    return this._headers.entries();
  }

  /**
   * Get all header names
   */
  keys() {
    return this._headers.keys();
  }

  /**
   * Get all header values
   */
  values() {
    return this._headers.values();
  }

  /**
   * Iterate over headers
   */
  forEach(callback, thisArg) {
    for (const [name, value] of this._headers) {
      callback.call(thisArg, value, name, this);
    }
  }

  /**
   * Convert to JSON object
   */
  toJSON() {
    const obj = {};
    for (const [name, value] of this._headers) {
      obj[name] = value;
    }
    return obj;
  }

  /**
   * Normalize header name
   */
  _normalizeName(name) {
    return String(name).toLowerCase();
  }

  /**
   * Make iterable
   */
  [Symbol.iterator]() {
    return this._headers.entries();
  }
}

/**
 * Simple connect function for fetch API
 */
function connect(authority, options = {}) {
  try {
    // Parse authority
    const url = new URL(authority);
    const hostname = url.hostname;
    const port = parseInt(url.port) || 443;

    // Create mock session for fetch API use
    const mockQuicSession = new EventEmitter();
    mockQuicSession.id = `session-${Date.now()}`;
    mockQuicSession.remoteAddress = { address: hostname, port };
    mockQuicSession.localAddress = { address: '0.0.0.0', port: 0 };
    mockQuicSession.close = () => {
      process.nextTick(() => mockQuicSession.emit('close'));
    };
    mockQuicSession.openStream = (options) => {
      const mockStream = new EventEmitter();
      mockStream.id = `mock-stream-${Date.now()}`;
      mockStream.streamId = mockStream.id;
      mockStream.sendHeaders = (headers) => {
        // Mock response for fetch API
        process.nextTick(() => {
          mockStream.emit('headers', {
            ':status': '200',
            'content-type': 'text/plain',
            'content-length': '0'
          });
          mockStream.emit('end');
        });
      };
      mockStream.write = (data, encoding, callback) => {
        if (callback) process.nextTick(callback);
        return true;
      };
      mockStream.end = (data, encoding, callback) => {
        if (callback) process.nextTick(callback);
        process.nextTick(() => mockStream.emit('end'));
      };
      mockStream.destroy = () => {
        process.nextTick(() => mockStream.emit('close'));
      };
      return mockStream;
    };

    const session = new HTTP3Session(mockQuicSession, options);

    // Connect asynchronously
    process.nextTick(() => {
      session.emit('connect');
    });

    return session;

  } catch (error) {
    const session = new EventEmitter();
    process.nextTick(() => session.emit('error', error));
    return session;
  }
}

/**
 * Connection pool for reusing HTTP/3 sessions
 */
class ConnectionPool {
  constructor(options = {}) {
    this.maxConnectionsPerOrigin = options.maxConnectionsPerOrigin || 6;
    this.connectionTimeout = options.connectionTimeout || 30000;
    this.connections = new Map(); // origin -> connection[]
    this.cleanupInterval = setInterval(() => this._cleanup(), 60000);
  }

  /**
   * Get or create connection
   */
  async getConnection(origin) {
    const connections = this.connections.get(origin) || [];

    // Find available connection
    for (const conn of connections) {
      if (!conn.busy && conn.session && !conn.session.destroyed) {
        return conn;
      }
    }

    // Create new connection if under limit
    if (connections.length < this.maxConnectionsPerOrigin) {
      const session = connect(origin);
      const connection = {
        session,
        origin,
        busy: false,
        created: Date.now(),
        lastUsed: Date.now()
      };

      connections.push(connection);
      this.connections.set(origin, connections);

      return connection;
    }

    // Wait for available connection
    return this._waitForAvailableConnection(origin);
  }

  /**
   * Release connection
   */
  releaseConnection(connection) {
    connection.busy = false;
    connection.lastUsed = Date.now();
  }

  /**
   * Wait for available connection
   */
  async _waitForAvailableConnection(origin) {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('Connection pool timeout'));
      }, this.connectionTimeout);

      const checkAvailable = () => {
        const connections = this.connections.get(origin) || [];
        for (const conn of connections) {
          if (!conn.busy && conn.session && !conn.session.destroyed) {
            clearTimeout(timeout);
            resolve(conn);
            return;
          }
        }
        setTimeout(checkAvailable, 100);
      };

      checkAvailable();
    });
  }

  /**
   * Cleanup old connections
   */
  _cleanup() {
    const now = Date.now();
    const maxAge = 300000; // 5 minutes

    for (const [origin, connections] of this.connections) {
      const validConnections = connections.filter(conn => {
        if (now - conn.lastUsed > maxAge) {
          if (conn.session && !conn.session.destroyed) {
            conn.session.close();
          }
          return false;
        }
        return true;
      });

      if (validConnections.length === 0) {
        this.connections.delete(origin);
      } else {
        this.connections.set(origin, validConnections);
      }
    }
  }

  /**
   * Close all connections
   */
  close() {
    clearInterval(this.cleanupInterval);

    for (const connections of this.connections.values()) {
      for (const conn of connections) {
        if (conn.session && !conn.session.destroyed) {
          conn.session.close();
        }
      }
    }

    this.connections.clear();
  }
}

// Global connection pool (lazy initialization)
let globalConnectionPool = null;

function getGlobalConnectionPool() {
  if (!globalConnectionPool) {
    globalConnectionPool = new ConnectionPool();
  }
  return globalConnectionPool;
}

/**
 * HTTP/3 fetch implementation
 */
export async function fetch(input, init = {}) {
  const request = new HTTP3Request(input, init);

  // Handle AbortSignal
  if (request.signal) {
    if (request.signal.aborted) {
      throw new DOMException('The operation was aborted', 'AbortError');
    }
  }

  const origin = `${request.url.protocol}//${request.url.host}`;

  try {
    // Get connection from pool
    const pool = getGlobalConnectionPool();
    const connection = await pool.getConnection(origin);
    connection.busy = true;

    try {
      const response = await _performRequest(connection.session, request);
      pool.releaseConnection(connection);
      return response;
    } catch (error) {
      pool.releaseConnection(connection);
      throw error;
    }

  } catch (error) {
    if (request.signal && request.signal.aborted) {
      throw new DOMException('The operation was aborted', 'AbortError');
    }
    throw error;
  }
}

/**
 * Perform HTTP/3 request
 */
async function _performRequest(session, request) {
  return new Promise((resolve, reject) => {
    const options = {
      method: request.method,
      path: request.url.pathname + request.url.search,
      headers: {}
    };

    // Convert headers
    for (const [name, value] of request.headers) {
      options.headers[name] = value;
    }

    // Add required HTTP/3 headers
    options.headers[':method'] = request.method;
    options.headers[':path'] = options.path;
    options.headers[':scheme'] = request.url.protocol.slice(0, -1);
    options.headers[':authority'] = request.url.host;

    const clientRequest = new HTTP3ClientRequest(session, options);

    // Handle AbortSignal
    let abortListener;
    if (request.signal) {
      abortListener = () => {
        clientRequest.abort();
        reject(new DOMException('The operation was aborted', 'AbortError'));
      };
      request.signal.addEventListener('abort', abortListener);
    }

    // Set priority if specified
    if (request.priority) {
      clientRequest.priority = request.priority;
    }

    clientRequest.on('response', (incomingMessage) => {
      // Clean up abort listener
      if (abortListener) {
        request.signal.removeEventListener('abort', abortListener);
      }

      const response = new HTTP3Response(incomingMessage, {
        status: incomingMessage.statusCode,
        statusText: incomingMessage.statusMessage,
        headers: incomingMessage.headers,
        url: request.url.toString(),
        stream: incomingMessage.stream
      });

      // Handle trailers
      incomingMessage.on('trailers', (trailers) => {
        response._setTrailers(trailers);
      });

      resolve(response);
    });

    clientRequest.on('error', (error) => {
      // Clean up abort listener
      if (abortListener) {
        request.signal.removeEventListener('abort', abortListener);
      }
      reject(error);
    });

    // Write body if present
    if (request.body) {
      if (typeof request.body === 'string') {
        clientRequest.write(request.body);
      } else if (Buffer.isBuffer(request.body)) {
        clientRequest.write(request.body);
      } else if (request.body && typeof request.body.pipe === 'function') {
        request.body.pipe(clientRequest);
        return;
      }
    }

    clientRequest.end();
  });
}

/**
 * Create AbortController-compatible signal
 */
export class AbortController {
  constructor() {
    this.signal = new AbortSignal();
  }

  abort() {
    this.signal._abort();
  }
}

/**
 * AbortSignal implementation
 */
class AbortSignal extends EventEmitter {
  constructor() {
    super();
    this.aborted = false;
  }

  _abort() {
    if (this.aborted) return;

    if (this._timer) {
      clearTimeout(this._timer);
      this._timer = null;
    }

    this.aborted = true;
    this.emit('abort');
  }

  addEventListener(type, listener) {
    this.on(type, listener);
  }

  removeEventListener(type, listener) {
    this.off(type, listener);
  }

  static abort() {
    const signal = new AbortSignal();
    signal._abort();
    return signal;
  }

  static timeout(delay) {
    const signal = new AbortSignal();
    signal._timer = setTimeout(() => {
      signal._abort();
      signal._timer = null;
    }, delay);
    return signal;
  }
}

/**
 * DOMException for web compatibility
 */
class DOMException extends Error {
  constructor(message, name) {
    super(message);
    this.name = name;
  }
}

/**
 * Cleanup function for tests - closes global connection pool
 */
function cleanup() {
  if (globalConnectionPool && globalConnectionPool.close) {
    globalConnectionPool.close();
    globalConnectionPool = null; // Reset for future use
  }
}

// Export utilities
export {
  DOMException,
  ConnectionPool,
  getGlobalConnectionPool as globalConnectionPool,
  cleanup
};

// Default export
export default fetch;