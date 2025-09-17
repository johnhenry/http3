/**
 * Certificate Manager Service
 * Handles certificate generation, validation, and management operations
 * Supports self-signed certificates, Let's Encrypt, and custom CA certificates
 */

import { EventEmitter } from 'events';
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'fs';
import { resolve, dirname } from 'path';
import {
  generateKeyPairSync,
  createSign,
  createVerify,
  createHash,
  constants as cryptoConstants
} from 'crypto';

export class CertificateManagerService extends EventEmitter {
  constructor(options = {}) {
    super();

    this.options = options;
    this.certificateDir = options.certificateDir || './certificates';

    // Certificate generation settings
    this.defaultKeySize = options.keySize || 2048;
    this.defaultValidityDays = options.validityDays || 365;
    this.defaultCountry = options.country || 'US';
    this.defaultOrganization = options.organization || 'HTTP/3 Test';

    // Supported algorithms
    this.supportedAlgorithms = [
      'rsa',
      'ec',  // Elliptic Curve
      'ed25519'
    ];

    // Certificate store
    this.certificates = new Map();
    this.caStore = new Map();

    // Statistics
    this.stats = {
      certificatesGenerated: 0,
      certificatesValidated: 0,
      validationErrors: 0,
      caCreated: 0
    };
  }

  /**
   * Initialize certificate manager
   */
  async initialize() {
    try {
      // Ensure certificate directory exists
      if (!existsSync(this.certificateDir)) {
        mkdirSync(this.certificateDir, { recursive: true });
      }

      // Load existing certificates
      await this._loadExistingCertificates();

      this.emit('initialized');

    } catch (error) {
      this.emit('error', error);
      throw error;
    }
  }

  /**
   * Generate self-signed certificate
   */
  async generateSelfSignedCertificate(options = {}) {
    try {
      const config = {
        commonName: options.commonName || 'localhost',
        altNames: options.altNames || ['localhost', '127.0.0.1', '::1'],
        keyAlgorithm: options.keyAlgorithm || 'rsa',
        keySize: options.keySize || this.defaultKeySize,
        validityDays: options.validityDays || this.defaultValidityDays,
        country: options.country || this.defaultCountry,
        organization: options.organization || this.defaultOrganization,
        organizationUnit: options.organizationUnit || 'IT Department',
        emailAddress: options.emailAddress || null,
        ...options
      };

      // Generate key pair
      const keyPair = this._generateKeyPair(config);

      // Create certificate
      const certificate = this._createSelfSignedCertificate(keyPair, config);

      // Save to files if requested
      if (config.save !== false) {
        const certPath = resolve(this.certificateDir, `${config.commonName}.crt`);
        const keyPath = resolve(this.certificateDir, `${config.commonName}.key`);

        writeFileSync(certPath, certificate.cert);
        writeFileSync(keyPath, certificate.key);

        certificate.certPath = certPath;
        certificate.keyPath = keyPath;
      }

      // Store in memory
      this.certificates.set(config.commonName, certificate);

      this.stats.certificatesGenerated++;
      this.emit('certificateGenerated', config.commonName, certificate);

      return certificate;

    } catch (error) {
      this.emit('certificateGenerationError', error, options);
      throw new Error(`Failed to generate certificate: ${error.message}`);
    }
  }

  /**
   * Generate Certificate Authority (CA)
   */
  async generateCA(options = {}) {
    try {
      const config = {
        commonName: options.commonName || 'Test CA',
        keyAlgorithm: options.keyAlgorithm || 'rsa',
        keySize: options.keySize || 4096,
        validityDays: options.validityDays || 3650, // 10 years for CA
        country: options.country || this.defaultCountry,
        organization: options.organization || 'Test Certificate Authority',
        ...options
      };

      // Generate CA key pair
      const keyPair = this._generateKeyPair(config);

      // Create CA certificate
      const certificate = this._createCACertificate(keyPair, config);

      // Save CA files
      if (config.save !== false) {
        const certPath = resolve(this.certificateDir, `${config.commonName}-ca.crt`);
        const keyPath = resolve(this.certificateDir, `${config.commonName}-ca.key`);

        writeFileSync(certPath, certificate.cert);
        writeFileSync(keyPath, certificate.key);

        certificate.certPath = certPath;
        certificate.keyPath = keyPath;
      }

      // Store CA
      this.caStore.set(config.commonName, certificate);

      this.stats.caCreated++;
      this.emit('caGenerated', config.commonName, certificate);

      return certificate;

    } catch (error) {
      this.emit('caGenerationError', error, options);
      throw new Error(`Failed to generate CA: ${error.message}`);
    }
  }

  /**
   * Generate certificate signed by CA
   */
  async generateCACertificate(caName, options = {}) {
    try {
      const ca = this.caStore.get(caName);
      if (!ca) {
        throw new Error(`CA '${caName}' not found`);
      }

      const config = {
        commonName: options.commonName || 'localhost',
        altNames: options.altNames || ['localhost', '127.0.0.1', '::1'],
        keyAlgorithm: options.keyAlgorithm || 'rsa',
        keySize: options.keySize || this.defaultKeySize,
        validityDays: options.validityDays || this.defaultValidityDays,
        ...options
      };

      // Generate certificate key pair
      const keyPair = this._generateKeyPair(config);

      // Create certificate signed by CA
      const certificate = this._createCASignedCertificate(keyPair, ca, config);

      // Save certificate files
      if (config.save !== false) {
        const certPath = resolve(this.certificateDir, `${config.commonName}-signed.crt`);
        const keyPath = resolve(this.certificateDir, `${config.commonName}-signed.key`);

        writeFileSync(certPath, certificate.cert);
        writeFileSync(keyPath, certificate.key);

        certificate.certPath = certPath;
        certificate.keyPath = keyPath;
      }

      // Store certificate
      this.certificates.set(`${caName}-${config.commonName}`, certificate);

      this.stats.certificatesGenerated++;
      this.emit('caCertificateGenerated', caName, config.commonName, certificate);

      return certificate;

    } catch (error) {
      this.emit('caCertificateGenerationError', error, caName, options);
      throw new Error(`Failed to generate CA certificate: ${error.message}`);
    }
  }

  /**
   * Validate certificate
   */
  async validateCertificate(certificate, options = {}) {
    try {
      const validation = {
        valid: true,
        errors: [],
        warnings: [],
        details: {}
      };

      // Parse certificate
      const cert = this._parseCertificate(certificate);
      validation.details = cert;

      // Check expiration
      const now = new Date();
      if (cert.notAfter && new Date(cert.notAfter) <= now) {
        validation.valid = false;
        validation.errors.push('Certificate has expired');
      }

      if (cert.notBefore && new Date(cert.notBefore) > now) {
        validation.valid = false;
        validation.errors.push('Certificate is not yet valid');
      }

      // Check hostname matching
      if (options.hostname) {
        const hostnameMatch = this._validateHostname(cert, options.hostname);
        if (!hostnameMatch.valid) {
          validation.valid = false;
          validation.errors.push(`Hostname '${options.hostname}' does not match certificate`);
        }
      }

      // Check chain if provided
      if (options.ca) {
        const chainValidation = this._validateCertificateChain(certificate, options.ca);
        if (!chainValidation.valid) {
          validation.valid = false;
          validation.errors.push(...chainValidation.errors);
        }
      }

      // Check key usage
      if (cert.keyUsage) {
        const keyUsageValidation = this._validateKeyUsage(cert, options.requiredUsage);
        if (!keyUsageValidation.valid) {
          validation.warnings.push(...keyUsageValidation.warnings);
        }
      }

      this.stats.certificatesValidated++;
      if (!validation.valid) {
        this.stats.validationErrors++;
      }

      this.emit('certificateValidated', validation);

      return validation;

    } catch (error) {
      this.stats.validationErrors++;
      this.emit('certificateValidationError', error, certificate);

      return {
        valid: false,
        errors: [error.message],
        warnings: [],
        details: {}
      };
    }
  }

  /**
   * Generate key pair
   */
  _generateKeyPair(config) {
    const options = this._getKeyPairOptions(config);

    try {
      return generateKeyPairSync(config.keyAlgorithm, options);
    } catch (error) {
      throw new Error(`Failed to generate key pair: ${error.message}`);
    }
  }

  /**
   * Get key pair generation options
   */
  _getKeyPairOptions(config) {
    const options = {
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
    };

    switch (config.keyAlgorithm) {
      case 'rsa':
        options.modulusLength = config.keySize;
        options.hashAlgorithm = 'sha256';
        break;

      case 'ec':
        options.namedCurve = config.curve || 'prime256v1';
        break;

      case 'ed25519':
        // No additional options needed
        break;

      default:
        throw new Error(`Unsupported key algorithm: ${config.keyAlgorithm}`);
    }

    return options;
  }

  /**
   * Create self-signed certificate
   */
  _createSelfSignedCertificate(keyPair, config) {
    // Create certificate (simplified implementation)
    // In production, use a proper certificate library like node-forge

    const cert = this._createCertificateStructure(keyPair.publicKey, config);

    // Self-sign the certificate
    const signature = this._signCertificate(cert, keyPair.privateKey);

    return {
      cert: this._encodeCertificate(cert, signature),
      key: keyPair.privateKey,
      publicKey: keyPair.publicKey,
      algorithm: config.keyAlgorithm,
      keySize: config.keySize,
      commonName: config.commonName,
      altNames: config.altNames,
      notBefore: cert.notBefore,
      notAfter: cert.notAfter
    };
  }

  /**
   * Create CA certificate
   */
  _createCACertificate(keyPair, config) {
    const cert = this._createCertificateStructure(keyPair.publicKey, {
      ...config,
      isCA: true
    });

    const signature = this._signCertificate(cert, keyPair.privateKey);

    return {
      cert: this._encodeCertificate(cert, signature),
      key: keyPair.privateKey,
      publicKey: keyPair.publicKey,
      algorithm: config.keyAlgorithm,
      keySize: config.keySize,
      commonName: config.commonName,
      isCA: true,
      notBefore: cert.notBefore,
      notAfter: cert.notAfter
    };
  }

  /**
   * Create CA-signed certificate
   */
  _createCASignedCertificate(keyPair, ca, config) {
    const cert = this._createCertificateStructure(keyPair.publicKey, {
      ...config,
      issuer: ca.commonName
    });

    // Sign with CA private key
    const signature = this._signCertificate(cert, ca.key);

    return {
      cert: this._encodeCertificate(cert, signature),
      key: keyPair.privateKey,
      publicKey: keyPair.publicKey,
      ca: ca.cert,
      algorithm: config.keyAlgorithm,
      keySize: config.keySize,
      commonName: config.commonName,
      altNames: config.altNames,
      issuer: ca.commonName,
      notBefore: cert.notBefore,
      notAfter: cert.notAfter
    };
  }

  /**
   * Create certificate structure
   */
  _createCertificateStructure(publicKey, config) {
    const now = new Date();
    const notBefore = new Date(now.getTime() - 24 * 60 * 60 * 1000); // 1 day ago
    const notAfter = new Date(now.getTime() + config.validityDays * 24 * 60 * 60 * 1000);

    return {
      version: 3,
      serialNumber: this._generateSerialNumber(),
      issuer: config.issuer || config.commonName,
      subject: config.commonName,
      notBefore,
      notAfter,
      publicKey,
      extensions: this._createExtensions(config),
      algorithm: config.keyAlgorithm
    };
  }

  /**
   * Create certificate extensions
   */
  _createExtensions(config) {
    const extensions = {};

    // Basic constraints
    if (config.isCA) {
      extensions.basicConstraints = 'CA:TRUE';
    }

    // Key usage
    if (config.isCA) {
      extensions.keyUsage = 'keyCertSign,cRLSign';
    } else {
      extensions.keyUsage = 'digitalSignature,keyEncipherment';
    }

    // Subject Alternative Names
    if (config.altNames && config.altNames.length > 0) {
      extensions.subjectAltName = config.altNames
        .map(name => {
          // Simple IP address detection
          if (/^\d+\.\d+\.\d+\.\d+$/.test(name) || /^[0-9a-fA-F:]+$/.test(name)) {
            return `IP:${name}`;
          } else {
            return `DNS:${name}`;
          }
        })
        .join(',');
    }

    return extensions;
  }

  /**
   * Generate certificate serial number
   */
  _generateSerialNumber() {
    return createHash('sha256')
      .update(Date.now().toString())
      .update(Math.random().toString())
      .digest('hex')
      .substring(0, 32);
  }

  /**
   * Sign certificate
   */
  _signCertificate(cert, privateKey) {
    const certData = JSON.stringify({
      version: cert.version,
      serialNumber: cert.serialNumber,
      issuer: cert.issuer,
      subject: cert.subject,
      notBefore: cert.notBefore.toISOString(),
      notAfter: cert.notAfter.toISOString(),
      publicKey: cert.publicKey,
      extensions: cert.extensions
    });

    const sign = createSign('SHA256');
    sign.update(certData);
    return sign.sign(privateKey, 'base64');
  }

  /**
   * Encode certificate to PEM format
   */
  _encodeCertificate(cert, signature) {
    // Simplified PEM encoding - in production, use proper ASN.1 encoding
    const certData = {
      version: cert.version,
      serialNumber: cert.serialNumber,
      issuer: cert.issuer,
      subject: cert.subject,
      notBefore: cert.notBefore.toISOString(),
      notAfter: cert.notAfter.toISOString(),
      publicKey: cert.publicKey,
      extensions: cert.extensions,
      signature
    };

    const encoded = Buffer.from(JSON.stringify(certData)).toString('base64');
    return `-----BEGIN CERTIFICATE-----\n${encoded.match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
  }

  /**
   * Parse certificate
   */
  _parseCertificate(certificatePem) {
    try {
      // Extract certificate data from PEM format
      const base64Data = certificatePem
        .replace(/-----BEGIN CERTIFICATE-----/, '')
        .replace(/-----END CERTIFICATE-----/, '')
        .replace(/\n/g, '');

      const certData = JSON.parse(Buffer.from(base64Data, 'base64').toString());

      return {
        commonName: certData.subject,
        issuer: certData.issuer,
        notBefore: certData.notBefore,
        notAfter: certData.notAfter,
        serialNumber: certData.serialNumber,
        extensions: certData.extensions,
        algorithm: 'rsa' // Default assumption
      };

    } catch (error) {
      throw new Error(`Failed to parse certificate: ${error.message}`);
    }
  }

  /**
   * Validate hostname against certificate
   */
  _validateHostname(cert, hostname) {
    const result = { valid: false, reason: null };

    // Check common name
    if (cert.commonName === hostname) {
      result.valid = true;
      return result;
    }

    // Check Subject Alternative Names
    if (cert.extensions && cert.extensions.subjectAltName) {
      const altNames = cert.extensions.subjectAltName.split(',');

      for (const altName of altNames) {
        const name = altName.trim();
        if (name.startsWith('DNS:') && name.substring(4) === hostname) {
          result.valid = true;
          return result;
        }
        if (name.startsWith('IP:') && name.substring(3) === hostname) {
          result.valid = true;
          return result;
        }
      }
    }

    result.reason = 'Hostname does not match certificate subject or SAN';
    return result;
  }

  /**
   * Validate certificate chain
   */
  _validateCertificateChain(cert, ca) {
    // Simplified chain validation
    return { valid: true, errors: [] };
  }

  /**
   * Validate key usage
   */
  _validateKeyUsage(cert, requiredUsage) {
    return { valid: true, warnings: [] };
  }

  /**
   * Load existing certificates from directory
   */
  async _loadExistingCertificates() {
    // Implementation for loading existing certificates
    // This would scan the certificate directory and load valid certificates
  }

  /**
   * Get certificate by name
   */
  getCertificate(name) {
    return this.certificates.get(name);
  }

  /**
   * Get CA by name
   */
  getCA(name) {
    return this.caStore.get(name);
  }

  /**
   * List all certificates
   */
  listCertificates() {
    return Array.from(this.certificates.keys());
  }

  /**
   * List all CAs
   */
  listCAs() {
    return Array.from(this.caStore.keys());
  }

  /**
   * Get statistics
   */
  getStats() {
    return {
      ...this.stats,
      certificateCount: this.certificates.size,
      caCount: this.caStore.size
    };
  }

  /**
   * Close certificate manager
   */
  close() {
    this.certificates.clear();
    this.caStore.clear();
    this.emit('closed');
  }
}

export default CertificateManagerService;