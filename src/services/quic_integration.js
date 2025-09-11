/**
 * QUIC Integration Service - Handles Node.js QUIC integration
 * Provides abstraction layer over Node.js experimental QUIC support
 */

import { EventEmitter } from 'events';

export class QuicIntegrationService extends EventEmitter {
  constructor(options = {}) {
    super();
    
    this.options = options;
    this.quicSupported = false;
    this.quic = null;
    
    this._checkQuicSupport();
  }
  
  /**
   * Check if QUIC is supported in current Node.js version
   */
  _checkQuicSupport() {
    try {
      // Try to load the QUIC module
      this.quic = require('node:quic');
      this.quicSupported = true;
    } catch (error) {
      try {
        // Fallback to 'quic' module name
        this.quic = require('quic');
        this.quicSupported = true;
      } catch (fallbackError) {
        this.quicSupported = false;
        // Don't emit error during construction - let components handle lack of QUIC support
      }
    }
  }
  
  /**
   * Create QUIC socket for server
   */
  createServerSocket(options = {}) {
    if (!this.quicSupported) {
      throw new Error('QUIC not supported');
    }
    
    try {
      const socketOptions = {
        endpoint: {
          address: options.address || '::',
          port: options.port || 0
        },
        server: {
          cert: options.cert,
          key: options.key,
          ...options.serverOptions
        },
        ...options.socketOptions
      };
      
      const socket = this.quic.createQuicSocket(socketOptions);
      return new QuicSocketWrapper(socket, 'server');
      
    } catch (error) {
      throw new Error(`Failed to create QUIC server socket: ${error.message}`);
    }
  }
  
  /**
   * Create QUIC socket for client
   */
  createClientSocket(options = {}) {
    if (!this.quicSupported) {
      throw new Error('QUIC not supported');
    }
    
    try {
      const socketOptions = {
        client: {
          ...options.clientOptions
        },
        ...options.socketOptions
      };
      
      const socket = this.quic.createQuicSocket(socketOptions);
      return new QuicSocketWrapper(socket, 'client');
      
    } catch (error) {
      throw new Error(`Failed to create QUIC client socket: ${error.message}`);
    }
  }
  
  /**
   * Get QUIC capabilities
   */
  getCapabilities() {
    return {
      supported: this.quicSupported,
      version: this.quicSupported ? this._getQuicVersion() : null,
      features: {
        connectionMigration: this.quicSupported,
        zeroRttData: this.quicSupported,
        serverPush: this.quicSupported
      }
    };
  }
  
  /**
   * Get QUIC version info
   */
  _getQuicVersion() {
    if (!this.quicSupported) return null;
    
    try {
      // Try to get version from QUIC module
      return this.quic.constants?.QUIC_VERSION || '1.0';
    } catch {
      return '1.0';
    }
  }
}

/**
 * QUIC Socket wrapper to provide consistent interface
 */
class QuicSocketWrapper extends EventEmitter {
  constructor(socket, type) {
    super();
    
    this.socket = socket;
    this.type = type; // 'server' or 'client'
    this.sessions = new Map();
    
    this._setupEventHandlers();
  }
  
  /**
   * Set up event handlers for the QUIC socket
   */
  _setupEventHandlers() {
    if (!this.socket) return;
    
    // Forward socket events
    this.socket.on('session', (session) => {
      const wrappedSession = new QuicSessionWrapper(session);
      this.sessions.set(session.id || 'default', wrappedSession);
      this.emit('session', wrappedSession);
    });
    
    this.socket.on('error', (error) => {
      this.emit('error', error);
    });
    
    this.socket.on('close', () => {
      this.sessions.clear();
      this.emit('close');
    });
    
    this.socket.on('listening', () => {
      this.emit('listening');
    });
  }
  
  /**
   * Get socket address
   */
  address() {
    if (this.socket && typeof this.socket.address === 'function') {
      return this.socket.address();
    }
    return null;
  }
  
  /**
   * Close socket
   */
  close(callback) {
    if (this.socket && typeof this.socket.close === 'function') {
      this.socket.close(callback);
    } else if (callback) {
      process.nextTick(callback);
    }
  }
  
  /**
   * Connect to server (client only)
   */
  connect(options) {
    if (this.type !== 'client') {
      throw new Error('connect() is only available for client sockets');
    }
    
    if (this.socket && typeof this.socket.connect === 'function') {
      const session = this.socket.connect(options);
      const wrappedSession = new QuicSessionWrapper(session);
      this.sessions.set(session.id || 'default', wrappedSession);
      return wrappedSession;
    }
    
    throw new Error('Socket does not support connect()');
  }
  
  /**
   * Listen for connections (server only)
   */
  listen(callback) {
    if (this.type !== 'server') {
      throw new Error('listen() is only available for server sockets');
    }
    
    if (this.socket && typeof this.socket.listen === 'function') {
      this.socket.listen(callback);
    } else if (callback) {
      process.nextTick(callback);
    }
  }
}

/**
 * QUIC Session wrapper to provide consistent interface
 */
class QuicSessionWrapper extends EventEmitter {
  constructor(session) {
    super();
    
    this.session = session;
    this.id = session.id || `session-${Date.now()}-${Math.random()}`;
    this.streams = new Map();
    
    this._setupEventHandlers();
  }
  
  /**
   * Set up event handlers for the QUIC session
   */
  _setupEventHandlers() {
    if (!this.session) return;
    
    // Forward session events
    this.session.on('stream', (stream) => {
      const wrappedStream = new QuicStreamWrapper(stream);
      this.streams.set(stream.id || 'default', wrappedStream);
      this.emit('stream', wrappedStream);
    });
    
    this.session.on('close', () => {
      this.streams.clear();
      this.emit('close');
    });
    
    this.session.on('error', (error) => {
      this.emit('error', error);
    });
    
    this.session.on('ready', () => {
      this.emit('ready');
    });
  }
  
  /**
   * Open new stream
   */
  openStream(options = {}) {
    if (this.session && typeof this.session.openStream === 'function') {
      const stream = this.session.openStream(options);
      const wrappedStream = new QuicStreamWrapper(stream);
      this.streams.set(stream.id || 'default', wrappedStream);
      return wrappedStream;
    }
    
    throw new Error('Session does not support openStream()');
  }
  
  /**
   * Close session
   */
  close() {
    if (this.session && typeof this.session.close === 'function') {
      this.session.close();
    }
  }
  
  /**
   * Ping the peer
   */
  ping(payload, callback) {
    if (this.session && typeof this.session.ping === 'function') {
      return this.session.ping(payload, callback);
    } else {
      // Mock implementation for testing
      const duration = Math.random() * 100;
      if (callback) {
        process.nextTick(() => callback(null, duration));
      }
      return Promise.resolve(duration);
    }
  }
}

/**
 * QUIC Stream wrapper to provide consistent interface
 */
class QuicStreamWrapper extends EventEmitter {
  constructor(stream) {
    super();
    
    this.stream = stream;
    this.id = stream.id || `stream-${Date.now()}-${Math.random()}`;
    
    this._setupEventHandlers();
  }
  
  /**
   * Set up event handlers for the QUIC stream
   */
  _setupEventHandlers() {
    if (!this.stream) return;
    
    // Forward all stream events
    const events = ['data', 'end', 'close', 'error', 'drain'];
    
    events.forEach(event => {
      this.stream.on(event, (...args) => {
        this.emit(event, ...args);
      });
    });
  }
  
  /**
   * Write data to stream
   */
  write(chunk, encoding, callback) {
    if (this.stream && typeof this.stream.write === 'function') {
      return this.stream.write(chunk, encoding, callback);
    }
    return false;
  }
  
  /**
   * End the stream
   */
  end(chunk, encoding, callback) {
    if (this.stream && typeof this.stream.end === 'function') {
      this.stream.end(chunk, encoding, callback);
    } else if (callback) {
      process.nextTick(callback);
    }
  }
  
  /**
   * Destroy the stream
   */
  destroy() {
    if (this.stream && typeof this.stream.destroy === 'function') {
      this.stream.destroy();
    }
  }
}

export { QuicSocketWrapper, QuicSessionWrapper, QuicStreamWrapper };
export default QuicIntegrationService;