/**
 * TLS Integration Service
 * Provides comprehensive TLS 1.3 support for HTTP/3 over QUIC
 * Handles certificate loading, validation, SNI, ALPN, and client authentication
 */

import { EventEmitter } from 'events';
import { readFileSync, existsSync, watchFile, unwatchFile } from 'fs';
import { resolve, extname } from 'path';
import { createSecureContext, checkServerIdentity } from 'tls';
import { createHash, constants as cryptoConstants } from 'crypto';

export class TLSIntegrationService extends EventEmitter {
  constructor(options = {}) {
    super();

    this.options = options;
    this.isServer = options.isServer || false;

    // Certificate management
    this.certificates = new Map(); // hostname -> SecureContext
    this.defaultContext = null;
    this.certificateWatchers = new Map();

    // TLS Configuration
    this.tlsConfig = {
      // TLS 1.3 settings (required for QUIC)
      minVersion: 'TLSv1.3',
      maxVersion: 'TLSv1.3',
      ciphers: [
        'TLS_AES_128_GCM_SHA256',
        'TLS_AES_256_GCM_SHA384',
        'TLS_CHACHA20_POLY1305_SHA256'
      ].join(':'),

      // ALPN protocol negotiation
      ALPNProtocols: ['h3', 'h3-32', 'h3-31', 'h3-30', 'h3-29'],

      // Security options
      honorCipherOrder: true,
      // Remove secureProtocol when using min/maxVersion
      rejectUnauthorized: options.rejectUnauthorized !== false,

      // QUIC-specific options
      enableEarlyData: options.enableEarlyData || false, // 0-RTT
      maxEarlyData: options.maxEarlyData || 16384,

      // Client authentication
      requestCert: options.requestCert || false,
      ca: options.ca || null,

      ...options.tlsOptions
    };

    // Certificate validation settings
    this.validation = {
      checkServerIdentity: options.checkServerIdentity !== false,
      allowSelfSigned: options.allowSelfSigned || false,
      certificateTransparency: options.certificateTransparency || false,
      ocspStapling: options.ocspStapling || false
    };

    // SNI (Server Name Indication) support
    this.sniCallback = options.sniCallback || null;
    this.sniContexts = new Map();

    // Statistics
    this.stats = {
      certificatesLoaded: 0,
      handshakesCompleted: 0,
      handshakesFailed: 0,
      sessionsResumed: 0,
      sniRequests: 0,
      certificateReloads: 0
    };
  }

  /**
   * Initialize TLS service
   */
  async initialize() {
    try {
      if (this.isServer) {
        await this._initializeServer();
      } else {
        await this._initializeClient();
      }

      this.emit('initialized');

    } catch (error) {
      this.emit('error', error);
      throw error;
    }
  }

  /**
   * Initialize server TLS
   */
  async _initializeServer() {
    // Load default certificate
    if (this.options.cert && this.options.key) {
      await this.loadCertificate({
        cert: this.options.cert,
        key: this.options.key,
        ca: this.options.ca,
        isDefault: true
      });
    }

    // Load additional certificates for SNI
    if (this.options.certificates) {
      for (const certConfig of this.options.certificates) {
        await this.loadCertificate(certConfig);
      }
    }

    // Set up SNI callback if not provided
    if (!this.sniCallback) {
      this.sniCallback = this._defaultSNICallback.bind(this);
    }
  }

  /**
   * Initialize client TLS
   */
  async _initializeClient() {
    // Load client certificates if provided
    if (this.options.cert && this.options.key) {
      this.clientContext = this._createSecureContext({
        cert: this.options.cert,
        key: this.options.key,
        ca: this.options.ca
      });
    }

    // Load CA certificates
    if (this.options.ca) {
      this.caContext = this._createSecureContext({
        ca: this.options.ca
      });
    }
  }

  /**
   * Load certificate for server
   */
  async loadCertificate(config) {
    try {
      const certData = await this._loadCertificateData(config);
      const context = this._createSecureContext(certData);

      // Extract hostname(s) from certificate
      const hostnames = this._extractHostnames(certData);

      // Store certificate context
      for (const hostname of hostnames) {
        this.certificates.set(hostname, context);
        this.sniContexts.set(hostname, context);
      }

      // Set as default if specified or if first certificate
      if (config.isDefault || this.certificates.size === 1) {
        this.defaultContext = context;
      }

      // Set up certificate watching for auto-reload
      if (config.watch !== false && config.certPath) {
        this._watchCertificate(config.certPath, config);
      }

      this.stats.certificatesLoaded++;
      this.emit('certificateLoaded', { hostnames, config });

      return context;

    } catch (error) {
      this.emit('certificateLoadError', error, config);
      throw new Error(`Failed to load certificate: ${error.message}`);
    }
  }

  /**
   * Load certificate data from various sources
   */
  async _loadCertificateData(config) {
    const certData = {};

    // Load certificate
    if (typeof config.cert === 'string') {
      if (this._isFilePath(config.cert)) {
        certData.cert = readFileSync(config.cert, 'utf8');
        certData.certPath = config.cert;
      } else {
        certData.cert = config.cert;
      }
    } else if (Buffer.isBuffer(config.cert)) {
      certData.cert = config.cert;
    }

    // Load private key
    if (typeof config.key === 'string') {
      if (this._isFilePath(config.key)) {
        certData.key = readFileSync(config.key, 'utf8');
        certData.keyPath = config.key;
      } else {
        certData.key = config.key;
      }
    } else if (Buffer.isBuffer(config.key)) {
      certData.key = config.key;
    }

    // Load CA certificates
    if (config.ca) {
      if (Array.isArray(config.ca)) {
        certData.ca = config.ca.map(ca => this._loadCAData(ca));
      } else {
        certData.ca = this._loadCAData(config.ca);
      }
    }

    // Load certificate chain
    if (config.chain) {
      if (typeof config.chain === 'string' && this._isFilePath(config.chain)) {
        certData.cert += '\n' + readFileSync(config.chain, 'utf8');
      } else {
        certData.cert += '\n' + config.chain;
      }
    }

    // Add passphrase if provided
    if (config.passphrase) {
      certData.passphrase = config.passphrase;
    }

    return certData;
  }

  /**
   * Load CA data
   */
  _loadCAData(ca) {
    if (typeof ca === 'string') {
      if (this._isFilePath(ca)) {
        return readFileSync(ca, 'utf8');
      } else {
        return ca;
      }
    } else if (Buffer.isBuffer(ca)) {
      return ca;
    }
    throw new Error('Invalid CA certificate format');
  }

  /**
   * Create secure context with TLS 1.3 settings
   */
  _createSecureContext(options) {
    const contextOptions = {
      ...this.tlsConfig,
      ...options
    };

    try {
      return createSecureContext(contextOptions);
    } catch (error) {
      throw new Error(`Failed to create secure context: ${error.message}`);
    }
  }

  /**
   * Extract hostnames from certificate
   */
  _extractHostnames(certData) {
    const hostnames = new Set();

    try {
      // Parse certificate to extract Subject Alternative Names (SAN)
      const context = createSecureContext(certData);
      const cert = context.context.getCertificate();

      if (cert) {
        const certInfo = this._parseCertificate(cert);

        // Add common name
        if (certInfo.commonName) {
          hostnames.add(certInfo.commonName.toLowerCase());
        }

        // Add SAN entries
        if (certInfo.subjectAltNames) {
          for (const san of certInfo.subjectAltNames) {
            if (san.startsWith('DNS:')) {
              hostnames.add(san.substring(4).toLowerCase());
            }
          }
        }
      }

    } catch (error) {
      // Fallback to 'localhost' if parsing fails
      hostnames.add('localhost');
    }

    return Array.from(hostnames);
  }

  /**
   * Parse certificate information
   */
  _parseCertificate(certBuffer) {
    // This is a simplified parser - in production, use a proper ASN.1 parser
    const certString = certBuffer.toString();
    const info = {
      commonName: null,
      subjectAltNames: []
    };

    // Extract common name (simplified)
    const cnMatch = certString.match(/CN=([^,\n]+)/);
    if (cnMatch) {
      info.commonName = cnMatch[1].trim();
    }

    // Extract SAN (simplified)
    const sanMatch = certString.match(/DNS:([^,\s]+)/g);
    if (sanMatch) {
      info.subjectAltNames = sanMatch;
    }

    return info;
  }

  /**
   * Default SNI callback
   */
  _defaultSNICallback(servername, callback) {
    this.stats.sniRequests++;

    // Find matching certificate
    const context = this.sniContexts.get(servername?.toLowerCase()) ||
                   this.defaultContext;

    if (context) {
      callback(null, context);
      this.emit('sniMatch', servername, context);
    } else {
      callback(new Error(`No certificate found for ${servername}`));
      this.emit('sniMismatch', servername);
    }
  }

  /**
   * Watch certificate for changes and auto-reload
   */
  _watchCertificate(certPath, config) {
    if (this.certificateWatchers.has(certPath)) {
      return; // Already watching
    }

    const watcher = () => {
      this._reloadCertificate(config);
    };

    watchFile(certPath, { interval: 5000 }, watcher);
    this.certificateWatchers.set(certPath, watcher);
  }

  /**
   * Reload certificate
   */
  async _reloadCertificate(config) {
    try {
      await this.loadCertificate(config);
      this.stats.certificateReloads++;
      this.emit('certificateReloaded', config);
    } catch (error) {
      this.emit('certificateReloadError', error, config);
    }
  }

  /**
   * Validate server certificate (client-side)
   */
  validateServerCertificate(hostname, cert) {
    if (!this.validation.checkServerIdentity) {
      return { valid: true };
    }

    try {
      // Use Node.js built-in certificate validation
      const error = checkServerIdentity(hostname, cert);

      if (error) {
        if (this.validation.allowSelfSigned && this._isSelfSigned(cert)) {
          return { valid: true, warning: 'Self-signed certificate allowed' };
        }
        return { valid: false, error: error.message };
      }

      return { valid: true };

    } catch (error) {
      return { valid: false, error: error.message };
    }
  }

  /**
   * Check if certificate is self-signed
   */
  _isSelfSigned(cert) {
    return cert.issuer && cert.subject &&
           JSON.stringify(cert.issuer) === JSON.stringify(cert.subject);
  }

  /**
   * Get TLS context for hostname (server)
   */
  getContextForHostname(hostname) {
    if (!hostname) {
      return this.defaultContext;
    }

    return this.sniContexts.get(hostname.toLowerCase()) || this.defaultContext;
  }

  /**
   * Get client TLS options
   */
  getClientTLSOptions(hostname, options = {}) {
    const tlsOptions = {
      ...this.tlsConfig,
      servername: hostname,
      checkServerIdentity: this.validation.checkServerIdentity ?
        checkServerIdentity : undefined,
      ...options
    };

    // Add client certificate if available
    if (this.clientContext) {
      tlsOptions.secureContext = this.clientContext;
    }

    // Add CA if specified
    if (this.caContext) {
      tlsOptions.ca = this.options.ca;
    }

    return tlsOptions;
  }

  /**
   * Create session ticket (0-RTT support)
   */
  createSessionTicket(sessionData) {
    if (!this.tlsConfig.enableEarlyData) {
      return null;
    }

    try {
      const ticket = {
        sessionId: this._generateSessionId(),
        timestamp: Date.now(),
        data: sessionData,
        maxEarlyData: this.tlsConfig.maxEarlyData
      };

      return Buffer.from(JSON.stringify(ticket));
    } catch (error) {
      return null;
    }
  }

  /**
   * Validate session ticket
   */
  validateSessionTicket(ticketBuffer) {
    if (!Buffer.isBuffer(ticketBuffer)) {
      return null;
    }

    try {
      const ticket = JSON.parse(ticketBuffer.toString());

      // Check ticket age (24 hours max)
      const maxAge = 24 * 60 * 60 * 1000;
      if (Date.now() - ticket.timestamp > maxAge) {
        return null;
      }

      return ticket;
    } catch (error) {
      return null;
    }
  }

  /**
   * Generate session ID
   */
  _generateSessionId() {
    return createHash('sha256')
      .update(Date.now().toString())
      .update(Math.random().toString())
      .digest('hex');
  }

  /**
   * Check if string is a file path
   */
  _isFilePath(str) {
    return typeof str === 'string' &&
           (str.includes('/') || str.includes('\\') ||
            ['.pem', '.crt', '.cert', '.key'].includes(extname(str).toLowerCase()));
  }

  /**
   * Handle TLS handshake completion
   */
  onHandshakeComplete(session, success) {
    if (success) {
      this.stats.handshakesCompleted++;
      this.emit('handshakeComplete', session);

      // Check if session was resumed
      if (session.resumed) {
        this.stats.sessionsResumed++;
        this.emit('sessionResumed', session);
      }
    } else {
      this.stats.handshakesFailed++;
      this.emit('handshakeFailed', session);
    }
  }

  /**
   * Get TLS statistics
   */
  getStats() {
    return {
      ...this.stats,
      certificateCount: this.certificates.size,
      sniContextCount: this.sniContexts.size,
      watchedCertificates: this.certificateWatchers.size,
      tlsVersion: this.tlsConfig.minVersion,
      alpnProtocols: this.tlsConfig.ALPNProtocols,
      earlyDataEnabled: this.tlsConfig.enableEarlyData
    };
  }

  /**
   * Get certificate information
   */
  getCertificateInfo(hostname) {
    const context = hostname ?
      this.getContextForHostname(hostname) :
      this.defaultContext;

    if (!context) {
      return null;
    }

    try {
      const cert = context.context.getCertificate();
      return this._parseCertificate(cert);
    } catch (error) {
      return null;
    }
  }

  /**
   * Update TLS configuration
   */
  updateConfig(newConfig) {
    this.tlsConfig = {
      ...this.tlsConfig,
      ...newConfig
    };

    this.emit('configUpdated', this.tlsConfig);
  }

  /**
   * Close TLS service
   */
  close() {
    // Stop certificate watching
    for (const [path, watcher] of this.certificateWatchers) {
      unwatchFile(path, watcher);
    }
    this.certificateWatchers.clear();

    // Clear certificates
    this.certificates.clear();
    this.sniContexts.clear();
    this.defaultContext = null;

    this.emit('closed');
  }
}

export default TLSIntegrationService;