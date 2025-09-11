# HTTP/3 Server API Contract

## Server Creation API

### `http3.createServer([options])`
**Purpose**: Create an HTTP/3 server instance  
**Parameters**:
- `options` (Object, optional):
  - `cert` (String|Buffer): TLS certificate
  - `key` (String|Buffer): TLS private key
  - `alpn` (Array): ALPN protocols, defaults to ['h3']
  - `maxConcurrentStreams` (Number): Max concurrent streams per connection
  - `initialMaxData` (Number): Initial connection-level flow control window

**Returns**: `HTTP3Server` instance

**Example**:
```javascript
const server = http3.createServer({
  cert: fs.readFileSync('cert.pem'),
  key: fs.readFileSync('key.pem')
});
```

### `server.listen(port[, host][, callback])`
**Purpose**: Start server listening on specified port and host  
**Parameters**:
- `port` (Number): Port number (1-65535)
- `host` (String, optional): Hostname or IP address, defaults to 'localhost'
- `callback` (Function, optional): Called when server starts listening

**Returns**: `this` for chaining

**Events Emitted**:
- `'listening'`: Server has started listening
- `'error'`: Server encountered an error

## Request Handling API

### `server.on('request', (request, response) => {})`
**Purpose**: Handle incoming HTTP/3 requests  
**Parameters**:
- `request` (HTTP3IncomingMessage): Incoming request stream
- `response` (HTTP3ServerResponse): Response stream to client

### Request Object (`HTTP3IncomingMessage`)
**Properties**:
- `method` (String): HTTP method (GET, POST, etc.)
- `url` (String): Request URL path and query
- `headers` (Object): Request headers
- `httpVersion` (String): Always '3.0'
- `socket` (HTTP3Stream): Underlying HTTP/3 stream

**Methods**:
- Inherits all Node.js Readable stream methods

### Response Object (`HTTP3ServerResponse`)
**Properties**:
- `statusCode` (Number): HTTP status code, defaults to 200
- `statusMessage` (String): HTTP status message
- `headersSent` (Boolean): Whether headers have been sent

**Methods**:
- `setHeader(name, value)`: Set response header
- `getHeader(name)`: Get response header
- `removeHeader(name)`: Remove response header
- `writeHead(statusCode[, statusMessage][, headers])`: Send status and headers
- `write(chunk[, encoding][, callback])`: Write body chunk
- `end([data][, encoding][, callback])`: End response
- `push(path[, headers][, priority])`: Server push (HTTP/3 specific)
- `setPriority(urgency[, incremental])`: Set response priority (HTTP/3 specific)

## Session Management API

### `server.on('session', (session) => {})`
**Purpose**: Handle new HTTP/3 session (connection)  
**Parameters**:
- `session` (HTTP3Session): New session instance

### Session Object (`HTTP3Session`)
**Properties**:
- `id` (String): Connection ID
- `alpnProtocol` (String): Negotiated ALPN protocol
- `remoteAddress` (Object): Remote endpoint information
- `settings` (Object): HTTP/3 settings

**Methods**:
- `close([callback])`: Close session
- `ping([callback])`: Send ping frame
- `settings(settings)`: Update session settings

**Events**:
- `'stream'`: New stream created
- `'close'`: Session closed
- `'error'`: Session error
- `'migrate'`: Connection migration occurred (HTTP/3 specific)

## Server Control API

### `server.close([callback])`
**Purpose**: Stop server from accepting new connections  
**Parameters**:
- `callback` (Function, optional): Called when server closes

**Returns**: `this`

### `server.listening`
**Type**: Boolean  
**Purpose**: Whether server is currently listening

### `server.address()`
**Purpose**: Get server's bound address information  
**Returns**: Object with `port`, `family`, `address` properties

## Error Handling

### Server Errors
- `EADDRINUSE`: Port already in use
- `EACCES`: Permission denied (privileged ports)
- `H3_PROTOCOL_ERROR`: HTTP/3 protocol violation
- `QUIC_CONNECTION_ERROR`: QUIC transport error

### Stream Errors
- `H3_STREAM_ERROR`: HTTP/3 stream-specific error
- `H3_HEADER_ERROR`: Invalid headers
- `QUIC_STREAM_ERROR`: QUIC stream transport error