import { LegalPage } from "@/components/LegalPage";

export const metadata = { title: "Terms of Service | AisodChat" };

export default function Terms() {
  return (
    <LegalPage
      title="Terms of Service"
      intro="These terms cover your use of AisodChat, including chats, voice conversations, images, documents, projects and shared links. By using the service, you agree to these terms."
      sections={[
        ["Your account", "Use an email address you control. Keep sign-in codes private and sign out on shared devices. Tell us if you think someone else is using your account. If you use AisodChat for an organization, make sure you have permission to act for it."],
        ["What you can share", "You keep your rights to the content you provide. You give us permission to process, store and display that content as needed to run the features you use. Only upload material you have permission to use. Anyone with a public link can view and copy the shared conversation."],
        ["Using AI output", "AI can make mistakes, invent sources or produce similar answers for different people. Check important claims, citations, code and rights to generated content before relying on or publishing it. Get qualified advice for decisions that could affect your health, finances or legal rights."],
        ["Acceptable use", "Do not use the service to break the law, exploit others, impersonate someone deceptively or distribute material that violates other people’s rights. Do not interfere with the service, access someone else’s data or bypass usage limits."],
        ["Daily limits", "Your plan sets daily limits, shown in Settings under Account & Billing. Limits reset at midnight UTC. Requests count when accepted, including requests you stop or that fail later. A batch counts each image separately. An image generated during a text conversation can use both a message and image allowance."],
        ["Subscriptions", "Where Pro is available, Stripe shows the price, currency and billing period before you subscribe. Subscriptions renew automatically until canceled. Use Manage billing in Account & Billing to cancel or update payment details. Stripe shows when cancellation takes effect. Contact us about billing disputes or refunds. These terms do not limit mandatory consumer rights."],
        ["Service changes and access", "Service features and availability can change. We may restrict access to address abuse, security issues or violations of these terms. You can stop using AisodChat at any time. If you subscribe, cancel separately to stop renewal. We’ll post revised terms here with the date of the change."],
      ]}
    />
  );
}
