import Link from "next/link";
import { cookies } from "next/headers";
import { Appbar } from "../components/Appbar";
import { AppIcon } from "../components/AppIcon";
import { Brand } from "../components/Brand";
import { HomeSessionGate } from "../components/HomeSessionGate";
import { LandingScroll } from "../components/LandingScroll";
import { MarketingReveal } from "../components/MarketingReveal";
import { Icon, type IconName } from "../components/Icon";

const apps = [
  { id: "gmail", name: "Gmail" },
  { id: "slack", name: "Slack" },
  { id: "google-sheets", name: "Google Sheets" },
  { id: "http", name: "HTTP" },
  { id: "solana", name: "Solana" },
];
const features = [
  {
    number: "01",
    title: "Choose your starting point.",
    copy: "A new email. An incoming webhook. A recurring schedule. Start your workflow with the event that matters.",
    icon: "webhook",
  },
  {
    number: "02",
    title: "Make the connections.",
    copy: "Connect your accounts, map data between steps, and add the actions your process needs. Test as you build.",
    icon: "branch",
  },
  {
    number: "03",
    title: "Keep the outcome in view.",
    copy: "Publish when everything is ready. Follow each run, inspect the results, and see exactly where a step needs attention.",
    icon: "polling",
  },
];
const businessCases = [
  {
    team: "SALES & REVENUE",
    variant: "pipeline",
    title: "Turn an enquiry into a prepared handoff.",
    context:
      "For agencies, service businesses, and sales teams handling incoming leads.",
    challenge:
      "Enquiries arrive in one tool, customer details live in another, and the next person has to reconstruct the conversation.",
    steps: [
      "Capture a website enquiry through a webhook.",
      "Use Jona AI to summarize the request and extract key details.",
      "Add the enquiry to a Google Sheets lead tracker.",
      "Send the sales team a Slack notification with the context.",
    ],
    outcome:
      "A consistent intake process, less copying between tools, and a clearer starting point for a personal follow-up.",
    apps: ["webhook", "ai", "google-sheets", "slack"],
  },
  {
    team: "CUSTOMER EXPERIENCE",
    variant: "inbox",
    title: "Give every customer message context.",
    context:
      "For online stores, software businesses, and customer-facing teams.",
    challenge:
      "A shared inbox becomes a handoff bottleneck. Important details get buried and teammates repeat the same triage work.",
    steps: [
      "Start when a matching Gmail message arrives.",
      "Summarize the message with Jona AI for your team to review.",
      "Record the enquiry in a shared Google Sheets tracker.",
      "Notify the support team in Slack with a concise handoff.",
    ],
    outcome:
      "A shared view of incoming requests, with the customer context ready for the team making the response.",
    apps: ["gmail", "ai", "google-sheets", "slack"],
  },
  {
    team: "BUSINESS OPERATIONS",
    variant: "report",
    title: "Make recurring reporting a repeatable process.",
    context:
      "For operations teams, founders, and managers working across systems.",
    challenge:
      "Preparing an update means collecting data, rewriting a summary, and distributing it by hand, every reporting cycle.",
    steps: [
      "Start on your chosen recurring schedule.",
      "Fetch current business data from an API over HTTP.",
      "Generate a readable summary with Jona AI.",
      "Email the report to the people who need the update.",
    ],
    outcome:
      "A repeatable reporting routine with fewer manual handoffs and a run history to inspect when something needs attention.",
    apps: ["schedule", "http", "ai", "email"],
  },
];
const reliability: { icon: IconName; title: string; copy: string }[] = [
  {
    icon: "history",
    title: "A record of every run",
    copy: "Follow execution through its steps, attempts, and results. Find the details without retracing your entire workflow.",
  },
  {
    icon: "published",
    title: "Ready before it runs",
    copy: "Keep work in draft while you configure it. Activation checks help you turn on workflows only when they are ready.",
  },
  {
    icon: "security",
    title: "Connections you control",
    copy: "Save encrypted app credentials, choose the accounts each step uses, and manage access through team workspaces.",
  },
  {
    icon: "loop",
    title: "A way forward from failure",
    copy: "Automatic retries handle temporary errors. Run history gives you the context to investigate and replay when needed.",
  },
];

export default async function Home() {
  const cookieStore = await cookies();
  const hasSession = Boolean(
    cookieStore.get("flowforge_access")?.value ||
      cookieStore.get("flowforge_refresh")?.value,
  );
  return (
    <HomeSessionGate hasSession={hasSession}>
      <div
        id="top"
        className="marketing-page min-h-screen bg-background text-foreground"
      >
        <Appbar />
        <LandingScroll />
        <MarketingReveal />
        <main>
          <section className="marketing-hero">
            <div className="marketing-container marketing-hero-grid">
              <div className="marketing-hero-intro">
                <p className="marketing-eyebrow">
                  <span className="h-1.5 w-1.5 bg-accent" /> BUILT FOR THE WAY
                  YOU WORK
                </p>
                <h1>
                  Better workflows.
                  <br />
                  Stronger <span className="text-accent-ink">business.</span>
                </h1>
                <p className="marketing-hero-copy">
                  Connect the tools your business depends on. Turn everyday
                  tasks and complex handoffs into clear, repeatable workflows,
                  with AI where it helps and visibility at every step.
                </p>
                <div className="mt-8 flex flex-wrap justify-center gap-3">
                  <Link
                    href="/signup?next=%2Fzap%2Fcreate"
                    className="button button-primary button-large"
                  >
                    Start building free <Icon name="next" size={16} />
                  </Link>
                  <Link
                    href="/login?next=%2Ftemplates"
                    className="button button-secondary button-large"
                  >
                    Explore templates
                  </Link>
                </div>
                <p className="mt-5 flex items-center justify-center gap-2 text-xs text-subtle">
                  <Icon name="check" size={14} /> No credit card required. Start
                  with your first workflow.
                </p>
              </div>
              <WorkflowPreview />
            </div>
          </section>

          <section id="integrations" className="marketing-integrations">
            <div className="marketing-container flex flex-col items-center gap-6 text-center">
              <p className="text-sm leading-6 text-secondary">
                The tools you know.
                <br />
                <strong className="font-medium text-foreground">
                  Working better together.
                </strong>
              </p>
              <div className="flex flex-wrap items-center justify-center gap-x-7 gap-y-5 sm:gap-x-9">
                {apps.map((app) => (
                  <div key={app.id} className="flex items-center gap-2.5">
                    <AppIcon app={app} size="sm" />
                    <span className="text-sm font-medium">{app.name}</span>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section
            id="how-it-works"
            className="marketing-section marketing-container"
          >
            <div className="marketing-section-heading">
              <div>
                <p className="marketing-eyebrow">01 / BUILD YOUR FLOW</p>
                <h2>
                  From first signal.
                  <br />
                  To finished work.
                </h2>
              </div>
              <p>
                Turn a process you repeat into a workflow you can follow. Clear
                steps, connected tools, and a result you can see.
              </p>
            </div>
            <div className="marketing-feature-grid">
              {features.map((feature) => (
                <article key={feature.number} className="marketing-feature">
                  <div className="flex items-center justify-between">
                    <AppIcon
                      app={{ id: feature.icon, name: feature.title }}
                      size="lg"
                    />
                    <span className="font-mono text-xs text-subtle">
                      {feature.number}
                    </span>
                  </div>
                  <h3>{feature.title}</h3>
                  <p>{feature.copy}</p>
                </article>
              ))}
            </div>
          </section>

          <section id="business-use-cases" className="marketing-use-case">
            <div className="marketing-container marketing-use-case-layout">
              <div>
                <p className="marketing-eyebrow">
                  02 / BUSINESS WORKFLOW EXAMPLES
                </p>
                <h2>
                  Built around your business.
                  <br />
                  From enquiry to operations.
                </h2>
                <p className="mx-auto mt-5 max-w-xl text-base leading-7 text-secondary">
                  Bring multi-step processes across teams and tools into one
                  connected flow. Explore these example scenarios and adapt them
                  to the way your business works.
                </p>
                <Link
                  href="/login?next=%2Ftemplates"
                  className="marketing-text-link mt-7"
                >
                  Find your starting point <Icon name="next" size={17} />
                </Link>
              </div>
              <div className="marketing-case-grid">
                {businessCases.map((study, caseIndex) => (
                  <article
                    key={study.team}
                    className={`marketing-case marketing-case-${study.variant}`}
                  >
                    <div
                      className="marketing-case-intro"
                      data-reveal={caseIndex % 2 ? "right" : "left"}
                    >
                      <p className="marketing-eyebrow">{study.team}</p>
                      <h3>{study.title}</h3>
                      <p className="marketing-case-context">{study.context}</p>
                      <div className="marketing-case-challenge">
                        <h4>The challenge</h4>
                        <p>{study.challenge}</p>
                      </div>
                      <div className="marketing-case-outcome">
                        <span>What changes</span>
                        <p>{study.outcome}</p>
                      </div>
                    </div>
                    <div
                      className="marketing-case-body"
                      data-reveal={caseIndex % 2 ? "left" : "right"}
                    >
                      <div className="marketing-case-panel-heading">
                        <h4>
                          {study.variant === "pipeline"
                            ? "Your lead intake pipeline"
                            : study.variant === "inbox"
                              ? "From shared inbox to team handoff"
                              : "Your recurring reporting cycle"}
                        </h4>
                        <span>EXAMPLE WORKFLOW</span>
                      </div>
                      <div className="marketing-case-apps" aria-hidden="true">
                        {study.apps.map((id, index) => (
                          <div key={id} className="flex items-center gap-1.5">
                            {index > 0 && <Icon name="next" size={11} />}
                            <AppIcon app={{ id, name: id }} size="sm" />
                          </div>
                        ))}
                      </div>
                      <ol>
                        {study.steps.map((step) => (
                          <li key={step}>{step}</li>
                        ))}
                      </ol>
                      {study.variant === "report" && (
                        <div className="marketing-report-caption">
                          <Icon name="schedule" size={14} />
                          <span>
                            One schedule. Connected data. A shared update.
                          </span>
                        </div>
                      )}
                    </div>
                  </article>
                ))}
              </div>
              <div className="marketing-audiences">
                <article>
                  <Icon
                    name="workspace"
                    size={22}
                    className="text-accent-ink"
                  />
                  <div>
                    <h3>For teams building a connected business.</h3>
                    <p>
                      Share workflows and connections in workspaces, define
                      roles, and use publishing approvals to coordinate changes.
                      Save proven processes as custom templates for your next
                      workflow.
                    </p>
                  </div>
                </article>
                <article>
                  <Icon name="profile" size={22} className="text-accent-ink" />
                  <div>
                    <h3>For people building on their own.</h3>
                    <p>
                      Freelancers, creators, and individuals can start with an
                      inbox task, a personal tracker, or a scheduled update. Use
                      the same builder and run history without needing a team
                      workspace.
                    </p>
                  </div>
                </article>
              </div>
            </div>
          </section>

          <section
            id="reliability"
            className="marketing-section marketing-container"
          >
            <div className="marketing-section-heading">
              <div>
                <p className="marketing-eyebrow">03 / STAY IN CONTROL</p>
                <h2>
                  Build with clarity.
                  <br />
                  Run with confidence.
                </h2>
              </div>
              <p>
                Know what is running, what worked, and what needs a second look.
                Your workflow stays understandable after you publish.
              </p>
            </div>
            <div className="marketing-reliability-grid">
              {reliability.map((item) => (
                <article key={item.title}>
                  <Icon
                    name={item.icon}
                    size={22}
                    className="text-accent-ink"
                  />
                  <h3 className="mt-5 text-lg font-semibold">{item.title}</h3>
                  <p className="mt-3 text-sm leading-7 text-secondary">
                    {item.copy}
                  </p>
                </article>
              ))}
            </div>
          </section>

          <section className="marketing-cta">
            <div className="marketing-container flex flex-col items-center gap-8 text-center">
              <div>
                <p className="marketing-eyebrow">MAKE ROOM FOR WHAT MATTERS</p>
                <h2>Build a better way to run your business.</h2>
                <p className="mt-4 text-secondary">
                  Start with one process. Connect the people, tools, and next
                  steps that make it work.
                </p>
              </div>
              <Link
                href="/signup?next=%2Fzap%2Fcreate"
                className="button button-primary button-large"
              >
                Create your first workflow <Icon name="next" size={16} />
              </Link>
            </div>
          </section>
        </main>

        <footer className="marketing-footer">
          <div className="marketing-container">
            <div className="marketing-footer-stage">
              <div className="marketing-footer-top">
                <div>
                  <Brand />
                  <p className="mt-4 max-w-xs text-sm leading-7 text-secondary">
                    A clearer way to connect your tools,
                    <br />
                    automate your work, and move forward.
                  </p>
                </div>
                <nav aria-label="Footer product">
                  <h2>Product</h2>
                  <a href="#how-it-works">How it works</a>
                  <a href="#integrations">Integrations</a>
                  <a href="#business-use-cases">Business use cases</a>
                  <Link href="/login?next=%2Ftemplates">
                    Workflow templates
                  </Link>
                  <a href="#reliability">Reliability</a>
                </nav>
                <nav aria-label="Footer get started">
                  <h2>Get started</h2>
                  <Link href="/signup">Create an account</Link>
                  <Link href="/login">Log in</Link>
                  <a href="https://github.com/monish-mukhari/flowforge">
                    GitHub <span aria-hidden="true">↗</span>
                  </a>
                  <a href="https://github.com/monish-mukhari/flowforge/blob/main/docs/workflow-guide.md">
                    Workflow guide <span aria-hidden="true">↗</span>
                  </a>
                </nav>
              </div>
              <div className="marketing-footer-wordmark" aria-hidden="true">
                flowforge<span>.</span>
              </div>
            </div>
            <div className="marketing-footer-bottom">
              <p>© {new Date().getFullYear()} FlowForge</p>
              <p>From trigger to outcome.</p>
              <a href="#top">Back to top ↑</a>
            </div>
          </div>
        </footer>
      </div>
    </HomeSessionGate>
  );
}

function WorkflowPreview() {
  return (
    <div className="marketing-preview">
      <div className="marketing-preview-toolbar">
        <span className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-accent" /> WORKFLOW PREVIEW
        </span>
        <span className="text-subtle">01 — 03</span>
      </div>
      <div className="marketing-preview-title">
        <div>
          <p className="font-semibold">From inbox to action</p>
          <p className="mt-1 text-xs text-subtle">
            One message. The right next steps.
          </p>
        </div>
        <Icon name="workflow" size={19} />
      </div>
      <div className="marketing-preview-canvas">
        {[
          {
            id: "gmail",
            name: "A new email arrives",
            meta: "Gmail",
            label: "TRIGGER",
          },
          {
            id: "google-sheets",
            name: "Add it to your tracker",
            meta: "Google Sheets",
            label: "ACTION",
          },
          {
            id: "slack",
            name: "Let your team know",
            meta: "Slack",
            label: "ACTION",
          },
        ].map((step, index) => (
          <div key={step.id}>
            {index > 0 && (
              <div className="marketing-preview-connector">
                <span>↓</span>
              </div>
            )}
            <div className="marketing-preview-step">
              <AppIcon app={{ id: step.id, name: step.meta }} />
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-medium tracking-widest text-subtle">
                  {step.label}
                </p>
                <p className="mt-1 text-sm font-medium">{step.name}</p>
                <p className="mt-1 text-xs text-secondary">{step.meta}</p>
              </div>
              <Icon name="check" size={16} className="text-success" />
            </div>
          </div>
        ))}
      </div>
      <div className="marketing-preview-bottom">
        <Icon name="published" size={14} className="text-success" />
        <span>Connected from the first step.</span>
        <span className="ml-auto font-mono text-[10px] text-subtle">
          EXAMPLE
        </span>
      </div>
    </div>
  );
}
