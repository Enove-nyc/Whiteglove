"use client";

import { useSyncExternalStore } from "react";
import InvitationJoin from "@/components/InvitationJoin";
import PersonalCodeClaim from "@/components/identity/PersonalCodeClaim";
import AppCodeEntry from "@/components/companion/AppCodeEntry";

const noSubscription = () => () => {};

/** /join#invite=… is an account invitation (as before); /join#c=CODE is a personal code link. */
export default function JoinEntry({ codesOn }: { codesOn: boolean }) {
  const kind = useSyncExternalStore(noSubscription,
    () => (codesOn && /(^|[#&])c=/.test(window.location.hash) ? "code" : /(^|[#&])invite=/.test(window.location.hash) ? "invite" : "empty"),
    () => "loading");
  if (kind === "loading") return null;
  return kind === "code" ? <PersonalCodeClaim fromHash autoSubmit /> : kind === "invite" ? <InvitationJoin /> : <AppCodeEntry personalCodes={codesOn} />;
}
