"use client";

import * as React from "react";
import {
  Textarea as WensityTextarea,
  type TextareaProps as WensityTextareaProps,
} from "@/components/wensity/text-area";
import { cn } from "@/components/utils";

export type TextareaProps = WensityTextareaProps;

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ textareaClassName, ...props }, ref) => (
    <WensityTextarea
      ref={ref}
      textareaClassName={cn("text-base", textareaClassName)}
      {...props}
    />
  ),
);
Textarea.displayName = "Textarea";
