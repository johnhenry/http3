/**
 * HTTP/3 Connection Migration Service
 * Handles QUIC connection migration and path validation
 * RFC 9000 Section 9: Connection Migration
 */

import { EventEmitter } from 'events';
import { randomBytes } from 'crypto';

export class HTTP3ConnectionMigrationService extends EventEmitter {
  constructor(options = {}) {
    super();

    this.options = options;

    // Migration configuration
    this.migrationEnabled = options.migrationEnabled !== false;
    this.validateNewPaths = options.validateNewPaths !== false;
    this.migrationTimeout = options.migrationTimeout || 30000; // 30 seconds

    // Path management
    this.currentPath = null;
    this.availablePaths = new Map();
    this.pathValidations = new Map();

    // Migration state
    this.migrationInProgress = false;
    this.migrationStart = null;
    this.migrationHistory = [];

    // Path validation tokens
    this.validationTokens = new Map();
    this.pendingValidations = new Set();

    // Network monitoring
    this.pathProber = null;
    this.probingInterval = options.probingInterval || 5000; // 5 seconds

    // Statistics
    this.stats = {
      migrationsAttempted: 0,
      migrationsSuccessful: 0,
      migrationsFailed: 0,
      pathsDiscovered: 0,
      pathsValidated: 0,
      pathValidationsFailed: 0
    };

    // Error codes
    this.errorCodes = {
      INVALID_TOKEN: 'INVALID_TOKEN',
      MIGRATION_DISABLED: 'MIGRATION_DISABLED',
      NO_VIABLE_PATH: 'NO_VIABLE_PATH',
      VALIDATION_TIMEOUT: 'VALIDATION_TIMEOUT',
      MIGRATION_TIMEOUT: 'MIGRATION_TIMEOUT'
    };
  }

  /**
   * Initialize connection migration service
   */
  initialize(session) {
    this.session = session;

    // Set initial path from session
    if (this.session.localAddress && this.session.remoteAddress) {
      this.currentPath = this._createPathInfo(
        this.session.localAddress,
        this.session.remoteAddress
      );
      this.availablePaths.set(this.currentPath.id, this.currentPath);
    }

    // Listen for session events
    this.session.on('pathValidation', (pathInfo, token) => {
      this._handlePathValidation(pathInfo, token);
    });

    this.session.on('pathChallenge', (pathInfo, data) => {
      this._handlePathChallenge(pathInfo, data);
    });

    this.session.on('pathResponse', (pathInfo, data) => {
      this._handlePathResponse(pathInfo, data);
    });

    this.session.on('connectionMigration', (newPath, oldPath) => {
      this._handleConnectionMigration(newPath, oldPath);
    });

    // Start path monitoring if enabled
    if (this.options.enablePathMonitoring) {
      this._startPathMonitoring();
    }

    this.emit('initialized');
  }

  /**
   * Migrate connection to a new path
   */
  async migrateConnection(newLocalAddress, newRemoteAddress, options = {}) {
    if (!this.migrationEnabled) {
      throw new Error(this.errorCodes.MIGRATION_DISABLED);
    }

    if (this.migrationInProgress) {
      throw new Error('Migration already in progress');
    }

    const newPath = this._createPathInfo(newLocalAddress, newRemoteAddress);

    // Validate new path if required
    if (this.validateNewPaths) {
      const isValid = await this._validatePath(newPath);
      if (!isValid) {
        throw new Error('Path validation failed');
      }
    }

    return this._performMigration(newPath, options);
  }

  /**
   * Validate a network path
   */
  async validatePath(localAddress, remoteAddress, timeout = 10000) {
    const pathInfo = this._createPathInfo(localAddress, remoteAddress);
    return this._validatePath(pathInfo, timeout);
  }

  /**
   * Add available path for future migration
   */
  addAvailablePath(localAddress, remoteAddress, options = {}) {
    const pathInfo = this._createPathInfo(localAddress, remoteAddress, options);

    this.availablePaths.set(pathInfo.id, pathInfo);
    this.stats.pathsDiscovered++;

    this.emit('pathDiscovered', pathInfo);

    // Validate path in background if enabled
    if (this.validateNewPaths && options.autoValidate !== false) {
      this._validatePath(pathInfo).catch((error) => {
        this.emit('pathValidationError', pathInfo, error);
      });
    }

    return pathInfo.id;
  }

  /**
   * Remove available path
   */
  removeAvailablePath(pathId) {
    const pathInfo = this.availablePaths.get(pathId);
    if (pathInfo) {
      this.availablePaths.delete(pathId);
      this.emit('pathRemoved', pathInfo);
      return true;
    }
    return false;
  }

  /**
   * Get best available path
   */
  getBestPath(criteria = {}) {
    const availablePaths = Array.from(this.availablePaths.values())
      .filter(path => path.validated || !this.validateNewPaths);

    if (availablePaths.length === 0) {
      return null;
    }

    // Sort by criteria (RTT, bandwidth, reliability, etc.)
    const sortedPaths = availablePaths.sort((a, b) => {
      // Primary: Lower RTT is better
      if (a.metrics.rtt !== b.metrics.rtt) {
        return a.metrics.rtt - b.metrics.rtt;
      }

      // Secondary: Higher bandwidth is better
      if (a.metrics.bandwidth !== b.metrics.bandwidth) {
        return b.metrics.bandwidth - a.metrics.bandwidth;
      }

      // Tertiary: Higher reliability is better
      return b.metrics.reliability - a.metrics.reliability;
    });

    return sortedPaths[0];
  }

  /**
   * Force migration to best available path
   */
  async migrateToBestPath(options = {}) {
    const bestPath = this.getBestPath(options.criteria);

    if (!bestPath) {
      throw new Error(this.errorCodes.NO_VIABLE_PATH);
    }

    if (bestPath.id === this.currentPath?.id) {
      // Already on best path
      return this.currentPath;
    }

    return this.migrateConnection(
      bestPath.localAddress,
      bestPath.remoteAddress,
      options
    );
  }

  /**
   * Perform connection migration
   */
  async _performMigration(newPath, options = {}) {
    const oldPath = this.currentPath;

    this.migrationInProgress = true;
    this.migrationStart = Date.now();
    this.stats.migrationsAttempted++;

    try {
      this.emit('migrationStarted', newPath, oldPath);

      // Create migration timeout
      const migrationTimeout = setTimeout(() => {
        this._handleMigrationTimeout(newPath, oldPath);
      }, this.migrationTimeout);

      // Initiate migration at QUIC level
      await this._initiateMigrationAtQuicLevel(newPath, oldPath);

      // Wait for migration confirmation
      await this._waitForMigrationConfirmation(newPath);

      // Clear timeout
      clearTimeout(migrationTimeout);

      // Update current path
      this.currentPath = newPath;
      this.migrationInProgress = false;

      // Record migration in history
      this.migrationHistory.push({
        from: oldPath,
        to: newPath,
        timestamp: Date.now(),
        duration: Date.now() - this.migrationStart,
        success: true
      });

      this.stats.migrationsSuccessful++;
      this.emit('migrationCompleted', newPath, oldPath);

      return newPath;

    } catch (error) {
      this.migrationInProgress = false;
      this.stats.migrationsFailed++;

      this.migrationHistory.push({
        from: oldPath,
        to: newPath,
        timestamp: Date.now(),
        duration: Date.now() - this.migrationStart,
        success: false,
        error: error.message
      });

      this.emit('migrationFailed', newPath, oldPath, error);
      throw error;
    }
  }

  /**
   * Validate network path
   */
  async _validatePath(pathInfo, timeout = 10000) {
    if (this.pathValidations.has(pathInfo.id)) {
      // Validation already in progress
      return this.pathValidations.get(pathInfo.id);
    }

    const validationPromise = this._performPathValidation(pathInfo, timeout);
    this.pathValidations.set(pathInfo.id, validationPromise);

    try {
      const result = await validationPromise;
      this.pathValidations.delete(pathInfo.id);

      if (result) {
        pathInfo.validated = true;
        pathInfo.validatedAt = Date.now();
        this.stats.pathsValidated++;
        this.emit('pathValidated', pathInfo);
      } else {
        this.stats.pathValidationsFailed++;
        this.emit('pathValidationFailed', pathInfo);
      }

      return result;

    } catch (error) {
      this.pathValidations.delete(pathInfo.id);
      this.stats.pathValidationsFailed++;
      this.emit('pathValidationError', pathInfo, error);
      return false;
    }
  }

  /**
   * Perform path validation
   */
  async _performPathValidation(pathInfo, timeout) {
    return new Promise((resolve, reject) => {
      const validationToken = this._generateValidationToken();
      const validationId = `${pathInfo.id}_${validationToken}`;

      this.validationTokens.set(validationId, {
        pathInfo,
        token: validationToken,
        created: Date.now(),
        resolve,
        reject
      });

      // Set validation timeout
      const validationTimeout = setTimeout(() => {
        this.validationTokens.delete(validationId);
        reject(new Error(this.errorCodes.VALIDATION_TIMEOUT));
      }, timeout);

      // Send path challenge
      this._sendPathChallenge(pathInfo, validationToken);

      // Clean up timeout on completion
      const originalResolve = resolve;
      const originalReject = reject;

      resolve = (result) => {
        clearTimeout(validationTimeout);
        this.validationTokens.delete(validationId);
        originalResolve(result);
      };

      reject = (error) => {
        clearTimeout(validationTimeout);
        this.validationTokens.delete(validationId);
        originalReject(error);
      };
    });
  }

  /**
   * Handle path validation
   */
  _handlePathValidation(pathInfo, token) {
    // Find corresponding validation
    for (const [validationId, validation] of this.validationTokens) {
      if (validation.pathInfo.id === pathInfo.id && validation.token === token) {
        validation.resolve(true);
        return;
      }
    }

    this.emit('unexpectedPathValidation', pathInfo, token);
  }

  /**
   * Handle path challenge
   */
  _handlePathChallenge(pathInfo, data) {
    // Respond to path challenge
    this._sendPathResponse(pathInfo, data);
    this.emit('pathChallengeReceived', pathInfo, data);
  }

  /**
   * Handle path response
   */
  _handlePathResponse(pathInfo, data) {
    this.emit('pathResponseReceived', pathInfo, data);

    // Check if this corresponds to our challenge
    const validationToken = data.toString('hex');
    for (const [validationId, validation] of this.validationTokens) {
      if (validation.token === validationToken) {
        validation.resolve(true);
        return;
      }
    }
  }

  /**
   * Handle connection migration event from QUIC
   */
  _handleConnectionMigration(newPath, oldPath) {
    this.currentPath = newPath;
    this.emit('connectionMigrated', newPath, oldPath);
  }

  /**
   * Handle migration timeout
   */
  _handleMigrationTimeout(newPath, oldPath) {
    this.migrationInProgress = false;
    const error = new Error(this.errorCodes.MIGRATION_TIMEOUT);
    this.emit('migrationTimeout', newPath, oldPath, error);
  }

  /**
   * Create path information object
   */
  _createPathInfo(localAddress, remoteAddress, options = {}) {
    const pathId = this._generatePathId(localAddress, remoteAddress);

    return {
      id: pathId,
      localAddress: { ...localAddress },
      remoteAddress: { ...remoteAddress },
      created: Date.now(),
      validated: false,
      validatedAt: null,
      active: false,
      metrics: {
        rtt: options.rtt || 0,
        bandwidth: options.bandwidth || 0,
        reliability: options.reliability || 1.0,
        packetLoss: options.packetLoss || 0
      },
      properties: {
        networkType: options.networkType || 'unknown',
        connectionType: options.connectionType || 'unknown',
        preferred: options.preferred || false
      }
    };
  }

  /**
   * Generate path ID
   */
  _generatePathId(localAddress, remoteAddress) {
    return `${localAddress.address}:${localAddress.port}->${remoteAddress.address}:${remoteAddress.port}`;
  }

  /**
   * Generate validation token
   */
  _generateValidationToken() {
    return randomBytes(16).toString('hex');
  }

  /**
   * Send path challenge
   */
  _sendPathChallenge(pathInfo, token) {
    // Mock implementation - would interact with QUIC layer
    this.emit('sendPathChallenge', pathInfo, token);

    // Simulate response after delay
    setTimeout(() => {
      this._handlePathResponse(pathInfo, Buffer.from(token, 'hex'));
    }, 100);
  }

  /**
   * Send path response
   */
  _sendPathResponse(pathInfo, data) {
    // Mock implementation - would interact with QUIC layer
    this.emit('sendPathResponse', pathInfo, data);
  }

  /**
   * Initiate migration at QUIC level
   */
  async _initiateMigrationAtQuicLevel(newPath, oldPath) {
    // Mock implementation - would interact with QUIC session
    this.emit('initiateQuicMigration', newPath, oldPath);

    // Simulate migration process
    return new Promise((resolve) => {
      setTimeout(resolve, 100);
    });
  }

  /**
   * Wait for migration confirmation
   */
  async _waitForMigrationConfirmation(newPath) {
    // Mock implementation - would wait for QUIC confirmation
    return new Promise((resolve) => {
      setTimeout(() => {
        this.emit('migrationConfirmed', newPath);
        resolve();
      }, 200);
    });
  }

  /**
   * Start path monitoring
   */
  _startPathMonitoring() {
    this.pathProber = setInterval(() => {
      this._probeAvailablePaths();
    }, this.probingInterval);

    this.emit('pathMonitoringStarted');
  }

  /**
   * Stop path monitoring
   */
  _stopPathMonitoring() {
    if (this.pathProber) {
      clearInterval(this.pathProber);
      this.pathProber = null;
      this.emit('pathMonitoringStopped');
    }
  }

  /**
   * Probe available paths
   */
  _probeAvailablePaths() {
    for (const pathInfo of this.availablePaths.values()) {
      if (pathInfo.validated) {
        this._updatePathMetrics(pathInfo);
      }
    }
  }

  /**
   * Update path metrics
   */
  _updatePathMetrics(pathInfo) {
    // Mock implementation - would perform actual measurements
    pathInfo.metrics.rtt = Math.max(1, pathInfo.metrics.rtt + (Math.random() - 0.5) * 10);
    pathInfo.metrics.bandwidth = Math.max(1000, pathInfo.metrics.bandwidth + (Math.random() - 0.5) * 1000);
    pathInfo.metrics.reliability = Math.max(0, Math.min(1, pathInfo.metrics.reliability + (Math.random() - 0.5) * 0.1));

    this.emit('pathMetricsUpdated', pathInfo);
  }

  /**
   * Get migration statistics
   */
  getStats() {
    return {
      ...this.stats,
      migrationEnabled: this.migrationEnabled,
      migrationInProgress: this.migrationInProgress,
      currentPathId: this.currentPath?.id,
      availablePathsCount: this.availablePaths.size,
      validationTokensCount: this.validationTokens.size,
      migrationHistoryCount: this.migrationHistory.length
    };
  }

  /**
   * Get available paths
   */
  getAvailablePaths() {
    return Array.from(this.availablePaths.values());
  }

  /**
   * Get migration history
   */
  getMigrationHistory() {
    return [...this.migrationHistory];
  }

  /**
   * Enable/disable migration
   */
  setMigrationEnabled(enabled) {
    this.migrationEnabled = enabled;
    this.emit('migrationEnabledChanged', enabled);
  }

  /**
   * Close connection migration service
   */
  close() {
    this._stopPathMonitoring();

    // Cancel pending validations
    for (const [validationId, validation] of this.validationTokens) {
      validation.reject(new Error('Service closing'));
    }

    this.validationTokens.clear();
    this.pathValidations.clear();
    this.availablePaths.clear();

    this.emit('closed');
  }
}

export default HTTP3ConnectionMigrationService;