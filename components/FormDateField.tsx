"use client";

import { useEffect, useRef, useState } from "react";
import DateField from "@/components/DateField";

/**
 * A date field for a form that is submitted, not read from React state.
 *
 * The admin's editors post a FormData to a server action, so their fields are
 * uncontrolled — `name` and `defaultValue`, no onChange. DateField is
 * controlled, so those screens were still using a bare `input type="date"`:
 * the browser's own box, in its own type, next to fields wearing the site's.
 *
 * This holds the value for it. Nothing else.
 */
export default function FormDateField({
  name,
  defaultValue = "",
  className = "",
  ariaLabel,
  id,
  min,
  max,
  required,
}: {
  name: string;
  defaultValue?: string | null;
  className?: string;
  ariaLabel?: string;
  id?: string;
  min?: string;
  max?: string;
  required?: boolean;
}) {
  const [value, setValue] = useState(defaultValue ?? "");
  const box = useRef<HTMLDivElement>(null);
  const [floor, setFloor] = useState(min);
  useEffect(() => {
    if (defaultValue) return;
    if (name !== "in" && name !== "out") return;
    const form = box.current?.closest("form");
    if (!form || form.getAttribute("action") !== "/hotels") return;
    const now = new Date();
    if (now.getHours() >= 4) return;
    const night = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (name === "in" ? 1 : 0));
    const iso = night.getFullYear() + "-" + String(night.getMonth() + 1).padStart(2, "0") + "-" + String(night.getDate()).padStart(2, "0");
    setValue((current) => current || iso);
    if (name === "in") setFloor(iso);
  }, [defaultValue, name]);
  return (
    <div ref={box}>
    <DateField
      name={name}
      id={id}
      value={value}
      onChange={setValue}
      className={className}
      ariaLabel={ariaLabel}
      min={floor}
      max={max}
      required={required}
    />
    </div>
  );
}
