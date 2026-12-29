"use client";

import { useState } from "react";
import PasswordVisibilityButton from "@/components/PasswordVisibilityButton";

export default function BookingPasswordInput({ autoComplete = "current-password", minLength }: {
  autoComplete?: "current-password" | "new-password";
  minLength?: number;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input id="booking-password" name="password" type={visible ? "text" : "password"}
        autoComplete={autoComplete} minLength={minLength} maxLength={128} required
        className="w-full rounded border border-stone-400 px-3 py-2 pe-12" />
      <PasswordVisibilityButton visible={visible} onToggle={() => setVisible(!visible)} controls="booking-password" />
    </div>
  );
}
