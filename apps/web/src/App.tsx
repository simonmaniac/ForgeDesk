import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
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
import { ProjectModal } from './components/ProjectModal';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { ThreadInspector } from './components/ThreadInspector';

export function App() {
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

  const [rightTab, setRightTab] = useState<'threads' | 'context'>('threads');
  const [projectModal, setProjectModal] = useState<{
    open: boolean;
    mode: 'create' | 'edit';
  }>({ open: false, mode: 'create' });
  const [settingsOpen, setSettingsOpen] = useState(false);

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

  // Load threads when selected project changes
  useEffect(() => {
    if (!selectedProjectId) return;
    void (async () => {
      try {
        const { threads } = await api.listThreads(selectedProjectId);
        setThreadsByProject((prev) => ({ ...prev, [selectedProjectId]: threads }));
        setSelectedThreadId((curr) => {
          if (curr && threads.some((t) => t.id === curr)) return curr;
          return threads[0]?.id ?? null;
        });
      } catch (err) {
        console.error('Threads konnten nicht geladen werden:', err);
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

  const upsertProject = useCallback((project: ProjectDto) => {
    setProjects((prev) => {
      const idx = prev.findIndex((p) => p.id === project.id);
      const next = idx >= 0 ? [...prev.slice(0, idx), project, ...prev.slice(idx + 1)] : [project, ...prev];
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
          // Clear matching streaming buffer when finalized assistant/thinking block arrives
          if (ev.type === 'assistant_message' || ev.type === 'thinking' || ev.type === 'result') {
            setStreamingByThread((prev) => {
              const curr = prev[ev.threadId];
              if (!curr) return prev;
              return {
                ...prev,
                [ev.threadId]: {
                  assistant: ev.type === 'assistant_message' || ev.type === 'result' ? '' : curr.assistant,
                  thinking: ev.type === 'thinking' || ev.type === 'result' ? '' : curr.thinking,
                },
              };
            });
          }

          setEventsByThread((prev) => {
            const list = prev[ev.threadId] ?? [];
            // Replace ephemeral progress events cleanly instead of stacking them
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
        case 'usage:updated':
          setUsage(event.payload);
          break;
        default:
          break;
      }
    },
    [upsertProject, upsertThread],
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

  const handleTogglePin = async () => {
    if (!selectedProject) return;
    const updated = await api.updateProject(selectedProject.id, { pinned: !selectedProject.pinned });
    upsertProject(updated);
  };

  const handleDeleteProject = async () => {
    if (!selectedProject) return;
    const confirmed = window.confirm(
      `Projekt "${selectedProject.name}" wirklich löschen? Lokale Dateien auf deiner Festplatte bleiben unberührt.`,
    );
    if (!confirmed) return;
    await api.deleteProject(selectedProject.id);
    setProjects((prev) => {
      const remaining = prev.filter((p) => p.id !== selectedProject.id);
      setSelectedProjectId(remaining[0]?.id ?? null);
      return remaining;
    });
  };

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[#141413] text-[#eceae4]">
      <Sidebar
        projects={projects}
        selectedProjectId={selectedProjectId}
        onSelectProject={(id) => {
          setSelectedProjectId(id);
          setRightTab('threads');
        }}
        onCreateProject={() => setProjectModal({ open: true, mode: 'create' })}
        onOpenSettings={() => setSettingsOpen(true)}
        usage={usage}
        settings={settings}
        wsState={wsState}
      />

      <CenterPanel
        project={selectedProject}
        threads={projectThreads}
        selectedThreadId={selectedThreadId}
        models={models}
        settings={settings}
        onSelectThread={(threadId) => {
          setSelectedThreadId(threadId);
          setRightTab('threads');
        }}
        onThreadCreated={(thread) => {
          upsertThread(thread);
          setSelectedThreadId(thread.id);
          setRightTab('threads');
        }}
        onEditProject={() => setProjectModal({ open: true, mode: 'edit' })}
        onTogglePin={() => void handleTogglePin()}
        onDeleteProject={() => void handleDeleteProject()}
        onOpenContextTab={() => setRightTab('context')}
        onOpenSettings={() => setSettingsOpen(true)}
        onCreateProject={() => setProjectModal({ open: true, mode: 'create' })}
      />

      <ThreadInspector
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
        onThreadDeleted={(threadId) => {
          if (!selectedProjectId) return;
          setThreadsByProject((prev) => {
            const next = (prev[selectedProjectId] ?? []).filter((t) => t.id !== threadId);
            setSelectedThreadId(next[0]?.id ?? null);
            return { ...prev, [selectedProjectId]: next };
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
          defaultPermissionProfile={settings?.defaultPermissionProfile ?? 'confirm_destructive'}
          onClose={() => setProjectModal({ open: false, mode: 'create' })}
          onSaved={(saved) => {
            upsertProject(saved);
            setSelectedProjectId(saved.id);
          }}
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
    </div>
  );
}
