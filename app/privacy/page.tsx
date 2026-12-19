import { LegalPage } from "@/components/LegalPage";

export const metadata = { title: "Privacy Policy | AisodChat" };

export default function Privacy() {
  return (
    <LegalPage
      title="Privacy Policy"
      intro="AisodChat uses your account details and the content you provide to answer requests, save your work and keep it in sync. Here’s what happens when you use each feature."
      sections={[
        ["Sign-in and storage", "Supabase handles authentication and stores account details, settings, saved chats, files, images, projects, documents and memories. We use a temporary cookie to verify email codes. Your browser keeps session information, preferences and local copies of workspace data to reopen the app and sync changes."],
        ["AI requests", "Venice AI processes prompts and relevant context to produce replies, titles, images, edits and speech. Context can include recent messages, attachments, project files, instructions, memories and an open document. Web search can send search terms to search providers. Your browser’s speech recognition service may process microphone audio when you use voice or dictation."],
        ["Private chats", "Private chats stay out of saved chat history and do not use cross-chat memories. They still send requests to the AI provider and count toward daily usage. Documents you create or edit and content you copy or download can remain after a private chat ends."],
        ["Shared links", "A public link opens a snapshot of the conversation. Anyone who gets the link can read it. Revoke it in Share before deleting the original chat. Deleting chat history alone may leave snapshots available. Copies others saved and previously issued image links may remain accessible after revocation."],
        ["Email and notifications", "Resend delivers sign-in codes and email notifications. If you enable push, we store a browser subscription to deliver alerts. Notifications may include a chat title or part of a reply and may appear on your lock screen. You can change these settings in Account & Billing."],
        ["Usage, billing and diagnostics", "We count accepted requests by feature and account to enforce limits. When you start checkout, Stripe receives your account reference and email to handle billing. Stripe processes payment details. We use a customer reference to check your subscription. Our hosting services process connection and request logs. We record technical error categories and operations for troubleshooting and may send these reports to Sentry."],
        ["Retention and controls", "We keep saved workspace content while it remains in your account. You can export workspace data or clear chats in Settings under Data & Privacy. Manage memories separately in Personalization. Removing an item may leave temporary copies in backups or on other devices. Billing providers may retain transaction records. Contact us to request access, correction or deletion of account data. We may need to verify your identity first."],
      ]}
    />
  );
}
