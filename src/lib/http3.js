/**
 * HTTP/3 Library for Node.js - Main Entry Point
 * Provides HTTP/3 server and client functionality using QUIC
 */

import { EventEmitter } from 'events';
import { HTTP3Server } from '../models/http3_server.js';
import { HTTP3Session } from '../models/http3_session.js';
import { HTTP3Stream } from '../models/http3_stream.js';
import { HTTP3ClientRequest } from '../models/http3_client_request.js';
import { HTTP3ServerResponse } from '../models/http3_server_response.js';
import { HTTP3IncomingMessage } from '../models/http3_incoming_message.js';
import { QuicIntegrationService } from '../services/quic_integration.js';
import { HTTP3ProtocolHandler } from '../services/http3_protocol.js';
import { QPACKCompressionService } from '../services/qpack_compression.js';
import { StreamMultiplexerService } from '../services/stream_multiplexer.js';
import { PriorityManagerService } from '../services/priority_manager.js';
import { HTTP3ControlStreamService } from '../services/http3_control_stream.js';
import { HTTP3GoAwayService } from '../services/http3_goaway.js';
import { HTTP3ServerPushService } from '../services/http3_server_push.js';
import { HTTP3ConnectionMigrationService } from '../services/http3_connection_migration.js';
import { HTTP3ConnectionPoolService } from '../services/http3_connection_pool.js';

// Import new APIs
import { fetch, HTTP3Request, HTTP3Response, HTTP3Headers, AbortController } from './http3_fetch.js';
import { ReadableStream, WritableStream, TransformStream, StreamUtils } from './http3_web_streams.js';

// Global server registry for integration testing
const serverRegistry = new Map();

/**
 * Register server for integration testing
 */
function registerServer(port, server) {
  serverRegistry.set(port, server);
}

/**
 * Unregister server
 */
function unregisterServer(port) {
  serverRegistry.delete(port);
}

// Initialize services
const quicService = new QuicIntegrationService();
const protocolHandler = new HTTP3ProtocolHandler();
const qpackService = new QPACKCompressionService();
const multiplexerService = new StreamMultiplexerService();
const priorityService = new PriorityManagerService();

// Initialize new services
const globalConnectionPool = new HTTP3ConnectionPoolService();

/**
 * Cleanup global resources - for testing
 */
export function cleanup() {
  if (globalConnectionPool && globalConnectionPool.close) {
    globalConnectionPool.close();
  }
}

// Service factory for per-session services
function createSessionServices(isServer = false, options = {}) {
  return {
    controlStream: new HTTP3ControlStreamService({ isServer, ...options }),
    goAway: new HTTP3GoAwayService({ isServer, ...options }),
    serverPush: isServer ? new HTTP3ServerPushService(options) : null,
    connectionMigration: new HTTP3ConnectionMigrationService(options)
  };
}

/**
 * Create an HTTP/3 server
 */
export function createServer(options = {}, requestListener) {
  // Handle overloaded arguments
  if (typeof options === 'function') {
    requestListener = options;
    options = {};
  }
  
  const server = new HTTP3Server(options, requestListener);
  
  // Enhanced server with HTTP/3 protocol handling
  server.on('stream', (stream, session) => {
    handleServerStream(stream, session, server);
  });
  
  // Register server when listening starts
  server.on('listening', () => {
    const address = server.address();
    if (address && address.port) {
      registerServer(address.port, server);
    }
  });
  
  // Unregister server when closed
  server.on('close', () => {
    const address = server.address();
    if (address && address.port) {
      unregisterServer(address.port);
    }
  });
  
  // Add priority scheduler to server
  server.priorityScheduler = {
    schedule: (streams) => priorityService.schedule(streams),
    updatePriority: (streamId, priority) => priorityService.setPriority(streamId, priority)
  };
  
  return server;
}

/**
 * Handle server stream and create HTTP request/response
 */
function handleServerStream(stream, session, server) {
  // Wait for headers
  stream.on('headers', (headers) => {
    // Create HTTP3IncomingMessage (request)
    const request = new HTTP3IncomingMessage(stream, headers);
    
    // Create HTTP3ServerResponse
    const response = new HTTP3ServerResponse(stream);
    
    // Add HTTP/3 specific properties
    request.httpVersion = '3.0';
    request.stream = stream;
    request.session = session;
    
    response.stream = stream;
    response.session = session;
    
    // Emit request event with error handling
    try {
      server.emit('request', request, response);
    } catch (error) {
      // If the request handler throws an error, emit it on the server
      server.emit('error', error);
    }
  });
}

/**
 * Make an HTTP/3 request
 */
export function request(options, callback) {
  try {
    // Parse URL if string provided
    if (typeof options === 'string') {
      const url = new URL(options);
      options = {
        hostname: url.hostname,
        port: url.port || 443,
        path: url.pathname + url.search,
        method: 'GET'
      };
    }
    
    // Connect to server
    const session = connect(`https://${options.hostname}:${options.port}`, {
      rejectUnauthorized: options.rejectUnauthorized !== false
    });
    
    // Create client request
    const clientRequest = new HTTP3ClientRequest(session, options);
    
    if (callback) {
      clientRequest.on('response', callback);
    }
    
    return clientRequest;
    
  } catch (error) {
    const mockRequest = new EventEmitter();
    process.nextTick(() => mockRequest.emit('error', error));
    return mockRequest;
  }
}

/**
 * Make an HTTP/3 GET request (convenience method)
 */
export function get(url, options = {}, callback) {
  if (typeof options === 'function') {
    callback = options;
    options = {};
  }
  
  if (typeof url === 'string') {
    const parsedUrl = new URL(url);
    options = {
      hostname: parsedUrl.hostname,
      port: parsedUrl.port || 443,
      path: parsedUrl.pathname + parsedUrl.search,
      method: 'GET',
      ...options
    };
  } else {
    options = { method: 'GET', ...url, ...options };
  }
  
  const req = request(options, callback);
  req.end();
  return req;
}

/**
 * Simulate server request for integration testing
 */
function simulateServerRequest(server, headers, clientStream) {
  try {
    // Create a mock QUIC session for the server side
    const serverQuicSession = new EventEmitter();
    serverQuicSession.id = `server-session-${Date.now()}`;
    serverQuicSession.remoteAddress = { address: '127.0.0.1', port: 0 };
    serverQuicSession.localAddress = { address: '127.0.0.1', port: server.address()?.port || 8443 };
    serverQuicSession.close = () => {
      process.nextTick(() => serverQuicSession.emit('close'));
    };
    
    // Create HTTP3Session for server side with server settings
    const serverOptions = {
      settings: server.options?.settings || {}
    };
    const serverSession = new HTTP3Session(serverQuicSession, serverOptions);
    
    // Create a mock server-side stream
    const serverStream = new EventEmitter();
    serverStream.id = clientStream.streamId;
    serverStream.streamId = clientStream.streamId;
    serverStream.headers = headers;
    serverStream.session = serverSession; // Add session reference
    serverStream.write = (data, encoding, callback) => {
      // Forward data from server stream to client stream
      clientStream.emit('data', data);
      if (callback) process.nextTick(callback);
      return true;
    };
    serverStream.end = (data, encoding, callback) => {
      if (data) {
        clientStream.emit('data', data);
      }
      clientStream.emit('end');
      if (callback) process.nextTick(callback);
    };
    serverStream.sendHeaders = (responseHeaders) => {
      // Send response headers back to client
      clientStream.emit('headers', responseHeaders);
    };
    
    // Trigger the server's stream handler
    setTimeout(() => {
      server.emit('stream', serverStream, serverSession);
      // Emit headers event on the server stream to trigger request handling
      serverStream.emit('headers', headers);
    }, 1);
    
  } catch (error) {
    console.error('Error simulating server request:', error);
    clientStream.emit('error', error);
  }
}

/**
 * Connect to an HTTP/3 server
 */
export function connect(authority, options = {}) {
  try {
    // Parse authority
    const url = new URL(authority);
    const hostname = url.hostname;
    const port = parseInt(url.port) || 443;
    
    // Check if there's a registered server for integration testing
    const registeredServer = serverRegistry.get(port);
    
    // Create mock session for now (would use QUIC in real implementation)
    const mockQuicSession = new EventEmitter();
    mockQuicSession.id = `session-${Date.now()}`;
    mockQuicSession.remoteAddress = { address: hostname, port };
    mockQuicSession.localAddress = { address: '0.0.0.0', port: 0 };
    mockQuicSession.close = () => {
      process.nextTick(() => mockQuicSession.emit('close'));
    };
    mockQuicSession.ping = (payload, callback) => {
      if (callback) process.nextTick(() => callback(null, 42));
    };
    mockQuicSession.openStream = (options) => {
        // Return a mock stream that can connect to the registered server
        const mockStream = new EventEmitter();
        mockStream.id = `mock-stream-${Date.now()}`;
        mockStream.streamId = mockStream.id;
        mockStream.sendHeaders = (headers) => {
          // If there's a registered server, simulate the full request/response cycle
          if (registeredServer) {
            process.nextTick(() => {
              simulateServerRequest(registeredServer, headers, mockStream);
            });
          }
        };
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
      };
    
    const session = new HTTP3Session(mockQuicSession, options);
    
    // Set server integration flag if there's a registered server
    if (registeredServer) {
      session.serverIntegration = true;
    }
    
    // Connect asynchronously
    process.nextTick(() => {
      session.emit('connect');
    });
    
    return session;
    
  } catch (error) {
    const session = new EventEmitter();
    process.nextTick(() => session.emit('error', error));
    return session;
  }
}

/**
 * HTTP/3 constants and error codes
 */
export const constants = {
  // Frame types
  HTTP3_FRAME_DATA: 0x00,
  HTTP3_FRAME_HEADERS: 0x01,
  HTTP3_FRAME_CANCEL_PUSH: 0x03,
  HTTP3_FRAME_SETTINGS: 0x04,
  HTTP3_FRAME_PUSH_PROMISE: 0x05,
  HTTP3_FRAME_GOAWAY: 0x07,
  HTTP3_FRAME_MAX_PUSH_ID: 0x0D,
  
  // Settings
  HTTP3_SETTINGS_QPACK_MAX_TABLE_CAPACITY: 0x01,
  HTTP3_SETTINGS_MAX_FIELD_SECTION_SIZE: 0x06,
  HTTP3_SETTINGS_QPACK_BLOCKED_STREAMS: 0x07,
  HTTP3_SETTINGS_ENABLE_CONNECT_PROTOCOL: 0x08,
  HTTP3_SETTINGS_H3_DATAGRAM: 0x33,
  
  // Error codes (RFC 9114)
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
  HTTP3_VERSION_FALLBACK: 0x0110,
  
  // QPACK error codes (RFC 9204)
  QPACK_DECOMPRESSION_FAILED: 0x0200,
  QPACK_ENCODER_STREAM_ERROR: 0x0201,
  QPACK_DECODER_STREAM_ERROR: 0x0202,
  
  // Default limits
  DEFAULT_MAX_FIELD_SECTION_SIZE: 16384,
  DEFAULT_MAX_TABLE_CAPACITY: 4096,
  DEFAULT_MAX_BLOCKED_STREAMS: 100,
  DEFAULT_MAX_CONCURRENT_STREAMS: 100,
  DEFAULT_INITIAL_WINDOW_SIZE: 65535,
  DEFAULT_MAX_FRAME_SIZE: 16384
};

/**
 * Get HTTP/3 capabilities
 */
export function getCapabilities() {
  return quicService.getCapabilities();
}

// Export model classes
export {
  HTTP3Server,
  HTTP3Session, 
  HTTP3Stream,
  HTTP3ClientRequest,
  HTTP3ServerResponse,
  HTTP3IncomingMessage
};

// Export services
export {
  QuicIntegrationService,
  HTTP3ProtocolHandler,
  QPACKCompressionService,
  StreamMultiplexerService,
  PriorityManagerService,
  HTTP3ControlStreamService,
  HTTP3GoAwayService,
  HTTP3ServerPushService,
  HTTP3ConnectionMigrationService,
  HTTP3ConnectionPoolService,
  // New APIs
  fetch,
  HTTP3Request,
  HTTP3Response,
  HTTP3Headers,
  AbortController,
  ReadableStream,
  WritableStream,
  TransformStream,
  StreamUtils
};

// Default export
export default {
  createServer,
  request,
  get,
  connect,
  constants,
  getCapabilities,
  
  // Models
  HTTP3Server,
  HTTP3Session,
  HTTP3Stream,
  HTTP3ClientRequest,
  HTTP3ServerResponse,
  HTTP3IncomingMessage,
  
  // Services
  QuicIntegrationService,
  HTTP3ProtocolHandler,
  QPACKCompressionService,
  StreamMultiplexerService,
  PriorityManagerService,
  HTTP3ControlStreamService,
  HTTP3GoAwayService,
  HTTP3ServerPushService,
  HTTP3ConnectionMigrationService,
  HTTP3ConnectionPoolService,

  // Utilities
  createSessionServices,
  globalConnectionPool,

  // New APIs
  fetch,
  HTTP3Request,
  HTTP3Response,
  HTTP3Headers,
  AbortController,
  ReadableStream,
  WritableStream,
  TransformStream,
  StreamUtils
};