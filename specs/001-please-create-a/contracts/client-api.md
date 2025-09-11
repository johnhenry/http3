# HTTP/3 Client API Contract

## Request Creation API

### `http3.request(url[, options][, callback])`
**Purpose**: Create HTTP/3 client request  
**Parameters**:
- `url` (String|URL): Target URL with https:// scheme
- `options` (Object, optional):
  - `method` (String): HTTP method, defaults to 'GET'
  - `headers` (Object): Request headers
  - `priority` (Object): Request priority `{urgency, incremental}`
  - `timeout` (Number): Request timeout in milliseconds
- `callback` (Function, optional): Response callback

**Returns**: `HTTP3ClientRequest` instance

**Example**:
```javascript
const req = http3.request('https://example.com/api', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  priority: { urgency: 3, incremental: false }
});
```

### `http3.get(url[, options][, callback])`
**Purpose**: Convenience method for GET requests  
**Parameters**:
- `url` (String|URL): Target URL
- `options` (Object, optional): Request options
- `callback` (Function, optional): Response callback

**Returns**: `HTTP3ClientRequest` instance

## Request Object API (`HTTP3ClientRequest`)

### Properties
- `method` (String): HTTP method
- `url` (String): Request URL
- `headers` (Object): Request headers
- `aborted` (Boolean): Whether request was aborted
- `finished` (Boolean): Whether request finished

### Methods
- `setHeader(name, value)`: Set request header
- `getHeader(name)`: Get request header
- `removeHeader(name)`: Remove request header
- `write(chunk[, encoding][, callback])`: Write request body chunk
- `end([data][, encoding][, callback])`: Finish sending request
- `abort()`: Abort request
- `setTimeout(timeout[, callback])`: Set request timeout
- `setPriority(urgency[, incremental])`: Set request priority (HTTP/3 specific)

### Events
- `'response'`: Response received
- `'error'`: Request error
- `'timeout'`: Request timed out
- `'abort'`: Request aborted
- `'socket'`: Stream assigned (HTTP/3 specific)

## Response Handling API

### Response Object (`HTTP3IncomingMessage`)
**Properties**:
- `statusCode` (Number): HTTP status code
- `statusMessage` (String): HTTP status message
- `headers` (Object): Response headers
- `httpVersion` (String): Always '3.0'
- `url` (String): Request URL
- `method` (String): Request method

**Methods**:
- Inherits all Node.js Readable stream methods
- `setTimeout(timeout[, callback])`: Set response timeout

**Events**:
- `'data'`: Response body chunk
- `'end'`: Response complete
- `'error'`: Response error
- `'push'`: Server push received (HTTP/3 specific)

## Session Management API

### `http3.connect(authority[, options])`
**Purpose**: Create persistent HTTP/3 connection  
**Parameters**:
- `authority` (String|URL): Server authority (https://example.com)
- `options` (Object, optional):
  - `settings` (Object): HTTP/3 settings
  - `maxConcurrentStreams` (Number): Client stream limit

**Returns**: `HTTP3Session` promise

### Session Object (`HTTP3Session`)
**Properties**:
- `connecting` (Boolean): Connection in progress
- `connected` (Boolean): Connection established
- `destroyed` (Boolean): Session destroyed
- `remoteSettings` (Object): Server HTTP/3 settings

**Methods**:
- `request(headers[, options])`: Create request on session
- `close([callback])`: Close session gracefully
- `destroy([error])`: Destroy session immediately
- `ping([payload][, callback])`: Send ping
- `settings(settings)`: Send settings update

**Events**:
- `'connect'`: Session connected
- `'stream'`: New stream created
- `'close'`: Session closed
- `'error'`: Session error
- `'migrate'`: Connection migration (HTTP/3 specific)
- `'push'`: Server push stream

## Connection Migration API (HTTP/3 Specific)

### `session.migrate(endpoint[, options])`
**Purpose**: Migrate connection to new network path  
**Parameters**:
- `endpoint` (Object): New endpoint `{address, port}`
- `options` (Object, optional):
  - `timeout` (Number): Migration timeout

**Returns**: Promise resolving to migration success

### Migration Events
- `'migrate-start'`: Migration initiated
- `'migrate-success'`: Migration completed
- `'migrate-failed'`: Migration failed
- `'path-validated'`: New path validated

## Server Push API (HTTP/3 Specific)

### Push Stream Handling
```javascript
// Client receiving server push
response.on('push', (pushStream, headers) => {
  console.log('Pushed resource:', headers[':path']);
  
  pushStream.on('response', (pushResponse) => {
    // Handle pushed response
  });
});
```

### Push Stream Object
- Same API as regular `HTTP3IncomingMessage`
- Additional `pushHeaders` property with push promise headers

## Error Handling

### Request Errors
- `ENOTFOUND`: Host not found
- `ECONNREFUSED`: Connection refused
- `ETIMEDOUT`: Request timeout
- `ECONNRESET`: Connection reset
- `H3_PROTOCOL_ERROR`: HTTP/3 protocol error
- `QUIC_CONNECTION_ERROR`: QUIC transport error

### Stream Errors
- `H3_STREAM_ERROR`: Stream-level error
- `H3_HEADER_ERROR`: Invalid headers
- `QUIC_STREAM_ERROR`: QUIC stream error

### Migration Errors
- `H3_MIGRATION_ERROR`: Connection migration failed
- `H3_PATH_INVALID`: New path validation failed