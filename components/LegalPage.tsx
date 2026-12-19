import Link from "next/link";
import { AisodLogo } from "./AisodLogo";

interface Props {
  title: string;
  intro: string;
  sections: [string, string][];
}

export function LegalPage({ title, intro, sections }: Props) {
  const email = process.env.SUPPORT_EMAIL || "notifications@aisod.app";
  return (
    <div className="safe-screen h-dvh shrink-0 overflow-y-auto wrap-anywhere">
      <header className="border-b border-[var(--border-hairline)]">
        <nav aria-label="AisodChat" className="max-w-[960px] mx-auto px-3 sm:px-5 h-16 flex items-center justify-between">
          <Link href="/" className="inline-flex gap-1.5 items-center font-semibold tracking-tight text-lg">
            <AisodLogo size={32} />AisodChat
          </Link>
          <Link href="/" className="text-[13px] font-medium text-[#005ad8] rounded-full bg-[var(--bg-active)] px-4 py-2">
            Back to chat →
          </Link>
        </nav>
      </header>
      <main className="max-w-[736px] px-4 sm:px-6 mx-auto py-8 sm:py-16">
        <nav aria-label="Policies" className="flex gap-5 text-sm font-medium mb-8">
          {([["/terms", "Terms of Service"], ["/privacy", "Privacy Policy"]] as const).map(([href, name]) => (
            <Link key={href} href={href} aria-current={name === title ? "page" : undefined}
              className={name === title ? "text-[#005ad8] underline underline-offset-8" : "text-[var(--ink-muted)] hover:underline"}>
              {name}
            </Link>
          ))}
        </nav>
        <h1 className="text-4xl sm:text-5xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-3 text-sm text-[var(--ink-muted)]">Updated <time dateTime="2026-12-19">19 December 2026</time></p>
        <p className="mt-6 text-lg leading-8 text-[var(--ink-secondary)]">{intro}</p>
        {sections.map(([heading, copy]) => (
          <section key={heading} className="mt-8">
            <h2 className="text-xl font-semibold tracking-tight">{heading}</h2>
            <p className="mt-2 leading-7 text-[var(--ink-secondary)]">{copy}</p>
          </section>
        ))}
        <footer className="mt-10 border-t border-[var(--border-hairline)] pt-6 text-sm leading-6">
          For questions, billing help or a privacy request, contact AisodChat at{" "}
          <a className="text-[#005ad8] underline underline-offset-2 break-words" href={`mailto:${email}`}>{email}</a>.
          Please leave passwords and sign-in codes out of your message.
        </footer>
      </main>
    </div>
  );
}
