/**
 * QUIC Integration Service - Handles Node.js QUIC integration with real TLS
 * Provides abstraction layer over Node.js experimental QUIC support
 */

import { EventEmitter } from 'events';
import TLSIntegrationService from './tls_integration.js';
import CertificateManagerService from './certificate_manager.js';

export class QuicIntegrationService extends EventEmitter {
  constructor(options = {}) {
    super();

    this.options = options;
    this.quicSupported = false;
    this.quic = null;

    // Initialize TLS services
    this.tlsService = null;
    this.certificateManager = null;

    this._checkQuicSupport();
  }
  
  /**
   * Check if QUIC is supported in current Node.js version
   */
  _checkQuicSupport() {
    try {
      // Check if the experimental QUIC flag is present
      const hasQuicFlag = process.execArgv.some(arg => arg.includes('experimental-quic')) ||
                         process.argv.some(arg => arg.includes('experimental-quic'));

      if (!hasQuicFlag) {
        this.quicSupported = false;
        return;
      }

      // For ES modules, we'll defer the actual module loading until needed
      // This is a safer approach since QUIC is experimental
      this.quicSupported = true;
      this.quic = null; // Will be loaded lazily in getQuicModule()

    } catch (error) {
      this.quicSupported = false;
    }
  }

  /**
   * Lazy load QUIC module using dynamic import
   */
  async getQuicModule() {
    if (this.quic) {
      return this.quic;
    }

    if (!this.quicSupported) {
      throw new Error('QUIC not supported - experimental flag missing');
    }

    try {
      // Try to dynamically import the QUIC module
      const quicModule = await import('node:quic');
      this.quic = quicModule;
      return this.quic;
    } catch (error) {
      // Mark as unsupported if import fails
      this.quicSupported = false;
      throw new Error(`QUIC module not available: ${error.message}. Note: QUIC requires Node.js with experimental support and --experimental-quic flag`);
    }
  }

  /**
   * Initialize TLS services
   */
  async initializeTLS(tlsOptions = {}) {
    try {
      // Initialize certificate manager
      this.certificateManager = new CertificateManagerService({
        keySize: tlsOptions.keySize || 2048,
        algorithm: tlsOptions.algorithm || 'RSA-PSS',
        hashAlgorithm: tlsOptions.hashAlgorithm || 'sha256',
        validityPeriod: tlsOptions.validityPeriod || { years: 1 }
      });

      await this.certificateManager.initialize();

      // Initialize TLS service
      this.tlsService = new TLSIntegrationService({
        isServer: tlsOptions.isServer || false,
        cert: tlsOptions.cert,
        key: tlsOptions.key,
        ca: tlsOptions.ca,
        certificates: tlsOptions.certificates,
        rejectUnauthorized: tlsOptions.rejectUnauthorized !== false,
        enableEarlyData: tlsOptions.enableEarlyData || false,
        maxEarlyData: tlsOptions.maxEarlyData || 16384,
        requestCert: tlsOptions.requestCert || false,
        checkServerIdentity: tlsOptions.checkServerIdentity !== false,
        allowSelfSigned: tlsOptions.allowSelfSigned || false,
        tlsOptions: tlsOptions.tlsOptions
      });

      await this.tlsService.initialize();

      // Set up event forwarding
      this.tlsService.on('error', (error) => this.emit('tlsError', error));
      this.tlsService.on('certificateLoaded', (data) => this.emit('certificateLoaded', data));
      this.tlsService.on('handshakeComplete', (session) => this.emit('handshakeComplete', session));

      this.emit('tlsInitialized');

    } catch (error) {
      this.emit('error', new Error(`Failed to initialize TLS: ${error.message}`));
      throw error;
    }
  }
  
  /**
   * Create QUIC socket for server
   */
  async createServerSocket(options = {}) {
    if (!this.quicSupported) {
      throw new Error('QUIC not supported');
    }

    // TLS service is optional for backward compatibility
    if (!this.tlsService && (options.cert || options.key)) {
      console.warn('Warning: Using deprecated cert/key options. Consider using initializeTLS() for better TLS integration.');
    }

    try {
      // Load QUIC module dynamically
      const quic = await this.getQuicModule();

      let socketOptions;

      if (this.tlsService) {
        // Use new TLS integration
        const tlsContext = this.tlsService.getContextForHostname(options.hostname);
        const tlsOptions = this.tlsService.tlsConfig;

        socketOptions = {
          endpoint: {
            address: options.address || '::',
            port: options.port || 0
          },
          server: {
            // Use TLS context from TLS service
            secureContext: tlsContext,
            ALPNProtocols: tlsOptions.ALPNProtocols,
            SNICallback: this.tlsService.sniCallback,
            enableEarlyData: tlsOptions.enableEarlyData,
            maxEarlyData: tlsOptions.maxEarlyData,
            requestCert: tlsOptions.requestCert,
            rejectUnauthorized: tlsOptions.rejectUnauthorized,
            ...options.serverOptions
          },
          ...options.socketOptions
        };
      } else {
        // Fallback to legacy cert/key options for backward compatibility
        socketOptions = {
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
      }

      const socket = quic.createQuicSocket(socketOptions);
      const wrappedSocket = new QuicSocketWrapper(socket, 'server', this.tlsService);

      // Set up TLS event handling if TLS service is available
      if (this.tlsService) {
        wrappedSocket.on('session', (session) => {
          this.tlsService.onHandshakeComplete(session, true);
        });
      }

      return wrappedSocket;

    } catch (error) {
      throw new Error(`Failed to create QUIC server socket: ${error.message}`);
    }
  }
  
  /**
   * Create QUIC socket for client
   */
  async createClientSocket(options = {}) {
    if (!this.quicSupported) {
      throw new Error('QUIC not supported');
    }

    // TLS service is optional for backward compatibility
    if (!this.tlsService && (options.cert || options.key || options.ca)) {
      console.warn('Warning: Using deprecated cert/key/ca options. Consider using initializeTLS() for better TLS integration.');
    }

    try {
      // Load QUIC module dynamically
      const quic = await this.getQuicModule();

      let socketOptions;

      if (this.tlsService) {
        // Use new TLS integration
        const tlsOptions = this.tlsService.getClientTLSOptions(options.hostname, options.tlsOptions);

        socketOptions = {
          client: {
            // Use TLS options from TLS service
            secureContext: tlsOptions.secureContext,
            ALPNProtocols: tlsOptions.ALPNProtocols,
            servername: tlsOptions.servername,
            checkServerIdentity: tlsOptions.checkServerIdentity,
            ca: tlsOptions.ca,
            rejectUnauthorized: tlsOptions.rejectUnauthorized,
            ...options.clientOptions
          },
          ...options.socketOptions
        };
      } else {
        // Fallback to legacy options for backward compatibility
        socketOptions = {
          client: {
            cert: options.cert,
            key: options.key,
            ca: options.ca,
            ...options.clientOptions
          },
          ...options.socketOptions
        };
      }

      const socket = quic.createQuicSocket(socketOptions);
      const wrappedSocket = new QuicSocketWrapper(socket, 'client', this.tlsService);

      // Set up TLS event handling if TLS service is available
      if (this.tlsService) {
        wrappedSocket.on('session', (session) => {
          // Validate server certificate if needed
          if (options.hostname && this.tlsService.validation.checkServerIdentity) {
            const cert = session.getPeerCertificate?.();
            if (cert) {
              const validation = this.tlsService.validateServerCertificate(options.hostname, cert);
              if (!validation.valid) {
                wrappedSocket.emit('error', new Error(`Certificate validation failed: ${validation.error}`));
                return;
              }
            }
          }
          this.tlsService.onHandshakeComplete(session, true);
        });
      }

      return wrappedSocket;

    } catch (error) {
      throw new Error(`Failed to create QUIC client socket: ${error.message}`);
    }
  }
  
  /**
   * Generate self-signed certificate for development
   */
  async generateSelfSignedCertificate(options = {}) {
    if (!this.certificateManager) {
      throw new Error('Certificate manager not initialized. Call initializeTLS() first.');
    }

    return await this.certificateManager.generateSelfSignedCertificate({
      commonName: options.hostname || 'localhost',
      organization: options.organization || 'HTTP/3 Development',
      country: options.country || 'US',
      ...options
    });
  }

  /**
   * Load certificate from file or data
   */
  async loadCertificate(config) {
    if (!this.tlsService) {
      throw new Error('TLS service not initialized. Call initializeTLS() first.');
    }

    return await this.tlsService.loadCertificate(config);
  }

  /**
   * Get QUIC capabilities
   */
  async getCapabilities() {
    // Get version first, which might update quicSupported if module loading fails
    const version = this.quicSupported ? await this._getQuicVersion() : null;

    const capabilities = {
      supported: this.quicSupported, // Use updated value after _getQuicVersion
      version,
      features: {
        connectionMigration: this.quicSupported,
        zeroRttData: this.quicSupported && (this.tlsService?.tlsConfig.enableEarlyData === true),
        serverPush: this.quicSupported,
        tlsIntegration: !!this.tlsService,
        certificateGeneration: !!this.certificateManager
      }
    };

    // Add TLS information if available
    if (this.tlsService) {
      capabilities.tls = {
        version: this.tlsService.tlsConfig.minVersion,
        protocols: this.tlsService.tlsConfig.ALPNProtocols,
        earlyDataEnabled: this.tlsService.tlsConfig.enableEarlyData,
        stats: this.tlsService.getStats()
      };
    }

    return capabilities;
  }
  
  /**
   * Get QUIC version info
   */
  async _getQuicVersion() {
    if (!this.quicSupported) return null;

    try {
      // Get QUIC module and try to get version
      const quic = await this.getQuicModule();
      return quic.constants?.QUIC_VERSION || '1.0';
    } catch {
      // If QUIC module loading fails, mark as unsupported and return null
      this.quicSupported = false;
      return null;
    }
  }

  /**
   * Close QUIC integration service and clean up resources
   */
  async close() {
    try {
      // Close TLS service
      if (this.tlsService) {
        this.tlsService.close();
        this.tlsService = null;
      }

      // Close certificate manager
      if (this.certificateManager) {
        await this.certificateManager.close();
        this.certificateManager = null;
      }

      this.emit('closed');

    } catch (error) {
      this.emit('error', new Error(`Failed to close QUIC integration: ${error.message}`));
      throw error;
    }
  }
}

/**
 * QUIC Socket wrapper to provide consistent interface
 */
class QuicSocketWrapper extends EventEmitter {
  constructor(socket, type, tlsService = null) {
    super();

    this.socket = socket;
    this.type = type; // 'server' or 'client'
    this.sessions = new Map();
    this.tlsService = tlsService;

    this._setupEventHandlers();
  }
  
  /**
   * Set up event handlers for the QUIC socket
   */
  _setupEventHandlers() {
    if (!this.socket) return;
    
    // Forward socket events
    this.socket.on('session', (session) => {
      const wrappedSession = new QuicSessionWrapper(session, this.tlsService);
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
      const wrappedSession = new QuicSessionWrapper(session, this.tlsService);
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

  /**
   * Get TLS information for this socket
   */
  getTLSInfo() {
    if (!this.tlsService) {
      return null;
    }

    return {
      tlsVersion: this.tlsService.tlsConfig.minVersion,
      alpnProtocols: this.tlsService.tlsConfig.ALPNProtocols,
      earlyDataEnabled: this.tlsService.tlsConfig.enableEarlyData,
      stats: this.tlsService.getStats(),
      certificateCount: this.tlsService.certificates.size
    };
  }

  /**
   * Get certificate information for hostname
   */
  getCertificateInfo(hostname) {
    if (!this.tlsService) {
      return null;
    }

    return this.tlsService.getCertificateInfo(hostname);
  }
}

/**
 * QUIC Session wrapper to provide consistent interface
 */
class QuicSessionWrapper extends EventEmitter {
  constructor(session, tlsService = null) {
    super();

    this.session = session;
    this.id = session.id || `session-${Date.now()}-${Math.random()}`;
    this.streams = new Map();
    this.tlsService = tlsService;
    this.resumed = false;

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

  /**
   * Create session ticket for 0-RTT (Early Data)
   */
  createSessionTicket(sessionData) {
    if (!this.tlsService) {
      return null;
    }

    return this.tlsService.createSessionTicket({
      sessionId: this.id,
      streams: Array.from(this.streams.keys()),
      ...sessionData
    });
  }

  /**
   * Validate and use session ticket for resumption
   */
  validateSessionTicket(ticketBuffer) {
    if (!this.tlsService) {
      return null;
    }

    const ticket = this.tlsService.validateSessionTicket(ticketBuffer);
    if (ticket) {
      this.resumed = true;
      this.emit('sessionResumed', ticket);
    }

    return ticket;
  }

  /**
   * Get peer certificate information
   */
  getPeerCertificate() {
    if (this.session && typeof this.session.getPeerCertificate === 'function') {
      return this.session.getPeerCertificate();
    }
    return null;
  }

  /**
   * Get cipher information
   */
  getCipher() {
    if (this.session && typeof this.session.getCipher === 'function') {
      return this.session.getCipher();
    }
    return null;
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