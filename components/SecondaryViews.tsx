"use client";

import React, { useState } from "react";
import {
  ChatBubbleIcon,
  CloseIcon,
  DocumentIcon,
  FolderIcon,
  PlusIcon,
  SearchIcon,
} from "./Icons";
import {
  AISOD_MODELS,
  type ChatThread,
  type DocumentItem,
  type ModelId,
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
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-slate-900/25 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[560px] rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] overflow-hidden animate-fade-up"
        style={{ boxShadow: "var(--shadow-popover)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 h-13 border-b border-[var(--border-hairline)]">
          <SearchIcon size={16} className="text-[var(--ink-muted)]" />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search chats and documents..."
            className="flex-1 bg-transparent text-[14.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-faint)] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
          >
            <CloseIcon size={15} />
          </button>
        </div>

        <div className="max-h-[420px] overflow-y-auto p-3 space-y-4">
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
    <div className="flex-1 overflow-y-auto px-6 sm:px-10 py-8">
      <div className="max-w-[920px] mx-auto">
        <div className="flex items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-[24px] font-semibold tracking-tight text-[var(--ink-primary)]">
              Documents
            </h1>
            <p className="text-[13.5px] text-[var(--ink-muted)] mt-0.5">
              Specs, memos, and executable artifacts authored with Aisod 3A.
            </p>
          </div>
          <button
            type="button"
            onClick={onCreateDocument}
            className="h-9 px-3.5 rounded-xl bg-[#0F172A] [[data-theme=dark]_&]:bg-[#0066FF] text-white text-[13px] font-medium flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer"
          >
            <PlusIcon size={14} />
            New document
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
              className="mt-5 h-9 px-4 rounded-xl bg-[#0F172A] [[data-theme=dark]_&]:bg-[#0066FF] text-white text-[13px] font-medium flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer"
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
                  {latest?.content.replace(/[#>`*-]/g, "").slice(0, 130)}...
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

interface ProjectsViewProps {
  projects: ProjectItem[];
  threads: ChatThread[];
  onCreateProject: (name: string, description: string, defaultModel: ModelId) => void;
  onStartProjectChat: (project: ProjectItem) => void;
  onDeleteProject: (id: string) => void;
  onSelectThread: (id: string) => void;
}

export function ProjectsView({
  projects,
  threads,
  onCreateProject,
  onStartProjectChat,
  onDeleteProject,
  onSelectThread,
}: ProjectsViewProps) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [defaultModel, setDefaultModel] = useState<ModelId>("aisod-3a");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onCreateProject(name.trim(), description.trim(), defaultModel);
    setName("");
    setDescription("");
    setCreating(false);
  };

  return (
    <div className="flex-1 overflow-y-auto px-6 sm:px-10 py-8">
      <div className="max-w-[920px] mx-auto">
        <div className="flex items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-[24px] font-semibold tracking-tight text-[var(--ink-primary)]">
              Projects
            </h1>
            <p className="text-[13.5px] text-[var(--ink-muted)] mt-0.5">
              Group chats, shared context, and default Aisod 3A model rules per workspace.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCreating((c) => !c)}
            className="h-9 px-3.5 rounded-xl bg-[#0F172A] [[data-theme=dark]_&]:bg-[#0066FF] text-white text-[13px] font-medium flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer"
          >
            <PlusIcon size={14} />
            New project
          </button>
        </div>

        {creating && (
          <form
            onSubmit={handleSubmit}
            className="mb-6 p-5 rounded-2xl bg-[var(--bg-sidebar)] border border-[var(--border-hairline)] space-y-3 animate-fade-up"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="Project name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="h-10 px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[13.5px] focus:outline-none focus:border-[#0066FF]"
              />
              <select
                value={defaultModel}
                onChange={(e) => setDefaultModel(e.target.value as ModelId)}
                className="h-10 px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[13.5px] focus:outline-none focus:border-[#0066FF]"
              >
                <option value="aisod-3a">Default: Aisod 3A</option>
                <option value="aisod-3a-uncensored">
                  Default: Aisod 3A Uncensored
                </option>
              </select>
            </div>
            <input
              type="text"
              placeholder="Short description or project instructions..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[13.5px] focus:outline-none focus:border-[#0066FF]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="h-9 px-3.5 rounded-xl border border-[var(--border-hairline)] text-[13px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 px-4 rounded-xl bg-[#0066FF] text-white text-[13px] font-medium cursor-pointer"
              >
                Create
              </button>
            </div>
          </form>
        )}

        {projects.length === 0 && !creating ? (
          <div className="py-20 px-6 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-sidebar)]/50 flex flex-col items-center text-center">
            <div className="w-11 h-11 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] flex items-center justify-center text-[var(--ink-muted)] mb-3.5">
              <FolderIcon size={20} />
            </div>
            <h2 className="text-[15.5px] font-semibold text-[var(--ink-primary)]">
              No projects yet
            </h2>
            <p className="text-[13.5px] text-[var(--ink-muted)] mt-1 max-w-[340px]">
              Organize related chats with custom instructions and a default Aisod 3A model.
            </p>
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="mt-5 h-9 px-4 rounded-xl bg-[#0F172A] [[data-theme=dark]_&]:bg-[#0066FF] text-white text-[13px] font-medium flex items-center gap-1.5 hover:opacity-90 transition-opacity cursor-pointer"
            >
              <PlusIcon size={14} />
              New project
            </button>
          </div>
        ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {projects.map((proj) => {
            const projThreads = threads.filter((t) => t.projectId === proj.id);
            return (
              <div
                key={proj.id}
                className="p-5 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div className="w-9 h-9 rounded-xl bg-[var(--bg-subtle)] text-[#0066FF] flex items-center justify-center">
                      <FolderIcon size={17} />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="px-2.5 py-0.5 rounded-full text-[11.5px] font-medium bg-[var(--bg-subtle)] text-[var(--ink-secondary)]">
                        {AISOD_MODELS[proj.defaultModel].name}
                      </span>
                      <button
                        type="button"
                        title="Delete project"
                        onClick={() => {
                          if (window.confirm(`Delete project "${proj.name}"? Its chats stay in your history.`)) {
                            onDeleteProject(proj.id);
                          }
                        }}
                        className="p-1 rounded-md text-[var(--ink-faint)] hover:text-red-500 hover:bg-[var(--bg-hover)] cursor-pointer"
                      >
                        <CloseIcon size={13} />
                      </button>
                    </div>
                  </div>
                  <h3 className="text-[15.5px] font-semibold text-[var(--ink-primary)]">
                    {proj.name}
                  </h3>
                  <p className="text-[13px] text-[var(--ink-muted)] mt-1">
                    {proj.description}
                  </p>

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

                <button
                  type="button"
                  onClick={() => onStartProjectChat(proj)}
                  className="h-9 rounded-xl border border-[var(--border-strong)] hover:bg-[var(--bg-hover)] text-[13px] font-medium text-[var(--ink-primary)] transition-colors cursor-pointer"
                >
                  New chat in project
                </button>
              </div>
            );
          })}
        </div>
        )}
      </div>
    </div>
  );
}
