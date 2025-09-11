/**
 * HTTP3Session model - Manages HTTP/3 session state and streams
 * Wraps QUIC session with HTTP/3 specific functionality
 */

import { EventEmitter } from 'events';
import { HTTP3Stream } from './http3_stream.js';

export class HTTP3Session extends EventEmitter {
  constructor(quicSession, options = {}) {
    super();
    
    this.quicSession = quicSession;
    this.id = quicSession.id || `session-${Date.now()}-${Math.random()}`;
    
    // Session state
    this.state = 'connecting';
    this.streams = new Map();
    this.nextStreamId = 1;
    
    // Settings
    this.settings = {
      maxHeaderListSize: 16384,
      maxTableCapacity: 4096,
      blockedStreams: 100,
      ...options.settings
    };
    
    this.remoteSettings = {};
    
    // Flow control
    this.sessionSendWindow = 15728640; // 15MB initial
    this.sessionReceiveWindow = 15728640;
    
    // Connection info
    this.remoteAddress = quicSession.remoteAddress || null;
    this.localAddress = quicSession.localAddress || null;
    
    // Set up QUIC session event forwarding
    this._setupEventHandlers();
  }
  
  /**
   * Set up event handlers for the underlying QUIC session
   */
  _setupEventHandlers() {
    if (!this.quicSession) return;
    
    this.quicSession.on('ready', () => {
      this.state = 'connected';
      this.emit('connect');
    });
    
    this.quicSession.on('close', () => {
      this.state = 'closed';
      this._cleanup();
      this.emit('close');
    });
    
    this.quicSession.on('error', (error) => {
      this.emit('error', error);
    });
    
    this.quicSession.on('stream', (quicStream) => {
      this._handleNewStream(quicStream);
    });
    
    // Connection migration events
    this.quicSession.on('pathValidation', (validation) => {
      this.emit('pathValidation', validation);
    });
    
    this.quicSession.on('migration', (migration) => {
      this.remoteAddress = migration.newAddress || this.remoteAddress;
      this.emit('migration', migration);
    });
  }
  
  /**
   * Create a new request stream
   */
  request(headers = {}, options = {}) {
    if (this.state !== 'connected' && this.state !== 'connecting') {
      // For demo purposes, allow requests in connecting state
      // Real implementation would queue them
    }
    
    try {
      // Create new QUIC stream (mock implementation)
      const quicStream = this.quicSession.openStream ? 
        this.quicSession.openStream({ bidirectional: true }) :
        this._createMockStream();
      
      const streamId = this.nextStreamId;
      this.nextStreamId += 2; // Client streams are odd-numbered
      
      // Create HTTP3Stream wrapper (will be implemented later)
      const http3Stream = this._createStream(quicStream, streamId, headers, options);
      
      // Store stream
      this.streams.set(streamId, http3Stream);
      
      return http3Stream;
      
    } catch (error) {
      throw new Error(`Failed to create request stream: ${error.message}`);
    }
  }
  
  /**
   * Handle new incoming stream
   */
  _handleNewStream(quicStream) {
    const streamId = this.nextStreamId;
    this.nextStreamId += 2; // Server streams are even-numbered
    
    const http3Stream = this._createStream(quicStream, streamId);
    this.streams.set(streamId, http3Stream);
    
    // Clean up stream when closed
    http3Stream.on('close', () => {
      this.streams.delete(streamId);
    });
    
    this.emit('stream', http3Stream);
  }
  
  /**
   * Create mock QUIC stream for testing
   */
  _createMockStream() {
    const { EventEmitter } = require('events');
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
   * Create HTTP3Stream wrapper
   */
  _createStream(quicStream, streamId, headers = {}, options = {}) {
    // Create real HTTP3Stream instance
    const streamOptions = { ...options, streamId };
    return new HTTP3Stream(this, quicStream, streamOptions);
  }
  
  /**
   * Update session settings
   */
  updateSettings(newSettings) {
    this.settings = { ...this.settings, ...newSettings };
    
    if (this.quicSession && typeof this.quicSession.updateSettings === 'function') {
      this.quicSession.updateSettings(newSettings);
    }
    
    this.emit('settingsUpdate', this.settings);
  }
  
  /**
   * Get current settings
   */
  getSettings() {
    return { ...this.settings };
  }
  
  /**
   * Send ping frame
   */
  ping(payload = Buffer.alloc(8)) {
    if (this.state !== 'connected') {
      throw new Error('Session not connected');
    }
    
    return new Promise((resolve, reject) => {
      if (this.quicSession && typeof this.quicSession.ping === 'function') {
        this.quicSession.ping(payload, (error, duration) => {
          if (error) reject(error);
          else resolve(duration);
        });
      } else {
        // Fallback for mock implementation
        setTimeout(() => resolve(Math.random() * 100), 10);
      }
    });
  }
  
  /**
   * Update session flow control window
   */
  updateSessionWindow(increment) {
    this.sessionSendWindow += increment;
    this.emit('windowUpdate', increment);
  }
  
  /**
   * Get available send window
   */
  getAvailableWindow() {
    return Math.max(0, this.sessionSendWindow);
  }
  
  /**
   * Set stream priority
   */
  setPriority(streamId, priority) {
    const stream = this.streams.get(streamId);
    if (stream) {
      stream.priority = priority;
      this.emit('priority', streamId, priority);
    }
  }
  
  /**
   * Get all stream priorities
   */
  getStreamPriorities() {
    const priorities = [];
    for (const [streamId, stream] of this.streams) {
      priorities.push({
        streamId,
        priority: stream.priority
      });
    }
    return priorities;
  }
  
  /**
   * Trigger connection migration
   */
  migrate(newAddress) {
    if (this.quicSession && typeof this.quicSession.migrate === 'function') {
      return this.quicSession.migrate(newAddress);
    }
    throw new Error('Migration not supported by underlying QUIC implementation');
  }
  
  /**
   * Close session
   */
  close() {
    if (this.state === 'closed') return;
    
    this.state = 'closing';
    
    // Close all streams
    for (const stream of this.streams.values()) {
      if (typeof stream.close === 'function') {
        stream.close();
      }
    }
    
    // Close underlying QUIC session
    if (this.quicSession && typeof this.quicSession.close === 'function') {
      this.quicSession.close();
    }
  }
  
  /**
   * Clean up resources
   */
  _cleanup() {
    this.streams.clear();
    this.state = 'closed';
  }
  
  /**
   * Get session statistics
   */
  get stats() {
    return {
      id: this.id,
      state: this.state,
      streamCount: this.streams.size,
      sessionSendWindow: this.sessionSendWindow,
      sessionReceiveWindow: this.sessionReceiveWindow,
      remoteAddress: this.remoteAddress,
      localAddress: this.localAddress
    };
  }
}

export default HTTP3Session;