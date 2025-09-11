# Data Model: HTTP/3 Module

**Feature**: HTTP/3 Module for Node.js  
**Date**: 2025-01-15  
**Status**: Complete  

## Core Entities

### HTTP3Server
**Purpose**: Server instance that accepts and handles incoming HTTP/3 connections  
**Key Attributes**:
- `endpoint`: QuicEndpoint for listening on network address
- `sessions`: Map of active HTTP/3 sessions (connection ID → session)
- `options`: Server configuration (port, host, certificates, ALPN)

**State Transitions**:
```
Created → Listening → Closing → Closed
```

**Validation Rules**:
- Port must be valid integer (1-65535)
- Host must be valid hostname or IP address
- TLS certificates required for secure HTTP/3
- ALPN must include 'h3' identifier

### HTTP3Session
**Purpose**: Represents a QUIC connection supporting multiple HTTP/3 streams  
**Key Attributes**:
- `connectionId`: Unique QUIC connection identifier
- `streams`: Map of active streams (stream ID → stream)
- `settings`: HTTP/3 settings (max concurrent streams, initial window size)
- `peerAddress`: Remote endpoint information

**Relationships**:
- Belongs to one HTTP3Server (server-side) or HTTP3Client (client-side)
- Contains multiple HTTP3Stream instances
- Manages connection migration state

**State Transitions**:
```
Handshaking → Connected → Migrating → Connected | Closed
```

### HTTP3Stream
**Purpose**: Individual HTTP/3 request/response cycle within a session  
**Key Attributes**:
- `streamId`: QUIC stream identifier (must be unique within session)
- `priority`: Extensible prioritization (urgency: 0-7, incremental: boolean)
- `state`: Stream lifecycle state
- `headers`: HTTP/3 headers (name-value pairs)
- `body`: Request/response body data

**State Transitions**:
```
Idle → Reserved → Open → HalfClosed → Closed
```

**Validation Rules**:
- Stream ID assignment follows QUIC bidirectional stream rules
- Priority urgency must be 0-7 integer
- Headers must follow HTTP/3 header format
- Stream state transitions must follow HTTP/3 specifications

### HTTP3ClientRequest
**Purpose**: Outgoing HTTP/3 request from client to server  
**Key Attributes**:
- `method`: HTTP method (GET, POST, PUT, DELETE, etc.)
- `url`: Target URL with scheme, host, path, query
- `headers`: Request headers
- `body`: Request body (optional)
- `priority`: Request priority settings

**Relationships**:
- Associated with one HTTP3Stream
- Part of one HTTP3Session
- May have multiple HTTP3ServerResponse (server push)

**Validation Rules**:
- Method must be valid HTTP method
- URL must be well-formed with https:// scheme
- Headers must not include HTTP/3 pseudo-headers (:method, :path, etc.)

### HTTP3ServerResponse
**Purpose**: HTTP/3 response being sent from server to client  
**Key Attributes**:
- `statusCode`: HTTP status code (100-599)
- `statusMessage`: HTTP status message
- `headers`: Response headers
- `body`: Response body
- `pushed`: Boolean indicating if response is server-pushed

**Relationships**:
- Associated with one HTTP3Stream
- Responds to one HTTP3ClientRequest
- May initiate multiple push promises

**State Management**:
```
Created → Headers_Sent → Body_Sending → Finished
```

### HTTP3IncomingMessage
**Purpose**: Incoming HTTP/3 request or response with readable stream interface  
**Key Attributes**:
- `httpVersion`: Always '3.0' for HTTP/3
- `method`: HTTP method (for requests)
- `url`: Request URL (for requests)
- `statusCode`: Status code (for responses)
- `headers`: Message headers
- `body`: Readable stream for body data

**Stream Interface**:
- Implements Node.js Readable stream
- Provides standard stream methods (on, read, pipe)
- Emits 'data', 'end', 'error' events

## Entity Relationships

```
HTTP3Server
├── HTTP3Session (1:N)
    ├── HTTP3Stream (1:N)
        ├── HTTP3IncomingMessage (1:1)
        └── HTTP3ServerResponse (1:1)

HTTP3Client
├── HTTP3Session (1:N)
    ├── HTTP3Stream (1:N)
        ├── HTTP3ClientRequest (1:1)
        └── HTTP3IncomingMessage (1:1)
```

## Data Flow

### Request Flow
```
Client: HTTP3ClientRequest → HTTP3Stream → HTTP3Session → Network
Server: Network → HTTP3Session → HTTP3Stream → HTTP3IncomingMessage
```

### Response Flow
```
Server: HTTP3ServerResponse → HTTP3Stream → HTTP3Session → Network
Client: Network → HTTP3Session → HTTP3Stream → HTTP3IncomingMessage
```

### Server Push Flow
```
Server: HTTP3ServerResponse.push() → New HTTP3Stream → HTTP3Session → Network
Client: Network → HTTP3Session → New HTTP3Stream → HTTP3IncomingMessage
```

## Key Design Decisions

### Connection Management
- Sessions persist across multiple requests (HTTP/3 multiplexing)
- Connection IDs enable transparent migration
- Session pooling for client connections

### Stream Management
- Bidirectional streams for request/response pairs
- Unidirectional streams for server push
- Priority-aware stream scheduling

### Error Handling
- QUIC transport errors propagated to HTTP/3 layer
- HTTP/3 specific error codes (H3_*) 
- Connection-level vs stream-level error scoping

### Compatibility Layer
- API surface mirrors Node.js http/http2 modules
- EventEmitter patterns for familiar Node.js integration
- Stream interfaces compatible with Node.js streams