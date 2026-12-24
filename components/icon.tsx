type IconName = "overview" | "workspaces" | "agents" | "tasks" | "workflows" | "automations" | "deployments" | "executions" | "integrations" | "security" | "approvals" | "activity" | "arrow" | "plus" | "chevron" | "spark" | "clock" | "check" | "menu" | "close";

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const common = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true as const };
  const paths: Record<IconName, React.ReactNode> = {
    overview: <><rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/></>,
    workspaces: <><path d="M3.5 9.5 12 4l8.5 5.5"/><path d="M5.5 9v10.5h13V9M9 19.5v-6h6v6"/></>,
    agents: <><circle cx="12" cy="12" r="8.5"/><circle cx="9" cy="10" r=".8" fill="currentColor"/><circle cx="15" cy="10" r=".8" fill="currentColor"/><path d="M8.5 14a4.2 4.2 0 0 0 7 0M12 3.5V2"/></>,
    tasks: <><rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8 12 2.5 2.5L16 9"/></>,
    workflows: <><rect x="3.5" y="4" width="6" height="5" rx="1.5"/><rect x="14.5" y="15" width="6" height="5" rx="1.5"/><circle cx="17.5" cy="6.5" r="3"/><path d="M9.5 6.5h2a3 3 0 0 1 3 3v3a3 3 0 0 0 3 3M6.5 9v8h8"/></>,
    automations: <><path d="M7 7h10a4 4 0 0 1 0 8h-1"/><path d="m16 12-3 3 3 3"/><path d="M17 17H7a4 4 0 0 1 0-8h1"/><path d="m8 12 3-3-3-3"/></>,
    deployments: <><path d="M12 20V10"/><path d="M8 14l4-4 4 4"/><path d="M5 20h14"/><path d="M7 7.5A5 5 0 0 1 16.7 6 4 4 0 1 1 17 14"/></>,
    executions: <><circle cx="12" cy="12" r="8.5"/><path d="m10 8.5 6 3.5-6 3.5z" fill="currentColor" stroke="none"/><path d="M12 3.5v-1M20.5 12h1M12 21.5v-1M2.5 12h1"/></>,
    integrations: <><path d="M8 8V5a2 2 0 0 1 4 0v3M16 16v3a2 2 0 0 1-4 0v-3M8 16H5a2 2 0 0 1 0-4h3m8-4h3a2 2 0 0 1 0 4h-3"/><rect x="8" y="8" width="8" height="8" rx="2"/></>,
    security: <><path d="M12 3 19 6v5.2c0 4.6-3 7.7-7 9.8-4-2.1-7-5.2-7-9.8V6l7-3Z"/><path d="m9 12 2 2 4-4"/></>,
    approvals: <><circle cx="12" cy="12" r="8.5"/><path d="m8.5 12.3 2.3 2.3 4.8-5"/></>,
    activity: <><path d="M3.5 12h4l2.2-6 4.5 12 2.2-6h4"/></>,
    arrow: <><path d="M5 12h14M13 6l6 6-6 6"/></>,
    plus: <><path d="M12 5v14M5 12h14"/></>,
    chevron: <path d="m7 10 5 5 5-5"/>,
    spark: <><path d="m12 3 1.6 6.4L20 11l-6.4 1.6L12 19l-1.6-6.4L4 11l6.4-1.6L12 3Z"/><path d="m19 16 .7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7L19 16Z"/></>,
    clock: <><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/></>,
    check: <path d="m5 12 4.5 4.5L19 7"/>,
    menu: <><path d="M4 7h16M4 12h16M4 17h16"/></>,
    close: <><path d="m6 6 12 12M18 6 6 18"/></>,
  };
  return <svg {...common}>{paths[name]}</svg>;
}
