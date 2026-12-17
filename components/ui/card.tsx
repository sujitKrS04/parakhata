"use client";

import * as React from "react";
import {
  Card as WensityCard,
  type CardProps as WensityCardProps,
} from "@/components/wensity/card";
import { cn } from "@/components/utils";

export type CardProps = WensityCardProps;

export const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className, ...props }, ref) => (
    <WensityCard
      ref={ref}
      className={cn("rounded-card border border-line bg-surface shadow-card", className)}
      {...props}
    />
  ),
);
Card.displayName = "Card";

export {
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/wensity/card";
