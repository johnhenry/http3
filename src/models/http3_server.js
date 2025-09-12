/**
 * HTTP3Server model - Core server implementation
 * Extends Node.js EventEmitter to provide HTTP/3 server functionality
 */

import { EventEmitter } from 'events';

// Default constants (avoid circular import)
const DEFAULT_CONSTANTS = {
  DEFAULT_MAX_FIELD_SECTION_SIZE: 16384,
  DEFAULT_MAX_TABLE_CAPACITY: 4096,
  DEFAULT_MAX_BLOCKED_STREAMS: 100,
  DEFAULT_MAX_CONCURRENT_STREAMS: 100
};

export class HTTP3Server extends EventEmitter {
  constructor(options = {}, requestListener) {
    super();
    
    this.options = {
      cert: options.cert,
      key: options.key,
      
      // HTTP/3 Settings (RFC 9114)
      settings: {
        maxFieldSectionSize: options.settings?.maxFieldSectionSize || DEFAULT_CONSTANTS.DEFAULT_MAX_FIELD_SECTION_SIZE,
        qpackMaxTableCapacity: options.settings?.qpackMaxTableCapacity || DEFAULT_CONSTANTS.DEFAULT_MAX_TABLE_CAPACITY,
        qpackBlockedStreams: options.settings?.qpackBlockedStreams || DEFAULT_CONSTANTS.DEFAULT_MAX_BLOCKED_STREAMS,
        enableConnectProtocol: options.settings?.enableConnectProtocol || false,
        h3Datagram: options.settings?.h3Datagram || false,
        ...options.settings
      },
      
      // Connection limits for DoS protection
      limits: {
        maxConcurrentStreams: options.limits?.maxConcurrentStreams || DEFAULT_CONSTANTS.DEFAULT_MAX_CONCURRENT_STREAMS,
        maxHeaderSize: options.limits?.maxHeaderSize || DEFAULT_CONSTANTS.DEFAULT_MAX_FIELD_SECTION_SIZE,
        maxBodySize: options.limits?.maxBodySize || (1024 * 1024 * 10), // 10MB default
        maxConnections: options.limits?.maxConnections || 1000,
        connectionTimeout: options.limits?.connectionTimeout || 30000, // 30s
        requestTimeout: options.limits?.requestTimeout || 30000, // 30s
        ...options.limits
      }
    };
    
    // Store request handler
    if (typeof requestListener === 'function') {
      this.on('request', requestListener);
    }
    
    // Server state
    this.listening = false;
    this.quicSocket = null;
    this.sessions = new Map();
    this.address_ = null;
    
    // Connection tracking for limits
    this.connectionCount = 0;
    this.streamCounts = new Map(); // sessionId -> streamCount
    this.connectionTimeouts = new Map(); // sessionId -> timeoutId
    
    // HTTP/3 specific properties
    this.settings = this.options.settings;
    this.pushEnabled = true;
    this.priorityScheduler = {
      schedule: (streams) => {
        // Sort streams by urgency (0 = highest priority, 7 = lowest priority)
        return [...streams].sort((a, b) => {
          return a.priority.urgency - b.priority.urgency;
        });
      },
      updatePriority: (streamId, priority) => {
        // Mock implementation for priority updates
        this.emit('priorityUpdate', { streamId, priority });
      }
    };
  }

  /**
   * Start listening for connections
   */
  listen(port = 0, host = '::', callback) {
    // Handle overloaded signatures like Node.js HTTP server
    if (typeof port === 'function') {
      callback = port;
      port = 0;
      host = '::';
    } else if (typeof host === 'function') {
      callback = host;
      host = '::';
    }
    if (this.listening) {
      throw new Error('Server is already listening');
    }
    
    try {
      // Create mock QUIC socket for now (real implementation would use QUIC)
      const mockSocket = new EventEmitter();
      mockSocket.address = { port: port || 8443 };
      mockSocket.close = (callback) => { 
        process.nextTick(() => {
          if (callback) callback();
        });
      };
      
      this.quicSocket = mockSocket;
      
      // Set up QUIC event handlers
      this.quicSocket.on('session', (session) => {
        this._handleSession(session);
      });
      
      this.quicSocket.on('error', (error) => {
        this.emit('error', error);
      });
      
      // Mock implementation - real QUIC would handle certificates
      
      this.listening = true;
      this.address_ = {
        address: host,
        family: 'UDP',
        port: port || this.quicSocket.address?.port || 0
      };
      
      // Call callback if provided
      if (typeof callback === 'function') {
        process.nextTick(callback);
      }
      
      this.emit('listening');
      
    } catch (error) {
      this.emit('error', error);
    }
    
    return this;
  }
  
  /**
   * Get server address information
   */
  address() {
    if (!this.listening) {
      return null;
    }
    return this.address_;
  }
  
  /**
   * Close the server
   */
  close(callback) {
    if (!this.listening) {
      if (callback) process.nextTick(callback);
      return this;
    }
    
    this.listening = false;
    
    // Close all sessions
    for (const session of this.sessions.values()) {
      session.close();
    }
    this.sessions.clear();
    
    // Close QUIC socket
    if (this.quicSocket) {
      this.quicSocket.close(() => {
        this.emit('close');
        if (callback) callback();
      });
    } else {
      process.nextTick(() => {
        this.emit('close');
        if (callback) callback();
      });
    }
    
    return this;
  }
  
  /**
   * Enable/disable server push
   */
  enablePush(enabled = true) {
    this.pushEnabled = enabled;
    return this;
  }
  
  /**
   * Check if connection limits are exceeded
   */
  _checkConnectionLimits() {
    return this.connectionCount >= this.options.limits.maxConnections;
  }
  
  /**
   * Check if stream limits are exceeded for a session
   */
  _checkStreamLimits(sessionId) {
    const streamCount = this.streamCounts.get(sessionId) || 0;
    return streamCount >= this.options.limits.maxConcurrentStreams;
  }
  
  /**
   * Handle new QUIC session
   */
  _handleSession(quicSession) {
    const sessionId = quicSession.id || `session-${Date.now()}-${Math.random()}`;
    
    // Check connection limits
    if (this._checkConnectionLimits()) {
      // Reject connection due to limits
      const error = new Error('Connection limit exceeded');
      error.code = 'HTTP3_EXCESSIVE_LOAD';
      quicSession.close?.();
      this.emit('connectionLimitExceeded', error);
      return;
    }
    
    // Track connection
    this.connectionCount++;
    this.streamCounts.set(sessionId, 0);
    
    // Set connection timeout
    const timeoutId = setTimeout(() => {
      this._cleanupSession(sessionId, 'timeout');
    }, this.options.limits.connectionTimeout);
    this.connectionTimeouts.set(sessionId, timeoutId);
    
    // Store session
    this.sessions.set(sessionId, quicSession);
    
    // Emit session event
    this.emit('session', quicSession);
    
    // Handle session streams
    quicSession.on('stream', (stream) => {
      this._handleStream(stream, quicSession, sessionId);
    });
    
    // Clean up on session close
    quicSession.on('close', () => {
      this._cleanupSession(sessionId, 'close');
    });
    
    // Handle session errors
    quicSession.on('error', (error) => {
      this._cleanupSession(sessionId, 'error');
      this.emit('sessionError', error, quicSession);
    });
  }
  
  /**
   * Clean up session and associated resources
   */
  _cleanupSession(sessionId, reason) {
    // Remove from tracking
    this.sessions.delete(sessionId);
    this.streamCounts.delete(sessionId);
    
    // Clear timeout
    const timeoutId = this.connectionTimeouts.get(sessionId);
    if (timeoutId) {
      clearTimeout(timeoutId);
      this.connectionTimeouts.delete(sessionId);
    }
    
    // Decrement connection count
    if (this.connectionCount > 0) {
      this.connectionCount--;
    }
    
    this.emit('sessionCleanup', { sessionId, reason });
  }
  
  /**
   * Handle new stream on session
   */
  _handleStream(stream, session, sessionId) {
    // Check stream limits
    if (this._checkStreamLimits(sessionId)) {
      // Reset stream due to limits
      const error = new Error('Stream limit exceeded');
      error.code = 'HTTP3_STREAM_CREATION_ERROR';
      stream.close?.();
      this.emit('streamLimitExceeded', { sessionId, error });
      return;
    }
    
    // Increment stream count
    const currentCount = this.streamCounts.get(sessionId) || 0;
    this.streamCounts.set(sessionId, currentCount + 1);
    
    // Clean up stream count when stream closes
    stream.on('close', () => {
      const count = this.streamCounts.get(sessionId) || 0;
      if (count > 0) {
        this.streamCounts.set(sessionId, count - 1);
      }
    });
    
    // This will be implemented with HTTP3IncomingMessage and HTTP3ServerResponse
    // For now, emit a basic request event
    this.emit('stream', stream, session);
  }
  
  /**
   * Get current sessions count
   */
  get sessionCount() {
    return this.sessions.size;
  }
}

export default HTTP3Server;