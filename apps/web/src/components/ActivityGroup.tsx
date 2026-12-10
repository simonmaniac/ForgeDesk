import { useState } from 'react';
import {
  AlertCircle,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Layers,
  Loader2,
  Wrench,
} from 'lucide-react';
import type { ThreadEventType } from '@forgedesk/shared';

export interface ActivityEventLike {
  id: string;
  type: ThreadEventType;
  title: string | null;
  content: string;
  metadata: Record<string, unknown> | null;
}

export interface ActivityStepItem {
  event: ActivityEventLike;
  toolResult?: ActivityEventLike;
}

function summarizeToolInput(toolName: string, rawContent: string): string {
  try {
    const parsed = JSON.parse(rawContent) as Record<string, unknown>;
    if (typeof parsed.command === 'string') return parsed.command;
    if (typeof parsed.file_path === 'string') return parsed.file_path;
    if (typeof parsed.path === 'string') return parsed.path;
    if (typeof parsed.pattern === 'string') return parsed.pattern;
    if (typeof parsed.query === 'string') return parsed.query;
    const keys = Object.keys(parsed);
    if (keys.length === 0) return toolName;
    const firstVal = parsed[keys[0]!];
    return typeof firstVal === 'string' ? firstVal.slice(0, 90) : keys.join(', ');
  } catch {
    return rawContent.slice(0, 90);
  }
}

function ToolStepRow({
  event,
  resultEvent,
  running,
}: {
  event: ActivityEventLike;
  resultEvent?: ActivityEventLike;
  running: boolean;
}) {
  const [open, setOpen] = useState(false);
  const rawName = event.title || 'Tool';
  const toolName = rawName.replace(/^mcp__forgedesk__/, '');
  const summary = summarizeToolInput(toolName, event.content);
  const isError = Boolean(resultEvent?.metadata?.isError);
  const isPending = !resultEvent && running;

  return (
    <div className="rounded-md bg-[#161513] border border-white/[0.06] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-2.5 py-1.5 flex items-center gap-2 text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
      >
        {open ? (
          <ChevronDown className="w-3 h-3 text-[#7c7870] shrink-0" />
        ) : (
          <ChevronRight className="w-3 h-3 text-[#7c7870] shrink-0" />
        )}
        <Wrench className="w-3 h-3 text-[#d97757] shrink-0" />
        <span className="text-[11.5px] font-semibold font-mono text-[#eceae4] shrink-0">
          {toolName}
        </span>
        <span className="text-[11px] font-mono text-[#8a867e] truncate flex-1">{summary}</span>
        {isPending ? (
          <Loader2 className="w-3 h-3 text-[#d97757] animate-spin shrink-0" />
        ) : resultEvent ? (
          isError ? (
            <AlertCircle className="w-3 h-3 text-[#d9655b] shrink-0" />
          ) : (
            <CheckCircle2 className="w-3 h-3 text-[#5ea87d] shrink-0" />
          )
        ) : null}
      </button>

      {open && (
        <div className="border-t border-white/[0.06] divide-y divide-white/[0.05] bg-[#111110]">
          <div className="p-2">
            <div className="text-[10px] uppercase tracking-wider text-[#726e66] mb-1">
              Parameter
            </div>
            <pre className="text-[11px] font-mono text-[#c5c1b8] overflow-x-auto max-h-44 whitespace-pre-wrap break-all m-0">
              {event.content}
            </pre>
          </div>
          {resultEvent && (
            <div className="p-2">
              <div
                className={`text-[10px] uppercase tracking-wider mb-1 ${
                  isError ? 'text-[#e37d74]' : 'text-[#6bb88b]'
                }`}
              >
                {isError ? 'Fehlerausgabe' : 'Ausgabe'}
              </div>
              <pre className="text-[11px] font-mono text-[#d4d0c7] overflow-x-auto max-h-60 whitespace-pre-wrap break-words m-0">
                {resultEvent.content}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ThinkingStepRow({ content }: { content: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-md bg-[#161513] border border-white/[0.06] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-2.5 py-1.5 flex items-center gap-2 text-left text-[11px] text-[#9b978e] hover:text-[#eceae4] cursor-pointer"
      >
        {open ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
        <Brain className="w-3 h-3 text-[#9b978e]" />
        <span>Gedankengang ({content.length} Zeichen)</span>
      </button>
      {open && (
        <div className="px-2.5 pb-2 pt-1 text-[11.5px] text-[#9b978e] whitespace-pre-wrap border-t border-white/[0.05] max-h-52 overflow-y-auto">
          {content}
        </div>
      )}
    </div>
  );
}

interface ActivityGroupProps {
  items: ActivityStepItem[];
  isActiveGroup: boolean;
}

export function ActivityGroup({ items, isActiveGroup }: ActivityGroupProps) {
  const [expanded, setExpanded] = useState(false);

  const toolItems = items.filter((i) => i.event.type === 'tool_use');
  const thinkingCount = items.filter((i) => i.event.type === 'thinking').length;
  const errorCount = toolItems.filter((i) => Boolean(i.toolResult?.metadata?.isError)).length;
  const pendingTool = isActiveGroup ? toolItems.find((i) => !i.toolResult) : undefined;

  const uniqueToolNames = Array.from(
    new Set(
      toolItems.map((i) => (i.event.title || 'Tool').replace(/^mcp__forgedesk__/, '')),
    ),
  );

  const stepCount = toolItems.length > 0 ? toolItems.length : items.length;
  const labelParts: string[] = [];

  if (toolItems.length > 0) {
    labelParts.push(
      `${toolItems.length} ${toolItems.length === 1 ? 'Tool-Aufruf' : 'Tool-Aufrufe'}`,
    );
    if (uniqueToolNames.length > 0) {
      const shown = uniqueToolNames.slice(0, 3).join(', ');
      const more = uniqueToolNames.length > 3 ? ` +${uniqueToolNames.length - 3}` : '';
      labelParts.push(`${shown}${more}`);
    }
  } else if (thinkingCount > 0) {
    labelParts.push('Gedankengang & Status');
  } else {
    labelParts.push(`${stepCount} ${stepCount === 1 ? 'Status-Schritt' : 'Status-Schritte'}`);
  }

  return (
    <div className="rounded-lg bg-[#191816] border border-white/[0.07] overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-3 py-1.5 flex items-center gap-2 text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
      >
        {expanded ? (
          <ChevronDown className="w-3.5 h-3.5 text-[#8a867e] shrink-0" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-[#8a867e] shrink-0" />
        )}

        {pendingTool || isActiveGroup ? (
          <Loader2 className="w-3.5 h-3.5 text-[#d97757] animate-spin shrink-0" />
        ) : (
          <Layers className="w-3.5 h-3.5 text-[#8a867e] shrink-0" />
        )}

        <span className="text-[11.5px] text-[#b5b1a8] truncate flex-1">
          {pendingTool ? (
            <>
              <span className="text-[#e68a6b] font-medium">
                Arbeitet ({(pendingTool.event.title || 'Tool').replace(/^mcp__forgedesk__/, '')})
              </span>
              <span className="text-[#7c7870]"> · {labelParts.join(' · ')}</span>
            </>
          ) : (
            labelParts.join(' · ')
          )}
        </span>

        {errorCount > 0 && (
          <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-[#d9655b]/15 text-[#e88c84] shrink-0">
            {errorCount} Fehler
          </span>
        )}
      </button>

      {expanded && (
        <div className="px-2.5 pb-2.5 pt-1.5 space-y-1.5 border-t border-white/[0.06] bg-[#141413]">
          {items.map(({ event, toolResult }) => {
            if (event.type === 'tool_use') {
              return (
                <ToolStepRow
                  key={event.id}
                  event={event}
                  resultEvent={toolResult}
                  running={isActiveGroup}
                />
              );
            }
            if (event.type === 'thinking') {
              return <ThinkingStepRow key={event.id} content={event.content} />;
            }
            if (event.type === 'tool_result') {
              return (
                <pre
                  key={event.id}
                  className="rounded-md bg-[#111110] border border-white/[0.06] p-2 text-[11px] font-mono text-[#c5c1b8] whitespace-pre-wrap max-h-48 overflow-auto m-0"
                >
                  {event.content}
                </pre>
              );
            }
            return (
              <div
                key={event.id}
                className="text-[11px] text-[#837f77] flex items-start gap-1.5 px-1 py-0.5"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[#6d6962] mt-1.5 shrink-0" />
                <span className="break-words">
                  {event.title ? <strong className="text-[#a8a49b]">{event.title}: </strong> : null}
                  {event.content}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export type GroupedStreamBlock<T extends ActivityEventLike> =
  | { kind: 'activity'; id: string; items: Array<{ event: T; toolResult?: T }> }
  | { kind: 'single'; event: T };

export function groupEventsForDisplay<T extends ActivityEventLike>(
  events: T[],
): GroupedStreamBlock<T>[] {
  // 1. Pair tool_use with matching tool_result
  const resultByToolId = new Map<string, T>();
  const consumedResultIds = new Set<string>();

  for (const ev of events) {
    if (ev.type === 'tool_result' && typeof ev.metadata?.toolUseId === 'string') {
      resultByToolId.set(ev.metadata.toolUseId, ev);
    }
  }

  const paired: Array<{ event: T; toolResult?: T }> = [];
  for (const ev of events) {
    if (ev.type === 'tool_use' && typeof ev.metadata?.toolUseId === 'string') {
      const res = resultByToolId.get(ev.metadata.toolUseId);
      if (res) consumedResultIds.add(res.id);
      paired.push({ event: ev, toolResult: res });
    } else if (ev.type === 'tool_result' && consumedResultIds.has(ev.id)) {
      continue;
    } else {
      paired.push({ event: ev });
    }
  }

  // 2. Collapse consecutive internal activity steps (thinking, tool_use, tool_result, plain status) into one expandable group
  const blocks: GroupedStreamBlock<T>[] = [];
  let currentGroup: Array<{ event: T; toolResult?: T }> = [];

  const flushGroup = () => {
    if (currentGroup.length === 0) return;
    blocks.push({
      kind: 'activity',
      id: `grp-${currentGroup[0]!.event.id}`,
      items: currentGroup,
    });
    currentGroup = [];
  };

  for (const item of paired) {
    const ev = item.event;
    const isThreadActionCard =
      ev.type === 'status' && typeof ev.metadata?.threadId === 'string';
    const isInternalActivity =
      ev.type === 'thinking' ||
      ev.type === 'tool_use' ||
      ev.type === 'tool_result' ||
      (ev.type === 'status' && !isThreadActionCard);

    if (isInternalActivity) {
      currentGroup.push(item);
    } else {
      flushGroup();
      blocks.push({ kind: 'single', event: ev });
    }
  }
  flushGroup();

  return blocks;
}
