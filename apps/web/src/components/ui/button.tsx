"use client";

import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";
import type * as React from "react";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "[&_svg]:-mx-0.5 relative inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-md font-bold tracking-wide text-base outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none sm:text-sm pointer-coarse:after:absolute pointer-coarse:after:size-full pointer-coarse:after:min-h-11 pointer-coarse:after:min-w-11 [&_svg:not([class*='size-'])]:size-4.5 sm:[&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    defaultVariants: {
      size: "default",
      variant: "default",
    },
    variants: {
      size: {
        default: "h-10 px-4 sm:h-9",
        icon: "size-10 sm:size-9",
        "icon-lg": "size-11 sm:size-10",
        "icon-sm": "size-9 sm:size-8",
        "icon-xl":
          "size-12 sm:size-11 [&_svg:not([class*='size-'])]:size-5 sm:[&_svg:not([class*='size-'])]:size-4.5",
        "icon-xs":
          "size-7 rounded sm:size-6 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-11 px-5 text-lg sm:h-10 sm:text-base",
        sm: "h-8 gap-1.5 px-3 text-sm sm:h-8",
        xl: "h-13 px-7 text-xl sm:h-12 sm:text-lg [&_svg:not([class*='size-'])]:size-5",
        xs: "h-7 gap-1 rounded px-2 text-sm sm:h-6 sm:text-xs [&_svg:not([class*='size-'])]:size-3.5",
      },
      variant: {
        // Lacquered oxblood key: the house "do this" button.
        default: "key",
        destructive: "key [--face:#a3261c] [--edge:#560f0a]",
        "destructive-outline": "key key-ivory text-destructive-foreground",
        ghost:
          "text-foreground hover:bg-black/5 active:bg-black/10 data-pressed:bg-black/10",
        link: "text-primary underline-offset-4 [:hover,[data-pressed]]:underline",
        outline: "key key-ivory",
        secondary: "key key-walnut",
        felt: "key key-felt",
        brass: "key key-brass",
      },
    },
  },
);

interface ButtonProps extends useRender.ComponentProps<"button"> {
  variant?: VariantProps<typeof buttonVariants>["variant"];
  size?: VariantProps<typeof buttonVariants>["size"];
}

function Button({ className, variant, size, render, ...props }: ButtonProps) {
  const typeValue: React.ButtonHTMLAttributes<HTMLButtonElement>["type"] =
    render ? undefined : "button";

  const defaultProps = {
    className: cn(buttonVariants({ className, size, variant })),
    "data-slot": "button",
    type: typeValue,
  };

  return useRender({
    defaultTagName: "button",
    props: mergeProps<"button">(defaultProps, props),
    render,
  });
}

export { Button, buttonVariants };
