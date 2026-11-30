import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeftIcon, ShieldCheckIcon } from "lucide-react";
import logo from "@/public/images/logo_truongminh.png";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "Learn how Trường Minh collects, uses, stores, and protects information.",
};

const sections = [
  { id: "scope", label: "1. Scope" },
  { id: "information-we-collect", label: "2. Information we collect" },
  { id: "how-we-use-information", label: "3. How we use information" },
  { id: "cookies", label: "4. Cookies" },
  { id: "sharing", label: "5. How we share information" },
  { id: "ai", label: "6. AI-assisted processing" },
  { id: "retention", label: "7. Data retention" },
  { id: "security", label: "8. Data security" },
  { id: "rights", label: "9. Your choices and rights" },
  { id: "international", label: "10. International processing" },
  { id: "children", label: "11. Children's privacy" },
  { id: "changes", label: "12. Changes to this policy" },
  { id: "contact", label: "13. Contact us" },
] as const;

function PolicySection({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-28 border-t border-neutral-200 pt-8 first:border-t-0 first:pt-0">
      <h2 className="text-xl font-semibold tracking-tight text-neutral-950 sm:text-2xl">{title}</h2>
      <div className="mt-4 space-y-4 text-[15px] leading-7 text-neutral-600">{children}</div>
    </section>
  );
}

export default function PrivacyPolicyPage() {
  return (
    <main lang="en" className="min-h-screen bg-[#f5f5f3] text-neutral-950">
      <header className="border-b border-white/10 bg-neutral-950 text-white">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-5 py-4 sm:px-8">
          <Link href="/login" aria-label="Trường Minh login" className="rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
            <Image src={logo} alt="Trường Minh" priority className="h-10 w-auto sm:h-12" />
          </Link>
          <Link
            href="/login"
            className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 py-2 text-sm font-medium text-white/80 transition-colors hover:bg-white/10 hover:text-white"
          >
            <ArrowLeftIcon className="size-4" aria-hidden="true" />
            Back to login
          </Link>
        </div>
      </header>

      <section className="relative overflow-hidden bg-neutral-950 pb-24 pt-14 text-white sm:pb-28 sm:pt-20">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_1px_1px,rgba(255,255,255,0.08)_1px,transparent_0)] [background-size:24px_24px] [mask-image:linear-gradient(to_bottom,black,transparent_80%)]" />
        <div aria-hidden="true" className="pointer-events-none absolute -right-32 -top-40 size-[32rem] rounded-full bg-[#d21628]/20 blur-3xl" />
        <div className="relative mx-auto w-full max-w-6xl px-5 sm:px-8">
          <div className="flex size-12 items-center justify-center rounded-2xl border border-white/10 bg-white/10 shadow-2xl shadow-[#d21628]/10">
            <ShieldCheckIcon className="size-6 text-white" aria-hidden="true" />
          </div>
          <p className="mt-8 text-xs font-semibold tracking-[0.2em] text-[#f06a77] uppercase">Your privacy matters</p>
          <h1 className="mt-3 max-w-3xl text-4xl font-bold tracking-tight sm:text-5xl lg:text-6xl">Privacy Policy</h1>
          <p className="mt-5 max-w-2xl text-base leading-7 text-white/60 sm:text-lg">
            This policy explains how Trường Minh handles information when you use our internal design, customer management, communication, and quotation services.
          </p>
          <p className="mt-7 text-sm text-white/45">Last updated: November 30, 2026</p>
        </div>
      </section>

      <div className="mx-auto grid w-full max-w-6xl gap-8 px-5 pb-20 sm:px-8 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-12">
        <aside className="relative -mt-12 hidden lg:block">
          <nav aria-label="Privacy policy contents" className="sticky top-6 rounded-2xl border border-neutral-200 bg-white p-5 shadow-sm">
            <p className="mb-4 text-xs font-semibold tracking-[0.14em] text-neutral-400 uppercase">On this page</p>
            <ol className="space-y-2.5">
              {sections.map((section) => (
                <li key={section.id}>
                  <a href={`#${section.id}`} className="block text-sm leading-5 text-neutral-500 transition-colors hover:text-[#d21628]">
                    {section.label}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
        </aside>

        <article className="relative -mt-12 rounded-3xl border border-neutral-200 bg-white px-6 py-9 shadow-sm sm:px-10 sm:py-12 lg:px-14">
          <div className="space-y-9">
            <PolicySection id="scope" title="1. Scope">
              <p>
                This Privacy Policy applies to the Trường Minh web application and the features made available through it (the <strong className="font-semibold text-neutral-800">Service</strong>). The Service is intended for authorized business users and is not a public consumer platform.
              </p>
              <p>
                This policy does not replace the privacy terms of third-party services that you choose to connect, such as Facebook, Pinterest, or Zalo. Their own policies apply to information they process independently.
              </p>
            </PolicySection>

            <PolicySection id="information-we-collect" title="2. Information we collect">
              <p>Depending on the features you use, we may collect or process:</p>
              <ul className="list-disc space-y-2 pl-5 marker:text-[#d21628]">
                <li><strong className="font-semibold text-neutral-800">Account information</strong>, such as your name, email address, role, password hash, account status, and login session information.</li>
                <li><strong className="font-semibold text-neutral-800">Customer and project information</strong>, including customer or brand names, phone numbers, logos, uploaded files, design references, generated images, quotations, notes, and project history.</li>
                <li><strong className="font-semibold text-neutral-800">Connected-service information</strong>, such as account identifiers, access tokens, boards, pins, posts, comments, leads, contacts, messages, and files received through integrations you enable.</li>
                <li><strong className="font-semibold text-neutral-800">Usage and security information</strong>, including feature activity, timestamps, device or browser details, error records, audit logs, and information used to prevent abuse or unauthorized access.</li>
              </ul>
              <p>Please only submit information that you are authorized to use and share with the Service.</p>
            </PolicySection>

            <PolicySection id="how-we-use-information" title="3. How we use information">
              <p>We use information to:</p>
              <ul className="list-disc space-y-2 pl-5 marker:text-[#d21628]">
                <li>provide, operate, maintain, and improve the Service;</li>
                <li>authenticate users and enforce permissions;</li>
                <li>create design previews, organize customer projects, prepare quotations, and support business workflows;</li>
                <li>connect and synchronize features that you authorize;</li>
                <li>provide support, investigate errors, maintain audit records, and protect the Service;</li>
                <li>comply with legal obligations and enforce applicable agreements.</li>
              </ul>
              <p>We do not sell personal information.</p>
            </PolicySection>

            <PolicySection id="cookies" title="4. Cookies">
              <p>
                The Service uses an essential session cookie to keep authorized users signed in and protect restricted pages. This cookie is required for the Service to function. We do not use the Service for third-party behavioral advertising.
              </p>
              <p>You can remove cookies through your browser settings, but doing so will sign you out and may prevent protected features from working.</p>
            </PolicySection>

            <PolicySection id="sharing" title="5. How we share information">
              <p>We may disclose information only when reasonably necessary to:</p>
              <ul className="list-disc space-y-2 pl-5 marker:text-[#d21628]">
                <li>service providers that support hosting, storage, database, security, AI or image processing, and related technical operations;</li>
                <li>third-party platforms that you direct us to connect with or send information to;</li>
                <li>authorized personnel who need the information for their assigned work;</li>
                <li>government authorities or other parties when required by law, necessary to protect rights and safety, or needed to prevent fraud or abuse;</li>
                <li>a successor organization in connection with a merger, reorganization, or transfer of the relevant business or assets.</li>
              </ul>
              <p>Service providers are permitted to process information only for the services they provide to us, subject to their contracts and applicable law.</p>
            </PolicySection>

            <PolicySection id="ai" title="6. AI-assisted processing">
              <p>
                Some features use third-party AI or image-processing providers to analyze instructions, create design previews, or assist with business content. Information submitted to those features may be sent to the selected provider for processing. Avoid including unnecessary sensitive personal information in prompts, images, or files.
              </p>
              <p>AI output may be incomplete or inaccurate and should be reviewed by an authorized person before it is used or shared.</p>
            </PolicySection>

            <PolicySection id="retention" title="7. Data retention">
              <p>
                We retain information for as long as needed to provide the Service, maintain business and audit records, resolve disputes, comply with legal obligations, and protect the Service. Retention periods vary by data type, business need, and administrator settings.
              </p>
              <p>When information is deleted, limited copies may remain temporarily in backups or logs until they are overwritten or no longer required.</p>
            </PolicySection>

            <PolicySection id="security" title="8. Data security">
              <p>
                We use reasonable administrative, technical, and organizational measures designed to protect information, including access controls, authenticated sessions, role-based permissions, and secure transport where configured. No system can guarantee absolute security, so users must also protect their credentials and devices.
              </p>
              <p>If you believe an account or information has been compromised, contact your Trường Minh administrator immediately.</p>
            </PolicySection>

            <PolicySection id="rights" title="9. Your choices and rights">
              <p>
                Subject to applicable law, you may request access to, correction of, or deletion of your personal information, or object to or restrict certain processing. Authorized users can update some information through the Service; other requests should be sent through the contact method below.
              </p>
              <p>
                If your information was provided by a Trường Minh customer, employer, or other organization, that organization may be responsible for handling your request. We may direct you to them where appropriate and may need to verify your identity before completing a request.
              </p>
            </PolicySection>

            <PolicySection id="international" title="10. International processing">
              <p>
                Some service providers may process information in countries other than the country where you are located. Where required, we use appropriate safeguards for these transfers and handle information in accordance with this policy and applicable law.
              </p>
            </PolicySection>

            <PolicySection id="children" title="11. Children's privacy">
              <p>
                The Service is intended for business use and is not directed to children. We do not knowingly collect personal information from children through the Service. If you believe a child has provided personal information, please contact us so that we can review and delete it where appropriate.
              </p>
            </PolicySection>

            <PolicySection id="changes" title="12. Changes to this policy">
              <p>
                We may update this policy as the Service, our practices, or legal requirements change. We will post the revised policy on this page and update the date at the top. Material changes may also be communicated through the Service or another appropriate channel.
              </p>
            </PolicySection>

            <PolicySection id="contact" title="13. Contact us">
              <p>
                For privacy questions or requests, contact the Trường Minh administrator or business representative who provided your access to the Service. Please describe your request and the information or account involved so it can be reviewed promptly.
              </p>
            </PolicySection>
          </div>

          <div className="mt-12 flex flex-col gap-4 rounded-2xl bg-neutral-950 px-6 py-6 text-white sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-semibold">Ready to return?</p>
              <p className="mt-1 text-sm text-white/55">Go back to the secure sign-in page.</p>
            </div>
            <Link href="/login" className="inline-flex w-fit items-center gap-2 rounded-full bg-[#d21628] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#b81222]">
              <ArrowLeftIcon className="size-4" aria-hidden="true" />
              Back to login
            </Link>
          </div>
        </article>
      </div>
    </main>
  );
}
