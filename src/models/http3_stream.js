/**
 * HTTP3Stream model - Bidirectional stream with HTTP/3 semantics
 * Extends Node.js Duplex stream for compatibility
 */

import { Duplex } from 'stream';
import { EventEmitter } from 'events';

export class HTTP3Stream extends Duplex {
  constructor(session, quicStreamOrOptions, options = {}) {
    super(options);
    
    // Handle different constructor signatures for tests
    if (typeof quicStreamOrOptions === 'object' && !quicStreamOrOptions.on) {
      // Called with (session, options) - for testing
      options = quicStreamOrOptions;
      this.quicStream = this._createMockQuicStream();
    } else {
      // Called with (session, quicStream, options) - normal usage
      this.quicStream = quicStreamOrOptions;
    }
    
    this.session = session;
    this.streamId = options.streamId || this._generateStreamId();
    
    // Stream state
    this.state = 'idle';
    this._closed = false;
    
    // HTTP/3 priority
    this.priority = {
      urgency: options.priority?.urgency ?? 3,
      incremental: options.priority?.incremental ?? false
    };
    
    // Headers
    this.headers = {};
    this.trailers = {};
    this.headersSent = false;
    
    // Flow control
    this.sendWindow = options.initialWindowSize || 65535;
    this.receiveWindow = options.initialWindowSize || 65535;
    this.sendWindowSize = this.sendWindow;
    this.receiveWindowSize = this.receiveWindow;
    
    // Buffering for backpressure
    this.sendBuffer = [];
    this.blocked = false;
    
    // Set up QUIC stream event handlers
    this._setupEventHandlers();
  }
  
  /**
   * Generate unique stream ID
   */
  _generateStreamId() {
    return Date.now() + Math.floor(Math.random() * 10000);
  }
  
  /**
   * Create mock QUIC stream for testing
   */
  _createMockQuicStream() {
    const mockStream = new EventEmitter();
    mockStream.id = `mock-stream-${Date.now()}`;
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
  }
  
  /**
   * Set up event handlers for underlying QUIC stream
   */
  _setupEventHandlers() {
    if (!this.quicStream) return;
    
    this.quicStream.on('data', (chunk) => {
      this.push(chunk);
    });
    
    this.quicStream.on('end', () => {
      this.push(null);
      this._setState('halfClosed');
    });
    
    this.quicStream.on('close', () => {
      this._setState('closed');
      this.emit('close');
    });
    
    this.quicStream.on('error', (error) => {
      this.emit('error', error);
    });
    
    this.quicStream.on('headers', (headers) => {
      this.emit('headers', headers);
    });
    
    // Flow control events
    this.quicStream.on('windowUpdate', (increment) => {
      this.updateSendWindow(increment);
    });
  }
  
  /**
   * Duplex stream _read implementation
   */
  _read(size) {
    // Data is pushed via QUIC stream events
  }
  
  /**
   * Duplex stream _write implementation
   */
  _write(chunk, encoding, callback) {
    if (this.state === 'closed') {
      return callback(new Error('Stream is closed'));
    }
    
    try {
      if (this.canSend(chunk.length)) {
        this.quicStream.write(chunk, encoding, callback);
        this.sendWindow -= chunk.length;
      } else {
        // Check if this is a flow control violation (chunk too large)
        if (chunk.length > this.sendWindowSize) {
          const error = new Error('Flow control violation: chunk size exceeds window size');
          error.code = 'ERR_HTTP3_FLOW_CONTROL';
          this.emit('error', error);
          return callback(error);
        }
        
        // Buffer for later when window opens
        this.sendBuffer.push({ chunk, encoding, callback });
        this._setBlocked(true);
      }
    } catch (error) {
      callback(error);
    }
  }
  
  /**
   * Duplex stream _final implementation
   */
  _final(callback) {
    if (this.quicStream) {
      this.quicStream.end(callback);
    } else {
      callback();
    }
  }
  
  /**
   * Send headers
   */
  sendHeaders(headers) {
    if (this.headersSent) {
      throw new Error('Headers already sent');
    }
    
    this.headers = { ...headers };
    this.headersSent = true;
    this._setState('open');
    
    // Call underlying stream's sendHeaders if available (for server integration)
    if (this.quicStream && typeof this.quicStream.sendHeaders === 'function') {
      this.quicStream.sendHeaders(headers);
    } else {
      // Emit headers event for mock implementations
      this.emit('headers', this.headers);
    }
    
    // In a real implementation, this would serialize headers using QPACK
    return this;
  }
  
  /**
   * Add trailing headers
   */
  addTrailers(trailers) {
    this.trailers = { ...this.trailers, ...trailers };
    this.emit('trailers', this.trailers);
    return this;
  }
  
  /**
   * Set stream priority
   */
  setPriority(priority) {
    if (typeof priority.urgency !== 'undefined') {
      if (priority.urgency < 0 || priority.urgency > 7) {
        throw new Error('Invalid urgency: must be 0-7');
      }
      this.priority.urgency = priority.urgency;
    }
    
    if (typeof priority.incremental !== 'undefined') {
      this.priority.incremental = Boolean(priority.incremental);
    }
    
    this.emit('priority', this.priority);
    
    // Notify session of priority change
    if (this.session && typeof this.session.setPriority === 'function') {
      this.session.setPriority(this.streamId, this.priority);
    }
    
    return this;
  }
  
  /**
   * Get current priority
   */
  getPriority() {
    return { ...this.priority };
  }
  
  /**
   * Update send window
   */
  updateSendWindow(increment) {
    this.sendWindow += increment;
    this.sendWindowSize = this.sendWindow;
    
    this.emit('windowUpdate', increment);
    
    // Process buffered sends if we now have window space
    if (this.blocked && this.sendBuffer.length > 0) {
      this._processSendBuffer();
    }
  }
  
  /**
   * Update receive window  
   */
  updateReceiveWindow(increment) {
    this.receiveWindow += increment;
    this.receiveWindowSize = this.receiveWindow;
    
    // In real implementation, send WINDOW_UPDATE frame to peer
    this.emit('windowUpdate', increment);
  }
  
  /**
   * Increase flow control window
   */
  increaseWindow(increment) {
    this.updateReceiveWindow(increment);
  }
  
  /**
   * Check if stream can send data
   */
  canSend(size) {
    return this.sendWindow >= size && !this._closed;
  }
  
  /**
   * Check if stream is blocked by flow control
   */
  isBlocked() {
    return this.blocked || this.sendWindow <= 0;
  }
  
  /**
   * Set blocked state
   */
  _setBlocked(blocked) {
    if (blocked !== this.blocked) {
      this.blocked = blocked;
      if (blocked) {
        this.emit('blocked');
      }
    }
  }
  
  /**
   * Process buffered sends when window space is available
   */
  _processSendBuffer() {
    while (this.sendBuffer.length > 0 && this.canSend(this.sendBuffer[0].chunk.length)) {
      const { chunk, encoding, callback } = this.sendBuffer.shift();
      this.quicStream.write(chunk, encoding, callback);
      this.sendWindow -= chunk.length;
    }
    
    if (this.sendBuffer.length === 0) {
      this._setBlocked(false);
    }
  }
  
  /**
   * Set stream state
   */
  _setState(newState) {
    if (this.state !== newState) {
      const oldState = this.state;
      this.state = newState;
      this.emit('stateChange', newState, oldState);
      
      if (newState === 'closed') {
        this._closed = true;
        this._cleanup();
      }
    }
  }
  
  /**
   * Close stream
   */
  close() {
    if (this.state === 'closed') return;
    
    this._setState('closed');
    
    if (this.quicStream && !this.quicStream.destroyed) {
      this.quicStream.destroy();
    }
    
    this.emit('close');
  }
  
  /**
   * Clean up resources
   */
  _cleanup() {
    this.sendBuffer = [];
    this.headers = {};
    this.trailers = {};
  }
  
  /**
   * Get closed status
   */
  get closed() {
    return this._closed;
  }
  
  /**
   * Get stream statistics
   */
  get stats() {
    return {
      streamId: this.streamId,
      state: this.state,
      priority: this.priority,
      sendWindow: this.sendWindow,
      receiveWindow: this.receiveWindow,
      blocked: this.blocked,
      headersSent: this.headersSent,
      bufferedAmount: this.sendBuffer.length
    };
  }
}

export default HTTP3Stream;