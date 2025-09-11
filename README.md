# HTTP/3 for Node.js

A complete HTTP/3 implementation for Node.js using experimental QUIC support.

## Features

- **HTTP/3 Server**: Create HTTP/3 servers with familiar Node.js API
- **HTTP/3 Client**: Make HTTP/3 requests with Promise and callback support
- **Stream Multiplexing**: Handle multiple concurrent streams per connection
- **Priority Management**: HTTP/3 Extensible Prioritization Scheme (urgency 0-7, incremental flag)
- **Flow Control**: QUIC-based flow control with backpressure handling
- **Header Compression**: QPACK static table compression
- **Connection Migration**: Support for seamless network path changes
- **Server Push**: HTTP/3 server push capabilities
- **TDD Implementation**: Built with comprehensive test coverage

## Installation

```bash
npm install http3
```

## Requirements

- Node.js 18+ with `--experimental-quic` flag
- Self-signed certificates for HTTPS/QUIC (included for testing)

## Quick Start

### HTTP/3 Server

```javascript
import http3 from 'http3';
import { readFileSync } from 'fs';

const server = http3.createServer({
  cert: readFileSync('cert.pem'),
  key: readFileSync('key.pem'),
  settings: {
    maxHeaderListSize: 16384,
    maxTableCapacity: 4096,
    blockedStreams: 100
  }
}, (req, res) => {
  console.log(`${req.method} ${req.url} - HTTP/${req.httpVersion}`);
  
  res.setHeader('Content-Type', 'application/json');
  res.writeHead(200);
  res.end(JSON.stringify({
    message: 'Hello HTTP/3!',
    protocol: req.httpVersion,
    method: req.method,
    url: req.url
  }));
});

server.listen(8443, () => {
  console.log('HTTP/3 server listening on port 8443');
});
```

### HTTP/3 Client

```javascript
import http3 from 'http3';

// Simple GET request
const req = http3.request({
  hostname: 'localhost',
  port: 8443,
  path: '/api/data',
  method: 'GET',
  rejectUnauthorized: false // For self-signed certs
}, (res) => {
  console.log(`Status: ${res.statusCode}`);
  console.log(`Headers:`, res.headers);
  
  let data = '';
  res.on('data', chunk => data += chunk);
  res.on('end', () => {
    console.log('Response:', JSON.parse(data));
  });
});

req.end();

// Using session for multiple requests
const session = http3.connect('https://localhost:8443');

session.on('connect', () => {
  console.log('Session connected');
  
  const req = session.request({ path: '/api/users' });
  req.on('response', (res) => {
    // Handle response
  });
  req.end();
});
```

### Stream Prioritization

```javascript
// Set stream priority (urgency 0-7, incremental boolean)
stream.setPriority({ urgency: 0, incremental: false }); // High priority
stream.setPriority({ urgency: 7, incremental: true });  // Low priority

// Server-side priority scheduling
server.priorityScheduler.schedule(streams); // Returns streams sorted by priority
```

### Server Push

```javascript
// Server-side push
server.on('request', (req, res) => {
  // Push additional resources
  const pushStream = res.push('/css/styles.css', {
    'content-type': 'text/css'
  });
  
  pushStream.writeHead(200);
  pushStream.end('body { margin: 0; }');
  
  // Send main response
  res.end('<!DOCTYPE html><html>...</html>');
});
```

## API Reference

### http3.createServer(options[, requestListener])

Creates an HTTP/3 server.

**Options:**
- `cert` (Buffer|string): TLS certificate
- `key` (Buffer|string): TLS private key
- `settings` (Object): HTTP/3 settings
  - `maxHeaderListSize` (number): Maximum header list size
  - `maxTableCapacity` (number): QPACK table capacity
  - `blockedStreams` (number): Maximum blocked streams

### http3.request(options[, callback])

Makes an HTTP/3 request.

**Options:**
- `hostname` (string): Server hostname
- `port` (number): Server port
- `path` (string): Request path
- `method` (string): HTTP method
- `headers` (Object): Request headers
- `priority` (Object): Stream priority
  - `urgency` (number): 0-7 (0 = highest priority)
  - `incremental` (boolean): Incremental delivery flag

### http3.connect(authority[, options])

Connects to an HTTP/3 server and returns a session.

### Classes

- `HTTP3Server`: HTTP/3 server implementation
- `HTTP3Session`: Session management with multiplexing
- `HTTP3Stream`: Bidirectional stream with flow control
- `HTTP3ClientRequest`: Client request implementation
- `HTTP3ServerResponse`: Server response implementation
- `HTTP3IncomingMessage`: Incoming request/response wrapper

## Development

### Running Tests

```bash
# Install dependencies
npm install

# Run all tests
npm test

# Run specific test suites
npm run test:contract
npm run test:integration
npm run test:unit
```

### Examples

```bash
# Run demonstration
node --experimental-quic examples/simple_demo.js

# Start HTTP/3 server
node --experimental-quic examples/basic_server.js

# Test HTTP/3 client
node --experimental-quic examples/basic_client.js
```

### Test Coverage

The implementation includes comprehensive test suites:

- **Contract Tests**: API compatibility with Node.js HTTP
- **Integration Tests**: End-to-end HTTP/3 functionality
- **Unit Tests**: Individual component testing
- **Performance Tests**: Load and stress testing

## Architecture

### Components

1. **Models**: Core HTTP/3 entities (Server, Session, Stream, Request, Response)
2. **Services**: Protocol handling (QUIC integration, QPACK compression, prioritization)
3. **Integration**: QUIC transport layer integration
4. **Protocol**: HTTP/3 frame processing and state management

### HTTP/3 Features

- ✅ HTTP/3 over QUIC transport
- ✅ Stream multiplexing without head-of-line blocking
- ✅ Extensible prioritization scheme
- ✅ QPACK header compression (static table)
- ✅ Connection migration support
- ✅ Server push capabilities
- ✅ Flow control and backpressure
- ✅ Graceful error handling

## Status

This is a **prototype implementation** demonstrating HTTP/3 concepts and API design. 

**Production Readiness:**
- ❌ Requires full QUIC integration (Node.js experimental feature)
- ❌ Needs comprehensive security review
- ❌ Performance optimization required
- ❌ Full QPACK dynamic table implementation
- ✅ Complete API surface area
- ✅ Comprehensive test coverage
- ✅ HTTP/3 protocol compliance structure

## Contributing

1. Fork the repository
2. Create a feature branch
3. Add tests for new functionality
4. Ensure all tests pass: `npm test`
5. Submit a pull request

## License

MIT License - see LICENSE file for details.

## References

- [RFC 9114: HTTP/3](https://tools.ietf.org/rfc/rfc9114.txt)
- [RFC 9000: QUIC Transport Protocol](https://tools.ietf.org/rfc/rfc9000.txt)
- [RFC 9204: QPACK Header Compression](https://tools.ietf.org/rfc/rfc9204.txt)
- [Node.js QUIC Documentation](https://nodejs.org/api/quic.html)