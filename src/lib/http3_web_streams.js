/**
 * HTTP/3 Web Streams API Integration
 * Provides Web Streams API compatibility alongside Node.js streams
 * Implements ReadableStream, WritableStream, and TransformStream
 */

import { Readable, Writable, Transform } from 'stream';
import { EventEmitter } from 'events';

/**
 * Web ReadableStream implementation
 */
export class ReadableStream {
  constructor(underlyingSource = {}, strategy = {}) {
    this._underlyingSource = underlyingSource;
    this._strategy = strategy;
    this._state = 'readable';
    this._controller = null;
    this._reader = null;
    this._locked = false;
    this._disturbed = false;

    // Initialize controller
    this._controller = new ReadableStreamController(this, underlyingSource);

    // Start the stream
    if (underlyingSource.start) {
      try {
        const startResult = underlyingSource.start(this._controller);
        if (startResult && typeof startResult.then === 'function') {
          startResult.catch(error => this._controller.error(error));
        }
      } catch (error) {
        this._controller.error(error);
      }
    }
  }

  /**
   * Get a reader for the stream
   */
  getReader(options = {}) {
    if (this._locked) {
      throw new TypeError('ReadableStream is already locked');
    }

    this._locked = true;
    this._reader = new ReadableStreamReader(this);
    return this._reader;
  }

  /**
   * Pipe to a WritableStream
   */
  pipeTo(writableStream, options = {}) {
    if (this._locked) {
      throw new TypeError('ReadableStream is already locked');
    }

    return this._pipeTo(writableStream, options);
  }

  /**
   * Pipe through a TransformStream
   */
  pipeThrough(transformStream, options = {}) {
    const { readable, writable } = transformStream;

    if (!readable || !writable) {
      throw new TypeError('Invalid TransformStream');
    }

    this.pipeTo(writable, options);
    return readable;
  }

  /**
   * Tee the stream into two branches
   */
  tee() {
    if (this._locked) {
      throw new TypeError('Cannot tee a locked stream');
    }

    const branch1 = new ReadableStream();
    const branch2 = new ReadableStream();

    // Implementation would split the stream
    return [branch1, branch2];
  }

  /**
   * Cancel the stream
   */
  async cancel(reason) {
    if (this._state === 'closed' || this._state === 'errored') {
      return;
    }

    this._state = 'closed';

    if (this._underlyingSource.cancel) {
      try {
        await this._underlyingSource.cancel(reason);
      } catch (error) {
        this._controller.error(error);
        throw error;
      }
    }
  }

  /**
   * Internal pipe implementation
   */
  async _pipeTo(writableStream, options = {}) {
    const reader = this.getReader();
    const writer = writableStream.getWriter();

    try {
      while (true) {
        const { done, value } = await reader.read();

        if (done) {
          await writer.close();
          break;
        }

        await writer.write(value);
      }
    } catch (error) {
      await writer.abort(error);
      throw error;
    } finally {
      reader.releaseLock();
      writer.releaseLock();
    }
  }

  /**
   * Create ReadableStream from Node.js Readable
   */
  static fromNodeReadable(nodeStream) {
    return new ReadableStream({
      start(controller) {
        nodeStream.on('data', chunk => {
          controller.enqueue(chunk);
        });

        nodeStream.on('end', () => {
          controller.close();
        });

        nodeStream.on('error', error => {
          controller.error(error);
        });
      },

      cancel(reason) {
        nodeStream.destroy();
      }
    });
  }
}

/**
 * ReadableStream controller
 */
class ReadableStreamController {
  constructor(stream, underlyingSource) {
    this._stream = stream;
    this._underlyingSource = underlyingSource;
    this._queue = [];
    this._queueSize = 0;
    this._closeRequested = false;
  }

  /**
   * Enqueue a chunk
   */
  enqueue(chunk) {
    if (this._stream._state !== 'readable') {
      throw new TypeError('Cannot enqueue on non-readable stream');
    }

    this._queue.push(chunk);
    this._queueSize += this._getChunkSize(chunk);

    this._notifyReader();
  }

  /**
   * Close the stream
   */
  close() {
    if (this._stream._state !== 'readable') {
      return;
    }

    this._closeRequested = true;

    if (this._queue.length === 0) {
      this._stream._state = 'closed';
      this._notifyReader();
    }
  }

  /**
   * Error the stream
   */
  error(error) {
    if (this._stream._state !== 'readable') {
      return;
    }

    this._stream._state = 'errored';
    this._stream._storedError = error;
    this._notifyReader();
  }

  /**
   * Get desired size
   */
  get desiredSize() {
    if (this._stream._state === 'errored') {
      return null;
    }

    if (this._stream._state === 'closed') {
      return 0;
    }

    const highWaterMark = this._stream._strategy.highWaterMark || 1;
    return highWaterMark - this._queueSize;
  }

  /**
   * Dequeue a chunk
   */
  _dequeue() {
    if (this._queue.length === 0) {
      return null;
    }

    const chunk = this._queue.shift();
    this._queueSize -= this._getChunkSize(chunk);

    if (this._queue.length === 0 && this._closeRequested) {
      this._stream._state = 'closed';
    }

    return chunk;
  }

  /**
   * Get chunk size
   */
  _getChunkSize(chunk) {
    if (this._stream._strategy.size) {
      return this._stream._strategy.size(chunk);
    }
    return 1;
  }

  /**
   * Notify reader of changes
   */
  _notifyReader() {
    if (this._stream._reader) {
      this._stream._reader._notify();
    }
  }
}

/**
 * ReadableStream reader
 */
class ReadableStreamReader {
  constructor(stream) {
    this._stream = stream;
    this._pendingReads = [];
  }

  /**
   * Read from the stream
   */
  async read() {
    return new Promise((resolve, reject) => {
      if (this._stream._state === 'errored') {
        reject(this._stream._storedError);
        return;
      }

      if (this._stream._state === 'closed') {
        resolve({ done: true, value: undefined });
        return;
      }

      const chunk = this._stream._controller._dequeue();
      if (chunk !== null) {
        resolve({ done: false, value: chunk });
        return;
      }

      if (this._stream._state === 'closed') {
        resolve({ done: true, value: undefined });
        return;
      }

      this._pendingReads.push({ resolve, reject });
    });
  }

  /**
   * Cancel the stream
   */
  async cancel(reason) {
    return this._stream.cancel(reason);
  }

  /**
   * Release the lock on the stream
   */
  releaseLock() {
    if (this._stream._reader !== this) {
      return;
    }

    this._stream._locked = false;
    this._stream._reader = null;

    // Reject pending reads
    const error = new TypeError('Reader was released');
    this._pendingReads.forEach(({ reject }) => reject(error));
    this._pendingReads = [];
  }

  /**
   * Notify of stream changes
   */
  _notify() {
    while (this._pendingReads.length > 0) {
      if (this._stream._state === 'errored') {
        const { reject } = this._pendingReads.shift();
        reject(this._stream._storedError);
        continue;
      }

      if (this._stream._state === 'closed') {
        const { resolve } = this._pendingReads.shift();
        resolve({ done: true, value: undefined });
        continue;
      }

      const chunk = this._stream._controller._dequeue();
      if (chunk !== null) {
        const { resolve } = this._pendingReads.shift();
        resolve({ done: false, value: chunk });
      } else {
        break;
      }
    }
  }
}

/**
 * Web WritableStream implementation
 */
export class WritableStream {
  constructor(underlyingSink = {}, strategy = {}) {
    this._underlyingSink = underlyingSink;
    this._strategy = strategy;
    this._state = 'writable';
    this._controller = null;
    this._writer = null;
    this._locked = false;
    this._pendingAbort = null;

    // Initialize controller
    this._controller = new WritableStreamController(this, underlyingSink);

    // Start the stream
    if (underlyingSink.start) {
      try {
        const startResult = underlyingSink.start(this._controller);
        if (startResult && typeof startResult.then === 'function') {
          startResult.catch(error => this._controller.error(error));
        }
      } catch (error) {
        this._controller.error(error);
      }
    }
  }

  /**
   * Get a writer for the stream
   */
  getWriter() {
    if (this._locked) {
      throw new TypeError('WritableStream is already locked');
    }

    this._locked = true;
    this._writer = new WritableStreamWriter(this);
    return this._writer;
  }

  /**
   * Abort the stream
   */
  async abort(reason) {
    if (this._state === 'closed' || this._state === 'errored') {
      return;
    }

    this._state = 'errored';
    this._storedError = reason;

    if (this._underlyingSink.abort) {
      try {
        await this._underlyingSink.abort(reason);
      } catch (error) {
        // Ignore abort errors
      }
    }
  }

  /**
   * Create WritableStream from Node.js Writable
   */
  static fromNodeWritable(nodeStream) {
    return new WritableStream({
      write(chunk, controller) {
        return new Promise((resolve, reject) => {
          nodeStream.write(chunk, error => {
            if (error) {
              reject(error);
            } else {
              resolve();
            }
          });
        });
      },

      close() {
        return new Promise((resolve, reject) => {
          nodeStream.end(error => {
            if (error) {
              reject(error);
            } else {
              resolve();
            }
          });
        });
      },

      abort(reason) {
        nodeStream.destroy();
      }
    });
  }
}

/**
 * WritableStream controller
 */
class WritableStreamController {
  constructor(stream, underlyingSink) {
    this._stream = stream;
    this._underlyingSink = underlyingSink;
    this._queue = [];
    this._writing = false;
  }

  /**
   * Error the stream
   */
  error(error) {
    if (this._stream._state !== 'writable') {
      return;
    }

    this._stream._state = 'errored';
    this._stream._storedError = error;

    if (this._stream._writer) {
      this._stream._writer._notifyError(error);
    }
  }

  /**
   * Write a chunk
   */
  async write(chunk) {
    if (this._stream._state !== 'writable') {
      throw new TypeError('Stream is not writable');
    }

    if (this._underlyingSink.write) {
      try {
        await this._underlyingSink.write(chunk, this);
      } catch (error) {
        this.error(error);
        throw error;
      }
    }
  }

  /**
   * Close the stream
   */
  async close() {
    if (this._stream._state !== 'writable') {
      return;
    }

    this._stream._state = 'closed';

    if (this._underlyingSink.close) {
      try {
        await this._underlyingSink.close();
      } catch (error) {
        this.error(error);
        throw error;
      }
    }
  }
}

/**
 * WritableStream writer
 */
class WritableStreamWriter {
  constructor(stream) {
    this._stream = stream;
    this._readyPromise = Promise.resolve();
  }

  /**
   * Write to the stream
   */
  async write(chunk) {
    if (this._stream._state === 'errored') {
      throw this._stream._storedError;
    }

    if (this._stream._state === 'closed') {
      throw new TypeError('Stream is closed');
    }

    await this._readyPromise;
    return this._stream._controller.write(chunk);
  }

  /**
   * Close the stream
   */
  async close() {
    if (this._stream._state === 'closed' || this._stream._state === 'errored') {
      return;
    }

    return this._stream._controller.close();
  }

  /**
   * Abort the stream
   */
  async abort(reason) {
    return this._stream.abort(reason);
  }

  /**
   * Release the lock on the stream
   */
  releaseLock() {
    if (this._stream._writer !== this) {
      return;
    }

    this._stream._locked = false;
    this._stream._writer = null;
  }

  /**
   * Get ready promise
   */
  get ready() {
    return this._readyPromise;
  }

  /**
   * Get closed promise
   */
  get closed() {
    if (this._stream._state === 'closed') {
      return Promise.resolve();
    }

    return new Promise((resolve, reject) => {
      // Would implement proper closed promise
      resolve();
    });
  }

  /**
   * Get desired size
   */
  get desiredSize() {
    if (this._stream._state === 'errored') {
      return null;
    }

    if (this._stream._state === 'closed') {
      return 0;
    }

    const highWaterMark = this._stream._strategy.highWaterMark || 1;
    return highWaterMark;
  }

  /**
   * Notify of error
   */
  _notifyError(error) {
    this._readyPromise = Promise.reject(error);
  }
}

/**
 * TransformStream implementation
 */
export class TransformStream {
  constructor(transformer = {}, writableStrategy = {}, readableStrategy = {}) {
    this._transformer = transformer;

    // Create readable and writable sides
    this.readable = new ReadableStream({
      start: controller => {
        this._readableController = controller;
      }
    }, readableStrategy);

    this.writable = new WritableStream({
      start: controller => {
        this._writableController = controller;

        if (transformer.start) {
          try {
            const result = transformer.start(this._transformController);
            if (result && typeof result.then === 'function') {
              result.catch(error => controller.error(error));
            }
          } catch (error) {
            controller.error(error);
          }
        }
      },

      write: async (chunk, controller) => {
        if (transformer.transform) {
          try {
            await transformer.transform(chunk, this._transformController);
          } catch (error) {
            controller.error(error);
            throw error;
          }
        } else {
          // Default transformation (pass-through)
          this._readableController.enqueue(chunk);
        }
      },

      close: () => {
        if (transformer.flush) {
          try {
            const result = transformer.flush(this._transformController);
            if (result && typeof result.then === 'function') {
              result.then(() => this._readableController.close());
            } else {
              this._readableController.close();
            }
          } catch (error) {
            this._readableController.error(error);
          }
        } else {
          this._readableController.close();
        }
      }
    }, writableStrategy);

    // Create transform controller
    this._transformController = new TransformStreamController(this);
  }

  /**
   * Create TransformStream from Node.js Transform
   */
  static fromNodeTransform(nodeTransform) {
    return new TransformStream({
      transform(chunk, controller) {
        return new Promise((resolve, reject) => {
          nodeTransform.write(chunk, error => {
            if (error) {
              reject(error);
            } else {
              resolve();
            }
          });

          nodeTransform.on('data', transformedChunk => {
            controller.enqueue(transformedChunk);
          });
        });
      },

      flush(controller) {
        return new Promise((resolve, reject) => {
          nodeTransform.end(error => {
            if (error) {
              reject(error);
            } else {
              resolve();
            }
          });
        });
      }
    });
  }
}

/**
 * TransformStream controller
 */
class TransformStreamController {
  constructor(transformStream) {
    this._transformStream = transformStream;
  }

  /**
   * Enqueue a chunk to the readable side
   */
  enqueue(chunk) {
    this._transformStream._readableController.enqueue(chunk);
  }

  /**
   * Terminate the transform
   */
  terminate() {
    this._transformStream._readableController.close();
    this._transformStream._writableController.error(new TypeError('TransformStream terminated'));
  }
}

/**
 * Utility functions for stream conversion
 */
export class StreamUtils {
  /**
   * Convert Node.js Readable to Web ReadableStream
   */
  static nodeToWeb(nodeStream) {
    if (nodeStream.readable) {
      return ReadableStream.fromNodeReadable(nodeStream);
    } else if (nodeStream.writable) {
      return WritableStream.fromNodeWritable(nodeStream);
    } else {
      throw new TypeError('Unsupported Node.js stream type');
    }
  }

  /**
   * Convert Web ReadableStream to Node.js Readable
   */
  static webToNode(webStream) {
    if (webStream instanceof ReadableStream) {
      return new Readable({
        read() {
          // Implementation would use webStream.getReader()
        }
      });
    } else if (webStream instanceof WritableStream) {
      return new Writable({
        write(chunk, encoding, callback) {
          // Implementation would use webStream.getWriter()
          callback();
        }
      });
    } else {
      throw new TypeError('Unsupported Web Stream type');
    }
  }

  /**
   * Create a transform stream that converts between Node and Web streams
   */
  static createBridge() {
    return new TransformStream({
      transform(chunk, controller) {
        // Pass through chunks unchanged
        controller.enqueue(chunk);
      }
    });
  }

  /**
   * Pipe Web ReadableStream to Node.js Writable
   */
  static async pipeWebToNode(readableStream, nodeWritable) {
    const reader = readableStream.getReader();

    try {
      while (true) {
        const { done, value } = await reader.read();

        if (done) {
          nodeWritable.end();
          break;
        }

        await new Promise((resolve, reject) => {
          nodeWritable.write(value, error => {
            if (error) reject(error);
            else resolve();
          });
        });
      }
    } finally {
      reader.releaseLock();
    }
  }

  /**
   * Pipe Node.js Readable to Web WritableStream
   */
  static async pipeNodeToWeb(nodeReadable, writableStream) {
    const writer = writableStream.getWriter();

    return new Promise((resolve, reject) => {
      nodeReadable.on('data', async chunk => {
        try {
          await writer.write(chunk);
        } catch (error) {
          reject(error);
        }
      });

      nodeReadable.on('end', async () => {
        try {
          await writer.close();
          resolve();
        } catch (error) {
          reject(error);
        }
      });

      nodeReadable.on('error', async error => {
        try {
          await writer.abort(error);
        } catch (abortError) {
          // Ignore abort errors
        }
        reject(error);
      });
    });
  }
}

// Default export
export default ReadableStream;