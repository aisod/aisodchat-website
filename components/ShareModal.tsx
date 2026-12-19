"use client";

import React, { useEffect, useState } from "react";
import { CheckIcon, CloseIcon, CopyIcon, ShareIcon, TrashIcon } from "./Icons";
import type { ChatThread } from "@/lib/types";

export interface ThreadShareRecord {
  id: string;
  url: string;
  createdAt: string;
}

interface ShareModalProps {
  open: boolean;
  thread: ChatThread | null;
  share: ThreadShareRecord | null;
  creating: boolean;
  deleting: boolean;
  error: string | null;
  onClose: () => void;
  onCreateLink: () => void;
  onDeleteLink: () => void;
  onCopyText: () => void;
}

export function ShareModal({
  open,
  thread,
  share,
  creating,
  deleting,
  error,
  onClose,
  onCreateLink,
  onDeleteLink,
  onCopyText,
}: ShareModalProps) {
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedText, setCopiedText] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !thread) return null;

  const handleCopyUrl = () => {
    if (!share) return;
    void navigator.clipboard?.writeText(share.url).catch(() => {});
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 1800);
  };

  const handleCopyAsText = () => {
    onCopyText();
    setCopiedText(true);
    setTimeout(() => setCopiedText(false), 1800);
  };

  return (
    <div
      className="screen-overlay z-50 flex items-center justify-center bg-slate-900/35 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[460px] rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] max-h-full overflow-y-auto overscroll-contain wrap-anywhere animate-fade-up"
        style={{ boxShadow: "var(--shadow-popover)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 sm:px-5 sm:py-4 border-b border-[var(--border-hairline)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-[var(--bg-active)] text-[#0066FF] flex items-center justify-center shrink-0">
              <ShareIcon size={15} />
            </div>
            <div className="min-w-0">
              <h2 className="text-[15.5px] font-semibold text-[var(--ink-primary)] truncate">
                Share chat
              </h2>
              <p className="text-[12px] text-[var(--ink-muted)] truncate">
                {thread.title}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)] cursor-pointer"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          <p className="text-[13px] leading-relaxed text-[var(--ink-muted)]">
            Anyone with the link can view a read-only snapshot of this conversation ({thread.messages.length} message{thread.messages.length === 1 ? "" : "s"}). Messages you send later won&apos;t appear unless you update the link.
          </p>

          {error && (
            <div className="px-3.5 py-2.5 rounded-xl bg-red-50 border border-red-200 text-[12.5px] text-red-600">
              {error}
            </div>
          )}

          {share ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={share.url}
                  onFocus={(e) => e.currentTarget.select()}
                  className="flex-1 min-w-0 h-10 px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-sidebar)] text-[13px] font-mono text-[var(--ink-primary)] focus:outline-none focus:border-[#0066FF]"
                />
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="h-10 px-3.5 rounded-xl bg-[#0066FF] hover:bg-[#0055DD] text-white text-[13px] font-medium flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                >
                  {copiedUrl ? (
                    <>
                      <CheckIcon size={14} />
                      Copied
                    </>
                  ) : (
                    <>
                      <CopyIcon size={14} />
                      Copy
                    </>
                  )}
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-2">
                  <a
                    href={share.url}
                    target="_blank"
                    rel="noreferrer"
                    className="h-8 px-3 rounded-lg border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] text-[12.5px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] inline-flex items-center transition-colors"
                  >
                    Open preview
                  </a>
                  <button
                    type="button"
                    disabled={creating || deleting}
                    onClick={onCreateLink}
                    className="h-8 px-3 rounded-lg border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] disabled:opacity-50 text-[12.5px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
                  >
                    {creating ? "Updating…" : "Update snapshot"}
                  </button>
                </div>

                <button
                  type="button"
                  disabled={deleting || creating}
                  onClick={onDeleteLink}
                  className="h-8 px-2.5 rounded-lg hover:bg-red-50 disabled:opacity-50 text-[12.5px] font-medium text-red-600 flex items-center gap-1 transition-colors cursor-pointer"
                >
                  <TrashIcon size={13} />
                  {deleting ? "Removing…" : "Remove link"}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={creating}
              onClick={onCreateLink}
              className="w-full h-10 rounded-xl bg-[#0066FF] hover:bg-[#0055DD] disabled:opacity-50 text-white text-[13.5px] font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <ShareIcon size={14} />
              {creating ? "Creating link…" : "Create public link"}
            </button>
          )}

          <div className="pt-3 border-t border-[var(--border-hairline)] flex flex-wrap gap-2 items-center justify-between">
            <span className="text-[12.5px] text-[var(--ink-muted)]">
              Prefer plain text?
            </span>
            <button
              type="button"
              onClick={handleCopyAsText}
              className="h-8 px-3 rounded-lg border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] text-[12.5px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              {copiedText ? (
                <>
                  <CheckIcon size={13} className="text-emerald-600" />
                  Copied text
                </>
              ) : (
                <>
                  <CopyIcon size={13} />
                  Copy as text
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
