import type {
  ProjectDto,
  ThreadDto,
  ThreadEventDto,
  UsageSummaryDto,
} from './schemas.js';

export type ServerWsEvent =
  | {
      type: 'connected';
      payload: {
        serverTime: string;
        version: string;
      };
    }
  | {
      type: 'project:updated';
      payload: ProjectDto;
    }
  | {
      type: 'project:deleted';
      payload: { projectId: string };
    }
  | {
      type: 'thread:created';
      payload: ThreadDto;
    }
  | {
      type: 'thread:updated';
      payload: ThreadDto;
    }
  | {
      type: 'thread:event';
      payload: ThreadEventDto;
    }
  | {
      type: 'thread:delta';
      payload: {
        threadId: string;
        delta: string;
        streamKind: 'assistant' | 'thinking';
      };
    }
  | {
      type: 'usage:updated';
      payload: UsageSummaryDto;
    };
