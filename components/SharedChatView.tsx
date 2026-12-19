"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AisodLogo } from "./AisodLogo";
import { RichMessageContent } from "./RichMessageContent";
import { CheckIcon, CloseIcon, CopyIcon, DocumentIcon, DownloadIcon, GlobeIcon } from "./Icons";
import type { SharedChat } from "@/lib/share";

export function SharedChatView({ chat }: { chat: SharedChat }) {
  const [lightbox, setLightbox] = useState<{ url: string; prompt: string } | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Always use AisodChat's light theme on public shared pages
  useEffect(() => {
    window.document.documentElement.setAttribute("data-theme", "light");
  }, []);

  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setLightbox(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightbox]);

  const sharedDate = (() => {
    try {
      return new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      }).format(new Date(chat.createdAt));
    } catch {
      return "";
    }
  })();

  const handleCopyLink = () => {
    void navigator.clipboard?.writeText(window.location.href).catch(() => {});
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 1800);
  };

  return (
    <div className="safe-screen min-h-dvh shrink-0 wrap-anywhere flex flex-col bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      {/* Sticky Top Header */}
      <header className="sticky top-[var(--safe-top)] z-20 h-14 px-3 sm:px-6 flex items-center justify-between gap-1 sm:gap-3 bg-[var(--bg-canvas)]/90 backdrop-blur-md border-b border-[var(--border-hairline)]">
        <Link href="/" className="flex items-center gap-2.5 min-w-0">
          <AisodLogo size={26} />
          <span className="text-[15.5px] font-semibold tracking-tight text-[var(--ink-primary)]">
            AisodChat
          </span>
          <span className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-full bg-[var(--bg-subtle)] text-[11.5px] font-medium text-[var(--ink-muted)]">
            Shared chat
          </span>
        </Link>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyLink}
            aria-label={copiedUrl ? "Link copied" : "Copy link"}
            className="h-10 px-2.5 sm:h-8 sm:px-3 rounded-full border border-[var(--border-hairline)] hover:bg-[var(--bg-hover)] text-[12.5px] font-medium text-[var(--ink-secondary)] flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            {copiedUrl ? (
              <>
                <CheckIcon size={13} className="text-emerald-600" />
                <span className="hidden sm:inline">Link copied</span>
              </>
            ) : (
              <>
                <CopyIcon size={13} />
                <span className="hidden sm:inline">Copy link</span>
              </>
            )}
          </button>
          <Link
            href="/"
            className="h-10 px-3 sm:h-8 sm:px-3.5 rounded-full bg-[#0066FF] hover:bg-[#0055DD] text-white text-[12.5px] font-medium flex items-center transition-colors"
          >
            Try AisodChat
          </Link>
        </div>
      </header>

      {/* Main Shared Conversation */}
      <main className="flex-1 px-4 sm:px-6 py-8 sm:py-10">
        <div className="max-w-[760px] mx-auto">
          <div className="pb-6 mb-7 border-b border-[var(--border-hairline)]">
            <h1 className="text-[22px] sm:text-[26px] font-semibold tracking-tight text-[var(--ink-primary)]">
              {chat.title}
            </h1>
            <p className="mt-1 text-[13px] text-[var(--ink-muted)]">
              {sharedDate ? `Shared on ${sharedDate} · ` : ""}Read-only snapshot from AisodChat
            </p>
          </div>

          <div className="space-y-7">
            {chat.messages.map((msg, idx) => {
              if (msg.role === "user") {
                return (
                  <div key={idx} className="flex flex-col items-end gap-1.5">
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="flex max-w-full flex-wrap justify-end gap-1.5">
                        {msg.attachments.map((name, ai) => (
                          <span
                            key={ai}
                            className="inline-flex max-w-full items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[12px] text-[var(--ink-secondary)]"
                          >
                            <DocumentIcon size={12} className="text-[#0066FF]" />
                            {name}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="max-w-[85%] sm:max-w-[74%] px-4 py-2.5 rounded-[20px] rounded-br-md bg-[var(--bg-subtle)] text-[14.5px] leading-relaxed text-[var(--ink-primary)] whitespace-pre-wrap">
                      {msg.content}
                    </div>
                  </div>
                );
              }

              return (
                <div key={idx} className="flex items-start gap-3.5">
                  <div className="hidden sm:block mt-0.5 shrink-0">
                    <AisodLogo size={26} />
                  </div>
                  <div className="flex-1 min-w-0 space-y-3">
                    {msg.sources && msg.sources.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11.5px] font-medium text-[var(--ink-faint)] mr-1 flex items-center gap-1">
                          <GlobeIcon size={12} />
                          Sources:
                        </span>
                        {msg.sources.map((src, si) => (
                          <a
                            key={si}
                            href={src.url}
                            target="_blank"
                            rel="noreferrer"
                            className="px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] hover:border-[#0066FF]/40 text-[11.5px] text-[var(--ink-secondary)] hover:text-[#0066FF] transition-colors"
                          >
                            {src.domain}
                          </a>
                        ))}
                      </div>
                    )}

                    {msg.image?.url && (
                      <div className="space-y-2">
                        <div className="relative group max-w-[480px] rounded-2xl overflow-hidden bg-[var(--bg-subtle)] shadow-[0_18px_40px_-20px_rgba(15,40,90,0.4)]">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={msg.image.url}
                            alt={msg.image.prompt}
                            onClick={() => setLightbox({ url: msg.image!.url!, prompt: msg.image!.prompt })}
                            className="w-full h-auto block cursor-zoom-in"
                          />
                          <a
                            href={msg.image.url}
                            download="aisod-shared-image.png"
                            target="_blank"
                            rel="noreferrer"
                            className="absolute right-2.5 bottom-2.5 h-8 px-3 rounded-xl bg-white/95 hover:bg-white text-slate-900 text-[12.5px] font-semibold flex items-center gap-1.5 backdrop-blur-md pointer-fine:sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
                          >
                            <DownloadIcon size={14} />
                            Download
                          </a>
                        </div>
                        {msg.image.prompt && (
                          <p className="text-[12.5px] text-[var(--ink-muted)] max-w-[480px]">
                            Prompt: {msg.image.prompt}
                          </p>
                        )}
                      </div>
                    )}

                    {msg.content && (
                      <RichMessageContent messageId={`shared-${idx}`} content={msg.content} />
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Growth-loop footer CTA */}
          <div className="mt-12 p-5 sm:p-6 rounded-2xl bg-[var(--bg-sidebar)] border border-[var(--border-hairline)] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <AisodLogo size={32} />
              <div>
                <div className="text-[15px] font-semibold text-[var(--ink-primary)]">
                  Start your own conversation on AisodChat
                </div>
                <p className="text-[13px] text-[var(--ink-muted)]">
                  Chat, generate images, write documents, and build faster with Aisod 3A.
                </p>
              </div>
            </div>
            <Link
              href="/"
              className="h-9 px-4 rounded-xl bg-[#0066FF] hover:bg-[#0055DD] text-white text-[13.5px] font-medium flex items-center shrink-0 transition-colors"
            >
              Get started
            </Link>
          </div>
        </div>
      </main>

      {lightbox && (
        <div
          className="screen-overlay z-[80] bg-[#f6f8fb]/95 backdrop-blur-md flex items-center justify-center animate-fade-up"
          onClick={() => setLightbox(null)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={lightbox.url} alt={lightbox.prompt} className="max-w-full max-h-full rounded-2xl border border-[var(--border-hairline)] shadow-[0_24px_60px_-20px_rgba(15,40,90,0.28)]" />
          <button
            type="button"
            onClick={() => setLightbox(null)}
            className="absolute top-[calc(var(--safe-top)+1rem)] right-[calc(var(--safe-right)+1rem)] w-10 h-10 rounded-full bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] text-[var(--ink-primary)] shadow-sm flex items-center justify-center cursor-pointer"
            aria-label="Close"
          >
            <CloseIcon size={18} />
          </button>
        </div>
      )}
    </div>
  );
}
