"use client";

import * as React from "react";
import {
  Input as WensityInput,
  type InputProps as WensityInputProps,
} from "@/components/wensity/input";
import { cn } from "@/components/utils";

export type InputProps = WensityInputProps;

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ containerClassName, inputClassName, ...props }, ref) => (
    <WensityInput
      ref={ref}
      containerClassName={cn("min-h-11", containerClassName)}
      inputClassName={cn("text-base", inputClassName)}
      {...props}
    />
  ),
);
Input.displayName = "Input";
