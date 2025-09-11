/**
 * HTTP/3 Protocol Handler - Manages HTTP/3 frame processing and state
 * Handles HTTP/3 frames, settings, and protocol-level operations
 */

import { EventEmitter } from 'events';

export class HTTP3ProtocolHandler extends EventEmitter {
  constructor(options = {}) {
    super();
    
    this.options = options;
    
    // HTTP/3 settings
    this.settings = {
      maxHeaderListSize: 16384,
      maxTableCapacity: 4096,
      blockedStreams: 100,
      ...options.settings
    };
    
    this.remoteSettings = {};
    
    // Protocol state
    this.state = 'idle';
    this.streamStates = new Map();
    
    // Frame types
    this.frameTypes = {
      DATA: 0x00,
      HEADERS: 0x01,
      CANCEL_PUSH: 0x03,
      SETTINGS: 0x04,
      PUSH_PROMISE: 0x05,
      GOAWAY: 0x07,
      MAX_PUSH_ID: 0x0D
    };
  }
  
  /**
   * Process incoming HTTP/3 frame
   */
  processFrame(streamId, frameType, payload) {
    try {
      switch (frameType) {
        case this.frameTypes.DATA:
          return this._processDataFrame(streamId, payload);
          
        case this.frameTypes.HEADERS:
          return this._processHeadersFrame(streamId, payload);
          
        case this.frameTypes.SETTINGS:
          return this._processSettingsFrame(payload);
          
        case this.frameTypes.PUSH_PROMISE:
          return this._processPushPromiseFrame(streamId, payload);
          
        case this.frameTypes.GOAWAY:
          return this._processGoAwayFrame(payload);
          
        case this.frameTypes.MAX_PUSH_ID:
          return this._processMaxPushIdFrame(payload);
          
        case this.frameTypes.CANCEL_PUSH:
          return this._processCancelPushFrame(payload);
          
        default:
          this.emit('unknownFrame', streamId, frameType, payload);
          return { type: 'unknown', streamId, frameType };
      }
    } catch (error) {
      this.emit('frameError', streamId, frameType, error);
      throw error;
    }
  }
  
  /**
   * Process DATA frame
   */
  _processDataFrame(streamId, payload) {
    const streamState = this._getStreamState(streamId);
    
    if (streamState.state === 'closed') {
      throw new Error(`Received DATA frame on closed stream ${streamId}`);
    }
    
    // Update stream state
    if (streamState.state === 'idle') {
      streamState.state = 'open';
    }
    
    this.emit('data', streamId, payload);
    
    return {
      type: 'data',
      streamId,
      data: payload,
      length: payload.length
    };
  }
  
  /**
   * Process HEADERS frame
   */
  _processHeadersFrame(streamId, payload) {
    const streamState = this._getStreamState(streamId);
    
    // Decode headers (simplified - real implementation would use QPACK)
    const headers = this._decodeHeaders(payload);
    
    // Determine if this is a request or response
    const isRequest = ':method' in headers;
    const isResponse = ':status' in headers;
    
    // Update stream state
    if (streamState.state === 'idle') {
      streamState.state = 'open';
      streamState.headersReceived = true;
    }
    
    this.emit('headers', streamId, headers, { isRequest, isResponse });
    
    return {
      type: 'headers',
      streamId,
      headers,
      isRequest,
      isResponse
    };
  }
  
  /**
   * Process SETTINGS frame
   */
  _processSettingsFrame(payload) {
    const settings = this._decodeSettings(payload);
    
    // Update remote settings
    this.remoteSettings = { ...this.remoteSettings, ...settings };
    
    this.emit('remoteSettings', settings);
    
    return {
      type: 'settings',
      settings
    };
  }
  
  /**
   * Process PUSH_PROMISE frame
   */
  _processPushPromiseFrame(streamId, payload) {
    const { pushId, headers } = this._decodePushPromise(payload);
    
    this.emit('pushPromise', streamId, pushId, headers);
    
    return {
      type: 'pushPromise',
      streamId,
      pushId,
      headers
    };
  }
  
  /**
   * Process GOAWAY frame
   */
  _processGoAwayFrame(payload) {
    const { streamId, errorCode } = this._decodeGoAway(payload);
    
    this.state = 'goaway';
    this.emit('goaway', streamId, errorCode);
    
    return {
      type: 'goaway',
      streamId,
      errorCode
    };
  }
  
  /**
   * Process MAX_PUSH_ID frame
   */
  _processMaxPushIdFrame(payload) {
    const maxPushId = this._decodeVarint(payload);
    
    this.emit('maxPushId', maxPushId);
    
    return {
      type: 'maxPushId',
      maxPushId
    };
  }
  
  /**
   * Process CANCEL_PUSH frame
   */
  _processCancelPushFrame(payload) {
    const pushId = this._decodeVarint(payload);
    
    this.emit('cancelPush', pushId);
    
    return {
      type: 'cancelPush',
      pushId
    };
  }
  
  /**
   * Create HTTP/3 frame
   */
  createFrame(frameType, streamId, payload) {
    const frame = {
      type: frameType,
      streamId,
      payload,
      length: payload ? payload.length : 0
    };
    
    return this._encodeFrame(frame);
  }
  
  /**
   * Create DATA frame
   */
  createDataFrame(streamId, data) {
    return this.createFrame(this.frameTypes.DATA, streamId, data);
  }
  
  /**
   * Create HEADERS frame
   */
  createHeadersFrame(streamId, headers) {
    const encodedHeaders = this._encodeHeaders(headers);
    return this.createFrame(this.frameTypes.HEADERS, streamId, encodedHeaders);
  }
  
  /**
   * Create SETTINGS frame
   */
  createSettingsFrame(settings = this.settings) {
    const encodedSettings = this._encodeSettings(settings);
    return this.createFrame(this.frameTypes.SETTINGS, 0, encodedSettings);
  }
  
  /**
   * Get or create stream state
   */
  _getStreamState(streamId) {
    if (!this.streamStates.has(streamId)) {
      this.streamStates.set(streamId, {
        id: streamId,
        state: 'idle',
        headersReceived: false,
        dataReceived: false,
        endReceived: false
      });
    }
    return this.streamStates.get(streamId);
  }
  
  /**
   * Decode headers (simplified QPACK implementation)
   */
  _decodeHeaders(payload) {
    // Simplified header decoding - real implementation would use QPACK
    try {
      // For now, assume headers are JSON-encoded for testing
      if (payload.length === 0) return {};
      
      const headerString = payload.toString('utf8');
      return JSON.parse(headerString);
    } catch {
      // Fallback for non-JSON headers
      return this._parseSimpleHeaders(payload);
    }
  }
  
  /**
   * Parse simple headers format (for testing)
   */
  _parseSimpleHeaders(payload) {
    const headers = {};
    const lines = payload.toString('utf8').split('\r\n');
    
    for (const line of lines) {
      const colonIndex = line.indexOf(':');
      if (colonIndex > 0) {
        const name = line.slice(0, colonIndex).trim();
        const value = line.slice(colonIndex + 1).trim();
        headers[name.toLowerCase()] = value;
      }
    }
    
    return headers;
  }
  
  /**
   * Encode headers (simplified QPACK implementation)
   */
  _encodeHeaders(headers) {
    // Simplified header encoding - real implementation would use QPACK
    const headerString = JSON.stringify(headers);
    return Buffer.from(headerString, 'utf8');
  }
  
  /**
   * Decode SETTINGS frame
   */
  _decodeSettings(payload) {
    const settings = {};
    
    // Simplified settings decoding
    for (let i = 0; i < payload.length; i += 8) {
      if (i + 7 < payload.length) {
        const id = payload.readUInt32BE(i);
        const value = payload.readUInt32BE(i + 4);
        
        // Map setting IDs to names
        const settingNames = {
          0x01: 'maxHeaderListSize',
          0x02: 'maxTableCapacity',
          0x03: 'blockedStreams'
        };
        
        const name = settingNames[id] || `unknown_${id}`;
        settings[name] = value;
      }
    }
    
    return settings;
  }
  
  /**
   * Encode SETTINGS frame
   */
  _encodeSettings(settings) {
    const entries = [];
    
    // Map setting names to IDs
    const settingIds = {
      maxHeaderListSize: 0x01,
      maxTableCapacity: 0x02,
      blockedStreams: 0x03
    };
    
    for (const [name, value] of Object.entries(settings)) {
      const id = settingIds[name];
      if (id) {
        const entry = Buffer.alloc(8);
        entry.writeUInt32BE(id, 0);
        entry.writeUInt32BE(value, 4);
        entries.push(entry);
      }
    }
    
    return Buffer.concat(entries);
  }
  
  /**
   * Decode PUSH_PROMISE frame
   */
  _decodePushPromise(payload) {
    const pushId = this._decodeVarint(payload.slice(0, 4));
    const headers = this._decodeHeaders(payload.slice(4));
    
    return { pushId, headers };
  }
  
  /**
   * Decode GOAWAY frame
   */
  _decodeGoAway(payload) {
    const streamId = payload.readUInt32BE(0);
    const errorCode = payload.readUInt32BE(4);
    
    return { streamId, errorCode };
  }
  
  /**
   * Decode variable-length integer
   */
  _decodeVarint(buffer) {
    // Simplified varint decoding
    if (buffer.length >= 4) {
      return buffer.readUInt32BE(0);
    }
    return 0;
  }
  
  /**
   * Encode frame
   */
  _encodeFrame(frame) {
    // Simplified frame encoding
    const typeBuffer = Buffer.alloc(1);
    typeBuffer.writeUInt8(frame.type, 0);
    
    const lengthBuffer = Buffer.alloc(4);
    lengthBuffer.writeUInt32BE(frame.length, 0);
    
    const streamIdBuffer = Buffer.alloc(4);
    streamIdBuffer.writeUInt32BE(frame.streamId, 0);
    
    return Buffer.concat([
      typeBuffer,
      lengthBuffer, 
      streamIdBuffer,
      frame.payload || Buffer.alloc(0)
    ]);
  }
  
  /**
   * Update settings
   */
  updateSettings(newSettings) {
    this.settings = { ...this.settings, ...newSettings };
    this.emit('settingsUpdate', this.settings);
  }
  
  /**
   * Reset stream state
   */
  resetStream(streamId) {
    this.streamStates.delete(streamId);
    this.emit('streamReset', streamId);
  }
  
  /**
   * Get protocol statistics
   */
  get stats() {
    return {
      state: this.state,
      settings: this.settings,
      remoteSettings: this.remoteSettings,
      activeStreams: this.streamStates.size,
      frameTypes: this.frameTypes
    };
  }
}

export default HTTP3ProtocolHandler;