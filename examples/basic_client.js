#!/usr/bin/env node

/**
 * Basic HTTP/3 Client Example
 * Demonstrates making HTTP/3 requests
 */

import http3 from '../src/lib/http3.js';

console.log('🚀 HTTP/3 Client Example...');

// Test the client capabilities
console.log('\n📋 HTTP/3 Capabilities:');
const capabilities = http3.getCapabilities();
console.log(JSON.stringify(capabilities, null, 2));

// Make a simple GET request
console.log('\n📤 Making HTTP/3 GET request...');

try {
  const req = http3.request({
    hostname: 'localhost',
    port: 8443,
    path: '/',
    method: 'GET',
    rejectUnauthorized: false // For self-signed certificates
  }, (res) => {
    console.log(`✅ Response: ${res.statusCode} ${res.statusMessage}`);
    console.log('📋 Headers:', res.headers);
    
    let data = '';
    res.on('data', (chunk) => {
      data += chunk.toString();
    });
    
    res.on('end', () => {
      console.log('📄 Response body:');
      try {
        const parsed = JSON.parse(data);
        console.log(JSON.stringify(parsed, null, 2));
      } catch {
        console.log(data);
      }
    });
  });
  
  req.on('error', (error) => {
    console.error('❌ Request error:', error.message);
  });
  
  // End the request
  req.end();
  
  console.log('📨 Request sent successfully');
  
} catch (error) {
  console.error('❌ Client error:', error.message);
}

// Test connection to session
console.log('\n🔗 Testing session connection...');

try {
  const session = http3.connect('https://localhost:8443', {
    rejectUnauthorized: false
  });
  
  session.on('connect', () => {
    console.log('✅ Session connected');
    
    // Make a request on the session
    const req = session.request({ path: '/health' });
    
    req.on('response', (res) => {
      console.log(`✅ Session request: ${res.statusCode}`);
      
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        console.log('📄 Health check:', JSON.parse(data));
        session.close();
      });
    });
    
    req.end();
  });
  
  session.on('error', (error) => {
    console.error('❌ Session error:', error.message);
  });
  
} catch (error) {
  console.error('❌ Connection error:', error.message);
}