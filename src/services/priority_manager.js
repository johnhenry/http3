/**
 * Priority Manager Service - HTTP/3 Extensible Prioritization Scheme
 */

import { EventEmitter } from 'events';

export class PriorityManagerService extends EventEmitter {
  constructor(options = {}) {
    super();
    this.options = options;
    this.priorities = new Map();
  }
  
  setPriority(streamId, priority) {
    const { urgency, incremental } = priority;
    
    if (urgency < 0 || urgency > 7) {
      throw new Error('Invalid urgency: must be 0-7');
    }
    
    this.priorities.set(streamId, {
      urgency: Number(urgency),
      incremental: Boolean(incremental)
    });
    
    this.emit('prioritySet', streamId, priority);
  }
  
  getPriority(streamId) {
    return this.priorities.get(streamId) || { urgency: 3, incremental: false };
  }
  
  schedule(streams) {
    return streams.sort((a, b) => {
      // Use stream's own priority data if available, otherwise use stored priority
      const priorityA = a.priority || this.getPriority(a.streamId);
      const priorityB = b.priority || this.getPriority(b.streamId);
      
      // Lower urgency number = higher priority
      if (priorityA.urgency !== priorityB.urgency) {
        return priorityA.urgency - priorityB.urgency;
      }
      
      // Incremental streams have lower priority
      if (priorityA.incremental !== priorityB.incremental) {
        return priorityA.incremental ? 1 : -1;
      }
      
      return 0;
    });
  }
  
  getAllPriorities() {
    const result = [];
    for (const [streamId, priority] of this.priorities.entries()) {
      result.push({ streamId, priority });
    }
    return result;
  }
}

export default PriorityManagerService;