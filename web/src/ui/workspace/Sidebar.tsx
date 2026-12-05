"use client";

import { Check, ChevronDown, Clock, FileText, LayoutGrid, LogOut, MessageSquare, Settings } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import type { SidebarProps, WorkspacePath } from "../../workspace/contract";
import styles from "./Sidebar.module.css";

const companyLabelId = "kino-active-company-label";

const navigation = [
  { path: "/month-end-review", label: "Month-end review", Icon: LayoutGrid },
  { path: null, label: "Documents", Icon: FileText },
  { path: null, label: "Client request", Icon: MessageSquare },
  { path: null, label: "Activity", Icon: Clock },
  { path: "/company-setup", label: "Company setup", Icon: Settings },
] satisfies Array<{ path: WorkspacePath | null; label: string; Icon: typeof Settings }>;

function initials(name: string, words: number): string {
  return name.trim().split(/\s+/).slice(0, words)
    .map((word) => Array.from(word)[0] ?? "").join("").toUpperCase();
}

export function Sidebar({ snapshot, currentPath, select }: SidebarProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const pickerId = useId();
  const picker = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const active = snapshot.companies.find((company) => company.id === snapshot.selection.companyId);
  const results = snapshot.companies.filter((company) =>
    company.name.toLowerCase().includes(query.trim().toLowerCase()),
  );

  useEffect(() => {
    if (!open) return;

    search.current?.focus();
    function handleOutsidePointer(event: PointerEvent) {
      if (event.target instanceof Node && !picker.current?.contains(event.target)) {
        setOpen(false);
      }
    }

    document.addEventListener("pointerdown", handleOutsidePointer);
    return () => document.removeEventListener("pointerdown", handleOutsidePointer);
  }, [open]);

  function closeAndFocusTrigger() {
    setOpen(false);
    trigger.current?.focus();
  }

  return (
    <aside className={styles.sidebar}>
      <div className={styles.brand}>
        <span aria-hidden="true" className={styles.brandmark}>✳</span>
        <span>kino<span className={styles.brandPeriod}>.</span></span>
      </div>
      <div
        className={styles.picker}
        ref={picker}
        onBlur={(event) => {
          if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
            setOpen(false);
          }
        }}
        onKeyDown={(event) => {
          if (open && event.key === "Escape") {
            event.preventDefault();
            closeAndFocusTrigger();
          }
        }}
      >
        <button
          aria-controls={open ? pickerId : undefined}
          aria-describedby={companyLabelId}
          aria-expanded={open}
          aria-label="Switch company"
          className={styles.trigger}
          ref={trigger}
          type="button"
          onClick={() => {
            setQuery("");
            setOpen(!open);
          }}
        >
          <span aria-hidden="true" className={styles.monogram}>{initials(active?.name ?? "", 2)}</span>
          <span className={styles.companyLabel}>
            <strong id={companyLabelId}>{active?.name ?? "Choose a company"}</strong>
            <small>Client workspace</small>
          </span>
          <ChevronDown aria-hidden="true" size={14} />
        </button>
        {open && (
          <div className={styles.popover} id={pickerId}>
            <h2>Switch company</h2>
            <input
              aria-label="Find a company"
              className={styles.search}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Find a company"
              ref={search}
              type="search"
              value={query}
            />
            <div className={styles.options}>
              {results.map((company) => {
                const selected = company.id === active?.id;
                return (
                  <button
                    aria-pressed={selected}
                    className={styles.choice}
                    key={company.id}
                    onClick={() => {
                      closeAndFocusTrigger();
                      if (!selected) void select(company.id);
                    }}
                    type="button"
                  >
                    <span aria-hidden="true" className={styles.monogram}>{initials(company.name, 2)}</span>
                    <span>{company.name}</span>
                    {selected && <Check aria-hidden="true" size={18} className={styles.check} />}
                  </button>
                );
              })}
              {results.length === 0 && <p className={styles.empty} role="status">No companies found</p>}
            </div>
            <Link className={styles.manage} href="/company-setup" onClick={closeAndFocusTrigger}>
              <Settings aria-hidden="true" size={17} />
              Manage companies
            </Link>
          </div>
        )}
      </div>
      <nav aria-label="Workspace" className={styles.navigation}>
        <p className={styles.navLabel}>Workspace</p>
        {navigation.map(({ path, label, Icon }) => path ? (
          <Link aria-current={currentPath === path ? "page" : undefined} href={path} key={label}>
            <Icon aria-hidden="true" size={18} />
            {label}
          </Link>
        ) : (
          <button disabled key={label} type="button">
            <Icon aria-hidden="true" size={18} />
            {label}
          </button>
        ))}
      </nav>
      <div className={styles.footer}>
        <p className={styles.demo}>Synthetic demo data</p>
        <div className={styles.identity}>
          <span aria-hidden="true" className={styles.avatar}>{initials(snapshot.accountant.displayName, 1)}</span>
          <span className={styles.accountName}>
            <strong>{snapshot.accountant.displayName}</strong>
            <small>Accountant</small>
          </span>
          <form action="/api/auth/logout" method="post">
            <button aria-label="Sign out" title="Sign out" className={styles.logout} type="submit">
              <LogOut aria-hidden="true" size={16} />
            </button>
          </form>
        </div>
      </div>
    </aside>
  );
}
