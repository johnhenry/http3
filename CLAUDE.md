# http3 Development Guidelines

Auto-generated from all feature plans. Last updated: 2025-01-15

## Active Technologies
- Node.js 18+ with experimental QUIC support
- HTTP/3 protocol implementation 
- QPACK header compression
- Built-in Node.js modules only (quic, events, stream, util, crypto)

## Project Structure
```
src/
├── models/              # HTTP message models
├── services/            # HTTP/3 protocol handlers  
├── cli/                 # Debug utilities
└── lib/                 # Core HTTP/3 implementation

tests/
├── contract/            # API contract tests
├── integration/         # Full HTTP/3 flow tests
└── unit/                # Component tests

specs/001-please-create-a/
├── spec.md              # Feature specification
├── plan.md              # Implementation plan
├── research.md          # Technical research
├── data-model.md        # Data model design
├── quickstart.md        # User guide
└── contracts/           # API contracts
```

## Commands
- `node --experimental-quic`: Required for QUIC support
- `npm test -- --experimental-quic`: Run tests with QUIC enabled

## Code Style
- Use built-in Node.js modules only
- Follow Node.js http/http2 API patterns for compatibility
- Implement TDD with tests before implementation
- Use EventEmitter patterns for familiar Node.js integration

## Key Implementation Notes
- QuicSession-based architecture for connection management
- HTTP/3 Extensible Prioritization Scheme (urgency 0-7, incremental flag)
- Connection migration support with path validation
- QPACK static table compression (dynamic table optional)
- Graceful fallback handling when QUIC unavailable

## Recent Changes
- 001-please-create-a: Added HTTP/3 module with Node.js QUIC integration

<!-- MANUAL ADDITIONS START -->
<!-- MANUAL ADDITIONS END -->