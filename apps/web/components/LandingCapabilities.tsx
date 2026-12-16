import { Icon, type IconName } from "./Icon";
const capabilities: { icon: IconName; title: string; copy: string }[] = [
  {
    icon: "branch",
    title: "Give every request the right path.",
    copy: "Use conditions, switches, loops and waits to handle different inputs in one workflow. Add an approval when a person needs to decide what happens next.",
  },
  {
    icon: "layers",
    title: "Remember what happened last time.",
    copy: "Save records and counters in Data Store, find them in later runs, and set an expiry. Import or export CSV and grant another workflow read access when needed.",
  },
  {
    icon: "workflow",
    title: "Give AI a useful job.",
    copy: "Summarize messages, classify requests, extract invoice details or return structured fields. Add retrieved context and optional memory to your Jona steps.",
  },
  {
    icon: "file",
    title: "Make documents part of the process.",
    copy: "Extract text from PDFs, clean incoming HTML, parse XML and create a PDF report. Pass the results to the next app without copying them by hand.",
  },
  {
    icon: "loop",
    title: "Build once. Use it again.",
    copy: "Start from a template or call a published child workflow. Run up to four child workflows in parallel and bring their results back to the parent.",
  },
  {
    icon: "workspace",
    title: "Keep shared work organized.",
    copy: "Group workflows with folders and tags. Share connections in team workspaces, choose who can run a workflow, and keep publishing changes under review.",
  },
];
export function LandingCapabilities() {
  return (
    <section id="features" className="marketing-section marketing-container">
      <div className="marketing-section-heading">
        <div>
          <p className="marketing-eyebrow">02 / MORE POSSIBILITIES</p>
          <h2>
            Take the next step.
            <br />
            And the one after that.
          </h2>
        </div>
        <p>
          Bring decisions, saved data, documents and AI into the same process.
          Keep each step visible as your workflow grows.
        </p>
      </div>
      <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {capabilities.map((item) => (
          <article
            key={item.title}
            className="min-w-0 rounded border border-border bg-surface p-6 sm:p-7"
          >
            <Icon name={item.icon} size={24} className="text-accent-ink" />
            <h3 className="mt-5 text-xl font-medium leading-snug">
              {item.title}
            </h3>
            <p className="mt-3 text-sm leading-7 text-secondary">{item.copy}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
