"use client";

import * as React from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";

export const Dialog = DialogPrimitive.Root;
export const DialogClose = DialogPrimitive.Close;
export const DialogTitle = DialogPrimitive.Title;

export function DialogContent({ children, labelledBy, portal = false }: { children: React.ReactNode; labelledBy: string; portal?: boolean }) {
  const overlay = <DialogPrimitive.Overlay className="sheet-backdrop" />;
  const content = <DialogPrimitive.Content className="bottom-sheet" aria-labelledby={labelledBy} aria-describedby={undefined}>{children}</DialogPrimitive.Content>;
  return portal ? <DialogPrimitive.Portal>{overlay}{content}</DialogPrimitive.Portal> : <>{overlay}{content}</>;
}
