"use client";

import * as React from "react";
import {
  Button as WensityButton,
  type ButtonProps as WensityButtonProps,
} from "@/components/wensity/button";
import { cn } from "@/components/utils";

export type ButtonVariant = "primary" | "soft" | "ghost" | "destructive";

export interface ButtonProps extends Omit<WensityButtonProps, "variant"> {
  variant?: ButtonVariant;
}

const variantMap: Record<
  ButtonVariant,
  { primitive: WensityButtonProps["variant"]; className?: string; style?: React.CSSProperties }
> = {
  primary: {
    primitive: "default",
    // Solid mint with ink text at rest; hover darkens to primary-ink, so text flips to white (AA in both states).
    className: "font-semibold hover:text-white",
  },
  soft: {
    primitive: "secondary",
    className:
      "font-medium text-primary-ink hover:[--surface-face:var(--mint-100)]",
    style: { "--surface-face": "var(--surface-2)" } as React.CSSProperties,
  },
  ghost: {
    primitive: "ghost",
    className: "text-ink hover:text-primary-ink",
  },
  destructive: {
    primitive: "destructive",
  },
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = "primary", size = "md", className, style, ...props }, ref) => {
    const mapped = variantMap[variant];
    return (
      <WensityButton
        ref={ref}
        variant={mapped.primitive}
        size={size}
        className={cn(
          "active:scale-[0.97] motion-reduce:active:scale-100",
          size !== "icon" && "min-h-11",
          mapped.className,
          className,
        )}
        style={{ ...mapped.style, ...style }}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";
