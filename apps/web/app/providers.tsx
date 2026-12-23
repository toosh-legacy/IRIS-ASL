"use client";

import * as Tooltip from "@radix-ui/react-tooltip";
import { useEffect } from "react";
import { Toaster } from "sonner";
import { keepFocus } from "@/components/ui/keep-focus";

export function Providers({ children }: { children: React.ReactNode }) {
  useEffect(keepFocus, []);
  return (
    <Tooltip.Provider delayDuration={400} skipDelayDuration={300}>
      {children}
      <Toaster position="bottom-center" closeButton />
    </Tooltip.Provider>
  );
}
