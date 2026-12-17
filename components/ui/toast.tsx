"use client";

import type { ReactNode } from "react";
import {
  ToastList,
  ToastProvider as WensityToastProvider,
} from "@/components/wensity/toast";

export {
  useToastManager,
  createToastManager,
  Toast,
  ToastViewport,
} from "@/components/wensity/toast";
export type {
  ToastVariant,
  ToastPlacement,
  ToastProps,
  ToastData,
} from "@/components/wensity/toast";

/** App toast host: Wensity provider plus the queue rendered top-center so it never covers the mobile tab bar. */
export function ToastProvider({ children }: { children: ReactNode }) {
  return (
    <WensityToastProvider>
      <ToastList placement="top-center" />
      {children}
    </WensityToastProvider>
  );
}
