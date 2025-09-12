#!/usr/bin/env node
/**
 * HTTP/3 Datagrams Demo (RFC 9221)
 * Demonstrates unreliable messaging over HTTP/3
 */

import http3 from '../src/lib/http3.js';

console.log('🚀 HTTP/3 Datagrams Demo (RFC 9221)');

// Create server with datagrams enabled
const server = http3.createServer({
  settings: {
    h3Datagram: true, // Enable datagrams
    maxDatagramSize: 1024, // 1KB max per datagram
    datagramRateLimit: 100 // 100 datagrams per second max
  }
}, (req, res) => {
  console.log(`📨 Request: ${req.method} ${req.url}`);
  
  if (req.url === '/') {
    // Main page with datagram demo
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>HTTP/3 Datagrams Demo</title>
        </head>
        <body>
          <h1>HTTP/3 Datagrams Demo</h1>
          <p>This demonstrates unreliable messaging with HTTP/3 Datagrams (RFC 9221)</p>
          <ul>
            <li><strong>Unreliable:</strong> No delivery guarantee</li>
            <li><strong>Unordered:</strong> May arrive out of sequence</li>
            <li><strong>Low latency:</strong> No acknowledgment required</li>
            <li><strong>Rate limited:</strong> Configurable send rate</li>
          </ul>
          <p>Use cases: Gaming, IoT sensors, real-time metrics, chat typing indicators</p>
        </body>
      </html>
    `);
    
  } else if (req.url === '/api/stats') {
    // Return datagram statistics
    const session = req.session;
    const stats = session ? session.getDatagramStats() : null;
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      datagramsEnabled: session?.datagramsEnabled || false,
      stats: stats || { error: 'No active session' },
      sessionStats: session?.stats || null
    }, null, 2));
    
  } else if (req.url === '/datagram-test') {
    // Endpoint that sends datagrams
    const session = req.session;
    
    if (!session || !session.datagramsEnabled) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Datagrams not enabled' }));
      return;
    }
    
    // Send multiple test datagrams
    let sent = 0;
    let failed = 0;
    
    for (let i = 1; i <= 10; i++) {
      try {
        const message = JSON.stringify({
          sequence: i,
          message: `Test datagram #${i}`,
          timestamp: Date.now(),
          type: 'test'
        });
        
        session.sendDatagram(message);
        sent++;
        
        console.log(`📡 Sent datagram ${i}/10`);
        
      } catch (error) {
        failed++;
        console.warn(`⚠️  Failed to send datagram ${i}: ${error.message}`);
      }
    }
    
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      message: `Sent ${sent} datagrams, ${failed} failed`,
      sent,
      failed,
      stats: session.getDatagramStats()
    }));
    
  } else {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not Found');
  }
});

// Enhanced server event handling for datagrams
server.on('session', (session) => {
  console.log(`🔗 New session: ${session.id} (Datagrams: ${session.datagramsEnabled})`);
  
  if (session.datagramsEnabled) {
    // Set up datagram handling
    const unsubscribe = session.onDatagram((datagramEvent) => {
      console.log(`📥 Received datagram: ${datagramEvent.size} bytes`);
      
      try {
        const data = JSON.parse(datagramEvent.data.toString());
        console.log(`    Content: ${data.message || 'No message field'}`);
        console.log(`    Type: ${data.type || 'unknown'}, Seq: ${data.sequence || 'N/A'}`);
      } catch (error) {
        console.log(`    Raw: ${datagramEvent.data.toString().substring(0, 50)}...`);
      }
    });
    
    // Clean up on session close
    session.on('close', () => {
      unsubscribe();
    });
    
    // Listen for datagram events
    session.on('datagramSent', (event) => {
      console.log(`📤 Datagram sent: ${event.size} bytes`);
    });
    
    session.on('datagramError', (error) => {
      console.warn(`❌ Datagram error: ${error.message}`);
    });
    
    // Send periodic heartbeat datagrams (demonstration)
    const heartbeatInterval = setInterval(() => {
      if (session.state === 'connected' && session.datagramsEnabled) {
        try {
          const heartbeat = JSON.stringify({
            type: 'heartbeat',
            timestamp: Date.now(),
            sessionId: session.id
          });
          
          session.sendDatagram(heartbeat);
          console.log(`💗 Heartbeat sent to session ${session.id}`);
          
        } catch (error) {
          console.warn(`💔 Heartbeat failed: ${error.message}`);
        }
      } else {
        clearInterval(heartbeatInterval);
      }
    }, 5000); // Every 5 seconds
    
    // Clean up interval on session close
    session.on('close', () => {
      clearInterval(heartbeatInterval);
    });
  }
});

server.listen(8443, () => {
  console.log(`🌟 HTTP/3 Datagrams server running on port ${server.address().port}`);
  console.log('\n📖 Try these endpoints:');
  console.log('  • http://localhost:8443/ - Main page with info');
  console.log('  • http://localhost:8443/api/stats - Datagram statistics');
  console.log('  • http://localhost:8443/datagram-test - Send test datagrams');
  console.log('\nHeartbeats will be sent automatically every 5 seconds.\n');
  
  // Run client demo
  runClientDemo();
});

// Client demo to show datagram usage
async function runClientDemo() {
  console.log('🔌 Running client datagram demo...\n');
  
  try {
    // First, test with datagrams disabled (should fail)
    console.log('📝 Test 1: Request with datagrams disabled');
    
    const req1 = http3.request({
      hostname: 'localhost',
      port: 8443,
      path: '/api/stats',
      method: 'GET'
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        const stats = JSON.parse(data);
        console.log(`    Datagrams enabled: ${stats.datagramsEnabled}`);
        
        // Test with datagrams enabled
        testDatagramsEnabled();
      });
    });
    
    req1.end();
    
  } catch (error) {
    console.error('💥 Client demo error:', error);
  }
}

function testDatagramsEnabled() {
  console.log('\n📝 Test 2: Testing datagram functionality');
  
  // Create a session with datagrams enabled
  const session = http3.connect('https://localhost:8443', {
    settings: {
      h3Datagram: true,
      maxDatagramSize: 512,
      datagramRateLimit: 50
    }
  });
  
  // Set up datagram handling
  session.onDatagram((datagramEvent) => {
    console.log(`📥 Client received datagram: ${datagramEvent.size} bytes`);
    
    try {
      const data = JSON.parse(datagramEvent.data.toString());
      console.log(`    Server sent: ${data.type} at ${new Date(data.timestamp).toLocaleTimeString()}`);
    } catch (error) {
      console.log(`    Raw data: ${datagramEvent.data.toString()}`);
    }
  });
  
  session.on('connect', () => {
    console.log('🔗 Client session connected');
    
    // Send some test datagrams to server
    setTimeout(() => {
      try {
        for (let i = 1; i <= 5; i++) {
          const message = JSON.stringify({
            sequence: i,
            message: `Client test message ${i}`,
            timestamp: Date.now(),
            type: 'client-test'
          });
          
          session.sendDatagram(message);
          console.log(`📤 Client sent datagram ${i}/5`);
        }
        
        // Get final stats
        setTimeout(() => {
          console.log('\n📊 Final datagram statistics:');
          console.log(JSON.stringify(session.getDatagramStats(), null, 2));
          
          // Clean shutdown
          setTimeout(() => {
            session.close();
            server.close(() => {
              console.log('\n✅ Datagrams demo completed!');
            });
          }, 2000);
        }, 1000);
        
      } catch (error) {
        console.error('📛 Client datagram error:', error);
      }
    }, 500);
  });
  
  session.on('error', (error) => {
    console.error('📛 Session error:', error);
  });
}

// Handle graceful shutdown
process.on('SIGINT', () => {
  console.log('\n🔄 Shutting down gracefully...');
  server.close(() => {
    console.log('✅ Server closed');
    process.exit(0);
  });
});