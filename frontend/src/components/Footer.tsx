export function Footer() {
  return (
    <footer
      className="mt-12 py-8"
      style={{
        borderBlockStart: "1px solid var(--color-border)",
        backgroundColor: "var(--color-surface)",
      }}
    >
      <div className="br-container flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <p className="text-sm font-medium" style={{ color: "var(--color-ink)" }}>
            BriefReady: Make the unknown visible before work begins.
          </p>
          <p className="text-sm mt-1" style={{ color: "var(--color-ink-muted)" }}>
            Stateless review: requests are processed in memory and not stored on the server by default.
            Gemini API calls use store=false; optional web research only runs when enabled.
          </p>
        </div>

        <p className="text-xs" style={{ color: "var(--color-ink-muted)" }}>
          Interface craft informed by{" "}
          <a
            href="https://github.com/heydamir/unslop"
            target="_blank"
            rel="noreferrer"
            className="underline"
            style={{ color: "var(--royal-indigo)" }}
          >
            unslop by Damir Sokolovsky (CC BY 4.0)
          </a>
        </p>
      </div>
    </footer>
  );
}
