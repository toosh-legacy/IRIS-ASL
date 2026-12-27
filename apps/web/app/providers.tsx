"use client";

import { useEffect } from "react";
import { Toaster } from "sonner";
import { keepFocus } from "@/components/ui/keep-focus";

export function Providers({ children }: { children: React.ReactNode }) {
  useEffect(keepFocus, []);
  return (
    <>
      {children}
      <Toaster position="bottom-center" closeButton />
    </>
  );
}
