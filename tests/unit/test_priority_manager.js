import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert';
import { cleanupTestResources } from '../test_helper.js';
import { PriorityManagerService } from '../../src/services/priority_manager.js';

describe('PriorityManagerService Unit Tests', () => {
  
  test('should initialize with default options', () => {
    const manager = new PriorityManagerService();
    
    assert.ok(manager);
    assert.ok(manager.options);
    assert.ok(manager.priorities instanceof Map);
    assert.strictEqual(manager.priorities.size, 0);
  });
  
  test('should initialize with custom options', () => {
    const customOptions = {
      maxPriorities: 1000,
      defaultUrgency: 5
    };
    
    const manager = new PriorityManagerService(customOptions);
    
    assert.deepStrictEqual(manager.options, customOptions);
    assert.ok(manager.priorities instanceof Map);
  });
  
  test('should set valid priority for stream', () => {
    const manager = new PriorityManagerService();
    const streamId = 123;
    const priority = { urgency: 2, incremental: true };
    
    let prioritySetEmitted = false;
    let emittedStreamId = null;
    let emittedPriority = null;
    
    manager.on('prioritySet', (sId, p) => {
      prioritySetEmitted = true;
      emittedStreamId = sId;
      emittedPriority = p;
    });
    
    manager.setPriority(streamId, priority);
    
    const storedPriority = manager.priorities.get(streamId);
    assert.strictEqual(storedPriority.urgency, 2);
    assert.strictEqual(storedPriority.incremental, true);
    assert.strictEqual(prioritySetEmitted, true);
    assert.strictEqual(emittedStreamId, streamId);
    assert.deepStrictEqual(emittedPriority, priority);
  });
  
  test('should convert urgency to number and incremental to boolean', () => {
    const manager = new PriorityManagerService();
    const streamId = 456;
    
    // Pass string values to test conversion
    manager.setPriority(streamId, { urgency: '5', incremental: 'true' });
    
    const priority = manager.priorities.get(streamId);
    assert.strictEqual(priority.urgency, 5);
    assert.strictEqual(typeof priority.urgency, 'number');
    assert.strictEqual(priority.incremental, true);
    assert.strictEqual(typeof priority.incremental, 'boolean');
  });
  
  test('should handle falsy incremental values correctly', () => {
    const manager = new PriorityManagerService();
    
    // Test various falsy values
    manager.setPriority(1, { urgency: 1, incremental: false });
    manager.setPriority(2, { urgency: 1, incremental: 0 });
    manager.setPriority(3, { urgency: 1, incremental: '' });
    manager.setPriority(4, { urgency: 1, incremental: null });
    manager.setPriority(5, { urgency: 1, incremental: undefined });
    
    assert.strictEqual(manager.priorities.get(1).incremental, false);
    assert.strictEqual(manager.priorities.get(2).incremental, false);
    assert.strictEqual(manager.priorities.get(3).incremental, false);
    assert.strictEqual(manager.priorities.get(4).incremental, false);
    assert.strictEqual(manager.priorities.get(5).incremental, false);
  });
  
  test('should throw error for invalid urgency values', () => {
    const manager = new PriorityManagerService();
    const streamId = 789;
    
    // Test urgency too low
    assert.throws(() => {
      manager.setPriority(streamId, { urgency: -1, incremental: false });
    }, /Invalid urgency: must be 0-7/);
    
    // Test urgency too high
    assert.throws(() => {
      manager.setPriority(streamId, { urgency: 8, incremental: false });
    }, /Invalid urgency: must be 0-7/);
    
    // Test invalid urgency values
    assert.throws(() => {
      manager.setPriority(streamId, { urgency: 10, incremental: false });
    }, /Invalid urgency: must be 0-7/);
  });
  
  test('should accept all valid urgency values (0-7)', () => {
    const manager = new PriorityManagerService();
    
    // Test all valid urgency values
    for (let urgency = 0; urgency <= 7; urgency++) {
      const streamId = urgency + 1;
      
      // Should not throw
      manager.setPriority(streamId, { urgency, incremental: false });
      
      const priority = manager.priorities.get(streamId);
      assert.strictEqual(priority.urgency, urgency);
      assert.strictEqual(priority.incremental, false);
    }
    
    assert.strictEqual(manager.priorities.size, 8);
  });
  
  test('should get stored priority for existing stream', () => {
    const manager = new PriorityManagerService();
    const streamId = 101;
    const originalPriority = { urgency: 1, incremental: true };
    
    manager.setPriority(streamId, originalPriority);
    
    const retrievedPriority = manager.getPriority(streamId);
    assert.strictEqual(retrievedPriority.urgency, 1);
    assert.strictEqual(retrievedPriority.incremental, true);
  });
  
  test('should return default priority for non-existent stream', () => {
    const manager = new PriorityManagerService();
    
    const defaultPriority = manager.getPriority(999);
    assert.strictEqual(defaultPriority.urgency, 3);
    assert.strictEqual(defaultPriority.incremental, false);
  });
  
  test('should schedule streams by urgency (lower number = higher priority)', () => {
    const manager = new PriorityManagerService();
    
    const streams = [
      { streamId: 1, data: 'low priority' },
      { streamId: 2, data: 'high priority' },
      { streamId: 3, data: 'medium priority' }
    ];
    
    // Set different urgencies
    manager.setPriority(1, { urgency: 7, incremental: false }); // Lowest priority
    manager.setPriority(2, { urgency: 0, incremental: false }); // Highest priority
    manager.setPriority(3, { urgency: 3, incremental: false }); // Medium priority
    
    const scheduledStreams = manager.schedule(streams);
    
    assert.strictEqual(scheduledStreams[0].streamId, 2); // urgency 0 (highest)
    assert.strictEqual(scheduledStreams[1].streamId, 3); // urgency 3 (medium)
    assert.strictEqual(scheduledStreams[2].streamId, 1); // urgency 7 (lowest)
  });
  
  test('should schedule streams by incremental flag when urgency is equal', () => {
    const manager = new PriorityManagerService();
    
    const streams = [
      { streamId: 1, data: 'incremental' },
      { streamId: 2, data: 'non-incremental' },
      { streamId: 3, data: 'also-incremental' }
    ];
    
    // Set same urgency but different incremental flags
    manager.setPriority(1, { urgency: 2, incremental: true });  // Lower priority due to incremental
    manager.setPriority(2, { urgency: 2, incremental: false }); // Higher priority (non-incremental)
    manager.setPriority(3, { urgency: 2, incremental: true });  // Lower priority due to incremental
    
    const scheduledStreams = manager.schedule(streams);
    
    assert.strictEqual(scheduledStreams[0].streamId, 2); // non-incremental comes first
    // The incremental streams (1 and 3) should come after, order may vary
    assert.ok([1, 3].includes(scheduledStreams[1].streamId));
    assert.ok([1, 3].includes(scheduledStreams[2].streamId));
  });
  
  test('should use stream priority property if available over stored priority', () => {
    const manager = new PriorityManagerService();
    
    const streams = [
      { 
        streamId: 1, 
        priority: { urgency: 0, incremental: false }, // High priority in stream
        data: 'stream priority' 
      },
      { 
        streamId: 2,
        data: 'stored priority'
      }
    ];
    
    // Set different stored priority for stream 1
    manager.setPriority(1, { urgency: 7, incremental: true }); // Low priority stored
    manager.setPriority(2, { urgency: 5, incremental: false }); // Medium priority stored
    
    const scheduledStreams = manager.schedule(streams);
    
    // Stream 1 should come first due to its stream.priority (urgency 0)
    // even though its stored priority has urgency 7
    assert.strictEqual(scheduledStreams[0].streamId, 1);
    assert.strictEqual(scheduledStreams[1].streamId, 2);
  });
  
  test('should use default priority for streams without priority info', () => {
    const manager = new PriorityManagerService();
    
    const streams = [
      { streamId: 1, data: 'no priority info' },
      { streamId: 2, data: 'has stored priority' }
    ];
    
    // Only set priority for stream 2
    manager.setPriority(2, { urgency: 6, incremental: false });
    
    const scheduledStreams = manager.schedule(streams);
    
    // Stream 1 should get default priority (urgency 3)
    // Stream 2 has urgency 6, so stream 1 should come first (3 < 6)
    assert.strictEqual(scheduledStreams[0].streamId, 1);
    assert.strictEqual(scheduledStreams[1].streamId, 2);
  });
  
  test('should return empty array for all priorities when no priorities set', () => {
    const manager = new PriorityManagerService();
    
    const allPriorities = manager.getAllPriorities();
    
    assert.ok(Array.isArray(allPriorities));
    assert.strictEqual(allPriorities.length, 0);
  });
  
  test('should return all stored priorities', () => {
    const manager = new PriorityManagerService();
    
    // Set priorities for multiple streams
    manager.setPriority(10, { urgency: 1, incremental: true });
    manager.setPriority(20, { urgency: 5, incremental: false });
    manager.setPriority(30, { urgency: 0, incremental: true });
    
    const allPriorities = manager.getAllPriorities();
    
    assert.ok(Array.isArray(allPriorities));
    assert.strictEqual(allPriorities.length, 3);
    
    // Check that all priorities are included
    const streamIds = allPriorities.map(p => p.streamId);
    assert.ok(streamIds.includes(10));
    assert.ok(streamIds.includes(20));
    assert.ok(streamIds.includes(30));
    
    // Check specific priority data
    const priority10 = allPriorities.find(p => p.streamId === 10);
    assert.strictEqual(priority10.priority.urgency, 1);
    assert.strictEqual(priority10.priority.incremental, true);
    
    const priority20 = allPriorities.find(p => p.streamId === 20);
    assert.strictEqual(priority20.priority.urgency, 5);
    assert.strictEqual(priority20.priority.incremental, false);
  });
  
  test('should handle EventEmitter functionality', () => {
    const manager = new PriorityManagerService();
    
    let customEventEmitted = false;
    let eventData = null;
    
    manager.on('customEvent', (data) => {
      customEventEmitted = true;
      eventData = data;
    });
    
    const testData = { message: 'test priority event' };
    manager.emit('customEvent', testData);
    
    assert.strictEqual(customEventEmitted, true);
    assert.deepStrictEqual(eventData, testData);
  });
  
  test('should update existing stream priority', () => {
    const manager = new PriorityManagerService();
    const streamId = 555;
    
    // Set initial priority
    manager.setPriority(streamId, { urgency: 4, incremental: false });
    let initialPriority = manager.getPriority(streamId);
    assert.strictEqual(initialPriority.urgency, 4);
    assert.strictEqual(initialPriority.incremental, false);
    
    // Update priority
    manager.setPriority(streamId, { urgency: 1, incremental: true });
    let updatedPriority = manager.getPriority(streamId);
    assert.strictEqual(updatedPriority.urgency, 1);
    assert.strictEqual(updatedPriority.incremental, true);
    
    // Should only have one entry for this stream
    assert.strictEqual(manager.priorities.size, 1);
  });
  
  test('should handle complex scheduling scenario', () => {
    const manager = new PriorityManagerService();
    
    const streams = [
      { streamId: 1, data: 'css' },
      { streamId: 2, data: 'image', priority: { urgency: 4, incremental: false } },
      { streamId: 3, data: 'html' },
      { streamId: 4, data: 'js' },
      { streamId: 5, data: 'analytics' }
    ];
    
    // Set priorities - simulating typical web resource priorities
    manager.setPriority(1, { urgency: 0, incremental: false }); // CSS - highest priority
    // Stream 2 uses its own priority (urgency 4)
    manager.setPriority(3, { urgency: 0, incremental: false }); // HTML - highest priority
    manager.setPriority(4, { urgency: 1, incremental: false }); // JS - high priority
    manager.setPriority(5, { urgency: 6, incremental: true });  // Analytics - low priority, incremental
    
    const scheduled = manager.schedule(streams);
    
    // Expected order: CSS and HTML first (urgency 0), then JS (urgency 1), 
    // then image (urgency 4), then analytics (urgency 6 + incremental)
    assert.ok([1, 3].includes(scheduled[0].streamId)); // CSS or HTML first
    assert.ok([1, 3].includes(scheduled[1].streamId)); // HTML or CSS second
    assert.strictEqual(scheduled[2].streamId, 4); // JS third
    assert.strictEqual(scheduled[3].streamId, 2); // Image fourth
    assert.strictEqual(scheduled[4].streamId, 5); // Analytics last
  });
  
  test('should maintain separate priority state per instance', () => {
    const manager1 = new PriorityManagerService();
    const manager2 = new PriorityManagerService();
    
    manager1.setPriority(100, { urgency: 2, incremental: true });
    manager2.setPriority(100, { urgency: 5, incremental: false });
    
    const priority1 = manager1.getPriority(100);
    const priority2 = manager2.getPriority(100);
    
    assert.strictEqual(priority1.urgency, 2);
    assert.strictEqual(priority1.incremental, true);
    assert.strictEqual(priority2.urgency, 5);
    assert.strictEqual(priority2.incremental, false);
    
    assert.strictEqual(manager1.priorities.size, 1);
    assert.strictEqual(manager2.priorities.size, 1);
  });

  // Global cleanup after all tests
  afterEach(async () => {
    await cleanupTestResources();
  });
});