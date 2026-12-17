"use client";

import * as React from "react";
import {
  Badge as WensityBadge,
  type BadgeProps as WensityBadgeProps,
} from "@/components/wensity/badge";

export type BadgeTone = "neutral" | "mint" | "due" | "danger" | "success";

export interface BadgeProps extends Omit<WensityBadgeProps, "variant"> {
  tone?: BadgeTone;
}

const toneMap: Record<BadgeTone, WensityBadgeProps["variant"]> = {
  neutral: "neutral",
  mint: "success",
  due: "warning",
  danger: "danger",
  success: "success",
};

export const Badge = React.forwardRef<HTMLElement, BadgeProps>(
  ({ tone = "neutral", ...props }, ref) => (
    <WensityBadge ref={ref} variant={toneMap[tone]} radius="pill" {...props} />
  ),
);
Badge.displayName = "Badge";
