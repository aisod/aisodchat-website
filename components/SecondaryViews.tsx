"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ChatBubbleIcon,
  CloseIcon,
  DocumentIcon,
  FolderIcon,
  PlusIcon,
  SearchIcon,
  SlidersIcon,
  TrashIcon,
} from "./Icons";
import {
  AISOD_MODELS,
  type ChatThread,
  type DocumentItem,
  type ModelId,
  type ProjectFile,
  type ProjectItem,
} from "@/lib/types";

interface SearchModalProps {
  open: boolean;
  threads: ChatThread[];
  documents: DocumentItem[];
  onClose: () => void;
  onSelectThread: (id: string) => void;
  onOpenDocument: (id: string) => void;
}

export function SearchModal({
  open,
  threads,
  documents,
  onClose,
  onSelectThread,
  onOpenDocument,
}: SearchModalProps) {
  const [query, setQuery] = useState("");
  if (!open) return null;

  const q = query.trim().toLowerCase();
  const matchedThreads = threads.filter(
    (t) =>
      !q ||
      t.title.toLowerCase().includes(q) ||
      t.messages.some((m) => m.content.toLowerCase().includes(q))
  );
  const matchedDocs = documents.filter(
    (d) =>
      !q ||
      d.title.toLowerCase().includes(q) ||
      d.filename.toLowerCase().includes(q)
  );

  return (
    <div
      className="screen-overlay z-50 flex items-start justify-center bg-slate-900/25 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-h-full flex flex-col sm:mt-[min(8dvh,60px)] sm:max-h-[88%] max-w-[560px] rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] overflow-hidden animate-fade-up"
        style={{ boxShadow: "var(--shadow-popover)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 flex items-center gap-2 pl-4 pr-1 h-13 border-b border-[var(--border-hairline)]">
          <SearchIcon size={16} className="text-[var(--ink-muted)]" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search chats & docs…"
            className="flex-1 min-w-0 bg-transparent text-[14.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-faint)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="size-10 shrink-0 grid place-items-center text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
          >
            <CloseIcon size={15} />
          </button>
        </div>

        <div className="max-h-[420px] overflow-y-auto overscroll-contain p-3 space-y-4">
          {matchedThreads.length > 0 && (
            <div>
              <div className="px-2.5 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-faint)]">
                Chats
              </div>
              {matchedThreads.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    onSelectThread(t.id);
                    onClose();
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-[var(--bg-hover)] text-left transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <ChatBubbleIcon size={14} className="text-[var(--ink-muted)] shrink-0" />
                    <span className="text-[13.5px] font-medium text-[var(--ink-primary)] truncate">
                      {t.title}
                    </span>
                  </span>
                  <span className="text-[11.5px] text-[var(--ink-faint)] shrink-0 ml-2">
                    {t.updatedAt}
                  </span>
                </button>
              ))}
            </div>
          )}

          {matchedDocs.length > 0 && (
            <div>
              <div className="px-2.5 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-faint)]">
                Documents
              </div>
              {matchedDocs.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => {
                    onOpenDocument(d.id);
                    onClose();
                  }}
                  className="w-full flex items-center justify-between px-2.5 py-2 rounded-xl hover:bg-[var(--bg-hover)] text-left transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <DocumentIcon size={14} className="text-[#0066FF] shrink-0" />
                    <span className="text-[13.5px] font-medium text-[var(--ink-primary)] truncate">
                      {d.title}
                    </span>
                  </span>
                  <span className="text-[11.5px] text-[var(--ink-faint)] shrink-0 ml-2">
                    v{d.currentVersion}
                  </span>
                </button>
              ))}
            </div>
          )}

          {matchedThreads.length === 0 && matchedDocs.length === 0 && (
            <p className="py-8 text-center text-[13.5px] text-[var(--ink-muted)]">
              No matches for “{query}”.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

interface DocumentsLibraryViewProps {
  documents: DocumentItem[];
  onOpenDocument: (id: string) => void;
  onCreateDocument: () => void;
}

export function DocumentsLibraryView({
  documents,
  onOpenDocument,
  onCreateDocument,
}: DocumentsLibraryViewProps) {
  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-10 py-5 sm:py-8 wrap-anywhere">
      <div className="max-w-[920px] mx-auto">
        <div className="grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-2 sm:flex sm:justify-between sm:gap-4 mb-5 sm:mb-6">
          <div className="max-sm:contents">
            <h1 className="text-[24px] font-semibold tracking-tight text-[var(--ink-primary)]">
              Documents
            </h1>
            <p className="max-sm:row-start-2 max-sm:col-span-2 text-[13.5px] text-[var(--ink-muted)] mt-0.5">
              Specs, memos, and executable artifacts authored with Aisod 3A.
            </p>
          </div>
          <button
            type="button"
            onClick={onCreateDocument}
            className="h-10 sm:h-9 px-3 sm:px-3.5 shrink-0 whitespace-nowrap rounded-xl bg-[#0F172A] text-white text-[13px] font-medium flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer"
          >
            <PlusIcon size={14} />
            <span>New<span className="sr-only min-[380px]:not-sr-only"> document</span></span>
          </button>
        </div>

        {documents.length === 0 ? (
          <div className="py-20 px-6 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-sidebar)]/50 flex flex-col items-center text-center">
            <div className="w-11 h-11 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] flex items-center justify-center text-[var(--ink-muted)] mb-3.5">
              <DocumentIcon size={20} />
            </div>
            <h2 className="text-[15.5px] font-semibold text-[var(--ink-primary)]">
              No documents yet
            </h2>
            <p className="text-[13.5px] text-[var(--ink-muted)] mt-1 max-w-[340px]">
              Create a blank document or ask Aisod 3A to draft a spec in chat to open it in Canvas.
            </p>
            <button
              type="button"
              onClick={onCreateDocument}
              className="mt-5 h-9 px-4 rounded-xl bg-[#0F172A] text-white text-[13px] font-medium flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer"
            >
              <PlusIcon size={14} />
              New document
            </button>
          </div>
        ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {documents.map((doc) => {
            const latest = doc.versions[doc.versions.length - 1];
            return (
              <button
                key={doc.id}
                type="button"
                onClick={() => onOpenDocument(doc.id)}
                className="p-5 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] hover:border-[#0066FF]/50 text-left transition-all group cursor-pointer"
              >
                <div className="flex items-start justify-between gap-3 mb-3">
                  <div className="w-9 h-9 rounded-xl bg-[var(--bg-subtle)] group-hover:bg-[var(--bg-active)] text-[var(--ink-secondary)] group-hover:text-[#0066FF] flex items-center justify-center transition-colors">
                    <DocumentIcon size={17} />
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-[var(--bg-subtle)] text-[11.5px] font-medium text-[var(--ink-secondary)]">
                    v{doc.currentVersion} · {doc.status}
                  </span>
                </div>
                <div className="text-[15px] font-semibold text-[var(--ink-primary)]">
                  {doc.title}
                </div>
                <div className="text-[12.5px] text-[var(--ink-faint)] mt-0.5">
                  {doc.kind === "code" ? doc.filename : "Document"} · {latest?.updatedAt}
                </div>
                <p className="text-[12.5px] text-[var(--ink-muted)] mt-3 line-clamp-2">
                  {latest?.content.replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, "").replace(/[#>`*_]/g, "").replace(/\s+/g, " ").trim().slice(0, 130)}…
                </p>
              </button>
            );
          })}
        </div>
        )}
      </div>
    </div>
  );
}

const MAX_PROJECT_FILES = 10;
const MAX_PROJECT_FILE_BYTES = 100 * 1024;
const MAX_PROJECT_TOTAL_BYTES = 250 * 1024;

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  return kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb.toFixed(kb < 10 ? 1 : 0)} KB`;
}

export interface ProjectDraft {
  name: string;
  description: string;
  instructions: string;
  defaultModel: ModelId;
  files?: ProjectFile[];
}

interface ProjectsViewProps {
  projects: ProjectItem[];
  threads: ChatThread[];
  onCreateProject: (draft: ProjectDraft) => void;
  onUpdateProject: (project: ProjectItem) => void;
  onStartProjectChat: (project: ProjectItem) => void;
  onDeleteProject: (id: string) => void;
  onSelectThread: (id: string) => void;
}

export function ProjectsView({
  projects,
  threads,
  onCreateProject,
  onUpdateProject,
  onStartProjectChat,
  onDeleteProject,
  onSelectThread,
}: ProjectsViewProps) {
  const [editorMode, setEditorMode] = useState<"closed" | "create" | ProjectItem>("closed");

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-10 py-5 sm:py-8 wrap-anywhere">
      <div className="max-w-[920px] mx-auto">
        <div className="grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-2 sm:flex sm:justify-between sm:gap-4 mb-5 sm:mb-6">
          <div className="max-sm:contents">
            <h1 className="text-[24px] font-semibold tracking-tight text-[var(--ink-primary)]">
              Projects
            </h1>
            <p className="max-sm:row-start-2 max-sm:col-span-2 text-[13.5px] text-[var(--ink-muted)] mt-0.5">
              Group chats with custom instructions, knowledge files, and a default Aisod 3A model.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setEditorMode("create")}
            className="h-10 sm:h-9 px-3 sm:px-3.5 shrink-0 whitespace-nowrap rounded-xl bg-[#0F172A] text-white text-[13px] font-medium flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer"
          >
            <PlusIcon size={14} />
            <span>New<span className="sr-only min-[380px]:not-sr-only"> project</span></span>
          </button>
        </div>

        {projects.length === 0 ? (
          <div className="py-20 px-6 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-sidebar)]/50 flex flex-col items-center text-center">
            <div className="w-11 h-11 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] flex items-center justify-center text-[var(--ink-muted)] mb-3.5">
              <FolderIcon size={20} />
            </div>
            <h2 className="text-[15.5px] font-semibold text-[var(--ink-primary)]">
              No projects yet
            </h2>
            <p className="text-[13.5px] text-[var(--ink-muted)] mt-1 max-w-[360px]">
              Organize related chats with custom instructions, reference files, and a default Aisod 3A model.
            </p>
            <button
              type="button"
              onClick={() => setEditorMode("create")}
              className="mt-5 h-9 px-4 rounded-xl bg-[#0F172A] text-white text-[13px] font-medium flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer"
            >
              <PlusIcon size={14} />
              New project
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {projects.map((proj) => {
              const projThreads = threads.filter((t) => t.projectId === proj.id);
              const fileCount = proj.files?.length ?? 0;
              const hasInstructions = Boolean(proj.instructions?.trim());
              return (
                <div
                  key={proj.id}
                  className="p-4 sm:p-5 min-w-0 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2 mb-3">
                      <div className="shrink-0 w-9 h-9 rounded-xl bg-[var(--bg-subtle)] text-[#0066FF] flex items-center justify-center">
                        <FolderIcon size={17} />
                      </div>
                      <div className="flex items-center gap-0 sm:gap-1.5">
                        <span className="px-2.5 py-0.5 rounded-full text-[11.5px] font-medium bg-[var(--bg-subtle)] text-[var(--ink-secondary)]">
                          {AISOD_MODELS[proj.defaultModel].name}
                        </span>
                        <button
                          type="button"
                          title="Edit project & files"
                          onClick={() => setEditorMode(proj)}
                          className="p-2.5 sm:p-1.5 rounded-md text-[var(--ink-muted)] hover:text-[#0066FF] hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <SlidersIcon size={13} />
                        </button>
                        <button
                          type="button"
                          title="Delete project"
                          onClick={() => {
                            if (window.confirm(`Delete project "${proj.name}"? Its chats stay in your history.`)) {
                              onDeleteProject(proj.id);
                            }
                          }}
                          className="p-2.5 sm:p-1.5 rounded-md text-[var(--ink-faint)] hover:text-red-500 hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <CloseIcon size={13} />
                        </button>
                      </div>
                    </div>
                    <h3 className="text-[15.5px] font-semibold text-[var(--ink-primary)]">
                      {proj.name}
                    </h3>
                    {proj.description && (
                      <p className="text-[13px] text-[var(--ink-muted)] mt-1 line-clamp-2">
                        {proj.description}
                      </p>
                    )}

                    {(hasInstructions || fileCount > 0) && (
                      <div className="mt-2.5 flex flex-wrap gap-1.5">
                        {hasInstructions && (
                          <button
                            type="button"
                            onClick={() => setEditorMode(proj)}
                            className="px-2 py-0.5 rounded-md bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[11.5px] text-[var(--ink-secondary)] cursor-pointer"
                          >
                            Instructions set
                          </button>
                        )}
                        {fileCount > 0 && (
                          <button
                            type="button"
                            onClick={() => setEditorMode(proj)}
                            className="px-2 py-0.5 rounded-md bg-[var(--bg-active)] text-[#0066FF] text-[11.5px] font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <DocumentIcon size={11} />
                            {fileCount} knowledge {fileCount === 1 ? "file" : "files"}
                          </button>
                        )}
                      </div>
                    )}

                    {projThreads.length > 0 && (
                      <div className="mt-3 pt-3 border-t border-[var(--border-hairline)] space-y-1 max-h-[160px] overflow-y-auto">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-faint)] pb-0.5">
                          {projThreads.length} chat{projThreads.length === 1 ? "" : "s"}
                        </div>
                        {projThreads.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => onSelectThread(t.id)}
                            className="w-full text-left text-[12.5px] text-[var(--ink-secondary)] hover:text-[#0066FF] truncate flex items-center gap-2 py-0.5 cursor-pointer"
                          >
                            <ChatBubbleIcon size={12} className="shrink-0" />
                            <span className="truncate">{t.title}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onStartProjectChat(proj)}
                      className="flex-1 h-9 rounded-xl border border-[var(--border-strong)] hover:bg-[var(--bg-hover)] text-[13px] font-medium text-[var(--ink-primary)] transition-colors cursor-pointer"
                    >
                      New chat in project
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditorMode(proj)}
                      className="h-9 px-3 rounded-xl border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] text-[12.5px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
                    >
                      Edit
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {editorMode !== "closed" && (
        <ProjectEditorModal
          initial={editorMode === "create" ? null : editorMode}
          onClose={() => setEditorMode("closed")}
          onSave={(draft) => {
            if (editorMode === "create") {
              onCreateProject(draft);
            } else {
              onUpdateProject({
                ...editorMode,
                name: draft.name,
                description: draft.description,
                instructions: draft.instructions,
                defaultModel: draft.defaultModel,
                files: draft.files?.length ? draft.files : undefined,
              });
            }
            setEditorMode("closed");
          }}
        />
      )}
    </div>
  );
}

function ProjectEditorModal({
  initial,
  onClose,
  onSave,
}: {
  initial: ProjectItem | null;
  onClose: () => void;
  onSave: (draft: ProjectDraft) => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [instructions, setInstructions] = useState(initial?.instructions ?? "");
  const [defaultModel, setDefaultModel] = useState<ModelId>(initial?.defaultModel ?? "aisod-3a");
  const [files, setFiles] = useState<ProjectFile[]>(initial?.files ?? []);
  const [fileError, setFileError] = useState<string | null>(null);
  const [addingNote, setAddingNote] = useState(false);
  const [noteName, setNoteName] = useState("");
  const [noteContent, setNoteContent] = useState("");
  const [previewId, setPreviewId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const totalBytes = files.reduce((sum, f) => sum + f.size, 0);

  const handleUploadFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (picked.length === 0) return;
    setFileError(null);

    let runningBytes = totalBytes;
    const next: ProjectFile[] = [...files];
    const errors: string[] = [];

    for (const f of picked) {
      if (next.length >= MAX_PROJECT_FILES) {
        errors.push(`Maximum ${MAX_PROJECT_FILES} files per project.`);
        break;
      }
      if (f.size > MAX_PROJECT_FILE_BYTES) {
        errors.push(`${f.name} is over 100 KB.`);
        continue;
      }
      if (runningBytes + f.size > MAX_PROJECT_TOTAL_BYTES) {
        errors.push(`${f.name} exceeds the 250 KB project knowledge limit.`);
        continue;
      }
      const text = await f.text().catch(() => null);
      if (text === null || /\u0000/.test(text.slice(0, 2000))) {
        errors.push(`${f.name} isn't a plain text or code file.`);
        continue;
      }
      const trimmed = text.slice(0, 60000);
      const size = new Blob([trimmed]).size;
      runningBytes += size;
      next.push({
        id: `pf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: f.name,
        size,
        content: trimmed,
      });
    }

    setFiles(next);
    if (errors.length) setFileError(errors.join(" "));
  };

  const handleAddNote = () => {
    const content = noteContent.trim();
    if (!content) return;
    setFileError(null);
    if (files.length >= MAX_PROJECT_FILES) {
      setFileError(`Maximum ${MAX_PROJECT_FILES} files per project.`);
      return;
    }
    const trimmed = content.slice(0, 60000);
    const size = new Blob([trimmed]).size;
    if (totalBytes + size > MAX_PROJECT_TOTAL_BYTES) {
      setFileError("This note exceeds the 250 KB project knowledge limit.");
      return;
    }
    const rawName = noteName.trim() || `Note ${files.length + 1}.md`;
    const finalName = /\.[a-z0-9]+$/i.test(rawName) ? rawName : `${rawName}.md`;
    setFiles((prev) => [
      ...prev,
      {
        id: `pf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: finalName,
        size,
        content: trimmed,
      },
    ]);
    setNoteName("");
    setNoteContent("");
    setAddingNote(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSave({
      name: name.trim(),
      description: description.trim(),
      instructions: instructions.trim(),
      defaultModel,
      files,
    });
  };

  return (
    <div
      className="screen-overlay z-50 flex items-center justify-center bg-slate-900/35 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[600px] max-h-full sm:max-h-[min(88dvh,100%)] flex flex-col rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] overflow-hidden animate-fade-up"
        style={{ boxShadow: "var(--shadow-popover)" }}
      >
        <div className="flex items-center justify-between px-4 py-2 sm:px-5 sm:py-4 border-b border-[var(--border-hairline)] shrink-0">
          <h2 className="text-[16px] font-semibold text-[var(--ink-primary)]">
            {initial ? "Edit project" : "New project"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2.5 rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] cursor-pointer"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <div className="flex-1 overscroll-contain overflow-y-auto p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[12px] font-medium text-[var(--ink-secondary)] mb-1.5">
                Project name
              </label>
              <input
                autoFocus
                required
                type="text"
                placeholder="e.g. Q3 Product Launch"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full h-10 px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[13.5px] text-[var(--ink-primary)] focus:outline-none focus:border-[#0066FF]"
              />
            </div>
            <div>
              <label className="block text-[12px] font-medium text-[var(--ink-secondary)] mb-1.5">
                Default model
              </label>
              <select
                value={defaultModel}
                onChange={(e) => setDefaultModel(e.target.value as ModelId)}
                className="w-full h-10 px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[13.5px] text-[var(--ink-primary)] focus:outline-none focus:border-[#0066FF]"
              >
                <option value="aisod-3a">Aisod 3A</option>
                <option value="aisod-3a-uncensored">Aisod 3A Abliterated</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[12px] font-medium text-[var(--ink-secondary)] mb-1.5">
              Description
            </label>
            <input
              type="text"
              placeholder="Short summary shown on the project card (optional)"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[13.5px] text-[var(--ink-primary)] focus:outline-none focus:border-[#0066FF]"
            />
          </div>

          <div>
            <label className="block text-[12px] font-medium text-[var(--ink-secondary)] mb-1">
              Custom instructions
            </label>
            <p className="text-[12px] text-[var(--ink-faint)] mb-1.5">
              Applied to every chat inside this project — tone, role, constraints, or formatting rules.
            </p>
            <textarea
              rows={5}
              placeholder="e.g. You are a senior frontend engineer helping build our design system. Always answer with TypeScript examples and concise tradeoffs..."
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-canvas)] text-[13.5px] leading-relaxed text-[var(--ink-primary)] focus:outline-none focus:border-[#0066FF] resize-y"
            />
          </div>

          {/* Project Knowledge / Files */}
          <div className="pt-2 border-t border-[var(--border-hairline)] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                  Project knowledge
                </div>
                <div className="text-[12px] text-[var(--ink-faint)]">
                  {files.length} / {MAX_PROJECT_FILES} files · {formatBytes(totalBytes)} / 250 KB · Shared automatically with every chat in this project.
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".txt,.md,.markdown,.csv,.tsv,.json,.jsonl,.xml,.html,.htm,.css,.js,.jsx,.ts,.tsx,.py,.java,.c,.cc,.cpp,.h,.cs,.go,.rs,.rb,.php,.swift,.kt,.sql,.sh,.ps1,.yml,.yaml,.toml,.ini,.log"
                  className="hidden"
                  onChange={(e) => void handleUploadFiles(e)}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-8 px-3 rounded-lg border border-[var(--border-strong)] hover:bg-[var(--bg-hover)] text-[12.5px] font-medium text-[var(--ink-primary)] flex items-center gap-1.5 cursor-pointer"
                >
                  <PlusIcon size={13} />
                  Upload files
                </button>
                <button
                  type="button"
                  onClick={() => setAddingNote((v) => !v)}
                  className="h-8 px-3 rounded-lg border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] text-[12.5px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
                >
                  Add note
                </button>
              </div>
            </div>

            {fileError && (
              <div className="px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-[12px] text-red-600">
                {fileError}
              </div>
            )}

            {addingNote && (
              <div className="p-3.5 rounded-xl bg-[var(--bg-sidebar)] border border-[var(--border-hairline)] space-y-2.5">
                <input
                  type="text"
                  placeholder="Note filename (e.g. Brand_Voice.md)"
                  value={noteName}
                  onChange={(e) => setNoteName(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[13px] focus:outline-none focus:border-[#0066FF]"
                />
                <textarea
                  rows={4}
                  placeholder="Paste reference notes, specs, glossary, or background knowledge..."
                  value={noteContent}
                  onChange={(e) => setNoteContent(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[13px] leading-relaxed focus:outline-none focus:border-[#0066FF] resize-y"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAddingNote(false);
                      setNoteName("");
                      setNoteContent("");
                    }}
                    className="h-8 px-3 rounded-lg border border-[var(--border-hairline)] text-[12.5px] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleAddNote}
                    disabled={!noteContent.trim()}
                    className="h-8 px-3 rounded-lg bg-[#0066FF] disabled:opacity-40 text-white text-[12.5px] font-medium cursor-pointer"
                  >
                    Add to project
                  </button>
                </div>
              </div>
            )}

            {files.length > 0 && (
              <div className="space-y-1.5">
                {files.map((f) => {
                  const open = previewId === f.id;
                  return (
                    <div
                      key={f.id}
                      className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-sidebar)] overflow-hidden"
                    >
                      <div className="flex items-center justify-between gap-2 px-3 py-2">
                        <button
                          type="button"
                          onClick={() => setPreviewId(open ? null : f.id)}
                          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <DocumentIcon size={14} className="text-[#0066FF] shrink-0" />
                          <span className="text-[13px] font-medium text-[var(--ink-primary)] truncate">
                            {f.name}
                          </span>
                          <span className="text-[11.5px] text-[var(--ink-faint)] shrink-0">
                            {formatBytes(f.size)}
                          </span>
                        </button>
                        <button
                          type="button"
                          title="Remove file"
                          onClick={() => setFiles((prev) => prev.filter((x) => x.id !== f.id))}
                          className="p-1 rounded-md text-[var(--ink-faint)] hover:text-red-500 hover:bg-[var(--bg-hover)] cursor-pointer"
                        >
                          <TrashIcon size={13} />
                        </button>
                      </div>
                      {open && (
                        <pre className="px-3 pb-3 pt-1 max-h-40 overflow-auto text-[12px] font-mono text-[var(--ink-muted)] whitespace-pre-wrap border-t border-[var(--border-hairline)]">
                          {f.content.slice(0, 4000)}
                          {f.content.length > 4000 ? "\n…" : ""}
                        </pre>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="px-4 py-2.5 sm:px-5 sm:py-3.5 border-t border-[var(--border-hairline)] bg-[var(--bg-sidebar)]/50 flex justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3.5 rounded-xl border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] text-[13px] text-[var(--ink-secondary)] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!name.trim()}
            className="h-9 px-4 rounded-xl bg-[#0066FF] hover:bg-[#0055DD] disabled:opacity-40 text-white text-[13px] font-medium cursor-pointer"
          >
            {initial ? "Save changes" : "Create project"}
          </button>
        </div>
      </form>
    </div>
  );
}

interface GalleryImageItem {
  id: string;
  threadId: string;
  threadTitle: string;
  src: string;
  prompt: string;
  mode?: "generate" | "edit" | "upscale";
  aspectRatio?: string;
  style?: string;
}

/** Gallery of every image generated in the user's chats, newest first */
export function ImagesView({
  threads,
  onCreateImage,
  onViewImage,
}: {
  threads: ChatThread[];
  onCreateImage: () => void;
  onViewImage: (threadId: string, messageId: string) => void;
}) {
  const images: GalleryImageItem[] = threads
    .filter((t) => !t.isTemporary)
    .sort((a, b) => (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0))
    .flatMap((t) =>
      [...t.messages]
        .reverse()
        .filter((m) => m.imageGeneration?.status === "done" && m.imageGeneration.dataUrl)
        .map((m) => ({
          id: m.id,
          threadId: t.id,
          threadTitle: t.title,
          src: m.imageGeneration!.dataUrl!,
          prompt: m.imageGeneration!.prompt,
          mode: m.imageGeneration!.mode,
          aspectRatio: m.imageGeneration!.aspectRatio,
          style: m.imageGeneration!.style,
        }))
    );

  return (
    <div className="flex-1 overflow-y-auto px-4 sm:px-10 py-5 sm:py-8 wrap-anywhere">
      <div className="max-w-[1080px] mx-auto">
        <div className="grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-2 sm:flex sm:justify-between sm:gap-4 mb-5 sm:mb-6">
          <div className="max-sm:contents">
            <h1 className="text-[24px] font-semibold tracking-tight text-[var(--ink-primary)]">Images</h1>
            <p className="max-sm:row-start-2 max-sm:col-span-2 text-[13.5px] text-[var(--ink-muted)] mt-0.5">Everything you&apos;ve created with Aisod.</p>
          </div>
          <button
            type="button"
            onClick={onCreateImage}
            className="h-10 sm:h-9 px-3 sm:px-3.5 shrink-0 whitespace-nowrap rounded-xl bg-[#0F172A] text-white text-[13px] font-medium flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer"
          >
            <PlusIcon size={14} />
            <span>New<span className="sr-only min-[380px]:not-sr-only"> image</span></span>
          </button>
        </div>

        {images.length === 0 ? (
          <div className="py-20 px-6 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-sidebar)]/50 flex flex-col items-center text-center">
            <h2 className="text-[15.5px] font-semibold text-[var(--ink-primary)]">No images yet</h2>
            <p className="text-[13.5px] text-[var(--ink-muted)] mt-1 max-w-[340px]">
              Turn on Image in the message box and describe what you want.
            </p>
          </div>
        ) : (
          <div className="columns-1 sm:columns-2 lg:columns-3 xl:columns-4 gap-3.5 [&>*]:mb-3.5">
            {images.map((img) => {
              const meta = [
                img.mode === "upscale" ? "2× HD" : img.mode === "edit" ? "Edited" : img.aspectRatio,
                img.style,
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <button
                  key={`${img.threadId}-${img.id}`}
                  type="button"
                  onClick={() => onViewImage(img.threadId, img.id)}
                  className="group block w-full break-inside-avoid rounded-2xl overflow-hidden bg-[var(--bg-elevated)] border border-[var(--border-hairline)] hover:border-[#0066FF]/45 text-left transition-all cursor-pointer"
                >
                  <div className="relative overflow-hidden bg-[var(--bg-subtle)]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={img.src}
                      alt={img.prompt}
                      loading="lazy"
                      className="w-full h-auto block transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                    {img.mode === "upscale" && (
                      <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-full bg-slate-950/65 backdrop-blur-md text-white text-[11px] font-semibold">
                        2× HD
                      </span>
                    )}
                  </div>
                  <div className="p-3 space-y-1">
                    <p className="text-[12.5px] leading-snug text-[var(--ink-primary)] line-clamp-2">
                      {img.prompt}
                    </p>
                    <div className="text-[11.5px] text-[var(--ink-faint)] truncate">
                      {meta || img.threadTitle}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
