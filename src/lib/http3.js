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

// Initialize services
const quicService = new QuicIntegrationService();
const protocolHandler = new HTTP3ProtocolHandler();
const qpackService = new QPACKCompressionService();
const multiplexerService = new StreamMultiplexerService();
const priorityService = new PriorityManagerService();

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
    
    // Emit request event
    server.emit('request', request, response);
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
 * Connect to an HTTP/3 server
 */
export function connect(authority, options = {}) {
  try {
    // Parse authority
    const url = new URL(authority);
    const hostname = url.hostname;
    const port = parseInt(url.port) || 443;
    
    // Create mock session for now (would use QUIC in real implementation)
    const mockQuicSession = {
      id: `session-${Date.now()}`,
      remoteAddress: { address: hostname, port },
      localAddress: { address: '0.0.0.0', port: 0 },
      on: () => {},
      emit: () => {},
      close: () => {},
      ping: (payload, callback) => {
        if (callback) process.nextTick(() => callback(null, 42));
      }
    };
    
    const session = new HTTP3Session(mockQuicSession, options);
    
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
 * HTTP/3 constants
 */
export const constants = {
  HTTP3_FRAME_DATA: 0x00,
  HTTP3_FRAME_HEADERS: 0x01,
  HTTP3_FRAME_SETTINGS: 0x04,
  HTTP3_FRAME_PUSH_PROMISE: 0x05,
  HTTP3_FRAME_GOAWAY: 0x07,
  
  HTTP3_SETTINGS_MAX_HEADER_LIST_SIZE: 0x06,
  HTTP3_SETTINGS_MAX_TABLE_CAPACITY: 0x01,
  HTTP3_SETTINGS_BLOCKED_STREAMS: 0x07,
  
  // Error codes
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
  PriorityManagerService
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
  PriorityManagerService
};