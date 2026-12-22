"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

import { EXPRESS_STOPPED_PARAM, expressStoppedMessage } from "@/lib/express-stopped";

/** Says why Shop Pay came back to this page instead of opening checkout. */
export const ExpressStoppedNotice = () => {
  const message = expressStoppedMessage(useSearchParams().get(EXPRESS_STOPPED_PARAM));
  const ref = useRef<HTMLParagraphElement>(null);

  // An alert already in the page when it loads often isn't announced.
  useEffect(() => {
    if (message) ref.current?.focus();
  }, [message]);

  return message ? (
    <p
      ref={ref}
      role="alert"
      tabIndex={-1}
      className="mx-auto mt-4 w-full max-w-5xl px-4 text-sm text-danger"
    >
      {message}
    </p>
  ) : null;
};
