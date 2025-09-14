/**
 * HTTP/3 Connection Pool Service
 * Manages connection pooling and reuse for HTTP/3 sessions
 * Implements origin-based pooling with connection limits
 */

import { EventEmitter } from 'events';
import { connect } from '../lib/http3.js';

export class HTTP3ConnectionPoolService extends EventEmitter {
  constructor(options = {}) {
    super();

    this.options = options;

    // Pool configuration
    this.maxConnectionsPerOrigin = options.maxConnectionsPerOrigin || 6;
    this.maxTotalConnections = options.maxTotalConnections || 100;
    this.connectionTimeout = options.connectionTimeout || 30000; // 30 seconds
    this.idleTimeout = options.idleTimeout || 300000; // 5 minutes
    this.maxRetries = options.maxRetries || 3;

    // Connection management
    this.connections = new Map(); // origin -> ConnectionEntry[]
    this.totalConnections = 0;
    this.connectionHistory = [];

    // Connection states
    this.connectionStates = {
      IDLE: 'idle',
      ACTIVE: 'active',
      CLOSING: 'closing',
      CLOSED: 'closed',
      ERROR: 'error'
    };

    // Statistics
    this.stats = {
      connectionsCreated: 0,
      connectionsReused: 0,
      connectionsClosed: 0,
      connectionsErrored: 0,
      poolHits: 0,
      poolMisses: 0,
      waitingRequests: 0,
      originsTracked: 0
    };

    // Background tasks
    this.cleanupInterval = setInterval(() => this._performCleanup(), 60000); // 1 minute
    this.healthCheckInterval = setInterval(() => this._performHealthChecks(), 120000); // 2 minutes

    // Request queue for when pool is full
    this.waitingRequests = new Map(); // origin -> Queue[]
  }

  /**
   * Get connection for an origin
   */
  async getConnection(origin, options = {}) {
    const normalizedOrigin = this._normalizeOrigin(origin);

    // Try to get existing connection
    const existingConnection = this._getAvailableConnection(normalizedOrigin);
    if (existingConnection) {
      this.stats.poolHits++;
      this._markConnectionActive(existingConnection);
      return existingConnection;
    }

    this.stats.poolMisses++;

    // Check if we can create a new connection
    const originConnections = this.connections.get(normalizedOrigin) || [];
    if (originConnections.length >= this.maxConnectionsPerOrigin) {
      // Wait for available connection
      return this._waitForConnection(normalizedOrigin, options);
    }

    if (this.totalConnections >= this.maxTotalConnections) {
      // Try to reclaim connections from other origins
      const reclaimedConnection = this._reclaimConnection(normalizedOrigin);
      if (reclaimedConnection) {
        return reclaimedConnection;
      }

      // Wait for available connection
      return this._waitForConnection(normalizedOrigin, options);
    }

    // Create new connection
    return this._createConnection(normalizedOrigin, options);
  }

  /**
   * Release connection back to pool
   */
  releaseConnection(connection) {
    if (!connection || connection.state === this.connectionStates.CLOSED) {
      return;
    }

    connection.state = this.connectionStates.IDLE;
    connection.lastUsed = Date.now();
    connection.activeRequests = Math.max(0, connection.activeRequests - 1);

    this.emit('connectionReleased', connection);

    // Process waiting requests for this origin
    this._processWaitingRequests(connection.origin);

    // Mark as reusable
    this._markConnectionIdle(connection);
  }

  /**
   * Close connection
   */
  closeConnection(connection, reason = 'manual') {
    if (!connection || connection.state === this.connectionStates.CLOSED) {
      return;
    }

    connection.state = this.connectionStates.CLOSING;

    try {
      if (connection.session && !connection.session.destroyed) {
        connection.session.close();
      }
    } catch (error) {
      this.emit('connectionCloseError', connection, error);
    }

    this._removeConnection(connection);
    this.stats.connectionsClosed++;

    this.emit('connectionClosed', connection, reason);
  }

  /**
   * Close all connections for an origin
   */
  closeOriginConnections(origin) {
    const normalizedOrigin = this._normalizeOrigin(origin);
    const connections = this.connections.get(normalizedOrigin) || [];

    for (const connection of connections) {
      this.closeConnection(connection, 'origin_close');
    }

    this.connections.delete(normalizedOrigin);
  }

  /**
   * Close all connections
   */
  closeAllConnections() {
    for (const connections of this.connections.values()) {
      for (const connection of connections) {
        this.closeConnection(connection, 'pool_close');
      }
    }

    this.connections.clear();
    this.totalConnections = 0;
    this.stats.originsTracked = 0;
  }

  /**
   * Get available connection from pool
   */
  _getAvailableConnection(origin) {
    const connections = this.connections.get(origin);
    if (!connections) return null;

    // Find idle connection with lowest active requests
    const idleConnections = connections
      .filter(conn =>
        conn.state === this.connectionStates.IDLE &&
        !conn.session.destroyed &&
        conn.activeRequests < conn.maxConcurrentRequests
      )
      .sort((a, b) => a.activeRequests - b.activeRequests);

    return idleConnections[0] || null;
  }

  /**
   * Create new connection
   */
  async _createConnection(origin, options = {}) {
    try {
      const session = connect(origin, {
        ...options,
        rejectUnauthorized: options.rejectUnauthorized !== false
      });

      const connection = this._createConnectionEntry(origin, session, options);

      // Wait for session to be ready
      await this._waitForSessionReady(session);

      // Add to pool
      this._addConnection(connection);

      this.stats.connectionsCreated++;
      this.totalConnections++;

      this.emit('connectionCreated', connection);

      return connection;

    } catch (error) {
      this.stats.connectionsErrored++;
      this.emit('connectionCreateError', origin, error);
      throw error;
    }
  }

  /**
   * Create connection entry
   */
  _createConnectionEntry(origin, session, options) {
    const connection = {
      id: this._generateConnectionId(),
      origin,
      session,
      state: this.connectionStates.IDLE,
      created: Date.now(),
      lastUsed: Date.now(),
      activeRequests: 0,
      maxConcurrentRequests: options.maxConcurrentRequests || 100,
      totalRequests: 0,
      errors: 0,
      health: {
        lastCheck: Date.now(),
        rtt: null,
        healthy: true
      },
      metadata: {
        userAgent: options.userAgent || 'HTTP3-Pool/1.0',
        version: options.version || '3.0'
      }
    };

    // Set up session event handlers
    this._setupSessionHandlers(connection);

    return connection;
  }

  /**
   * Set up session event handlers
   */
  _setupSessionHandlers(connection) {
    const { session } = connection;

    session.on('close', () => {
      connection.state = this.connectionStates.CLOSED;
      this._removeConnection(connection);
    });

    session.on('error', (error) => {
      connection.state = this.connectionStates.ERROR;
      connection.errors++;
      this.emit('connectionError', connection, error);
      this._removeConnection(connection);
    });

    session.on('stream', () => {
      connection.totalRequests++;
    });

    session.on('goaway', () => {
      connection.state = this.connectionStates.CLOSING;
      this._removeConnection(connection);
    });
  }

  /**
   * Wait for session to be ready
   */
  async _waitForSessionReady(session) {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error('Connection timeout'));
      }, this.connectionTimeout);

      if (session.connected) {
        clearTimeout(timeout);
        resolve();
        return;
      }

      session.once('connect', () => {
        clearTimeout(timeout);
        resolve();
      });

      session.once('error', (error) => {
        clearTimeout(timeout);
        reject(error);
      });
    });
  }

  /**
   * Add connection to pool
   */
  _addConnection(connection) {
    const { origin } = connection;
    let connections = this.connections.get(origin);

    if (!connections) {
      connections = [];
      this.connections.set(origin, connections);
      this.stats.originsTracked++;
    }

    connections.push(connection);
  }

  /**
   * Remove connection from pool
   */
  _removeConnection(connection) {
    const { origin } = connection;
    const connections = this.connections.get(origin);

    if (connections) {
      const index = connections.findIndex(conn => conn.id === connection.id);
      if (index !== -1) {
        connections.splice(index, 1);
        this.totalConnections--;

        if (connections.length === 0) {
          this.connections.delete(origin);
          this.stats.originsTracked--;
        }
      }
    }

    this.emit('connectionRemoved', connection);
  }

  /**
   * Mark connection as active
   */
  _markConnectionActive(connection) {
    connection.state = this.connectionStates.ACTIVE;
    connection.lastUsed = Date.now();
    connection.activeRequests++;
  }

  /**
   * Mark connection as idle
   */
  _markConnectionIdle(connection) {
    connection.state = this.connectionStates.IDLE;
    connection.lastUsed = Date.now();
  }

  /**
   * Wait for available connection
   */
  async _waitForConnection(origin, options) {
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this._removeWaitingRequest(origin, requestInfo);
        reject(new Error('Pool timeout: no available connections'));
      }, options.timeout || this.connectionTimeout);

      const requestInfo = {
        resolve: (connection) => {
          clearTimeout(timeout);
          resolve(connection);
        },
        reject: (error) => {
          clearTimeout(timeout);
          reject(error);
        },
        created: Date.now(),
        options
      };

      this._addWaitingRequest(origin, requestInfo);
      this.stats.waitingRequests++;
    });
  }

  /**
   * Add waiting request
   */
  _addWaitingRequest(origin, requestInfo) {
    let queue = this.waitingRequests.get(origin);
    if (!queue) {
      queue = [];
      this.waitingRequests.set(origin, queue);
    }
    queue.push(requestInfo);
  }

  /**
   * Remove waiting request
   */
  _removeWaitingRequest(origin, requestInfo) {
    const queue = this.waitingRequests.get(origin);
    if (queue) {
      const index = queue.indexOf(requestInfo);
      if (index !== -1) {
        queue.splice(index, 1);
        this.stats.waitingRequests--;
      }

      if (queue.length === 0) {
        this.waitingRequests.delete(origin);
      }
    }
  }

  /**
   * Process waiting requests for origin
   */
  _processWaitingRequests(origin) {
    const queue = this.waitingRequests.get(origin);
    if (!queue || queue.length === 0) return;

    const availableConnection = this._getAvailableConnection(origin);
    if (availableConnection) {
      const requestInfo = queue.shift();
      this.stats.waitingRequests--;

      if (queue.length === 0) {
        this.waitingRequests.delete(origin);
      }

      this._markConnectionActive(availableConnection);
      requestInfo.resolve(availableConnection);

      // Process more requests if connection can handle them
      if (availableConnection.activeRequests < availableConnection.maxConcurrentRequests) {
        process.nextTick(() => this._processWaitingRequests(origin));
      }
    }
  }

  /**
   * Reclaim connection from other origins
   */
  _reclaimConnection(targetOrigin) {
    // Find least recently used connection from a different origin
    let oldestConnection = null;
    let oldestTime = Date.now();

    for (const [origin, connections] of this.connections) {
      if (origin === targetOrigin) continue;

      for (const connection of connections) {
        if (connection.state === this.connectionStates.IDLE &&
            connection.activeRequests === 0 &&
            connection.lastUsed < oldestTime) {
          oldestConnection = connection;
          oldestTime = connection.lastUsed;
        }
      }
    }

    if (oldestConnection) {
      this.closeConnection(oldestConnection, 'reclaimed');
      return this._createConnection(targetOrigin);
    }

    return null;
  }

  /**
   * Perform cleanup of idle connections
   */
  _performCleanup() {
    const now = Date.now();
    const connectionsToClose = [];

    for (const connections of this.connections.values()) {
      for (const connection of connections) {
        const idleTime = now - connection.lastUsed;

        if (connection.state === this.connectionStates.IDLE &&
            connection.activeRequests === 0 &&
            idleTime > this.idleTimeout) {
          connectionsToClose.push(connection);
        }
      }
    }

    for (const connection of connectionsToClose) {
      this.closeConnection(connection, 'idle_timeout');
    }

    if (connectionsToClose.length > 0) {
      this.emit('cleanupCompleted', connectionsToClose.length);
    }
  }

  /**
   * Perform health checks on connections
   */
  async _performHealthChecks() {
    const now = Date.now();

    for (const connections of this.connections.values()) {
      for (const connection of connections) {
        const timeSinceLastCheck = now - connection.health.lastCheck;

        if (timeSinceLastCheck > 60000) { // Check every minute
          this._checkConnectionHealth(connection);
        }
      }
    }
  }

  /**
   * Check individual connection health
   */
  async _checkConnectionHealth(connection) {
    if (connection.state !== this.connectionStates.IDLE ||
        connection.session.destroyed) {
      connection.health.healthy = false;
      return;
    }

    try {
      const startTime = Date.now();

      // Ping the connection
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Ping timeout')), 5000);

        connection.session.ping((error, duration) => {
          clearTimeout(timeout);
          if (error) {
            reject(error);
          } else {
            resolve(duration);
          }
        });
      });

      const rtt = Date.now() - startTime;

      connection.health.lastCheck = Date.now();
      connection.health.rtt = rtt;
      connection.health.healthy = rtt < 10000; // Consider healthy if RTT < 10s

      this.emit('healthCheckCompleted', connection, true, rtt);

    } catch (error) {
      connection.health.lastCheck = Date.now();
      connection.health.healthy = false;
      connection.errors++;

      this.emit('healthCheckCompleted', connection, false, error);

      // Close unhealthy connections
      if (connection.errors > 3) {
        this.closeConnection(connection, 'unhealthy');
      }
    }
  }

  /**
   * Normalize origin URL
   */
  _normalizeOrigin(origin) {
    try {
      const url = new URL(origin);
      return `${url.protocol}//${url.host}`;
    } catch (error) {
      return origin;
    }
  }

  /**
   * Generate connection ID
   */
  _generateConnectionId() {
    return `conn_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Get pool statistics
   */
  getStats() {
    return {
      ...this.stats,
      totalConnections: this.totalConnections,
      idleConnections: this._countIdleConnections(),
      activeConnections: this._countActiveConnections(),
      averageConnectionAge: this._getAverageConnectionAge(),
      poolUtilization: this.totalConnections / this.maxTotalConnections
    };
  }

  /**
   * Get detailed pool status
   */
  getPoolStatus() {
    const status = {
      origins: {},
      totalConnections: this.totalConnections,
      waitingRequests: this.stats.waitingRequests
    };

    for (const [origin, connections] of this.connections) {
      status.origins[origin] = {
        totalConnections: connections.length,
        idleConnections: connections.filter(c => c.state === this.connectionStates.IDLE).length,
        activeConnections: connections.filter(c => c.state === this.connectionStates.ACTIVE).length,
        averageRequests: connections.reduce((sum, c) => sum + c.totalRequests, 0) / connections.length,
        healthyConnections: connections.filter(c => c.health.healthy).length
      };
    }

    return status;
  }

  /**
   * Count idle connections
   */
  _countIdleConnections() {
    let count = 0;
    for (const connections of this.connections.values()) {
      count += connections.filter(c => c.state === this.connectionStates.IDLE).length;
    }
    return count;
  }

  /**
   * Count active connections
   */
  _countActiveConnections() {
    let count = 0;
    for (const connections of this.connections.values()) {
      count += connections.filter(c => c.state === this.connectionStates.ACTIVE).length;
    }
    return count;
  }

  /**
   * Get average connection age
   */
  _getAverageConnectionAge() {
    let totalAge = 0;
    let count = 0;
    const now = Date.now();

    for (const connections of this.connections.values()) {
      for (const connection of connections) {
        totalAge += now - connection.created;
        count++;
      }
    }

    return count > 0 ? totalAge / count : 0;
  }

  /**
   * Close connection pool
   */
  close() {
    // Clear background tasks
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
    }
    if (this.healthCheckInterval) {
      clearInterval(this.healthCheckInterval);
    }

    // Reject all waiting requests
    for (const queue of this.waitingRequests.values()) {
      for (const requestInfo of queue) {
        requestInfo.reject(new Error('Connection pool closed'));
      }
    }
    this.waitingRequests.clear();

    // Close all connections
    this.closeAllConnections();

    this.emit('closed');
  }
}

export default HTTP3ConnectionPoolService;