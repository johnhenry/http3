# HTTP/3 for Node.js - API Documentation

> Version: 1.0.0
> Protocol: HTTP/3 (RFC 9114)
> Transport: QUIC (RFC 9000)
> Compression: QPACK (RFC 9204)

## Table of Contents

- [Installation](#installation)
- [Quick Start](#quick-start)
- [Core API](#core-api)
  - [Server API](#server-api)
  - [Client API](#client-api)
  - [Session Management](#session-management)
- [HTTP/3 Specific Features](#http3-specific-features)
- [Advanced Features](#advanced-features)
- [Models & Classes](#models--classes)
- [Services](#services)
- [Error Handling](#error-handling)
- [Performance & Tuning](#performance--tuning)
- [Migration Guide](#migration-guide)

## Installation

```bash
npm install http3
```

**Requirements:**
- Node.js 18+ with experimental QUIC support
- Run with `--experimental-quic` flag

```bash
node --experimental-quic your-app.js
```

## Quick Start

### Basic HTTP/3 Server

```javascript
import http3 from 'http3';

const server = http3.createServer({
  key: fs.readFileSync('server.key'),
  cert: fs.readFileSync('server.cert')
}, (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('Hello HTTP/3!');
});

server.listen(8443, () => {
  console.log('HTTP/3 server running on https://localhost:8443');
});
```

### Basic HTTP/3 Client

```javascript
import http3 from 'http3';

const req = http3.request({
  hostname: 'localhost',
  port: 8443,
  path: '/',
  method: 'GET',
  rejectUnauthorized: false  // For self-signed certificates
}, (res) => {
  console.log(`Status: ${res.statusCode}`);
  res.on('data', chunk => process.stdout.write(chunk));
});

req.end();
```

## Core API

### Server API

#### `http3.createServer([options], [requestListener])`

Creates an HTTP/3 server that listens for incoming connections.

**Parameters:**
- `options` (Object): Server configuration options
- `requestListener` (Function): Request handler function

**Options:**
```javascript
{
  // TLS Certificate (required)
  key: Buffer | String,           // Private key
  cert: Buffer | String,          // Certificate
  ca: Buffer | String,            // Certificate Authority

  // HTTP/3 Settings
  settings: {
    maxHeaderListSize: 16384,     // Maximum header size
    enablePush: true,             // Enable server push
    maxConcurrentStreams: 100,    // Max concurrent streams
    initialWindowSize: 65536,     // Initial flow control window
    maxFrameSize: 16384          // Maximum frame size
  },

  // QUIC Options
  maxConnections: 1000,           // Maximum connections
  maxStreamsPerConnection: 100,   // Max streams per connection
  idleTimeout: 30000,            // Connection idle timeout (ms)

  // Advanced Options
  enableDatagrams: false,         // Enable QUIC datagrams
  datagramRateLimit: 100,        // Datagrams per second
  compressionLevel: 6,           // QPACK compression level
  priorityEnabled: true          // Enable stream priority
}
```

**Returns:** `HTTP3Server` instance

**Example:**
```javascript
const server = http3.createServer({
  key: fs.readFileSync('server.key'),
  cert: fs.readFileSync('server.cert'),
  settings: {
    maxConcurrentStreams: 200,
    enablePush: true
  }
}, (req, res) => {
  // Handle request
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ message: 'Hello HTTP/3!' }));
});

server.listen(8443, '0.0.0.0', () => {
  console.log('Server listening on port 8443');
});
```

#### HTTP3Server Methods

##### `server.listen(port[, hostname][, callback])`

Start listening for connections.

```javascript
server.listen(8443, 'localhost', () => {
  console.log('Server started');
});
```

##### `server.close([callback])`

Stop accepting new connections and close existing ones.

```javascript
server.close(() => {
  console.log('Server closed');
});
```

##### `server.address()`

Get server address information.

```javascript
const addr = server.address();
console.log(`Server running on ${addr.address}:${addr.port}`);
```

#### HTTP3Server Events

```javascript
server.on('request', (req, res) => {
  // Handle HTTP request
});

server.on('session', (session) => {
  // New HTTP/3 session established
  console.log(`New session: ${session.id}`);
});

server.on('stream', (stream, session) => {
  // New stream created
  console.log(`New stream: ${stream.id}`);
});

server.on('listening', () => {
  console.log('Server is listening');
});

server.on('close', () => {
  console.log('Server closed');
});

server.on('error', (error) => {
  console.error('Server error:', error);
});
```

### Client API

#### `http3.request(options[, callback])`

Make an HTTP/3 request.

**Parameters:**
- `options` (String | Object): URL string or options object
- `callback` (Function): Response callback

**Options:**
```javascript
{
  // Connection
  hostname: 'localhost',          // Target hostname
  port: 8443,                    // Target port
  path: '/',                     // Request path
  method: 'GET',                 // HTTP method

  // Headers
  headers: {                     // Request headers
    'User-Agent': 'Node.js HTTP/3'
  },

  // HTTP/3 Specific
  priority: {                    // Stream priority
    urgency: 3,                  // Urgency level (0-7)
    incremental: true            // Incremental flag
  },

  // TLS Options
  rejectUnauthorized: true,      // Reject invalid certificates
  ca: Buffer | String,           // Certificate Authority

  // Advanced Options
  timeout: 0,                    // Request timeout (ms)
  pushHandler: (pushStream) => {  // Server push handler
    // Handle push promise
  }
}
```

**Returns:** `HTTP3ClientRequest` instance

**Example:**
```javascript
const req = http3.request({
  hostname: 'example.com',
  port: 443,
  path: '/api/data',
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': 'Bearer token123'
  },
  priority: {
    urgency: 1,  // High priority
    incremental: false
  }
}, (res) => {
  console.log(`Status: ${res.statusCode}`);
  console.log('Headers:', res.headers);

  let data = '';
  res.on('data', chunk => data += chunk);
  res.on('end', () => {
    console.log('Response:', JSON.parse(data));
  });
});

// Send request body
req.write(JSON.stringify({ message: 'Hello' }));
req.end();
```

#### `http3.get(url[, options][, callback])`

Convenience method for GET requests.

```javascript
http3.get('https://api.example.com/users', (res) => {
  let data = '';
  res.on('data', chunk => data += chunk);
  res.on('end', () => console.log('Users:', JSON.parse(data)));
});

// With options
http3.get('https://api.example.com/users', {
  headers: { 'Authorization': 'Bearer token' }
}, callback);
```

#### `http3.connect(authority[, options])`

Establish a persistent HTTP/3 session for multiple requests.

**Parameters:**
- `authority` (String): Target authority (hostname:port)
- `options` (Object): Connection options

**Returns:** `HTTP3Session` instance

**Example:**
```javascript
const session = http3.connect('https://api.example.com:443', {
  rejectUnauthorized: false,
  settings: {
    maxConcurrentStreams: 50,
    enablePush: true
  }
});

session.on('connect', () => {
  console.log('Session established');

  // Make multiple requests on same session
  const req1 = session.request({ path: '/api/users' });
  const req2 = session.request({ path: '/api/posts' });
  const req3 = session.request({ path: '/api/comments' });
});

session.on('error', (error) => {
  console.error('Session error:', error);
});
```

### Session Management

#### HTTP3Session Methods

##### `session.request(headers[, options])`

Create a new request stream on the session.

```javascript
const req = session.request({
  ':method': 'GET',
  ':path': '/api/data',
  ':scheme': 'https',
  ':authority': 'api.example.com',
  'authorization': 'Bearer token'
}, {
  priority: { urgency: 2, incremental: true }
});
```

##### `session.ping([callback])`

Send a ping frame to test connection.

```javascript
session.ping((err, duration, payload) => {
  if (err) {
    console.error('Ping failed:', err);
  } else {
    console.log(`Ping: ${duration}ms`);
  }
});
```

##### `session.close([callback])`

Gracefully close the session.

```javascript
session.close(() => {
  console.log('Session closed');
});
```

##### `session.updateSettings(settings)`

Update HTTP/3 settings for the session.

```javascript
session.updateSettings({
  maxConcurrentStreams: 200,
  maxHeaderListSize: 32768
});
```

#### HTTP3Session Events

```javascript
session.on('connect', () => {
  console.log('Session connected');
});

session.on('close', () => {
  console.log('Session closed');
});

session.on('error', (error) => {
  console.error('Session error:', error);
});

session.on('timeout', () => {
  console.log('Session timeout');
});

session.on('goaway', (errorCode, lastStreamId, reason) => {
  console.log('GOAWAY received:', { errorCode, lastStreamId, reason });
});

session.on('push', (pushStream) => {
  console.log('Server push:', pushStream.path);
  // Handle server push
});
```

## HTTP/3 Specific Features

### Stream Priority

HTTP/3 uses the Extensible Prioritization Scheme (RFC 9218):

```javascript
// Set stream priority
const req = http3.request({
  hostname: 'example.com',
  path: '/critical-resource',
  priority: {
    urgency: 0,        // 0 = highest, 7 = lowest
    incremental: false // Non-incremental (atomic) resource
  }
});

// Update priority after creation
req.setPriority({ urgency: 1, incremental: true });
```

**Urgency Levels:**
- `0` - Highest priority (critical resources)
- `1-2` - High priority (important resources)
- `3` - Default priority (normal resources)
- `4-5` - Low priority (less important resources)
- `6-7` - Lowest priority (background tasks)

**Incremental Flag:**
- `false` - Non-incremental (load completely before displaying)
- `true` - Incremental (can be displayed progressively)

### Server Push

Server push allows the server to proactively send resources to the client:

#### Server Side

```javascript
const server = http3.createServer({
  settings: { enablePush: true }
}, (req, res) => {
  if (req.url === '/') {
    // Push CSS and JS files
    const pushCSS = res.push({
      ':method': 'GET',
      ':path': '/style.css',
      ':scheme': 'https',
      ':authority': req.headers[':authority']
    });

    pushCSS.writeHead(200, { 'Content-Type': 'text/css' });
    pushCSS.end('body { margin: 0; }');

    // Send main response
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<html><link rel="stylesheet" href="/style.css"></html>');
  }
});
```

#### Client Side

```javascript
const req = http3.request({
  hostname: 'example.com',
  path: '/',
  pushHandler: (pushStream) => {
    console.log('Push promise for:', pushStream.path);

    // Accept the push
    pushStream.on('response', (headers) => {
      console.log('Push response:', headers);
    });

    // Or reject the push
    // pushStream.cancel();
  }
});
```

### Connection Migration

HTTP/3 supports seamless connection migration when network conditions change:

```javascript
const session = http3.connect('https://mobile-api.example.com');

session.on('migration', (event) => {
  console.log('Connection migrated:', {
    oldAddress: event.oldAddress,
    newAddress: event.newAddress,
    reason: event.reason
  });
});

// Manually trigger migration (if needed)
session.migrate({
  address: '192.168.1.100',
  port: 8443
});
```

### QUIC Datagrams

Send unreliable, low-latency messages:

#### Server Side

```javascript
const server = http3.createServer({
  enableDatagrams: true,
  datagramRateLimit: 1000  // Max 1000 datagrams/sec
}, (req, res) => {
  const session = res.session;

  // Send datagram
  const data = Buffer.from('Real-time update');
  session.sendDatagram(data);

  // Listen for datagrams
  session.on('datagram', (data) => {
    console.log('Received datagram:', data.toString());
  });
});
```

#### Client Side

```javascript
const session = http3.connect('https://realtime.example.com');

session.on('connect', () => {
  // Send datagram
  const gameState = Buffer.from(JSON.stringify({
    player: 'user123',
    position: { x: 100, y: 200 }
  }));

  session.sendDatagram(gameState);
});

session.on('datagram', (data) => {
  const update = JSON.parse(data.toString());
  console.log('Game update:', update);
});
```

### QPACK Header Compression

Configure header compression for better performance:

```javascript
const server = http3.createServer({
  settings: {
    maxTableCapacity: 4096,      // QPACK dynamic table size
    enableDynamicTable: true,    // Enable dynamic compression
    compressionLevel: 6          // Compression level (1-9)
  }
});

// Get compression statistics
server.on('request', (req, res) => {
  const stats = req.session.getCompressionStats();
  console.log('Compression ratio:', stats.ratio);
});
```

## Advanced Features

### Modern Fetch API

HTTP/3 includes a modern fetch API compatible with web standards:

```javascript
import { fetch, HTTP3Request, HTTP3Response, HTTP3Headers } from 'http3';

// Simple fetch
const response = await fetch('https://api.example.com/data');
const data = await response.json();

// Advanced fetch with options
const response = await fetch('https://api.example.com/upload', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': 'Bearer token123'
  },
  body: JSON.stringify({ message: 'Hello' }),
  priority: { urgency: 1, incremental: false },
  signal: abortController.signal  // AbortController support
});

// Using HTTP3Request for more control
const request = new HTTP3Request('https://api.example.com/stream', {
  method: 'POST',
  headers: new HTTP3Headers({
    'Content-Type': 'text/plain'
  }),
  body: 'Streaming data...',
  trailers: new HTTP3Headers({
    'X-Checksum': 'abc123'
  })
});

const response = await fetch(request);

// Handle trailers
response.trailers.then(trailers => {
  console.log('Response trailers:', trailers);
});

// Clone request/response for multiple uses
const clonedRequest = request.clone();
const clonedResponse = response.clone();
```

### Web Streams API

Complete support for modern streaming APIs with HTTP/3 integration:

```javascript
import { ReadableStream, WritableStream, TransformStream, StreamUtils } from 'http3';

// Create readable stream
const readable = new ReadableStream({
  start(controller) {
    controller.enqueue('chunk 1');
    controller.enqueue('chunk 2');
    controller.close();
  }
});

// Transform stream for data processing
const transformer = new TransformStream({
  transform(chunk, controller) {
    // Process chunk (e.g., uppercase conversion)
    const processed = chunk.toString().toUpperCase();
    controller.enqueue(processed);
  },
  flush(controller) {
    // Final processing
    controller.enqueue('[END]');
  }
});

// Create writable stream
const writable = new WritableStream({
  write(chunk) {
    console.log('Processed:', chunk);
  },
  close() {
    console.log('Stream completed');
  }
});

// Pipe streams together
readable
  .pipeThrough(transformer)
  .pipeTo(writable);

// Convert between Node.js and Web Streams
const nodeReadable = fs.createReadStream('input.txt');
const webReadable = ReadableStream.fromNodeReadable(nodeReadable);

const nodeWritable = fs.createWriteStream('output.txt');
const webWritable = WritableStream.fromNodeWritable(nodeWritable);

// Bridge between stream types
await StreamUtils.pipeWebToNode(webReadable, nodeWritable);

// Tee streams for multiple consumers
const [stream1, stream2] = readable.tee();
stream1.pipeTo(writable1);
stream2.pipeTo(writable2);
```

### AbortController

Cancel requests using standard AbortController:

```javascript
import { fetch, AbortController } from 'http3';

const controller = new AbortController();
const signal = controller.signal;

// Cancel request after 5 seconds
setTimeout(() => controller.abort(), 5000);

try {
  const response = await fetch('https://slow-api.example.com/data', {
    signal
  });
  const data = await response.text();
} catch (error) {
  if (error.name === 'AbortError') {
    console.log('Request was cancelled');
  }
}
```

## Models & Classes

### HTTP3Server

HTTP/3 server implementation.

```javascript
import { HTTP3Server } from 'http3';

const server = new HTTP3Server({
  key: serverKey,
  cert: serverCert
});

// Server methods
server.listen(port, hostname, callback);
server.close(callback);
server.address();
server.getConnections(callback);

// Server properties
server.listening;      // Boolean: is server listening
server.connections;    // Number: active connections
server.maxConnections; // Number: max allowed connections
```

### HTTP3ClientRequest

Client request stream.

```javascript
// Create request
const req = http3.request(options);

// Request methods
req.write(chunk);           // Write data
req.end([data], [encoding], [callback]);  // End request
req.abort();               // Abort request
req.setTimeout(timeout);    // Set timeout
req.setHeader(name, value); // Set header
req.removeHeader(name);     // Remove header
req.setPriority(priority);  // Set stream priority

// Request properties
req.method;        // HTTP method
req.path;          // Request path
req.headers;       // Request headers
req.aborted;       // Boolean: is aborted
req.connection;    // Underlying connection
req.socket;        // Underlying socket
```

### HTTP3ServerResponse

Server response stream.

```javascript
// In request handler
app.use((req, res) => {
  // Response methods
  res.writeHead(statusCode, [statusMessage], [headers]);
  res.write(chunk, [encoding], [callback]);
  res.end([data], [encoding], [callback]);
  res.setHeader(name, value);
  res.removeHeader(name);
  res.getHeader(name);
  res.addTrailers(headers);

  // HTTP/3 specific
  res.push(headers);         // Create server push
  res.setPriority(priority); // Set response priority

  // Response properties
  res.statusCode;    // HTTP status code
  res.statusMessage; // HTTP status message
  res.headersSent;   // Boolean: headers sent
  res.finished;      // Boolean: response finished
});
```

### HTTP3IncomingMessage

Incoming message (request on server, response on client).

```javascript
// Common properties and methods
message.httpVersion;    // '3.0'
message.headers;        // Headers object
message.rawHeaders;     // Raw headers array
message.method;         // HTTP method (requests only)
message.url;           // Request URL (requests only)
message.statusCode;    // Status code (responses only)
message.statusMessage; // Status message (responses only)
message.socket;        // Underlying socket
message.connection;    // Underlying connection

// Stream interface
message.readable;      // Boolean: is readable
message.readableEnded; // Boolean: stream ended
message.pause();       // Pause stream
message.resume();      // Resume stream
message.pipe(dest);    // Pipe to destination
message.read([size]); // Read data

// Events
message.on('data', (chunk) => {});
message.on('end', () => {});
message.on('error', (error) => {});
```

## Services

### QuicIntegrationService

QUIC protocol integration and capabilities detection.

```javascript
import { QuicIntegrationService } from 'http3';

const quicService = new QuicIntegrationService();

// Check QUIC support
const isSupported = quicService.isSupported();
console.log('QUIC supported:', isSupported);

// Get capabilities
const capabilities = quicService.getCapabilities();
console.log('QUIC capabilities:', capabilities);
```

### StreamMultiplexerService

Manages multiple streams within a session.

```javascript
import { StreamMultiplexerService } from 'http3';

const multiplexer = new StreamMultiplexerService({
  maxStreams: 100,
  timeout: 30000
});

// Create stream
const stream = multiplexer.createStream(sessionId, options);

// Get stream
const stream = multiplexer.getStream(streamId);

// Get all streams
const streams = multiplexer.getStreams();

// Remove stream
multiplexer.removeStream(streamId);
```

### PriorityManagerService

Manages stream priorities and scheduling.

```javascript
import { PriorityManagerService } from 'http3';

const priorityManager = new PriorityManagerService();

// Set stream priority
priorityManager.setPriority(streamId, {
  urgency: 2,
  incremental: true
});

// Get stream priority
const priority = priorityManager.getPriority(streamId);

// Schedule streams
const scheduledStreams = priorityManager.schedule(streams);
```

### QPACKCompressionService

QPACK header compression and decompression.

```javascript
import { QPACKCompressionService } from 'http3';

const qpack = new QPACKCompressionService({
  maxTableCapacity: 4096,
  enableDynamicTable: true
});

// Compress headers
const compressed = qpack.compress(headers, streamId);

// Decompress headers
const decompressed = qpack.decompress(compressed, streamId);

// Get statistics
const stats = qpack.getStats();
console.log('Compression ratio:', stats.compressionRatio);
```

### HTTP3ControlStreamService

Manages HTTP/3 control stream for settings and control frames.

```javascript
import { HTTP3ControlStreamService } from 'http3';

const controlStream = new HTTP3ControlStreamService({
  isServer: true
});

// Send GOAWAY frame
controlStream.sendGoAway(lastStreamId, errorCode);

// Update settings
controlStream.updateSettings({
  maxConcurrentStreams: 200,
  enablePush: false
});

// Get statistics
const stats = controlStream.getStats();
```

### HTTP3ServerPushService

Manages HTTP/3 server push functionality.

```javascript
import { HTTP3ServerPushService } from 'http3';

const pushService = new HTTP3ServerPushService({
  maxPushPromises: 100,
  pushEnabled: true
});

// Create push promise
const pushPromise = pushService.createPushPromise(stream, headers);

// Handle push stream
pushPromise.on('stream', (pushStream) => {
  pushStream.writeHead(200, { 'Content-Type': 'text/css' });
  pushStream.end('body { margin: 0; }');
});

// Cancel push promise
pushPromise.cancel();
```

### HTTP3ConnectionMigrationService

Handles connection migration and path validation.

```javascript
import { HTTP3ConnectionMigrationService } from 'http3';

const migration = new HTTP3ConnectionMigrationService({
  migrationEnabled: true,
  validateNewPaths: true
});

// Add available path
const pathId = migration.addAvailablePath({
  address: '192.168.1.100',
  port: 8443
}, {
  address: '203.0.113.1',
  port: 443
});

// Migrate connection
migration.migrateConnection(newLocalAddress, newRemoteAddress)
  .then(() => console.log('Migration successful'))
  .catch(err => console.error('Migration failed:', err));

// Listen for migration events
migration.on('migrationCompleted', (newPath, oldPath) => {
  console.log('Connection migrated:', { newPath, oldPath });
});
```

### HTTP3GoAwayService

Manages graceful connection termination.

```javascript
import { HTTP3GoAwayService } from 'http3';

const goaway = new HTTP3GoAwayService({
  isServer: true,
  shutdownTimeout: 10000
});

// Send GOAWAY frame
goaway.sendGoAway('graceful_shutdown')
  .then(() => console.log('GOAWAY sent'))
  .catch(err => console.error('GOAWAY failed:', err));

// Handle incoming GOAWAY
goaway.on('goAwayReceived', ({ streamId, errorCode }) => {
  console.log('Received GOAWAY:', { streamId, errorCode });
});

// Monitor shutdown progress
goaway.on('shutdownStarted', ({ activeStreams }) => {
  console.log(`Shutdown started with ${activeStreams} active streams`);
});
```

### HTTP3DatagramService

Manages QUIC datagrams for unreliable messaging (RFC 9221).

```javascript
import { HTTP3DatagramService } from 'http3';

const datagramService = new HTTP3DatagramService({
  enabled: true,
  rateLimit: 1000,  // Max 1000 datagrams/second
  maxSize: 1200     // Max datagram size in bytes
});

// Send datagram
const data = Buffer.from('Real-time game update');
datagramService.send(sessionId, data);

// Listen for datagrams
datagramService.on('datagram', (sessionId, data) => {
  console.log('Received datagram:', data.toString());
});

// Monitor rate limiting
datagramService.on('rateLimited', (sessionId, droppedCount) => {
  console.log(`Dropped ${droppedCount} datagrams for rate limiting`);
});
```

### HTTP3SessionService

Manages HTTP/3 sessions with multiplexing and state tracking.

```javascript
import { HTTP3SessionService } from 'http3';

const sessionService = new HTTP3SessionService({
  maxSessionsPerOrigin: 6,
  sessionTimeout: 30000,
  enableMultiplexing: true
});

// Create or get session
const session = sessionService.getSession(origin, options);

// Monitor session events
session.on('streamCreated', (stream) => {
  console.log('New stream:', stream.id);
});

session.on('streamClosed', (streamId) => {
  console.log('Stream closed:', streamId);
});

// Get session statistics
const stats = session.getStats();
console.log('Session stats:', {
  streamsCreated: stats.streamsCreated,
  bytesTransferred: stats.bytesTransferred,
  rtt: stats.rtt
});
```

## Error Handling

### HTTP/3 Error Codes

```javascript
import { constants } from 'http3';

const {
  HTTP3_NO_ERROR,
  HTTP3_GENERAL_PROTOCOL_ERROR,
  HTTP3_INTERNAL_ERROR,
  HTTP3_STREAM_CREATION_ERROR,
  HTTP3_CLOSED_CRITICAL_STREAM,
  HTTP3_FRAME_UNEXPECTED,
  HTTP3_FRAME_ERROR,
  HTTP3_EXCESSIVE_LOAD,
  HTTP3_ID_ERROR,
  HTTP3_SETTINGS_ERROR,
  HTTP3_MISSING_SETTINGS,
  HTTP3_REQUEST_REJECTED,
  HTTP3_REQUEST_CANCELLED,
  HTTP3_REQUEST_INCOMPLETE,
  HTTP3_MESSAGE_ERROR,
  HTTP3_CONNECT_ERROR,
  HTTP3_VERSION_FALLBACK
} = constants;
```

### Error Event Handling

```javascript
// Server error handling
server.on('error', (error) => {
  console.error('Server error:', error.code, error.message);

  switch (error.code) {
    case 'HTTP3_EXCESSIVE_LOAD':
      // Handle server overload
      break;
    case 'HTTP3_SETTINGS_ERROR':
      // Handle settings error
      break;
    default:
      console.error('Unhandled error:', error);
  }
});

// Session error handling
session.on('error', (error) => {
  console.error('Session error:', error);

  // Attempt recovery or close session
  if (error.recoverable) {
    session.recover();
  } else {
    session.close();
  }
});

// Request error handling
req.on('error', (error) => {
  if (error.code === 'HTTP3_REQUEST_CANCELLED') {
    console.log('Request was cancelled');
  } else {
    console.error('Request error:', error);
  }
});
```

### Common Error Scenarios

```javascript
// Connection timeout
const req = http3.request({
  hostname: 'example.com',
  timeout: 5000
});

req.on('timeout', () => {
  console.log('Request timed out');
  req.abort();
});

// Certificate errors
const req = http3.request({
  hostname: 'badssl.example.com',
  rejectUnauthorized: true
});

req.on('error', (error) => {
  if (error.code === 'CERT_UNTRUSTED') {
    console.log('Certificate not trusted');
  }
});

// Network errors
session.on('error', (error) => {
  if (error.code === 'ECONNREFUSED') {
    console.log('Connection refused - server may be down');
  } else if (error.code === 'ENOTFOUND') {
    console.log('Host not found');
  }
});
```

## Performance & Tuning

### Connection Pooling

```javascript
import { HTTP3ConnectionPoolService } from 'http3';

const pool = new HTTP3ConnectionPoolService({
  maxConnections: 50,          // Max connections per host
  maxConnectionsTotal: 200,    // Max total connections
  keepAlive: true,            // Keep connections alive
  keepAliveMsecs: 1000,       // Keep alive interval
  timeout: 30000,             // Connection timeout
  freeSocketTimeout: 15000    // Free socket timeout
});

// Use pool for requests
const req = http3.request({
  hostname: 'api.example.com',
  agent: pool
});
```

### Memory Management

```javascript
// Configure buffer sizes
const server = http3.createServer({
  settings: {
    initialWindowSize: 1048576,    // 1MB initial window
    maxFrameSize: 32768,          // 32KB max frame size
    maxHeaderListSize: 32768      // 32KB max header size
  }
});

// Monitor memory usage
server.on('connection', (session) => {
  session.on('stream', (stream) => {
    stream.on('data', (chunk) => {
      // Process chunks immediately to avoid buffering
      processChunk(chunk);
    });
  });
});
```

### Performance Monitoring

```javascript
// Monitor connection statistics
session.on('connect', () => {
  setInterval(() => {
    const stats = session.getStats();
    console.log('Session stats:', {
      bytesRead: stats.bytesRead,
      bytesWritten: stats.bytesWritten,
      streamsCreated: stats.streamsCreated,
      rtt: stats.rtt
    });
  }, 10000);
});

// Monitor server performance
server.on('request', (req, res) => {
  const start = process.hrtime.bigint();

  res.on('finish', () => {
    const duration = Number(process.hrtime.bigint() - start) / 1e6;
    console.log(`Request completed in ${duration}ms`);
  });
});
```

## Migration Guide

### From HTTP/2 to HTTP/3

#### Basic Server Migration

```javascript
// HTTP/2 (before)
import http2 from 'http2';
const server = http2.createSecureServer(options, handler);

// HTTP/3 (after)
import http3 from 'http3';
const server = http3.createServer(options, handler);
```

#### Client Request Migration

```javascript
// HTTP/2 (before)
import http2 from 'http2';
const client = http2.connect('https://example.com');
const req = client.request({ ':path': '/' });

// HTTP/3 (after)
import http3 from 'http3';
const session = http3.connect('https://example.com');
const req = session.request({ ':path': '/' });
```

### Key Differences from HTTP/2

1. **Connection Migration**: HTTP/3 supports seamless network transitions
2. **Stream IDs**: Different numbering scheme
3. **Priority**: New extensible priority scheme
4. **Datagrams**: Support for unreliable messages
5. **Error Codes**: HTTP/3 specific error codes

### Breaking Changes

- Stream priority format changed from weight-based to urgency-based
- Server push API slightly different
- Some HTTP/2 settings not applicable to HTTP/3
- QUIC connection properties instead of TCP socket properties

---

## Constants Reference

```javascript
import { constants } from 'http3';

// HTTP/3 Error Codes
constants.HTTP3_NO_ERROR                    // 0x0100
constants.HTTP3_GENERAL_PROTOCOL_ERROR      // 0x0101
constants.HTTP3_INTERNAL_ERROR              // 0x0102
// ... (see full list in error handling section)

// HTTP/3 Frame Types
constants.DATA_FRAME_TYPE                   // 0x00
constants.HEADERS_FRAME_TYPE               // 0x01
constants.PRIORITY_FRAME_TYPE              // 0x02
constants.CANCEL_PUSH_FRAME_TYPE           // 0x03
constants.SETTINGS_FRAME_TYPE              // 0x04
constants.PUSH_PROMISE_FRAME_TYPE          // 0x05
constants.GOAWAY_FRAME_TYPE                // 0x07
constants.MAX_PUSH_ID_FRAME_TYPE           // 0x0D

// HTTP/3 Settings
constants.QPACK_MAX_TABLE_CAPACITY         // 0x01
constants.MAX_FIELD_SECTION_SIZE           // 0x06
constants.QPACK_BLOCKED_STREAMS            // 0x07
constants.H3_DATAGRAM                      // 0x33

// Stream States
constants.STREAM_STATE_IDLE                // 'idle'
constants.STREAM_STATE_OPEN                // 'open'
constants.STREAM_STATE_HALF_CLOSED_LOCAL   // 'half-closed-local'
constants.STREAM_STATE_HALF_CLOSED_REMOTE  // 'half-closed-remote'
constants.STREAM_STATE_CLOSED              // 'closed'
```

---

**Note:** This implementation requires Node.js with experimental QUIC support. Always run with the `--experimental-quic` flag. For production use, ensure proper TLS certificate configuration and security considerations.

For more examples and advanced usage, see the [examples](./examples/) directory and [test files](./tests/).