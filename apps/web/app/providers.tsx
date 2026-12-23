"use client";

import * as Tooltip from "@radix-ui/react-tooltip";
import { Toaster } from "sonner";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <Tooltip.Provider delayDuration={400} skipDelayDuration={300}>
      {children}
      <Toaster position="bottom-center" closeButton />
    </Tooltip.Provider>
  );
}
