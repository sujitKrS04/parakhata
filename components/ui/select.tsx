"use client";

import {
  Select as WensitySelect,
  type SelectProps as WensitySelectProps,
} from "@/components/wensity/select";
import { cn } from "@/components/utils";

export type { SelectOption, SelectGroup, SelectSize, SelectVariant } from "@/components/wensity/select";
export type SelectProps = WensitySelectProps;

export function Select({ triggerClassName, ...props }: SelectProps) {
  return (
    <WensitySelect
      triggerClassName={cn("min-h-11", triggerClassName)}
      {...props}
    />
  );
}
