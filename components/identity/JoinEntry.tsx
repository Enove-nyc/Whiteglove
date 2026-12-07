"use client";

import { useEffect, useState } from "react";
import InvitationJoin from "@/components/InvitationJoin";
import PersonalCodeClaim from "@/components/identity/PersonalCodeClaim";

/** /join#invite=… is an account invitation (as before); /join#c=CODE is a personal code link. */
export default function JoinEntry({ codesOn }: { codesOn: boolean }) {
  const [kind, setKind] = useState<"loading" | "code" | "invite">("loading");
  useEffect(() => { setKind(codesOn && /(^|[#&])c=/.test(window.location.hash) ? "code" : "invite"); }, [codesOn]);
  if (kind === "loading") return null;
  return kind === "code" ? <PersonalCodeClaim fromHash autoSubmit /> : <InvitationJoin />;
}
