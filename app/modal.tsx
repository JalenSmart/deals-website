"use client";
import { useRef, type ReactNode } from "react";
import { Dialog, DialogContent, DialogTitle } from "../components/ui/dialog";

export default function Modal({ title, className, onClose, children }: { title: string; className: string; onClose: () => void; children: ReactNode }) {
  const opener = useRef<HTMLElement | null>(typeof document === "undefined" ? null : document.activeElement as HTMLElement);
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}>
    <DialogContent className={`dialog-surface ${className}`} showCloseButton={false} aria-describedby={undefined}
      onCloseAutoFocus={event => { event.preventDefault(); if (opener.current?.isConnected) opener.current.focus(); }}>
      <DialogTitle className="sr-only">{title}</DialogTitle>
      {children}
    </DialogContent>
  </Dialog>;
}
