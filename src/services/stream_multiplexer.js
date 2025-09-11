/**
 * Stream Multiplexer Service - Manages multiple HTTP/3 streams
 */

import { EventEmitter } from 'events';

export class StreamMultiplexerService extends EventEmitter {
  constructor(options = {}) {
    super();
    this.options = options;
    this.streams = new Map();
    this.nextStreamId = 1;
  }
  
  createStream(sessionId, options = {}) {
    const streamId = this.nextStreamId;
    this.nextStreamId += 2;
    
    const stream = {
      id: streamId,
      sessionId,
      state: 'idle',
      priority: options.priority || { urgency: 3, incremental: false },
      ...options
    };
    
    this.streams.set(streamId, stream);
    this.emit('streamCreated', stream);
    
    return stream;
  }
  
  getStream(streamId) {
    return this.streams.get(streamId);
  }
  
  removeStream(streamId) {
    const stream = this.streams.get(streamId);
    if (stream) {
      this.streams.delete(streamId);
      this.emit('streamRemoved', stream);
    }
  }
  
  getStreams() {
    return Array.from(this.streams.values());
  }
}

export default StreamMultiplexerService;