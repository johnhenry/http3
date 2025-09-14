import { test, describe } from 'node:test';
import assert from 'node:assert';
import { EventEmitter } from 'events';
import { HTTP3Stream } from './src/models/http3_stream.js';

describe('HTTP3Stream Minimal Test', () => {
  
  function createMockSession() {
    const mockSession = new EventEmitter();
    mockSession.id = 'mock-session';
    return mockSession;
  }
  
  test('should process send buffer when window space becomes available', () => {
    const mockSession = createMockSession();
    const stream = new HTTP3Stream(mockSession, { initialWindowSize: 5 });
    
    const chunk1 = Buffer.from('abc'); // 3 bytes  
    const chunk2 = Buffer.from('def'); // 3 bytes
    
    // Set window to 2 to make chunks unable to send immediately
    stream.sendWindow = 2;
    
    // Buffer both chunks (each is larger than current window of 2)
    stream._write(chunk1, 'utf8', () => {});
    stream._write(chunk2, 'utf8', () => {});
    
    assert.strictEqual(stream.sendBuffer.length, 2);
    assert.strictEqual(stream.blocked, true);
    assert.strictEqual(stream.sendWindow, 2); // Still has reduced window
    
    // Increase window by 4 to allow first chunk: window becomes 2 + 4 = 6
    // First chunk (3 bytes) gets processed, window becomes 6 - 3 = 3
    // Second chunk (3 bytes) can now also be processed, window becomes 3 - 3 = 0
    stream.updateSendWindow(4);
    
    assert.strictEqual(stream.sendBuffer.length, 0);
    assert.strictEqual(stream.blocked, false);
    assert.strictEqual(stream.sendWindow, 0);
  });
});