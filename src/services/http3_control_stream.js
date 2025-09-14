/**
 * HTTP/3 Control Stream Service
 * Handles HTTP/3 control stream management and communication
 * RFC 9114 Section 6.2.1
 */

import { EventEmitter } from 'events';

export class HTTP3ControlStreamService extends EventEmitter {
  constructor(options = {}) {
    super();

    this.options = options;
    this.isServer = options.isServer || false;

    // Control stream state
    this.state = 'idle';
    this.controlStream = null;
    this.remoteControlStream = null;

    // Settings management
    this.localSettings = {
      maxFieldSectionSize: 16384,
      qpackMaxTableCapacity: 4096,
      qpackBlockedStreams: 100,
      h3Datagram: 1,
      enableConnectProtocol: 1,
      ...options.settings
    };

    this.remoteSettings = {};
    this.settingsSent = false;
    this.settingsReceived = false;

    // Frame types for control stream
    this.controlFrameTypes = {
      SETTINGS: 0x04,
      GOAWAY: 0x07,
      MAX_PUSH_ID: 0x0D
    };

    // Error codes
    this.errorCodes = {
      HTTP3_NO_ERROR: 0x0100,
      HTTP3_GENERAL_PROTOCOL_ERROR: 0x0101,
      HTTP3_INTERNAL_ERROR: 0x0102,
      HTTP3_STREAM_CREATION_ERROR: 0x0103,
      HTTP3_CLOSED_CRITICAL_STREAM: 0x0104,
      HTTP3_FRAME_UNEXPECTED: 0x0105,
      HTTP3_FRAME_ERROR: 0x0106,
      HTTP3_EXCESSIVE_LOAD: 0x0107,
      HTTP3_ID_ERROR: 0x0108,
      HTTP3_SETTINGS_ERROR: 0x0109,
      HTTP3_MISSING_SETTINGS: 0x010A,
      HTTP3_REQUEST_REJECTED: 0x010B,
      HTTP3_REQUEST_CANCELLED: 0x010C,
      HTTP3_REQUEST_INCOMPLETE: 0x010D,
      HTTP3_MESSAGE_ERROR: 0x010E,
      HTTP3_CONNECT_ERROR: 0x010F,
      HTTP3_VERSION_FALLBACK: 0x0110
    };
  }

  /**
   * Initialize control stream
   */
  async initialize(session) {
    try {
      this.session = session;

      if (this.isServer) {
        // Server creates control stream immediately
        await this._createServerControlStream();
      } else {
        // Client creates control stream on first use
        await this._createClientControlStream();
      }

      this.state = 'ready';
      this.emit('ready');

    } catch (error) {
      this.emit('error', error);
      throw error;
    }
  }

  /**
   * Create server control stream
   */
  async _createServerControlStream() {
    // Control stream ID should be 2 for server (first unidirectional stream)
    this.controlStream = await this._createMockControlStream(2, true);

    // Send initial SETTINGS frame
    await this._sendSettingsFrame();

    this.emit('controlStreamCreated', 'outbound', 2);
  }

  /**
   * Create client control stream
   */
  async _createClientControlStream() {
    // Control stream ID should be 3 for client (first client unidirectional stream)
    this.controlStream = await this._createMockControlStream(3, true);

    // Send initial SETTINGS frame
    await this._sendSettingsFrame();

    this.emit('controlStreamCreated', 'outbound', 3);
  }

  /**
   * Handle incoming control stream
   */
  handleIncomingControlStream(stream) {
    this.remoteControlStream = stream;
    this.emit('controlStreamCreated', 'inbound', stream.id);

    // Set up frame processing for incoming control stream
    stream.on('data', (data) => {
      this._processControlStreamData(data);
    });

    stream.on('end', () => {
      this._handleControlStreamClosed();
    });

    stream.on('error', (error) => {
      this.emit('error', error);
    });
  }

  /**
   * Process control stream data
   */
  _processControlStreamData(data) {
    try {
      const frame = this._parseFrame(data);

      switch (frame.type) {
        case this.controlFrameTypes.SETTINGS:
          this._handleSettingsFrame(frame.payload);
          break;

        case this.controlFrameTypes.GOAWAY:
          this._handleGoAwayFrame(frame.payload);
          break;

        case this.controlFrameTypes.MAX_PUSH_ID:
          this._handleMaxPushIdFrame(frame.payload);
          break;

        default:
          this.emit('unknownControlFrame', frame.type, frame.payload);
          break;
      }
    } catch (error) {
      this.emit('error', new Error(`Control stream frame processing error: ${error.message}`));
    }
  }

  /**
   * Send SETTINGS frame
   */
  async _sendSettingsFrame() {
    const settingsFrame = this._createSettingsFrame(this.localSettings);

    if (this.controlStream && this.controlStream.write) {
      this.controlStream.write(settingsFrame);
      this.settingsSent = true;
      this.emit('settingsSent', this.localSettings);
    }
  }

  /**
   * Handle incoming SETTINGS frame
   */
  _handleSettingsFrame(payload) {
    try {
      const settings = this._parseSettingsFrame(payload);

      // Validate settings
      this._validateSettings(settings);

      // Update remote settings
      this.remoteSettings = { ...this.remoteSettings, ...settings };
      this.settingsReceived = true;

      this.emit('settingsReceived', settings);
      this.emit('remoteSettings', this.remoteSettings);

    } catch (error) {
      this.emit('error', new Error(`Settings frame error: ${error.message}`));
    }
  }

  /**
   * Send GOAWAY frame
   */
  async sendGoAway(streamId, errorCode = this.errorCodes.HTTP3_NO_ERROR) {
    const goAwayFrame = this._createGoAwayFrame(streamId, errorCode);

    if (this.controlStream && this.controlStream.write) {
      this.controlStream.write(goAwayFrame);
      this.state = 'closing';
      this.emit('goAwaySent', streamId, errorCode);
    }
  }

  /**
   * Handle incoming GOAWAY frame
   */
  _handleGoAwayFrame(payload) {
    try {
      const { streamId, errorCode } = this._parseGoAwayFrame(payload);

      this.state = 'goaway_received';
      this.emit('goAwayReceived', streamId, errorCode);

      // Initiate graceful shutdown
      this._initiateGracefulShutdown(streamId);

    } catch (error) {
      this.emit('error', new Error(`GOAWAY frame error: ${error.message}`));
    }
  }

  /**
   * Send MAX_PUSH_ID frame
   */
  async sendMaxPushId(maxPushId) {
    const maxPushIdFrame = this._createMaxPushIdFrame(maxPushId);

    if (this.controlStream && this.controlStream.write) {
      this.controlStream.write(maxPushIdFrame);
      this.emit('maxPushIdSent', maxPushId);
    }
  }

  /**
   * Handle incoming MAX_PUSH_ID frame
   */
  _handleMaxPushIdFrame(payload) {
    try {
      const maxPushId = this._parseVarint(payload);
      this.emit('maxPushIdReceived', maxPushId);
    } catch (error) {
      this.emit('error', new Error(`MAX_PUSH_ID frame error: ${error.message}`));
    }
  }

  /**
   * Update local settings
   */
  async updateSettings(newSettings) {
    // Validate new settings
    this._validateSettings(newSettings);

    // Update local settings
    this.localSettings = { ...this.localSettings, ...newSettings };

    // Send updated settings if control stream is ready
    if (this.controlStream && this.state === 'ready') {
      await this._sendSettingsFrame();
    }

    this.emit('settingsUpdated', this.localSettings);
  }

  /**
   * Get current settings
   */
  getSettings() {
    return {
      local: { ...this.localSettings },
      remote: { ...this.remoteSettings }
    };
  }

  /**
   * Create mock control stream for testing
   */
  async _createMockControlStream(streamId, isOutbound) {
    const mockStream = new EventEmitter();
    mockStream.id = streamId;
    mockStream.streamId = streamId;
    mockStream.isUnidirectional = true;
    mockStream.isOutbound = isOutbound;

    mockStream.write = (data, encoding, callback) => {
      // Simulate writing to control stream
      process.nextTick(() => {
        this.emit('controlStreamWrite', streamId, data);
        if (callback) callback();
      });
      return true;
    };

    mockStream.end = (data, encoding, callback) => {
      if (data) mockStream.write(data);
      process.nextTick(() => {
        mockStream.emit('end');
        if (callback) callback();
      });
    };

    mockStream.destroy = () => {
      process.nextTick(() => {
        mockStream.emit('close');
      });
    };

    return mockStream;
  }

  /**
   * Parse frame from buffer
   */
  _parseFrame(buffer) {
    if (buffer.length < 1) {
      throw new Error('Invalid frame: too short');
    }

    const type = buffer.readUInt8(0);
    let offset = 1;

    // Read length (simplified - actual implementation uses varint)
    let length = 0;
    if (buffer.length > offset + 3) {
      length = buffer.readUInt32BE(offset);
      offset += 4;
    }

    const payload = buffer.slice(offset, offset + length);

    return { type, length, payload };
  }

  /**
   * Create SETTINGS frame
   */
  _createSettingsFrame(settings) {
    const settingsEntries = [];

    // Setting ID mappings (RFC 9114)
    const settingIds = {
      maxFieldSectionSize: 0x06,
      qpackMaxTableCapacity: 0x01,
      qpackBlockedStreams: 0x07,
      h3Datagram: 0x33,
      enableConnectProtocol: 0x08
    };

    for (const [name, value] of Object.entries(settings)) {
      const settingId = settingIds[name];
      if (settingId !== undefined) {
        // Encode setting as varint pair (simplified)
        const entry = Buffer.alloc(8);
        entry.writeUInt32BE(settingId, 0);
        entry.writeUInt32BE(value, 4);
        settingsEntries.push(entry);
      }
    }

    const payload = Buffer.concat(settingsEntries);

    // Create frame header
    const header = Buffer.alloc(5);
    header.writeUInt8(this.controlFrameTypes.SETTINGS, 0);
    header.writeUInt32BE(payload.length, 1);

    return Buffer.concat([header, payload]);
  }

  /**
   * Parse SETTINGS frame
   */
  _parseSettingsFrame(payload) {
    const settings = {};

    // Setting name mappings
    const settingNames = {
      0x01: 'qpackMaxTableCapacity',
      0x06: 'maxFieldSectionSize',
      0x07: 'qpackBlockedStreams',
      0x08: 'enableConnectProtocol',
      0x33: 'h3Datagram'
    };

    // Parse settings pairs (simplified)
    for (let i = 0; i + 7 < payload.length; i += 8) {
      const settingId = payload.readUInt32BE(i);
      const value = payload.readUInt32BE(i + 4);

      const settingName = settingNames[settingId];
      if (settingName) {
        settings[settingName] = value;
      } else {
        // Unknown settings are ignored (RFC 9114)
        settings[`unknown_${settingId}`] = value;
      }
    }

    return settings;
  }

  /**
   * Create GOAWAY frame
   */
  _createGoAwayFrame(streamId, errorCode) {
    const payload = Buffer.alloc(8);
    payload.writeUInt32BE(streamId, 0);
    payload.writeUInt32BE(errorCode, 4);

    const header = Buffer.alloc(5);
    header.writeUInt8(this.controlFrameTypes.GOAWAY, 0);
    header.writeUInt32BE(payload.length, 1);

    return Buffer.concat([header, payload]);
  }

  /**
   * Parse GOAWAY frame
   */
  _parseGoAwayFrame(payload) {
    if (payload.length < 8) {
      throw new Error('Invalid GOAWAY frame: too short');
    }

    const streamId = payload.readUInt32BE(0);
    const errorCode = payload.readUInt32BE(4);

    return { streamId, errorCode };
  }

  /**
   * Create MAX_PUSH_ID frame
   */
  _createMaxPushIdFrame(maxPushId) {
    const payload = Buffer.alloc(4);
    payload.writeUInt32BE(maxPushId, 0);

    const header = Buffer.alloc(5);
    header.writeUInt8(this.controlFrameTypes.MAX_PUSH_ID, 0);
    header.writeUInt32BE(payload.length, 1);

    return Buffer.concat([header, payload]);
  }

  /**
   * Parse variable-length integer (simplified)
   */
  _parseVarint(buffer) {
    if (buffer.length >= 4) {
      return buffer.readUInt32BE(0);
    }
    return 0;
  }

  /**
   * Validate settings
   */
  _validateSettings(settings) {
    for (const [name, value] of Object.entries(settings)) {
      if (typeof value !== 'number' || value < 0) {
        throw new Error(`Invalid setting ${name}: must be non-negative number`);
      }

      // Additional validation for specific settings
      switch (name) {
        case 'maxFieldSectionSize':
          if (value > 2**24) {
            throw new Error(`maxFieldSectionSize too large: ${value}`);
          }
          break;

        case 'qpackMaxTableCapacity':
          if (value > 2**24) {
            throw new Error(`qpackMaxTableCapacity too large: ${value}`);
          }
          break;
      }
    }
  }

  /**
   * Initiate graceful shutdown
   */
  _initiateGracefulShutdown(streamId) {
    // Implement graceful shutdown logic
    this.emit('gracefulShutdown', streamId);

    // Close control streams after a delay
    setTimeout(() => {
      this.close();
    }, 1000);
  }

  /**
   * Handle control stream closed
   */
  _handleControlStreamClosed() {
    this.state = 'closed';
    this.emit('controlStreamClosed');

    // Control stream closure is a connection error in HTTP/3
    this.emit('error', new Error('Control stream closed unexpectedly'));
  }

  /**
   * Close control streams
   */
  close() {
    if (this.controlStream) {
      this.controlStream.destroy();
      this.controlStream = null;
    }

    if (this.remoteControlStream) {
      this.remoteControlStream.destroy();
      this.remoteControlStream = null;
    }

    this.state = 'closed';
    this.emit('closed');
  }

  /**
   * Get control stream statistics
   */
  get stats() {
    return {
      state: this.state,
      isServer: this.isServer,
      settingsSent: this.settingsSent,
      settingsReceived: this.settingsReceived,
      localSettings: { ...this.localSettings },
      remoteSettings: { ...this.remoteSettings },
      hasControlStream: !!this.controlStream,
      hasRemoteControlStream: !!this.remoteControlStream
    };
  }
}

export default HTTP3ControlStreamService;