#!/usr/bin/env node
/**
 * HTTP/3 Server Push Demo
 * Demonstrates HTTP/3 server push functionality
 */

import http3 from '../src/lib/http3.js';

console.log('🔄 HTTP/3 Server Push Demo');

// Create server with push enabled
const server = http3.createServer({
  settings: {
    enablePush: true,
    maxPushId: 100
  }
}, (req, res) => {
  console.log(`📨 Request: ${req.method} ${req.url}`);
  
  if (req.url === '/') {
    // Main page - push some resources
    res.writeHead(200, { 
      'Content-Type': 'text/html',
      'Link': '</style.css>; rel=preload; as=style, </script.js>; rel=preload; as=script'
    });
    
    // Push CSS resource
    console.log('📤 Pushing /style.css resource...');
    const cssStream = res.push('/style.css', {
      'content-type': 'text/css',
      'cache-control': 'max-age=3600'
    });
    
    cssStream.writeHead(200);
    cssStream.end('body { font-family: Arial, sans-serif; color: #333; }');
    
    // Push JavaScript resource  
    console.log('📤 Pushing /script.js resource...');
    const jsStream = res.push('/script.js', {
      'content-type': 'application/javascript',
      'cache-control': 'max-age=3600'
    });
    
    jsStream.writeHead(200);
    jsStream.end('console.log("Pushed JavaScript loaded!");');
    
    // Send main HTML response
    res.end(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>HTTP/3 Server Push Demo</title>
          <link rel="stylesheet" href="/style.css">
        </head>
        <body>
          <h1>HTTP/3 Server Push Demo</h1>
          <p>This page was loaded with server push! Check the network tab.</p>
          <p>The CSS and JS were pushed before you requested them.</p>
          <script src="/script.js"></script>
        </body>
      </html>
    `);
    
  } else if (req.url === '/style.css') {
    // CSS resource (may have been pushed)
    res.writeHead(200, { 
      'Content-Type': 'text/css',
      'X-Resource-Type': 'Requested (not pushed)'
    });
    res.end('body { font-family: Arial, sans-serif; color: #333; }');
    
  } else if (req.url === '/script.js') {
    // JavaScript resource (may have been pushed)
    res.writeHead(200, { 
      'Content-Type': 'application/javascript',
      'X-Resource-Type': 'Requested (not pushed)'
    });
    res.end('console.log("Regular JavaScript loaded!");');
    
  } else if (req.url === '/api/data') {
    // API endpoint - demonstrate push for data
    console.log('📤 Pushing related data...');
    
    const relatedStream = res.push('/api/related-data', {
      'content-type': 'application/json'
    });
    
    relatedStream.writeHead(200);
    relatedStream.end(JSON.stringify({
      type: 'related',
      data: [1, 2, 3, 4, 5],
      pushedAt: new Date().toISOString()
    }));
    
    // Main API response
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      type: 'primary',
      message: 'Main data response',
      hasRelatedData: true,
      timestamp: new Date().toISOString()
    }));
    
  } else {
    // 404 response
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Resource not found');
  }
});

// Enhanced server event handling for push
server.on('session', (session) => {
  console.log(`🔗 New session: ${session.id}`);
  
  session.on('pushPromise', (pushPromise) => {
    console.log(`📋 Push promise created: ${pushPromise.path} (ID: ${pushPromise.id})`);
  });
  
  session.on('push', (pushStream) => {
    console.log(`📤 Push stream active: ${pushStream.path || 'unknown'} (Push ID: ${pushStream.pushId})`);
  });
  
  session.on('pushCancel', (pushId, errorCode) => {
    console.log(`❌ Push cancelled: ID ${pushId} (Error: ${errorCode})`);
  });
});

server.listen(8443, () => {
  console.log(`🚀 HTTP/3 Server Push demo running on port ${server.address().port}`);
  console.log('\n📖 Try these endpoints:');
  console.log('  • http://localhost:8443/ - Main page with CSS/JS push');
  console.log('  • http://localhost:8443/api/data - API with related data push');
  console.log('\nUse developer tools to see server push in action!\n');
  
  // Run a client demo
  runClientDemo();
});

// Client demo to show push handling
async function runClientDemo() {
  console.log('🔌 Running client demo...\n');
  
  try {
    // Request main page
    const req = http3.request({
      hostname: 'localhost',
      port: 8443,
      path: '/',
      method: 'GET',
      pushHandler: (pushStream) => {
        console.log(`📥 Client received push stream: ${pushStream.path}`);
        
        let pushData = '';
        pushStream.on('data', (chunk) => {
          pushData += chunk;
        });
        
        pushStream.on('end', () => {
          console.log(`📄 Push stream complete: ${pushStream.path}`);
          console.log(`    Content: ${pushData.substring(0, 100)}${pushData.length > 100 ? '...' : ''}`);
        });
        
        pushStream.on('cancel', (errorCode) => {
          console.log(`❌ Push stream cancelled: ${pushStream.path} (Error: ${errorCode})`);
        });
      }
    }, (res) => {
      console.log(`📥 Main response: ${res.statusCode} ${res.statusMessage}`);
      
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        console.log(`📄 Main response length: ${data.length} bytes`);
        
        // Clean shutdown after demo
        setTimeout(() => {
          server.close(() => {
            console.log('\n✅ Server Push demo completed!');
          });
        }, 1000);
      });
    });
    
    req.on('error', (err) => {
      console.error('📛 Request error:', err.message);
    });
    
    req.end();
    
  } catch (error) {
    console.error('💥 Client demo error:', error);
  }
}

// Handle graceful shutdown
process.on('SIGINT', () => {
  console.log('\n🔄 Shutting down gracefully...');
  server.close(() => {
    console.log('✅ Server closed');
    process.exit(0);
  });
});