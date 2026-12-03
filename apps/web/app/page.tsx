import Link from "next/link";
import { Appbar } from "../components/Appbar";
import { AppIcon } from "../components/AppIcon";

const apps = [
  { id: "slack", name: "Slack" },
  { id: "email", name: "Gmail" },
  { id: "google-sheets", name: "Google Sheets" },
  { id: "http", name: "HTTP" },
  { id: "solana", name: "Solana" },
];

const features = [
  {
    number: "01",
    title: "Trigger on your terms",
    copy: "Start with a webhook, a schedule, or a changing API. FlowForge is ready the moment your work is.",
    icon: "webhook",
  },
  {
    number: "02",
    title: "Shape every step",
    copy: "Transform data, add conditions, branch paths, and connect the tools your process already uses.",
    icon: "branch",
  },
  {
    number: "03",
    title: "See what happened",
    copy: "Follow every run from trigger to result. Inspect attempts, retry failures, and replay with confidence.",
    icon: "polling",
  },
];

export default function Home() {
  return (
    <main className="min-h-screen overflow-hidden bg-background [font-family:var(--font-geist-sans)]">
      <Appbar />

      <section className="public-home-hero px-5 py-16 sm:py-20">
        <div className="public-home-intro mx-auto max-w-6xl">
          <p className="mb-4 font-mono text-xs tracking-[0.12em] text-secondary">
            YOUR WORK, CONNECTED
          </p>
          <h1 className="mx-auto max-w-3xl text-4xl font-normal leading-tight tracking-[-0.035em] sm:text-5xl">
            Automate your work. Keep every step in view.
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-base leading-7 text-secondary">
            Turn the tools you already use into a workflow that runs itself.
            Start with a template, connect your apps, and follow every result.
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-3 text-sm">
            <Link
              href="/signup?next=%2Fzap%2Fcreate"
              className="button button-primary button-large"
            >
              Build from scratch
            </Link>
            <Link
              href="/templates"
              className="button button-secondary button-large"
            >
              Explore all templates
            </Link>
          </div>
          <p className="mt-4 text-xs text-subtle">
            No credit card required. Real workflows, from the first step.
          </p>
        </div>
      </section>

      <section className="border border-border bg-surface border-y px-5 py-7">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-6 md:flex-row">
          <p className="text-center text-sm font-medium text-subtle md:text-left">
            Connect the tools that keep your business moving
          </p>
          <div className="flex flex-wrap items-center justify-center gap-x-7 gap-y-4">
            {apps.map((app) => (
              <div key={app.id} className="flex items-center gap-2.5">
                <AppIcon app={app} size="sm" />
                <span className="text-sm font-medium text-foreground">
                  {app.name}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="how-it-works" className="px-5 py-20 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <div className="max-w-2xl">
            <p className="text-sm font-medium uppercase tracking-[0.16em] text-accent-ink">
              One clear flow
            </p>
            <h2 className="mt-3 text-4xl font-medium tracking-[-0.03em] text-foreground sm:text-5xl">
              From signal to outcome.
            </h2>
            <p className="mt-4 text-lg leading-8 text-secondary">
              Everything you need to build, run, and understand your
              automations—without the usual operational fog.
            </p>
          </div>

          <div className="mt-12 grid gap-4 lg:grid-cols-3">
            {features.map((feature) => (
              <article
                key={feature.number}
                className="card group p-7 transition duration-200 card-interactive sm:p-8"
              >
                <div className="flex items-center justify-between">
                  <AppIcon
                    app={{ id: feature.icon, name: feature.title }}
                    size="lg"
                  />
                  <span className="text-sm font-medium text-subtle">
                    {feature.number}
                  </span>
                </div>
                <h3 className="mt-8 text-2xl font-medium tracking-[-0.025em] text-foreground">
                  {feature.title}
                </h3>
                <p className="mt-3 leading-7 text-secondary">{feature.copy}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="px-5 py-16">
        <div className="mx-auto grid max-w-6xl items-center gap-10 p-6 md:grid-cols-2 sm:p-10">
          <div>
            <p className="font-mono text-xs uppercase tracking-wide text-secondary">
              See the whole flow
            </p>
            <h2 className="mt-4 text-3xl font-normal tracking-tight">
              One trigger. Every step in view.
            </h2>
            <p className="mt-4 max-w-md leading-7 text-secondary">
              Connect an incoming event to the right actions, then follow each
              execution through your run history.
            </p>
            <Link href="/signup" className="button button-primary mt-6">
              Create your first workflow
            </Link>
          </div>
          <WorkflowPreview />
        </div>
      </section>

      <section id="reliability" className="px-5 pb-20 sm:pb-24">
        <div className="mx-auto grid max-w-6xl overflow-hidden rounded-lg bg-chrome text-foreground lg:grid-cols-[0.9fr_1.1fr]">
          <div className="flex flex-col justify-center px-7 py-12 sm:px-12 lg:px-14 lg:py-16">
            <p className="text-sm font-medium uppercase tracking-[0.16em] text-accent-ink">
              Built for real work
            </p>
            <h2 className="mt-4 text-4xl font-medium tracking-[-0.03em] sm:text-5xl">
              Reliable when it matters.
            </h2>
            <p className="mt-5 max-w-lg text-lg leading-8 text-secondary">
              Publishing is only the beginning. FlowForge keeps execution
              ordered, failures visible, and every workflow recoverable.
            </p>
            <Link
              href="/signup"
              className="mt-8 inline-flex w-fit items-center font-medium text-foreground underline decoration-white/30 underline-offset-8 transition hover:decoration-white"
            >
              Build your first workflow
            </Link>
          </div>

          <div className="grid gap-px bg-surface/10 sm:grid-cols-2">
            {[
              [
                "01",
                "Automatic retries",
                "Temporary failures recover without manual work.",
              ],
              [
                "02",
                "Complete run history",
                "Inspect every step, input, attempt, and result.",
              ],
              [
                "03",
                "Version-safe replay",
                "Replay against the exact workflow that originally ran.",
              ],
              [
                "04",
                "Protected connections",
                "Credentials stay encrypted and sensitive data is redacted.",
              ],
            ].map(([number, title, copy]) => (
              <div key={number} className="bg-surface p-7 sm:p-8 lg:p-9">
                <span className="text-xs font-medium text-subtle">
                  {number}
                </span>
                <h3 className="mt-8 text-xl font-medium">{title}</h3>
                <p className="mt-2 text-sm leading-6 text-secondary">{copy}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="border border-border bg-surface border-t px-5 py-20 text-center sm:py-24">
        <div className="mx-auto max-w-3xl">
          <h2 className="text-4xl font-medium tracking-[-0.03em] text-foreground sm:text-5xl">
            Your next workflow starts here.
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-lg leading-8 text-secondary">
            Start from scratch or use a template. You can be running in minutes.
          </p>
          <Link
            href="/signup"
            className="button button-primary button-large mt-8"
          >
            Get started free
          </Link>
        </div>
      </section>

      <footer className="border border-border bg-surface border-t px-5 py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 text-sm text-subtle sm:flex-row">
          <span className="font-medium text-foreground">flowforge</span>
          <span>Reliable automation, from trigger to outcome.</span>
        </div>
      </footer>
    </main>
  );
}

function WorkflowPreview() {
  return (
    <div className="relative mx-auto w-full max-w-[500px]">
      <div className="card relative border-border-strong p-4 sm:p-5">
        <div className="flex items-center justify-between border-b border-surface-strong px-1 pb-4">
          <div>
            <p className="text-sm font-medium text-foreground">
              New lead routing
            </p>
            <p className="mt-1 text-xs text-subtle">Active · Updated 2m ago</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-1 text-xs font-medium text-success">
            <span className="h-1.5 w-1.5 rounded-full bg-success" />
            Live
          </span>
        </div>

        <div className="py-5">
          <WorkflowStep
            id="webhook"
            name="Webhook"
            meta="New form submission"
            state="Trigger"
          />
          <Connector />
          <WorkflowStep
            id="filter"
            name="Qualified lead?"
            meta="Score is greater than 70"
            state="Condition"
          />
          <Connector />
          <WorkflowStep
            id="slack"
            name="Notify sales"
            meta="#new-leads"
            state="Action"
          />
        </div>

        <div className="grid grid-cols-3 gap-2 border-t border-surface-strong pt-4 text-center">
          {[
            ["1,284", "Runs"],
            ["99.7%", "Success"],
            ["1.2s", "Median"],
          ].map(([value, label]) => (
            <div key={label} className="rounded-lg bg-background px-2 py-3">
              <p className="text-sm font-medium text-foreground">{value}</p>
              <p className="mt-0.5 text-xs font-medium uppercase tracking-wider text-subtle">
                {label}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function WorkflowStep({
  id,
  name,
  meta,
  state,
}: {
  id: string;
  name: string;
  meta: string;
  state: string;
}) {
  return (
    <div className="card flex items-center gap-3.5 p-3.5 sm:p-4">
      <AppIcon app={{ id, name }} />
      <div className="min-w-0 flex-1">
        <p className="font-medium text-foreground">{name}</p>
        <p className="mt-0.5 truncate text-xs text-subtle">{meta}</p>
      </div>
      <span className="rounded-md bg-surface-muted px-2 py-1 text-xs font-medium uppercase tracking-wide text-subtle">
        {state}
      </span>
    </div>
  );
}

function Connector() {
  return <div className="ml-8 h-6 w-px bg-border-strong" />;
}
