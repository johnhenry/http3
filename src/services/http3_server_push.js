/**
 * HTTP/3 Server Push Service
 * Handles HTTP/3 server push functionality according to RFC 9114
 * Section 4.6: Server Push
 */

import { EventEmitter } from 'events';
import { HTTP3PushResponse } from '../models/http3_push_response.js';

export class HTTP3ServerPushService extends EventEmitter {
  constructor(options = {}) {
    super();

    this.options = options;

    // Push configuration
    this.pushEnabled = options.pushEnabled !== false;
    this.maxPushPromises = options.maxPushPromises || 100;
    this.pushTimeout = options.pushTimeout || 30000; // 30 seconds

    // Push state
    this.nextPushId = 0;
    this.pushPromises = new Map();
    this.pushStreams = new Map();
    this.pushCache = new Map(); // Cache for push resources

    // Push policies
    this.pushPolicies = {
      maxPushPerRequest: options.maxPushPerRequest || 10,
      allowedOrigins: options.allowedOrigins || ['self'],
      pushableResources: options.pushableResources || [
        'text/css',
        'text/javascript',
        'application/javascript',
        'image/png',
        'image/jpeg',
        'image/webp',
        'font/woff2'
      ]
    };

    // Statistics
    this.stats = {
      pushPromisesCreated: 0,
      pushStreamsSent: 0,
      pushPromisesCancelled: 0,
      pushResourcesCached: 0
    };
  }

  /**
   * Initialize server push service
   */
  initialize(session, controlStream) {
    this.session = session;
    this.controlStream = controlStream;

    // Listen for push-related control stream events
    this.controlStream.on('maxPushIdReceived', (maxPushId) => {
      this._handleMaxPushId(maxPushId);
    });

    // Listen for session events
    this.session.on('pushStream', (stream) => {
      this._handlePushStream(stream);
    });

    this.session.on('pushCancel', (pushId) => {
      this._handlePushCancel(pushId);
    });

    this.emit('initialized');
  }

  /**
   * Create a push promise for a resource
   */
  async createPushPromise(originStreamId, requestHeaders, options = {}) {
    if (!this.pushEnabled) {
      throw new Error('Server push is disabled');
    }

    if (this.pushPromises.size >= this.maxPushPromises) {
      throw new Error('Maximum push promises exceeded');
    }

    // Validate push request
    this._validatePushRequest(requestHeaders, options);

    const pushId = this._generatePushId();

    const pushPromise = {
      id: pushId,
      originStreamId,
      requestHeaders: { ...requestHeaders },
      options: { ...options },
      state: 'promised',
      created: Date.now(),
      timeout: null,
      pushStream: null
    };

    // Set push timeout
    pushPromise.timeout = setTimeout(() => {
      this._handlePushTimeout(pushId);
    }, this.pushTimeout);

    // Store push promise
    this.pushPromises.set(pushId, pushPromise);

    // Send PUSH_PROMISE frame
    await this._sendPushPromiseFrame(originStreamId, pushId, requestHeaders);

    this.stats.pushPromisesCreated++;
    this.emit('pushPromiseCreated', pushPromise);

    return pushPromise;
  }

  /**
   * Create push stream for a push promise
   */
  async createPushStream(pushId) {
    const pushPromise = this.pushPromises.get(pushId);
    if (!pushPromise) {
      throw new Error(`Push promise ${pushId} not found`);
    }

    if (pushPromise.state !== 'promised') {
      throw new Error(`Push promise ${pushId} is not in promised state`);
    }

    // Create push stream
    const pushStreamId = this._generatePushStreamId();
    const pushStream = await this._createMockPushStream(pushStreamId, pushId);

    // Update push promise
    pushPromise.pushStream = pushStream;
    pushPromise.state = 'active';

    // Store push stream
    this.pushStreams.set(pushStreamId, {
      stream: pushStream,
      pushId,
      pushPromise,
      created: Date.now()
    });

    // Create push response wrapper
    const pushResponse = new HTTP3PushResponse(pushStream, pushPromise);

    // Handle push stream events
    pushStream.on('end', () => {
      this._handlePushStreamEnd(pushStreamId);
    });

    pushStream.on('error', (error) => {
      this._handlePushStreamError(pushStreamId, error);
    });

    this.stats.pushStreamsSent++;
    this.emit('pushStreamCreated', pushStreamId, pushResponse);

    return pushResponse;
  }

  /**
   * Push a resource to client
   */
  async pushResource(originStreamId, path, options = {}) {
    const requestHeaders = {
      ':method': 'GET',
      ':path': path,
      ':scheme': options.scheme || 'https',
      ':authority': options.authority || this.session.remoteAddress,
      ...options.headers
    };

    // Check if resource can be pushed
    if (!this._canPushResource(path, requestHeaders)) {
      throw new Error(`Resource ${path} cannot be pushed`);
    }

    // Check cache first
    const cachedResource = this._getCachedResource(path);
    if (cachedResource && !options.forcePush) {
      this.emit('pushResourceCacheHit', path);
      return null;
    }

    // Create push promise
    const pushPromise = await this.createPushPromise(originStreamId, requestHeaders, options);

    // Create push stream
    const pushResponse = await this.createPushStream(pushPromise.id);

    // Handle resource loading
    if (options.resourceProvider) {
      this._loadResourceWithProvider(pushResponse, path, options.resourceProvider);
    } else {
      this._loadDefaultResource(pushResponse, path, options);
    }

    return pushResponse;
  }

  /**
   * Cancel push promise
   */
  async cancelPushPromise(pushId, reason = 'SERVER_CANCELLED') {
    const pushPromise = this.pushPromises.get(pushId);
    if (!pushPromise) {
      return false;
    }

    // Clear timeout
    if (pushPromise.timeout) {
      clearTimeout(pushPromise.timeout);
      pushPromise.timeout = null;
    }

    // Update state
    pushPromise.state = 'cancelled';
    pushPromise.cancelReason = reason;

    // Send CANCEL_PUSH frame if needed
    if (pushPromise.state === 'promised') {
      await this._sendCancelPushFrame(pushId);
    }

    // Clean up push stream if exists
    if (pushPromise.pushStream) {
      pushPromise.pushStream.destroy();
    }

    this.stats.pushPromisesCancelled++;
    this.emit('pushPromiseCancelled', pushId, reason);

    return true;
  }

  /**
   * Handle MAX_PUSH_ID frame
   */
  _handleMaxPushId(maxPushId) {
    // Cancel any push promises with IDs higher than maxPushId
    for (const [pushId, pushPromise] of this.pushPromises) {
      if (pushId > maxPushId) {
        this.cancelPushPromise(pushId, 'MAX_PUSH_ID_EXCEEDED').catch(() => {
          // Ignore errors during cancellation
        });
      }
    }

    this.emit('maxPushIdUpdated', maxPushId);
  }

  /**
   * Handle push stream creation
   */
  _handlePushStream(stream) {
    // This would be called when receiving a push stream from client
    // (not typical in HTTP/3 server context)
    this.emit('pushStreamReceived', stream);
  }

  /**
   * Handle push cancellation from client
   */
  _handlePushCancel(pushId) {
    this.cancelPushPromise(pushId, 'CLIENT_CANCELLED').catch(() => {
      // Ignore errors during cancellation
    });
  }

  /**
   * Handle push timeout
   */
  _handlePushTimeout(pushId) {
    this.cancelPushPromise(pushId, 'TIMEOUT').catch(() => {
      // Ignore errors during cancellation
    });
  }

  /**
   * Handle push stream end
   */
  _handlePushStreamEnd(pushStreamId) {
    const pushStreamInfo = this.pushStreams.get(pushStreamId);
    if (pushStreamInfo) {
      pushStreamInfo.pushPromise.state = 'completed';
      this.emit('pushStreamCompleted', pushStreamId);
    }
  }

  /**
   * Handle push stream error
   */
  _handlePushStreamError(pushStreamId, error) {
    const pushStreamInfo = this.pushStreams.get(pushStreamId);
    if (pushStreamInfo) {
      pushStreamInfo.pushPromise.state = 'error';
      this.emit('pushStreamError', pushStreamId, error);
    }
  }

  /**
   * Validate push request
   */
  _validatePushRequest(requestHeaders, options) {
    // Check required headers
    const requiredHeaders = [':method', ':path', ':scheme', ':authority'];
    for (const header of requiredHeaders) {
      if (!requestHeaders[header]) {
        throw new Error(`Missing required header: ${header}`);
      }
    }

    // Only GET requests can be pushed
    if (requestHeaders[':method'] !== 'GET') {
      throw new Error('Only GET requests can be pushed');
    }

    // Validate path
    const path = requestHeaders[':path'];
    if (!path || path.length === 0) {
      throw new Error('Invalid push path');
    }

    // Check if resource type is pushable
    const contentType = options.contentType || this._guessContentType(path);
    if (!this._isPushableResource(contentType)) {
      throw new Error(`Resource type ${contentType} cannot be pushed`);
    }
  }

  /**
   * Check if resource can be pushed
   */
  _canPushResource(path, requestHeaders) {
    // Check path validity
    if (!path || path.length === 0) {
      return false;
    }

    // Check content type
    const contentType = this._guessContentType(path);
    if (!this._isPushableResource(contentType)) {
      return false;
    }

    // Check origin policy
    const authority = requestHeaders[':authority'];
    if (!this._isAllowedOrigin(authority)) {
      return false;
    }

    return true;
  }

  /**
   * Check if content type is pushable
   */
  _isPushableResource(contentType) {
    return this.pushPolicies.pushableResources.some(type =>
      contentType.includes(type)
    );
  }

  /**
   * Check if origin is allowed for push
   */
  _isAllowedOrigin(authority) {
    if (this.pushPolicies.allowedOrigins.includes('*')) {
      return true;
    }

    if (this.pushPolicies.allowedOrigins.includes('self')) {
      // Allow same origin
      return true;
    }

    return this.pushPolicies.allowedOrigins.includes(authority);
  }

  /**
   * Guess content type from path
   */
  _guessContentType(path) {
    const ext = path.split('.').pop()?.toLowerCase();

    const typeMap = {
      'css': 'text/css',
      'js': 'application/javascript',
      'mjs': 'application/javascript',
      'png': 'image/png',
      'jpg': 'image/jpeg',
      'jpeg': 'image/jpeg',
      'webp': 'image/webp',
      'woff2': 'font/woff2',
      'woff': 'font/woff',
      'ttf': 'font/ttf',
      'html': 'text/html',
      'json': 'application/json'
    };

    return typeMap[ext] || 'application/octet-stream';
  }

  /**
   * Generate push ID
   */
  _generatePushId() {
    return this.nextPushId++;
  }

  /**
   * Generate push stream ID
   */
  _generatePushStreamId() {
    // Server-initiated unidirectional streams use even IDs
    // Starting from a high number to avoid conflicts
    return 1000 + (this.stats.pushStreamsSent * 2);
  }

  /**
   * Create mock push stream
   */
  async _createMockPushStream(streamId, pushId) {
    const mockStream = new EventEmitter();
    mockStream.id = streamId;
    mockStream.pushId = pushId;
    mockStream.isUnidirectional = true;
    mockStream.isPushStream = true;

    mockStream.sendHeaders = (headers) => {
      this.emit('pushStreamHeaders', streamId, headers);
    };

    mockStream.write = (data, encoding, callback) => {
      this.emit('pushStreamData', streamId, data);
      if (callback) process.nextTick(callback);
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
   * Send PUSH_PROMISE frame
   */
  async _sendPushPromiseFrame(streamId, pushId, requestHeaders) {
    // This would be implemented by the protocol handler
    const frame = {
      type: 'PUSH_PROMISE',
      streamId,
      pushId,
      headers: requestHeaders
    };

    this.emit('sendPushPromiseFrame', frame);

    // Simulate frame sending
    return new Promise((resolve) => {
      process.nextTick(resolve);
    });
  }

  /**
   * Send CANCEL_PUSH frame
   */
  async _sendCancelPushFrame(pushId) {
    const frame = {
      type: 'CANCEL_PUSH',
      pushId
    };

    this.emit('sendCancelPushFrame', frame);

    return new Promise((resolve) => {
      process.nextTick(resolve);
    });
  }

  /**
   * Load resource with provider
   */
  _loadResourceWithProvider(pushResponse, path, provider) {
    try {
      provider(path, (error, data, headers) => {
        if (error) {
          pushResponse.statusCode = 500;
          pushResponse.end();
          return;
        }

        // Set response headers
        if (headers) {
          for (const [name, value] of Object.entries(headers)) {
            pushResponse.setHeader(name, value);
          }
        }

        // Set content type if not provided
        if (!pushResponse.getHeader('content-type')) {
          pushResponse.setHeader('content-type', this._guessContentType(path));
        }

        // Send data
        pushResponse.end(data);
      });
    } catch (error) {
      pushResponse.statusCode = 500;
      pushResponse.end();
    }
  }

  /**
   * Load default resource
   */
  _loadDefaultResource(pushResponse, path, options) {
    // Default implementation - would normally read from filesystem
    const contentType = this._guessContentType(path);

    pushResponse.setHeader('content-type', contentType);
    pushResponse.setHeader('cache-control', 'public, max-age=3600');

    // Send mock content
    const mockContent = `/* Mock content for ${path} */`;
    pushResponse.end(mockContent);
  }

  /**
   * Get cached resource
   */
  _getCachedResource(path) {
    return this.pushCache.get(path);
  }

  /**
   * Cache resource
   */
  _cacheResource(path, data, headers = {}) {
    this.pushCache.set(path, {
      data,
      headers,
      cached: Date.now()
    });
    this.stats.pushResourcesCached++;
  }

  /**
   * Clear push cache
   */
  clearCache() {
    this.pushCache.clear();
    this.emit('cacheClear');
  }

  /**
   * Enable/disable server push
   */
  setPushEnabled(enabled) {
    this.pushEnabled = enabled;
    this.emit('pushEnabledChanged', enabled);
  }

  /**
   * Get push statistics
   */
  getStats() {
    return {
      ...this.stats,
      pushEnabled: this.pushEnabled,
      activePushPromises: this.pushPromises.size,
      activePushStreams: this.pushStreams.size,
      cacheSize: this.pushCache.size
    };
  }

  /**
   * Get active push promises
   */
  getActivePushPromises() {
    return Array.from(this.pushPromises.entries()).map(([id, promise]) => ({
      id,
      originStreamId: promise.originStreamId,
      state: promise.state,
      duration: Date.now() - promise.created,
      path: promise.requestHeaders[':path']
    }));
  }

  /**
   * Close server push service
   */
  close() {
    // Cancel all active push promises
    for (const [pushId] of this.pushPromises) {
      this.cancelPushPromise(pushId, 'SERVICE_SHUTDOWN').catch(() => {
        // Ignore errors during shutdown
      });
    }

    // Clear caches
    this.pushPromises.clear();
    this.pushStreams.clear();
    this.pushCache.clear();

    this.emit('closed');
  }
}

export default HTTP3ServerPushService;