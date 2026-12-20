"use client";

import { useActionState } from "react";
import { cancelBookingReminderAction } from "@/app/admin/flight-itineraries/actions";

/** Cancels one scheduled reminder. The same action the booking record uses. */
export default function CancelReminderButton({ id }: { id: string }) {
  const [state, action, pending] = useActionState(cancelBookingReminderAction, null);
  return (
    <form action={action} className="inline-flex items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <button
        type="submit"
        disabled={pending}
        className="inline-flex min-h-11 items-center text-sm font-semibold text-[var(--navy)] underline decoration-[var(--gold)] underline-offset-4 disabled:opacity-60"
      >
        {pending ? "Canceling" : "Cancel"}
      </button>
      {state?.message ? <span className="text-xs text-stone-500">{state.message}</span> : null}
    </form>
  );
}
