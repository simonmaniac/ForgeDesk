import type {
  CoordinatorEventDto,
  CoordinatorSessionDto,
  DecisionCardDto,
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
      type: 'coordinator:updated';
      payload: CoordinatorSessionDto;
    }
  | {
      type: 'coordinator:event';
      payload: CoordinatorEventDto;
    }
  | {
      type: 'coordinator:delta';
      payload: {
        projectId: string;
        delta: string;
        streamKind: 'assistant' | 'thinking';
      };
    }
  | {
      type: 'decision:created';
      payload: DecisionCardDto;
    }
  | {
      type: 'decision:updated';
      payload: DecisionCardDto;
    }
  | {
      type: 'usage:updated';
      payload: UsageSummaryDto;
    };
