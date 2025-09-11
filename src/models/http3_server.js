/**
 * HTTP3Server model - Core server implementation
 * Extends Node.js EventEmitter to provide HTTP/3 server functionality
 */

import { EventEmitter } from 'events';

export class HTTP3Server extends EventEmitter {
  constructor(options = {}, requestListener) {
    super();
    
    this.options = {
      cert: options.cert,
      key: options.key,
      settings: {
        maxHeaderListSize: 16384,
        maxTableCapacity: 4096,
        blockedStreams: 100,
        ...options.settings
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
      this.quicSocket = {
        on: () => {},
        address: { port: port || 8443 },
        close: (callback) => { if (callback) callback(); }
      };
      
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
   * Handle new QUIC session
   */
  _handleSession(quicSession) {
    const sessionId = quicSession.id || `session-${Date.now()}-${Math.random()}`;
    
    // Store session
    this.sessions.set(sessionId, quicSession);
    
    // Emit session event
    this.emit('session', quicSession);
    
    // Handle session streams
    quicSession.on('stream', (stream) => {
      this._handleStream(stream, quicSession);
    });
    
    // Clean up on session close
    quicSession.on('close', () => {
      this.sessions.delete(sessionId);
    });
    
    // Handle session errors
    quicSession.on('error', (error) => {
      this.emit('sessionError', error, quicSession);
    });
  }
  
  /**
   * Handle new stream on session
   */
  _handleStream(stream, session) {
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