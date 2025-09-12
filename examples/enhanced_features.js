#!/usr/bin/env node
/**
 * HTTP/3 Enhanced Features Example
 * Demonstrates AbortSignal, configuration, and trailer support
 */

import http3 from '../src/lib/http3.js';

// Example 1: Server with enhanced configuration
console.log('🔧 Creating HTTP/3 server with enhanced configuration...');

const server = http3.createServer({
  // Enhanced settings
  settings: {
    maxFieldSectionSize: 32768, // 32KB headers
    qpackMaxTableCapacity: 8192, // Larger QPACK table
    qpackBlockedStreams: 50,
    h3Datagram: false // Disable datagrams for this example
  },
  
  // Connection limits for DoS protection
  limits: {
    maxConcurrentStreams: 50,
    maxHeaderSize: 16384,
    maxBodySize: 5 * 1024 * 1024, // 5MB max body
    maxConnections: 100,
    connectionTimeout: 10000, // 10s timeout
    requestTimeout: 5000 // 5s request timeout
  }
}, (req, res) => {
  console.log(`📨 Request: ${req.method} ${req.url}`);
  
  // Handle different routes
  if (req.url === '/trailer-demo') {
    // Demonstrate trailer support
    res.writeHead(200, { 
      'Content-Type': 'text/plain',
      'Trailer': 'X-Checksum, X-Processing-Time'
    });
    
    const startTime = Date.now();
    res.write('Processing data...\n');
    
    setTimeout(() => {
      res.addTrailers({
        'X-Checksum': 'abc123def456',
        'X-Processing-Time': `${Date.now() - startTime}ms`
      });
      res.end('Complete with trailers!');
    }, 100);
    
  } else if (req.url === '/error-demo') {
    // Demonstrate enhanced error handling
    const error = new Error('Intentional demo error');
    error.code = 'HTTP3_INTERNAL_ERROR';
    throw error;
    
  } else {
    // Standard response
    res.writeHead(200, { 
      'Content-Type': 'application/json',
      'X-Server-Features': 'abort-signal,trailers,limits'
    });
    res.end('{"message": "HTTP/3 Enhanced Features Demo"}');
  }
});

// Enhanced server event handling
server.on('connectionLimitExceeded', (error) => {
  console.warn('⚠️  Connection limit exceeded:', error.message);
});

server.on('streamLimitExceeded', ({ sessionId, error }) => {
  console.warn(`⚠️  Stream limit exceeded for session ${sessionId}:`, error.message);
});

server.on('sessionCleanup', ({ sessionId, reason }) => {
  console.log(`🧹 Session cleaned up: ${sessionId} (${reason})`);
});

server.listen(8443, () => {
  console.log(`🚀 Enhanced HTTP/3 server listening on port ${server.address().port}`);
  runClientExamples(server.address().port);
});

// Example 2: Client with AbortSignal support
async function runClientExamples(port) {
  console.log('\\n🔌 Running client examples...');
  
  // Example 2a: Request with AbortSignal
  try {
    const controller = new AbortController();
    const { signal } = controller;
    
    console.log('📤 Making request with AbortSignal...');
    const req = http3.request({
      hostname: 'localhost',
      port: port,
      path: '/',
      method: 'GET',
      signal: signal // AbortSignal support
    }, (res) => {
      console.log(`📥 Response: ${res.statusCode} ${res.statusMessage}`);
      console.log('📋 Headers:', res.headers);
      
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        console.log('📄 Body:', data);
        trailerExample(port);
      });
    });
    
    req.on('error', (err) => {
      if (err.name === 'AbortError') {
        console.log('❌ Request was aborted');
      } else {
        console.error('📛 Request error:', err.message);
      }
    });
    
    // For demo - don't actually abort
    // setTimeout(() => controller.abort(), 50);
    
    req.end();
    
  } catch (error) {
    console.error('💥 Client example error:', error);
  }
}

// Example 2b: Trailer demonstration  
function trailerExample(port) {
  console.log('\\n🏷️  Testing trailer support...');
  
  const req = http3.request({
    hostname: 'localhost',
    port: port,
    path: '/trailer-demo',
    method: 'GET'
  }, (res) => {
    console.log(`📥 Trailer response: ${res.statusCode}`);
    
    let data = '';
    res.on('data', chunk => data += chunk);
    
    res.on('trailers', (trailers) => {
      console.log('🏷️  Received trailers:', trailers);
    });
    
    res.on('end', () => {
      console.log('📄 Body:', data);
      
      // Clean shutdown
      setTimeout(() => {
        server.close(() => {
          console.log('\\n✅ Demo completed successfully!');
        });
      }, 100);
    });
  });
  
  req.on('error', (err) => {
    console.error('📛 Trailer request error:', err.message);
  });
  
  req.end();
}

// Handle graceful shutdown
process.on('SIGINT', () => {
  console.log('\\n🔄 Shutting down gracefully...');
  server.close(() => {
    console.log('✅ Server closed');
    process.exit(0);
  });
});