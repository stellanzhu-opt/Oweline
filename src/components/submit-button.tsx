"use client";

import type { ComponentProps } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui";

type ButtonProps = ComponentProps<typeof Button>;

export function SubmitButton({
  children,
  pendingText,
  confirmMessage,
  onClick,
  disabled,
  ...props
}: ButtonProps & {
  pendingText?: string;
  confirmMessage?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <Button
      {...props}
      type="submit"
      disabled={pending || disabled}
      onClick={(event) => {
        if (confirmMessage && !window.confirm(confirmMessage)) {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
    >
      {pending ? (pendingText ?? "Processing…") : children}
    </Button>
  );
}
