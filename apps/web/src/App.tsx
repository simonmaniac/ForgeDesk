import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  CoordinatorEventDto,
  CoordinatorSessionDto,
  DecisionCardDto,
  ModelDefinition,
  ProjectDto,
  ServerWsEvent,
  SettingsStatusDto,
  ThreadDto,
  ThreadEventDto,
  UsageSummaryDto,
} from '@forgedesk/shared';
import { api } from './api/client';
import { useDaemonWebSocket } from './api/ws';
import { CenterPanel } from './components/CenterPanel';
import { CloneProjectModal } from './components/CloneProjectModal';
import { CompareModelsModal } from './components/CompareModelsModal';
import { ProjectModal } from './components/ProjectModal';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { ThreadInspector } from './components/ThreadInspector';
import { UsageModal } from './components/UsageModal';

const STORAGE_SIDEBAR_W = 'forgedesk_sidebar_width';
const STORAGE_INSPECTOR_W = 'forgedesk_inspector_width';
const DEFAULT_SIDEBAR_W = 268;
const DEFAULT_INSPECTOR_W = 520;
const MIN_SIDEBAR_W = 200;
const MAX_SIDEBAR_W = 420;
const MIN_CENTER_W = 320;
const MIN_INSPECTOR_W = 320;

function readStoredWidth(key: string, fallback: number): number {
  try {
    const raw = window.localStorage.getItem(key);
    const num = raw ? Number(raw) : NaN;
    return Number.isFinite(num) && num > 0 ? num : fallback;
  } catch {
    return fallback;
  }
}

export function App() {
  const [sidebarWidth, setSidebarWidth] = useState<number>(() =>
    readStoredWidth(STORAGE_SIDEBAR_W, DEFAULT_SIDEBAR_W),
  );
  const [inspectorWidth, setInspectorWidth] = useState<number>(() =>
    readStoredWidth(STORAGE_INSPECTOR_W, DEFAULT_INSPECTOR_W),
  );
  const [draggingDivider, setDraggingDivider] = useState<'left' | 'right' | null>(null);

  const [projects, setProjects] = useState<ProjectDto[]>([]);
  const [models, setModels] = useState<ModelDefinition[]>([]);
  const [modelsSource, setModelsSource] = useState<'live' | 'fallback'>('fallback');
  const [settings, setSettings] = useState<SettingsStatusDto | null>(null);
  const [usage, setUsage] = useState<UsageSummaryDto | null>(null);

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [threadsByProject, setThreadsByProject] = useState<Record<string, ThreadDto[]>>({});
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [eventsByThread, setEventsByThread] = useState<Record<string, ThreadEventDto[]>>({});
  const [streamingByThread, setStreamingByThread] = useState<
    Record<string, { assistant: string; thinking: string }>
  >({});

  // Phase 2: Coordinator & Decision Cards state
  const [coordinatorByProject, setCoordinatorByProject] = useState<
    Record<string, CoordinatorSessionDto>
  >({});
  const [coordEventsByProject, setCoordEventsByProject] = useState<
    Record<string, CoordinatorEventDto[]>
  >({});
  const [coordStreamingByProject, setCoordStreamingByProject] = useState<
    Record<string, { assistant: string; thinking: string }>
  >({});
  const [decisionsByProject, setDecisionsByProject] = useState<Record<string, DecisionCardDto[]>>(
    {},
  );

  const [rightTab, setRightTab] = useState<'threads' | 'context'>('threads');
  const [projectModal, setProjectModal] = useState<{
    open: boolean;
    mode: 'create' | 'edit';
  }>({ open: false, mode: 'create' });
  const [cloneModalOpen, setCloneModalOpen] = useState(false);
  const [compareModalOpen, setCompareModalOpen] = useState(false);
  const [compareThreadsByProject, setCompareThreadsByProject] = useState<Record<string, string[]>>(
    {},
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [usageOpen, setUsageOpen] = useState(false);

  // Persist widths and handle column drag-resizing
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_SIDEBAR_W, String(Math.round(sidebarWidth)));
      window.localStorage.setItem(STORAGE_INSPECTOR_W, String(Math.round(inspectorWidth)));
    } catch {
      // Ignore storage quota errors
    }
  }, [sidebarWidth, inspectorWidth]);

  useEffect(() => {
    if (!draggingDivider) return;

    const handleMove = (e: MouseEvent) => {
      const vw = window.innerWidth;
      if (draggingDivider === 'left') {
        const maxLeft = Math.min(MAX_SIDEBAR_W, vw - inspectorWidth - MIN_CENTER_W);
        const next = Math.max(MIN_SIDEBAR_W, Math.min(maxLeft, e.clientX));
        setSidebarWidth(next);
      } else {
        const maxRight = Math.max(MIN_INSPECTOR_W, vw - sidebarWidth - MIN_CENTER_W);
        const next = Math.max(MIN_INSPECTOR_W, Math.min(maxRight, vw - e.clientX));
        setInspectorWidth(next);
      }
    };

    const handleUp = () => {
      setDraggingDivider(null);
    };

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);

    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [draggingDivider, sidebarWidth, inspectorWidth]);

  // Keep columns within viewport bounds on window resize
  useEffect(() => {
    const handleResize = () => {
      const vw = window.innerWidth;
      setInspectorWidth((curr) => {
        const maxRight = Math.max(MIN_INSPECTOR_W, vw - sidebarWidth - MIN_CENTER_W);
        return Math.min(curr, maxRight);
      });
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [sidebarWidth]);

  // Initial bootstrap load
  useEffect(() => {
    void (async () => {
      try {
        const [projRes, modelRes, settingsRes, usageRes] = await Promise.all([
          api.listProjects(),
          api.getModels(),
          api.getSettings(),
          api.getUsage(),
        ]);
        setProjects(projRes.projects);
        setModels(modelRes.models);
        setModelsSource(modelRes.source);
        setSettings(settingsRes);
        setUsage(usageRes);
        if (projRes.projects.length > 0) {
          setSelectedProjectId((curr) => curr ?? projRes.projects[0]!.id);
        }
      } catch (err) {
        console.error('ForgeDesk Initialisierung fehlgeschlagen:', err);
      }
    })();
  }, []);

  // Load project threads, coordinator chat, and decision cards when selected project changes
  useEffect(() => {
    if (!selectedProjectId) return;
    void (async () => {
      try {
        const [threadsRes, coordRes, decisionsRes] = await Promise.all([
          api.listThreads(selectedProjectId),
          api.getCoordinator(selectedProjectId),
          api.listProjectDecisions(selectedProjectId),
        ]);
        setThreadsByProject((prev) => ({ ...prev, [selectedProjectId]: threadsRes.threads }));
        setSelectedThreadId((curr) => {
          if (curr && threadsRes.threads.some((t) => t.id === curr)) return curr;
          return null;
        });
        setCoordinatorByProject((prev) => ({ ...prev, [selectedProjectId]: coordRes.session }));
        setCoordEventsByProject((prev) => ({ ...prev, [selectedProjectId]: coordRes.events }));
        setDecisionsByProject((prev) => ({
          ...prev,
          [selectedProjectId]: decisionsRes.decisions,
        }));
      } catch (err) {
        console.error('Projektdaten konnten nicht geladen werden:', err);
      }
    })();
  }, [selectedProjectId]);

  // Load thread events when selected thread changes
  useEffect(() => {
    if (!selectedThreadId) return;
    void (async () => {
      try {
        const { events } = await api.getThreadEvents(selectedThreadId);
        setEventsByThread((prev) => ({ ...prev, [selectedThreadId]: events }));
      } catch (err) {
        console.error('Thread-Events konnten nicht geladen werden:', err);
      }
    })();
  }, [selectedThreadId]);

  // Load thread events for all active A/B comparison threads when compare modal is open
  const activeCompareIds = selectedProjectId ? compareThreadsByProject[selectedProjectId] ?? [] : [];
  const activeCompareKey = activeCompareIds.join(',');
  useEffect(() => {
    if (!compareModalOpen || !activeCompareKey) return;
    const ids = activeCompareKey.split(',').filter(Boolean);
    void Promise.all(
      ids.map(async (tid) => {
        try {
          const { events } = await api.getThreadEvents(tid);
          setEventsByThread((prev) => ({ ...prev, [tid]: events }));
        } catch {
          // Ignore individual fetch errors
        }
      }),
    );
  }, [compareModalOpen, activeCompareKey]);

  const upsertProject = useCallback((project: ProjectDto) => {
    setProjects((prev) => {
      const idx = prev.findIndex((p) => p.id === project.id);
      const next =
        idx >= 0 ? [...prev.slice(0, idx), project, ...prev.slice(idx + 1)] : [project, ...prev];
      return next.sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.updatedAt.localeCompare(a.updatedAt);
      });
    });
  }, []);

  const upsertThread = useCallback((thread: ThreadDto) => {
    setThreadsByProject((prev) => {
      const list = prev[thread.projectId] ?? [];
      const idx = list.findIndex((t) => t.id === thread.id);
      const nextList =
        idx >= 0 ? [...list.slice(0, idx), thread, ...list.slice(idx + 1)] : [thread, ...list];
      nextList.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      return { ...prev, [thread.projectId]: nextList };
    });
  }, []);

  const upsertDecision = useCallback((card: DecisionCardDto) => {
    setDecisionsByProject((prev) => {
      const list = prev[card.projectId] ?? [];
      const idx = list.findIndex((c) => c.id === card.id);
      const nextList =
        idx >= 0 ? [...list.slice(0, idx), card, ...list.slice(idx + 1)] : [card, ...list];
      return { ...prev, [card.projectId]: nextList };
    });
  }, []);

  const handleWsEvent = useCallback(
    (event: ServerWsEvent) => {
      switch (event.type) {
        case 'project:updated':
          upsertProject(event.payload);
          break;
        case 'project:deleted':
          setProjects((prev) => prev.filter((p) => p.id !== event.payload.projectId));
          setSelectedProjectId((curr) => (curr === event.payload.projectId ? null : curr));
          break;
        case 'thread:created':
          upsertThread(event.payload);
          // Automatically focus newly Coordinator-spawned threads in the right-hand inspector
          setSelectedThreadId((curr) => {
            if (event.payload.projectId === selectedProjectId) {
              return event.payload.id;
            }
            return curr;
          });
          if (event.payload.projectId === selectedProjectId) {
            setRightTab('threads');
          }
          break;
        case 'thread:updated':
          upsertThread(event.payload);
          if (event.payload.status !== 'running') {
            setStreamingByThread((prev) => {
              if (!prev[event.payload.id]) return prev;
              const copy = { ...prev };
              delete copy[event.payload.id];
              return copy;
            });
          }
          break;
        case 'thread:delta': {
          const { threadId, delta, streamKind } = event.payload;
          setStreamingByThread((prev) => {
            const curr = prev[threadId] ?? { assistant: '', thinking: '' };
            return {
              ...prev,
              [threadId]: {
                assistant: streamKind === 'assistant' ? curr.assistant + delta : curr.assistant,
                thinking: streamKind === 'thinking' ? curr.thinking + delta : curr.thinking,
              },
            };
          });
          break;
        }
        case 'thread:event': {
          const ev = event.payload;
          if (ev.type === 'assistant_message' || ev.type === 'thinking' || ev.type === 'result') {
            setStreamingByThread((prev) => {
              const curr = prev[ev.threadId];
              if (!curr) return prev;
              return {
                ...prev,
                [ev.threadId]: {
                  assistant:
                    ev.type === 'assistant_message' || ev.type === 'result' ? '' : curr.assistant,
                  thinking: ev.type === 'thinking' || ev.type === 'result' ? '' : curr.thinking,
                },
              };
            });
          }

          setEventsByThread((prev) => {
            const list = prev[ev.threadId] ?? [];
            if (ev.seq === -1) {
              const withoutOldProgress = list.filter((x) => x.seq !== -1);
              return { ...prev, [ev.threadId]: [...withoutOldProgress, ev] };
            }
            if (list.some((x) => x.id === ev.id)) return prev;
            const cleaned = list.filter((x) => x.seq !== -1);
            return { ...prev, [ev.threadId]: [...cleaned, ev] };
          });
          break;
        }
        case 'coordinator:updated': {
          const session = event.payload;
          setCoordinatorByProject((prev) => ({ ...prev, [session.projectId]: session }));
          if (session.status !== 'running') {
            setCoordStreamingByProject((prev) => {
              if (!prev[session.projectId]) return prev;
              const copy = { ...prev };
              delete copy[session.projectId];
              return copy;
            });
          }
          break;
        }
        case 'coordinator:delta': {
          const { projectId, delta, streamKind } = event.payload;
          setCoordStreamingByProject((prev) => {
            const curr = prev[projectId] ?? { assistant: '', thinking: '' };
            return {
              ...prev,
              [projectId]: {
                assistant: streamKind === 'assistant' ? curr.assistant + delta : curr.assistant,
                thinking: streamKind === 'thinking' ? curr.thinking + delta : curr.thinking,
              },
            };
          });
          break;
        }
        case 'coordinator:event': {
          const ev = event.payload;
          if (ev.type === 'assistant_message' || ev.type === 'thinking' || ev.type === 'result') {
            setCoordStreamingByProject((prev) => {
              const curr = prev[ev.projectId];
              if (!curr) return prev;
              return {
                ...prev,
                [ev.projectId]: {
                  assistant:
                    ev.type === 'assistant_message' || ev.type === 'result' ? '' : curr.assistant,
                  thinking: ev.type === 'thinking' || ev.type === 'result' ? '' : curr.thinking,
                },
              };
            });
          }
          setCoordEventsByProject((prev) => {
            const list = prev[ev.projectId] ?? [];
            if (list.some((x) => x.id === ev.id)) return prev;
            return { ...prev, [ev.projectId]: [...list, ev] };
          });
          break;
        }
        case 'decision:created':
        case 'decision:updated':
          upsertDecision(event.payload);
          break;
        case 'usage:updated':
          setUsage(event.payload);
          break;
        default:
          break;
      }
    },
    [selectedProjectId, upsertDecision, upsertProject, upsertThread],
  );

  const wsState = useDaemonWebSocket(handleWsEvent);

  const selectedProject = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) ?? null,
    [projects, selectedProjectId],
  );

  const projectThreads = useMemo(
    () => (selectedProjectId ? threadsByProject[selectedProjectId] ?? [] : []),
    [threadsByProject, selectedProjectId],
  );

  const selectedThread = useMemo(
    () => projectThreads.find((t) => t.id === selectedThreadId) ?? null,
    [projectThreads, selectedThreadId],
  );

  const selectedEvents = useMemo(
    () => (selectedThreadId ? eventsByThread[selectedThreadId] ?? [] : []),
    [eventsByThread, selectedThreadId],
  );

  const selectedStream = selectedThreadId ? streamingByThread[selectedThreadId] : undefined;

  const selectedCoordinator = selectedProjectId
    ? coordinatorByProject[selectedProjectId] ?? null
    : null;
  const selectedCoordEvents = selectedProjectId ? coordEventsByProject[selectedProjectId] ?? [] : [];
  const selectedCoordStream = selectedProjectId
    ? coordStreamingByProject[selectedProjectId]
    : undefined;
  const selectedDecisions = selectedProjectId ? decisionsByProject[selectedProjectId] ?? [] : [];

  const handleTogglePin = async () => {
    if (!selectedProject) return;
    const updated = await api.updateProject(selectedProject.id, { pinned: !selectedProject.pinned });
    upsertProject(updated);
  };

  const handleDeleteProject = async () => {
    if (!selectedProject) return;
    const targetId = selectedProject.id;
    const confirmed = window.confirm(
      `Projekt "${selectedProject.name}" wirklich löschen? Lokale Dateien auf deiner Festplatte bleiben unberührt.`,
    );
    if (!confirmed) return;
    try {
      await api.deleteProject(targetId);
      setProjects((prev) => {
        const remaining = prev.filter((p) => p.id !== targetId);
        setSelectedProjectId(remaining[0]?.id ?? null);
        return remaining;
      });
      setThreadsByProject((prev) => {
        const copy = { ...prev };
        delete copy[targetId];
        return copy;
      });
      setCoordinatorByProject((prev) => {
        const copy = { ...prev };
        delete copy[targetId];
        return copy;
      });
      setCoordEventsByProject((prev) => {
        const copy = { ...prev };
        delete copy[targetId];
        return copy;
      });
      setDecisionsByProject((prev) => {
        const copy = { ...prev };
        delete copy[targetId];
        return copy;
      });
    } catch (err) {
      window.alert(
        `Projekt konnte nicht gelöscht werden: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  };

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[#141413] text-[#eceae4]">
      <Sidebar
        width={sidebarWidth}
        projects={projects}
        selectedProjectId={selectedProjectId}
        onSelectProject={(id) => {
          setSelectedProjectId(id);
          setRightTab('threads');
        }}
        onCreateProject={() => setProjectModal({ open: true, mode: 'create' })}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenUsage={() => setUsageOpen(true)}
        usage={usage}
        settings={settings}
        wsState={wsState}
      />

      {/* Left Resize Divider (Sidebar <-> Coordinator) */}
      <div
        role="separator"
        aria-orientation="vertical"
        title="Breite anpassen (Doppelklick zum Zurücksetzen)"
        onMouseDown={() => setDraggingDivider('left')}
        onDoubleClick={() => setSidebarWidth(DEFAULT_SIDEBAR_W)}
        className={`w-[5px] -mx-[2px] z-20 shrink-0 cursor-col-resize relative group flex items-center justify-center`}
      >
        <div
          className={`w-[1px] h-full transition-colors ${
            draggingDivider === 'left'
              ? 'w-[2px] bg-[#d97757]'
              : 'bg-white/[0.08] group-hover:w-[2px] group-hover:bg-[#d97757]/70'
          }`}
        />
      </div>

      <CenterPanel
        project={selectedProject}
        coordinator={selectedCoordinator}
        coordinatorEvents={selectedCoordEvents}
        streamingText={selectedCoordStream?.assistant ?? ''}
        streamingThinking={selectedCoordStream?.thinking ?? ''}
        decisions={selectedDecisions}
        models={models}
        settings={settings}
        hasActiveCompare={
          selectedProjectId ? (compareThreadsByProject[selectedProjectId]?.length ?? 0) > 0 : false
        }
        onSettingsUpdated={setSettings}
        onSelectThread={(threadId) => {
          setSelectedThreadId(threadId);
          setRightTab('threads');
        }}
        onDecisionUpdated={upsertDecision}
        onCoordinatorUpdated={(session) =>
          setCoordinatorByProject((prev) => ({ ...prev, [session.projectId]: session }))
        }
        onCoordinatorReset={() => {
          if (!selectedProjectId) return;
          setCoordEventsByProject((prev) => ({ ...prev, [selectedProjectId]: [] }));
        }}
        onOpenCompare={() => setCompareModalOpen(true)}
        onCloneProject={() => setCloneModalOpen(true)}
        onEditProject={() => setProjectModal({ open: true, mode: 'edit' })}
        onTogglePin={() => void handleTogglePin()}
        onDeleteProject={() => void handleDeleteProject()}
        onOpenContextTab={() => setRightTab('context')}
        onOpenSettings={() => setSettingsOpen(true)}
        onCreateProject={() => setProjectModal({ open: true, mode: 'create' })}
      />

      {/* Right Resize Divider (Coordinator <-> Thread Inspector) */}
      <div
        role="separator"
        aria-orientation="vertical"
        title="Breite anpassen (Doppelklick zum Zurücksetzen)"
        onMouseDown={() => setDraggingDivider('right')}
        onDoubleClick={() => setInspectorWidth(DEFAULT_INSPECTOR_W)}
        className={`w-[5px] -mx-[2px] z-20 shrink-0 cursor-col-resize relative group flex items-center justify-center`}
      >
        <div
          className={`w-[1px] h-full transition-colors ${
            draggingDivider === 'right'
              ? 'w-[2px] bg-[#d97757]'
              : 'bg-white/[0.08] group-hover:w-[2px] group-hover:bg-[#d97757]/70'
          }`}
        />
      </div>

      <ThreadInspector
        width={inspectorWidth}
        project={selectedProject}
        threads={projectThreads}
        selectedThread={selectedThread}
        events={selectedEvents}
        streamingText={selectedStream?.assistant ?? ''}
        streamingThinking={selectedStream?.thinking ?? ''}
        models={models}
        activeTab={rightTab}
        onTabChange={setRightTab}
        onSelectThread={setSelectedThreadId}
        onThreadUpdated={upsertThread}
        onThreadDeleted={(threadId) => {
          if (!selectedProjectId) return;
          setThreadsByProject((prev) => {
            const next = (prev[selectedProjectId] ?? []).filter((t) => t.id !== threadId);
            setSelectedThreadId((curr) => (curr === threadId ? null : curr));
            return { ...prev, [selectedProjectId]: next };
          });
          setCompareThreadsByProject((prev) => {
            const list = prev[selectedProjectId];
            if (!list || !list.includes(threadId)) return prev;
            return { ...prev, [selectedProjectId]: list.filter((id) => id !== threadId) };
          });
        }}
        onProjectUpdated={upsertProject}
      />

      {projectModal.open && (
        <ProjectModal
          mode={projectModal.mode}
          initialProject={projectModal.mode === 'edit' ? selectedProject : null}
          models={models}
          defaultModel={settings?.defaultModel ?? 'sonnet'}
          defaultEffort={settings?.defaultEffort ?? 'medium'}
          defaultPermissionProfile={settings?.defaultPermissionProfile ?? 'confirm_destructive'}
          onClose={() => setProjectModal({ open: false, mode: 'create' })}
          onSaved={(saved) => {
            upsertProject(saved);
            setSelectedProjectId(saved.id);
          }}
        />
      )}

      {cloneModalOpen && selectedProject && (
        <CloneProjectModal
          project={selectedProject}
          onClose={() => setCloneModalOpen(false)}
          onCloned={(cloned) => {
            upsertProject(cloned);
            setSelectedProjectId(cloned.id);
            setSelectedThreadId(null);
            setRightTab('threads');
          }}
        />
      )}

      {compareModalOpen && selectedProject && (
        <CompareModelsModal
          project={selectedProject}
          models={models}
          activeCompareThreadIds={compareThreadsByProject[selectedProject.id] ?? []}
          threads={projectThreads}
          eventsByThread={eventsByThread}
          streamingByThread={streamingByThread}
          onStarted={(threadIds) => {
            setCompareThreadsByProject((prev) => ({
              ...prev,
              [selectedProject.id]: threadIds,
            }));
          }}
          onResetCompare={() => {
            setCompareThreadsByProject((prev) => {
              const copy = { ...prev };
              delete copy[selectedProject.id];
              return copy;
            });
          }}
          onOpenThread={(threadId) => {
            setSelectedThreadId(threadId);
            setRightTab('threads');
          }}
          onClose={() => setCompareModalOpen(false)}
        />
      )}

      {settingsOpen && settings && (
        <SettingsModal
          settings={settings}
          models={models}
          modelsSource={modelsSource}
          onClose={() => setSettingsOpen(false)}
          onUpdated={(next) => {
            setSettings(next);
            void api.getUsage().then(setUsage);
          }}
          onModelsLoaded={(nextModels, source) => {
            setModels(nextModels);
            setModelsSource(source);
          }}
        />
      )}

      {usageOpen && <UsageModal usage={usage} onClose={() => setUsageOpen(false)} />}
    </div>
  );
}
