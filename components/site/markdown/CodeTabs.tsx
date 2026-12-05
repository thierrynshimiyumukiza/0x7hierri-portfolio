"use client";

import React, { useEffect, useId, useRef, useState } from "react";

type CodeTabsProps = {
  labels: string[];
  children: React.ReactNode;
};

const PREFERENCE_KEY = "code-tab-preference";
const PREFERENCE_EVENT = "code-tab-preference";

function readPreference(): string {
  try {
    return window.localStorage.getItem(PREFERENCE_KEY) ?? "";
  } catch {
    return "";
  }
}

/**
 * Groups consecutive fences written as ```python tab="Python" into one block
 * with tabs. Picking a label (say "Python") switches every group on the page
 * that has it, and the choice is remembered for the next article.
 */
export default function CodeTabs({ labels, children }: CodeTabsProps) {
  const panels = React.Children.toArray(children).filter(React.isValidElement);
  const [active, setActive] = useState(0);
  const baseId = useId();
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    const apply = (label: string) => {
      const index = labels.findIndex((item) => item.toLowerCase() === label.toLowerCase());
      if (index >= 0) setActive(index);
    };

    apply(readPreference());
    const onPreference = (event: Event) => apply((event as CustomEvent<string>).detail);
    window.addEventListener(PREFERENCE_EVENT, onPreference);
    return () => window.removeEventListener(PREFERENCE_EVENT, onPreference);
  }, [labels]);

  function choose(index: number, focus = false) {
    setActive(index);
    const label = labels[index] ?? "";
    try {
      window.localStorage.setItem(PREFERENCE_KEY, label);
    } catch {
      // Remembering the choice is optional.
    }
    window.dispatchEvent(new CustomEvent(PREFERENCE_EVENT, { detail: label }));
    if (focus) tabRefs.current[index]?.focus();
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    const count = labels.length;
    if (event.key === "ArrowRight") choose((index + 1) % count, true);
    else if (event.key === "ArrowLeft") choose((index - 1 + count) % count, true);
    else if (event.key === "Home") choose(0, true);
    else if (event.key === "End") choose(count - 1, true);
    else return;
    event.preventDefault();
  }

  return (
    <div className="code-tabs">
      <div className="code-tabs-list" role="tablist" aria-label="Code examples">
        {labels.map((label, index) => (
          <button
            key={`${label}-${index}`}
            ref={(element) => {
              tabRefs.current[index] = element;
            }}
            type="button"
            role="tab"
            id={`${baseId}-tab-${index}`}
            aria-selected={active === index}
            aria-controls={`${baseId}-panel-${index}`}
            tabIndex={active === index ? 0 : -1}
            className="code-tabs-tab"
            data-active={active === index ? "true" : "false"}
            onClick={() => choose(index)}
            onKeyDown={(event) => onKeyDown(event, index)}
          >
            {label}
          </button>
        ))}
      </div>

      {panels.map((panel, index) => (
        <div
          key={index}
          role="tabpanel"
          id={`${baseId}-panel-${index}`}
          aria-labelledby={`${baseId}-tab-${index}`}
          hidden={active !== index}
          className="code-tabs-panel"
        >
          {panel}
        </div>
      ))}
    </div>
  );
}
