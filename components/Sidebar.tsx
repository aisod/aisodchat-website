"use client";

import React from "react";
import { AisodLogo } from "./AisodLogo";
import {
  ChatBubbleIcon,
  DocumentIcon,
  FolderIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  SidebarToggleIcon,
  TrashIcon,
} from "./Icons";
import type { ActiveNavView, ChatThread, UserProfile } from "@/lib/types";

interface SidebarProps {
  collapsed: boolean;
  mobileOpen: boolean;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  activeNav: ActiveNavView;
  onSelectNav: (nav: ActiveNavView) => void;
  threads: ChatThread[];
  activeThreadId: string | null;
  onNewChat: () => void;
  onSelectThread: (id: string) => void;
  onDeleteThread: (id: string) => void;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
  user: UserProfile;
  isAdmin?: boolean;
}

const noopSubscribe = () => () => {};

export function Sidebar({
  collapsed,
  mobileOpen,
  onToggleCollapse,
  onCloseMobile,
  activeNav,
  onSelectNav,
  threads,
  activeThreadId,
  onNewChat,
  onSelectThread,
  onDeleteThread,
  onOpenSearch,
  onOpenSettings,
  user,
  isAdmin = false,
}: SidebarProps) {
  const isMac = React.useSyncExternalStore(
    noopSubscribe,
    () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent),
    () => true
  );
  const groups: ("Today" | "Yesterday" | "Previous 7 Days")[] = [
    "Today",
    "Yesterday",
    "Previous 7 Days",
  ];

  // Collapsed slim icon-only rail (Desktop, matches Screen 5)
  if (collapsed && !mobileOpen) {
    return (
      <aside className="hidden lg:flex flex-col items-center w-[58px] shrink-0 h-full bg-[var(--bg-sidebar)] border-r border-[var(--border-hairline)] py-3.5 justify-between select-none">
        <div className="flex flex-col items-center gap-3">
          <button
            type="button"
            onClick={onToggleCollapse}
            title="Expand sidebar (Ctrl+B)"
            className="p-1 rounded-xl hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
          >
            <AisodLogo size={30} />
          </button>

          <div className="w-6 h-px bg-[var(--border-hairline)] my-0.5" />

          <button
            type="button"
            onClick={onNewChat}
            title="New chat"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
          >
            <PlusIcon size={18} />
          </button>

          <button
            type="button"
            onClick={onOpenSearch}
            title="Search (Ctrl+K)"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
          >
            <SearchIcon size={17} />
          </button>

          <button
            type="button"
            onClick={() => onSelectNav("images")}
            title="Images"
            className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
              activeNav === "images"
                ? "bg-[var(--bg-active)] text-[#0066FF]"
                : "text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
            }`}
          >
            <ImagesGlyph size={17} />
          </button>

          <button
            type="button"
            onClick={() => onSelectNav("documents")}
            title="Documents"
            className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
              activeNav === "documents"
                ? "bg-[var(--bg-active)] text-[#0066FF]"
                : "text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
            }`}
          >
            <DocumentIcon size={17} />
          </button>

          <button
            type="button"
            onClick={() => onSelectNav("projects")}
            title="Projects"
            className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
              activeNav === "projects"
                ? "bg-[var(--bg-active)] text-[#0066FF]"
                : "text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
            }`}
          >
            <FolderIcon size={17} />
          </button>
        </div>

        <div className="flex flex-col items-center gap-2.5">
          {isAdmin && (
            <a
              href="/admin"
              title="Admin Console"
              className="w-9 h-9 rounded-xl flex items-center justify-center text-[#0066FF] bg-[var(--bg-active)]/70 hover:bg-[var(--bg-active)] transition-colors"
            >
              <AdminShieldGlyph size={17} />
            </a>
          )}
          <button
            type="button"
            onClick={onOpenSettings}
            title="Settings"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
          >
            <SettingsIcon size={17} />
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            title={user.name}
            className="w-8 h-8 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-strong)] flex items-center justify-center text-[12px] font-semibold text-[var(--ink-primary)] cursor-pointer"
          >
            {user.initials}
          </button>
        </div>
      </aside>
    );
  }

  const sidebarBody = (
    <aside className="flex flex-col w-[min(320px,85vw)] lg:w-[264px] overflow-y-auto overscroll-contain shrink-0 h-full bg-[var(--bg-sidebar)] border-r border-[var(--border-hairline)] select-none">
      {/* Top Brand Header */}
      <div className="flex items-center justify-between px-4 h-14 shrink-0">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onCloseMobile();
          }}
          className="flex items-center gap-2.5 cursor-pointer"
        >
          <AisodLogo size={26} />
          <span className="text-[16px] font-semibold tracking-tight text-[var(--ink-primary)]">
            AisodChat
          </span>
        </button>
        <button
          type="button"
          onClick={() => {
            if (mobileOpen) onCloseMobile();
            else onToggleCollapse();
          }}
          title="Collapse sidebar"
          className="p-1.5 rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
        >
          <SidebarToggleIcon size={17} />
        </button>
      </div>

      {/* New Chat Button */}
      <div className="px-3 pb-2">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onCloseMobile();
          }}
          className="w-full h-9 px-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] transition-all flex items-center gap-2 text-[13.5px] font-medium text-[var(--ink-primary)] shadow-[0_1px_2px_rgba(15,23,42,0.03)] cursor-pointer"
        >
          <PlusIcon size={15} className="text-[var(--ink-secondary)]" />
          <span>New chat</span>
        </button>
      </div>

      {/* Primary Nav Links */}
      <nav className="px-3 py-1.5 space-y-1 lg:space-y-0.5 max-lg:[&>button]:min-h-11">
        <button
          type="button"
          onClick={() => {
            onOpenSearch();
            onCloseMobile();
          }}
          className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[13.5px] text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2.5">
            <SearchIcon size={15} className="text-[var(--ink-muted)]" />
            Search
          </span>
          <kbd className="hidden lg:inline text-[11px] font-mono text-[var(--ink-faint)] px-1.5 py-0.5 rounded bg-[var(--bg-elevated)] border border-[var(--border-hairline)]">
            {isMac ? "⌘K" : "Ctrl K"}
          </kbd>
        </button>

        <button
          type="button"
          onClick={() => {
            onSelectNav("images");
            onCloseMobile();
          }}
          className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13.5px] transition-colors cursor-pointer ${
            activeNav === "images"
              ? "bg-[var(--bg-active)] text-[#0066FF] font-medium"
              : "text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
          }`}
        >
          <ImagesGlyph
            size={15}
            className={activeNav === "images" ? "text-[#0066FF]" : "text-[var(--ink-muted)]"}
          />
          Images
        </button>

        <button
          type="button"
          onClick={() => {
            onSelectNav("documents");
            onCloseMobile();
          }}
          className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13.5px] transition-colors cursor-pointer ${
            activeNav === "documents"
              ? "bg-[var(--bg-active)] text-[#0066FF] font-medium"
              : "text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
          }`}
        >
          <DocumentIcon
            size={15}
            className={activeNav === "documents" ? "text-[#0066FF]" : "text-[var(--ink-muted)]"}
          />
          Documents
        </button>

        <button
          type="button"
          onClick={() => {
            onSelectNav("projects");
            onCloseMobile();
          }}
          className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13.5px] transition-colors cursor-pointer ${
            activeNav === "projects"
              ? "bg-[var(--bg-active)] text-[#0066FF] font-medium"
              : "text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
          }`}
        >
          <FolderIcon
            size={15}
            className={activeNav === "projects" ? "text-[#0066FF]" : "text-[var(--ink-muted)]"}
          />
          Projects
        </button>

        {isAdmin && (
          <a
            href="/admin"
            onClick={onCloseMobile}
            className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[13.5px] text-[#0058d8] bg-[var(--bg-active)]/60 hover:bg-[var(--bg-active)] font-medium transition-colors"
          >
            <span className="flex items-center gap-2.5">
              <AdminShieldGlyph size={15} className="text-[#0066FF]" />
              Admin
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-white/85 border border-[#0066FF]/20 text-[#0058d8]">
              Staff
            </span>
          </a>
        )}
      </nav>

      {/* Grouped Chat History */}
      <div className="flex-1 min-h-28 overflow-y-auto px-3 pt-4 pb-4 space-y-4">
        {threads.filter((t) => !t.isTemporary).length === 0 ? (
          <div className="px-2.5 pt-2">
            <div className="text-[11px] font-semibold tracking-wider uppercase text-[var(--ink-faint)] mb-2">
              Recent
            </div>
            <p className="text-[12.5px] text-[var(--ink-faint)] leading-relaxed">
              Your conversations will appear here.
            </p>
          </div>
        ) : (
          groups.map((group) => {
            const items = threads.filter((t) => !t.isTemporary && t.group === group);
            if (items.length === 0) return null;
            return (
              <div key={group}>
                <div className="px-2.5 mb-1.5 text-[11px] font-semibold tracking-wider uppercase text-[var(--ink-faint)]">
                  {group}
                </div>
                <div className="space-y-0.5">
                  {items.map((thread) => {
                    const isActive =
                      activeNav === "chat" && thread.id === activeThreadId;
                    return (
                      <div
                        key={thread.id}
                        className={`group flex items-center justify-between rounded-lg transition-colors ${
                          isActive
                            ? "bg-[var(--bg-active)] text-[#0066FF] font-medium"
                            : "text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectThread(thread.id);
                            onCloseMobile();
                          }}
                          className="flex-1 min-w-0 flex items-center gap-2.5 px-2.5 py-2 text-left text-[13.5px] cursor-pointer"
                        >
                          <ChatBubbleIcon
                            size={14}
                            className={`shrink-0 ${
                              isActive ? "text-[#0066FF]" : "text-[var(--ink-faint)]"
                            }`}
                          />
                          <span className="truncate">{thread.title}</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteThread(thread.id);
                          }}
                          title="Delete chat"
                          className="pointer-fine:lg:opacity-0 lg:group-hover:opacity-100 focus-visible:opacity-100 p-3 lg:p-1.5 mr-1 rounded-md text-[var(--ink-faint)] hover:text-red-500 transition-all cursor-pointer"
                        >
                          <TrashIcon size={13} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Bottom User & Settings Footer */}
      <div className="p-3 border-t border-[var(--border-hairline)] flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onOpenSettings}
          className="flex items-center gap-2.5 min-w-0 flex-1 p-1.5 rounded-lg hover:bg-[var(--bg-hover)] transition-colors text-left cursor-pointer"
        >
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#00D8FF] to-[#0055FF] text-white flex items-center justify-center text-[12px] font-semibold shrink-0">
            {user.initials}
          </div>
          <div className="min-w-0">
            <div className="text-[13.5px] font-medium text-[var(--ink-primary)] truncate">
              {user.name}
            </div>
            <div className="text-[11.5px] text-[var(--ink-faint)] truncate">
              {user.email}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          title="Settings"
          className="p-2 rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] transition-colors shrink-0 cursor-pointer"
        >
          <SettingsIcon size={17} />
        </button>
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden lg:flex h-full shrink-0">{sidebarBody}</div>
      {mobileOpen && (
        <div className="screen-overlay safe-screen z-50 lg:hidden flex">
          <div
            className="absolute inset-0 bg-slate-950/35 backdrop-blur-[1px]"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 h-full max-w-full">{sidebarBody}</div>
        </div>
      )}
    </>
  );
}

function ImagesGlyph({ size = 16, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={className}>
      <rect x="3" y="3" width="18" height="18" rx="3" />
      <circle cx="9" cy="9" r="2" />
      <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
    </svg>
  );
}

function AdminShieldGlyph({ size = 16, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}
