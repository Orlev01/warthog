"use client";

import * as React from "react";

import { SESSION_EXPIRED_COPY } from "@/client/auth/session-expired";
import { withReturnPath } from "@/server/auth/return-path";
import { ButtonLink } from "./button-link";
import { Notice } from "./notice";

export function SessionExpiredNotice({ returnTo }: { returnTo?: string }): React.ReactElement {
  const [href, setHref] = React.useState(() => withReturnPath("/signin", returnTo));
  const linkRef = React.useRef<HTMLAnchorElement>(null);
  React.useEffect(() => {
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    setHref(withReturnPath("/signin", returnTo ?? current));
    // The expired form's controls have gone away; keep keyboard users at the next step.
    linkRef.current?.focus();
  }, [returnTo]);
  return (
    <Notice tone="error">
      <div className="flex flex-col items-start gap-3">
        <p>{SESSION_EXPIRED_COPY}</p>
        <ButtonLink ref={linkRef} href={href} variant="primary">Sign in again</ButtonLink>
      </div>
    </Notice>
  );
}
