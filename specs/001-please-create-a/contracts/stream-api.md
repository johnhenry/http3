# HTTP/3 Stream API Contract

## Stream Management API

### `HTTP3Stream` Class
**Purpose**: Represents a bidirectional HTTP/3 stream within a session  
**Base Class**: Extends Node.js `Duplex` stream

### Stream Properties
- `id` (Number): Unique stream identifier within session  
- `session` (HTTP3Session): Parent session  
- `state` (String): Stream state ('idle', 'open', 'halfClosed', 'closed')  
- `priority` (Object): Stream priority `{urgency: 0-7, incremental: boolean}`  
- `headers` (Object): Stream headers  
- `destroyed` (Boolean): Whether stream is destroyed

### Stream Methods
- `setPriority(urgency[, incremental])`: Update stream priority  
- `sendHeaders(headers[, options])`: Send headers frame  
- `sendTrailers(headers)`: Send trailing headers  
- `reset([code])`: Reset stream with error code  
- `setTimeout(timeout[, callback])`: Set stream timeout

### Stream Events
- `'headers'`: Headers received  
- `'data'`: Data frame received  
- `'end'`: Stream ended by peer  
- `'error'`: Stream error  
- `'close'`: Stream closed  
- `'timeout'`: Stream timeout  
- `'priority'`: Priority updated by peer  
- `'reset'`: Stream reset by peer

## Priority Management API (HTTP/3 Specific)

### Priority Parameters
```javascript
{
  urgency: 0-7,      // 0 = highest, 7 = lowest priority
  incremental: bool  // true = incremental delivery preferred
}
```

### `stream.setPriority(urgency[, incremental])`
**Purpose**: Update stream priority using HTTP/3 Extensible Prioritization  
**Parameters**:
- `urgency` (Number): Priority level 0-7  
- `incremental` (Boolean, optional): Incremental delivery preference

**Example**:
```javascript
// High priority for critical resources
stream.setPriority(0, false);

// Low priority for background tasks  
stream.setPriority(7, true);

// Interactive content
stream.setPriority(3, false);
```

### Priority Events
- `'priority'`: Peer updated stream priority
- `'priority-tree-update'`: Session priority tree changed

## Flow Control API

### `stream.flowControl`
**Properties**:
- `sendWindow` (Number): Available send window  
- `receiveWindow` (Number): Available receive window  
- `initialWindow` (Number): Initial window size

### Flow Control Methods
- `updateWindow(increment)`: Update receive window  
- `pause()`: Pause reading from stream  
- `resume()`: Resume reading from stream

### Flow Control Events
- `'window-update'`: Send window updated  
- `'blocked'`: Stream blocked on flow control

## Header Compression API

### Header Handling
```javascript
// Standard headers
stream.sendHeaders({
  ':method': 'GET',
  ':path': '/api/data',  
  ':scheme': 'https',
  ':authority': 'example.com',
  'user-agent': 'node-http3/1.0'
});

// Response headers
stream.sendHeaders({
  ':status': '200',
  'content-type': 'application/json',
  'content-length': '1234'
});
```

### Header Validation
- Pseudo-headers (:method, :path, etc.) must come first
- Header names must be lowercase
- Invalid characters rejected
- Duplicate pseudo-headers not allowed

## Error Handling API

### Stream Error Codes
- `H3_NO_ERROR` (0): Graceful shutdown  
- `H3_PROTOCOL_ERROR` (1): Protocol violation  
- `H3_INTERNAL_ERROR` (2): Internal implementation error  
- `H3_STREAM_CREATION_ERROR` (3): Stream creation failed  
- `H3_CLOSED_CRITICAL_STREAM` (4): Critical stream closed  
- `H3_FRAME_UNEXPECTED` (5): Unexpected frame type  
- `H3_FRAME_ERROR` (6): Frame format error  
- `H3_EXCESSIVE_LOAD` (7): Excessive resource usage  
- `H3_ID_ERROR` (8): Invalid stream ID  
- `H3_SETTINGS_ERROR` (9): Invalid settings  
- `H3_MISSING_SETTINGS` (10): Required settings missing  
- `H3_REQUEST_REJECTED` (11): Request rejected  
- `H3_REQUEST_CANCELLED` (12): Request cancelled  
- `H3_REQUEST_INCOMPLETE` (13): Request incomplete  
- `H3_MESSAGE_ERROR` (14): Message format error  
- `H3_CONNECT_ERROR` (15): CONNECT method error  
- `H3_VERSION_FALLBACK` (16): Version fallback triggered

### Error Handling Methods
```javascript
// Reset stream with specific error
stream.reset(H3_REQUEST_CANCELLED);

// Handle stream errors  
stream.on('error', (error) => {
  console.log('Stream error:', error.code, error.message);
});

// Handle stream reset by peer
stream.on('reset', (code) => {
  console.log('Stream reset by peer:', code);
});
```

## Stream Lifecycle API

### State Transitions
```
idle → open → halfClosed → closed
  ↓      ↓         ↓         ↓
  └──────┴─────────┴─────→ reset
```

### Lifecycle Methods
- `stream.readable` (Boolean): Can read from stream  
- `stream.writable` (Boolean): Can write to stream  
- `stream.readableEnded` (Boolean): Read side ended  
- `stream.writableEnded` (Boolean): Write side ended

### Lifecycle Events
- `'ready'`: Stream ready for use  
- `'finish'`: Write side finished  
- `'end'`: Read side ended  
- `'close'`: Stream completely closed

## Performance Monitoring API

### Stream Statistics
```javascript
stream.stats = {
  bytesRead: 0,      // Total bytes read
  bytesWritten: 0,   // Total bytes written  
  framesReceived: 0, // Total frames received
  framesSent: 0,     // Total frames sent
  resetCount: 0,     // Number of resets
  createdAt: Date,   // Stream creation time
  closedAt: Date     // Stream close time (if closed)
};
```

### Performance Events
- `'stats-update'`: Statistics updated  
- `'performance-warning'`: Performance issue detected

## Advanced Stream Features

### Bidirectional Communication
```javascript
// Simultaneously read and write
stream.write('request data');
stream.on('data', (chunk) => {
  console.log('response chunk:', chunk);
});
```

### Stream Multiplexing
- Multiple streams per session
- Independent flow control per stream  
- Shared session-level flow control
- Priority-based stream scheduling

### Connection Sharing
- Multiple requests share single QUIC connection
- Efficient resource utilization  
- Reduced connection establishment overhead
- Better congestion control