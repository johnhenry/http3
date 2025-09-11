#!/usr/bin/env node

/**
 * Basic HTTP/3 Server Example
 * Demonstrates creating an HTTP/3 server with request handling
 */

import http3 from '../src/lib/http3.js';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

console.log('🚀 Starting HTTP/3 Server Example...');

// Load test certificates
const cert = readFileSync(join(__dirname, '../tests/fixtures/cert.pem'));
const key = readFileSync(join(__dirname, '../tests/fixtures/key.pem'));

// Create HTTP/3 server
const server = http3.createServer({
  cert,
  key,
  settings: {
    maxHeaderListSize: 16384,
    maxTableCapacity: 4096,
    blockedStreams: 100
  }
}, (req, res) => {
  console.log(`📥 ${req.method} ${req.url} - HTTP/${req.httpVersion}`);
  
  // Set response headers
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Server', 'http3-node/1.0.0');
  res.setHeader('X-Powered-By', 'HTTP/3');
  
  // Handle different routes
  switch (req.url) {
    case '/':
      res.writeHead(200);
      res.end(JSON.stringify({
        message: 'Hello HTTP/3!',
        protocol: 'HTTP/3.0',
        timestamp: new Date().toISOString(),
        capabilities: http3.getCapabilities()
      }, null, 2));
      break;
      
    case '/health':
      res.writeHead(200);
      res.end(JSON.stringify({
        status: 'healthy',
        protocol: 'HTTP/3.0',
        uptime: process.uptime()
      }));
      break;
      
    case '/echo':
      let body = '';
      req.on('data', chunk => {
        body += chunk.toString();
      });
      req.on('end', () => {
        res.writeHead(200);
        res.end(JSON.stringify({
          method: req.method,
          url: req.url,
          headers: req.headers,
          body: body || null
        }, null, 2));
      });
      break;
      
    default:
      res.writeHead(404);
      res.end(JSON.stringify({
        error: 'Not Found',
        message: `${req.url} not found`
      }));
  }
});

// Handle server events
server.on('listening', () => {
  const address = server.address();
  console.log(`✅ HTTP/3 server listening on ${address.address}:${address.port}`);
  console.log(`📖 Try: curl -k https://localhost:${address.port}/`);
});

server.on('error', (error) => {
  console.error('❌ Server error:', error.message);
});

server.on('session', (session) => {
  console.log('🔗 New session:', session.id);
  
  session.on('stream', (stream) => {
    console.log('📺 New stream:', stream.streamId);
  });
});

// Start listening
const PORT = process.env.PORT || 8443;
server.listen(PORT, () => {
  console.log(`🌟 Server ready to accept HTTP/3 connections`);
});