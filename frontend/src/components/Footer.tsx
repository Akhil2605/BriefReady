export function Footer() {
  return (
    <footer
      className="mt-12 py-8"
      style={{
        borderBlockStart: "1px solid var(--color-border)",
        backgroundColor: "var(--color-surface)",
      }}
    >
      <div className="br-container flex items-center justify-between">
        <p className="text-sm font-medium" style={{ color: "var(--color-ink)" }}>
          BriefReady: Make the unknown visible before work begins.
        </p>
      </div>
    </footer>
  );
}
