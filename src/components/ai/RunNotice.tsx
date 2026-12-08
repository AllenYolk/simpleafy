export function RunNotice({ text }: Readonly<{ text: string }>) {
  return (
    <div
      data-testid="agent-notice"
      className="flex max-w-[85%] flex-wrap items-center gap-x-2 gap-y-1.5 rounded-md border border-border/70 bg-muted/40 px-2.5 py-1.5 text-[0.6875rem] leading-snug text-muted-foreground"
    >
      <p className="select-text">{text}</p>
    </div>
  );
}
