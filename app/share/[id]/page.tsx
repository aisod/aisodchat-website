import React, { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { AisodLogo } from "@/components/AisodLogo";
import { SharedChatView } from "@/components/SharedChatView";
import { loadSharedChat } from "@/lib/share-server";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const chat = await loadSharedChat(id);
  if (!chat) {
    return {
      title: "Shared chat not found — AisodChat",
      description: "This shared AisodChat conversation is no longer available.",
    };
  }
  const firstText = chat.messages.find((m) => m.content.trim())?.content.trim() ?? "";
  return {
    title: `${chat.title} — AisodChat`,
    description: firstText.slice(0, 155) || "View a shared conversation from AisodChat.",
  };
}

async function ShareContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const chat = await loadSharedChat(id);

  if (!chat) {
    return (
      <div className="min-h-dvh shrink-0 flex flex-col items-center justify-center px-6 py-6 text-center bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
        <AisodLogo size={40} />
        <h1 className="mt-4 text-[22px] font-semibold tracking-tight">
          This link is no longer available
        </h1>
        <p className="mt-1.5 text-[14px] text-[var(--ink-muted)] max-w-[360px]">
          The owner may have removed this shared chat, or the link may be incorrect.
        </p>
        <Link
          href="/"
          className="mt-6 h-10 px-5 rounded-xl bg-[#0066FF] hover:bg-[#0055DD] text-white text-[14px] font-medium inline-flex items-center transition-colors"
        >
          Open AisodChat
        </Link>
      </div>
    );
  }

  return <SharedChatView chat={chat} />;
}

function ShareSkeleton() {
  return (
    <div className="safe-screen min-h-dvh shrink-0 flex flex-col bg-[var(--bg-canvas)]">
      <header className="h-14 px-4 sm:px-6 flex items-center justify-between border-b border-[var(--border-hairline)]">
        <div className="flex items-center gap-2.5">
          <AisodLogo size={26} />
          <span className="text-[15.5px] font-semibold tracking-tight text-[var(--ink-primary)]">
            AisodChat
          </span>
        </div>
      </header>
      <div className="max-w-[760px] w-full mx-auto px-4 sm:px-6 py-10 space-y-5">
        <div className="h-7 w-64 rounded-lg bg-[var(--bg-subtle)] animate-pulse" />
        <div className="h-20 w-full rounded-2xl bg-[var(--bg-subtle)] animate-pulse" />
        <div className="h-32 w-full rounded-2xl bg-[var(--bg-subtle)] animate-pulse" />
      </div>
    </div>
  );
}

export default function SharePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<ShareSkeleton />}>
      <ShareContent params={params} />
    </Suspense>
  );
}
