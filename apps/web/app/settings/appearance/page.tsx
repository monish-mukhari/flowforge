"use client";

import { useEffect, useState } from "react";
import { PageHeader } from "../../../components/PageHeader";
import { Icon } from "../../../components/Icon";
import {
  APPEARANCE_UPDATED_EVENT,
  setAppearance,
} from "../../../lib/appearance";

export default function AppearanceSettingsPage() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const update = () =>
      setDark(document.documentElement.classList.contains("dark"));
    update();
    window.addEventListener(APPEARANCE_UPDATED_EVENT, update);
    return () => window.removeEventListener(APPEARANCE_UPDATED_EVENT, update);
  }, []);
  return (
    <main className="workspace-page">
      <PageHeader title="Appearance" />
      <p className="mt-2 text-sm text-secondary">
        Choose how FlowForge looks in this browser.
      </p>
      <section className="card mt-6 max-w-3xl p-5 sm:p-7">
        <fieldset>
          <legend className="text-lg font-medium">Theme</legend>
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            {([false, true] as const).map((value) => (
              <label
                key={String(value)}
                className={`flex cursor-pointer items-center gap-4 rounded border p-5 transition ${dark === value ? "border-accent bg-accent-soft" : "border-border-strong bg-surface hover:bg-surface-muted"}`}
              >
                <input
                  type="radio"
                  name="appearance"
                  value={value ? "dark" : "light"}
                  checked={dark === value}
                  onChange={() => setAppearance(value)}
                  className="h-4 w-4"
                />
                <Icon
                  name={value ? "moon" : "sun"}
                  size={24}
                  className="text-secondary"
                />
                <span className="text-sm font-medium">
                  {value ? "Dark" : "Light"}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        <p className="mt-5 text-xs text-subtle">
          Changes are saved automatically for this browser.
        </p>
      </section>
    </main>
  );
}
