# HTTP/3 Module Quickstart Guide

**Target**: Node.js developers migrating from http/http2 modules  
**Prerequisites**: Node.js 18+ with `--experimental-quic` flag  
**Test Scenarios**: Validation scenarios from user stories

## Quick Start: Basic HTTP/3 Server

### 1. Import and Create Server (5 minutes)
```javascript
import * as http3 from './src/lib/http3.js';
import fs from 'fs';

// Create HTTP/3 server (similar to http.createServer)
const server = http3.createServer({
  cert: fs.readFileSync('server.crt'),
  key: fs.readFileSync('server.key')
});

// Handle requests (familiar API)
server.on('request', (req, res) => {
  console.log(`${req.method} ${req.url}`);
  
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Hello HTTP/3 World!');
});

// Start listening
server.listen(8443, () => {
  console.log('HTTP/3 server listening on port 8443');
});
```

### 2. Test Basic Functionality
```bash
# Start server with QUIC support
node --experimental-quic server.js

# Test with curl (if HTTP/3 support available)
curl --http3 https://localhost:8443/

# Expected output: "Hello HTTP/3 World!"
```

## Quick Start: HTTP/3 Client

### 1. Simple GET Request
```javascript
import * as http3 from './src/lib/http3.js';

// Make HTTP/3 request (similar to http.request)
const req = http3.request('https://localhost:8443/', {
  method: 'GET'
});

req.on('response', (res) => {
  console.log('Status:', res.statusCode);
  console.log('Headers:', res.headers);
  
  res.on('data', (chunk) => {
    console.log('Body:', chunk.toString());
  });
});

req.on('error', (err) => {
  console.error('Request error:', err);
});

req.end();
```

### 2. POST Request with Body
```javascript
import * as http3 from './src/lib/http3.js';

const postData = JSON.stringify({ message: 'Hello HTTP/3' });

const req = http3.request('https://localhost:8443/api', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Content-Length': Buffer.byteLength(postData)
  }
});

req.on('response', (res) => {
  let body = '';
  res.on('data', chunk => body += chunk);
  res.on('end', () => {
    console.log('Response:', body);
  });
});

req.write(postData);
req.end();
```

## HTTP/3 Specific Features

### 1. Stream Prioritization
```javascript
// Server: Set response priority
server.on('request', (req, res) => {
  // High priority for critical API endpoints
  if (req.url.startsWith('/api/critical')) {
    res.setPriority(0); // urgency 0 = highest priority
  }
  
  // Low priority for static assets
  if (req.url.startsWith('/assets/')) {
    res.setPriority(7, true); // urgency 7, incremental delivery
  }
  
  res.end('Response with priority');
});

// Client: Set request priority  
const req = http3.request('https://localhost:8443/api/critical', {
  priority: { urgency: 1, incremental: false }
});
```

### 2. Server Push
```javascript
server.on('request', (req, res) => {
  if (req.url === '/') {
    // Push critical CSS
    const pushStream = res.push('/styles/critical.css', {
      'content-type': 'text/css'
    });
    
    pushStream.end('body { font-family: Arial; }');
    
    // Send main response
    res.end('<html><head><link rel="stylesheet" href="/styles/critical.css"></head></html>');
  }
});

// Client: Handle server push
req.on('response', (res) => {
  res.on('push', (pushStream, headers) => {
    console.log('Received push for:', headers[':path']);
    
    pushStream.on('data', (chunk) => {
      console.log('Push data:', chunk.toString());
    });
  });
});
```

### 3. Connection Migration
```javascript
// Client: Handle connection migration
const session = await http3.connect('https://localhost:8443');

session.on('migrate', (event) => {
  console.log('Connection migrated:', event);
  console.log('From:', event.oldEndpoint);
  console.log('To:', event.newEndpoint);
});

// Manually trigger migration (e.g., network change)
session.migrate({
  address: '192.168.1.100',
  port: 8443
}).then(() => {
  console.log('Migration successful');
}).catch((err) => {
  console.error('Migration failed:', err);
});
```

## User Story Validation Scenarios

### Scenario 1: API Compatibility Migration
**User Story**: Developer switches from `http` module to `http3` with minimal changes

**Test Steps**:
1. Create HTTP server using `http.createServer()`
2. Replace `import * as http` with `import * as http3`
3. Add TLS certificates to options
4. Verify same request/response handling works
5. Confirm all events ('request', 'connection', 'close') still fire

**Success Criteria**:
- No API changes required beyond TLS configuration
- All existing middleware continues working
- Performance improves (lower latency, better multiplexing)

### Scenario 2: HTTP/3 Performance Benefits
**User Story**: Application gains HTTP/3 performance benefits

**Test Steps**:
1. Start HTTP/3 server and client
2. Make 10 concurrent requests
3. Measure connection establishment time
4. Test connection migration during requests
5. Verify multiplexing works without head-of-line blocking

**Success Criteria**:
- 0-RTT connection resumption for repeat clients
- Multiple requests share single QUIC connection
- Connection migration completes without dropping requests
- No head-of-line blocking between streams

### Scenario 3: HTTP/3 Enhanced Features
**User Story**: Developer uses HTTP/3-specific enhancements

**Test Steps**:
1. Configure stream prioritization on server responses
2. Implement server push for critical resources
3. Test connection migration scenarios
4. Verify QPACK header compression

**Success Criteria**:
- High priority streams complete before low priority
- Server push reduces page load time
- Connection migration handles network changes
- Headers compressed using QPACK algorithm

### Scenario 4: Error Handling and Fallback
**User Story**: Graceful handling when HTTP/3 not available

**Test Steps**:
1. Attempt HTTP/3 connection to server without QUIC
2. Handle QUIC transport errors
3. Test HTTP/3 protocol errors
4. Verify error events propagate correctly

**Success Criteria**:
- Clear error messages for QUIC unavailability
- HTTP/3 errors distinguish from HTTP/2 errors  
- Application can implement fallback strategy
- No unhandled promise rejections

## Testing Commands

### Development Testing
```bash
# Run with experimental QUIC support
node --experimental-quic test-server.js

# Run client tests
node --experimental-quic test-client.js

# Run integration tests
npm test -- --experimental-quic
```

### Certificate Generation (for testing)
```bash
# Generate self-signed certificates
openssl req -x509 -newkey rsa:2048 -nodes \
  -keyout server.key -out server.crt \
  -days 365 -subj "/CN=localhost"
```

### Performance Validation
```bash
# Load test with multiple concurrent requests
node --experimental-quic load-test.js --connections=10 --requests=100

# Connection migration test  
node --experimental-quic migration-test.js --interface-changes=3

# Priority validation
node --experimental-quic priority-test.js --high-priority=5 --low-priority=5
```

## Common Issues and Solutions

### Issue: "Experimental feature requires flag"
**Solution**: Always run with `--experimental-quic` flag

### Issue: "QUIC not supported"
**Solution**: Verify Node.js 18+ and OpenSSL compatibility

### Issue: "Connection refused"  
**Solution**: Check TLS certificate configuration and port availability

### Issue: "Stream reset errors"
**Solution**: Review HTTP/3 header format and stream lifecycle management

## Next Steps

After completing quickstart:
1. Review `/contracts/` for full API reference
2. Explore `/src/` implementation details  
3. Run comprehensive test suite in `/tests/`
4. Read performance optimization guides
5. Implement production-ready error handling