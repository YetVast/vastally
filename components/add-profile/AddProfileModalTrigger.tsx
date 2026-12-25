"use client";

import { useState } from "react";
import Link from "next/link";
import { AddProfileModal } from "./AddProfileModal";

interface AddProfileModalTriggerProps {
  href: string;
  apiBasePath: string;
  unitBasePath: string;
  className?: string;
  style?: React.CSSProperties;
  isPrivateMode?: boolean;
  children: React.ReactNode;
}

export function AddProfileModalTrigger({
  href,
  apiBasePath,
  unitBasePath,
  className,
  style,
  isPrivateMode = false,
  children,
}: AddProfileModalTriggerProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Link
        href={href}
        className={className}
        style={style}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
            return;
          }
          e.preventDefault();
          setOpen(true);
        }}
      >
        {children}
      </Link>
      <AddProfileModal
        open={open}
        onClose={() => setOpen(false)}
        apiBasePath={apiBasePath}
        unitBasePath={unitBasePath}
        addProfileHref={href}
        isPrivateMode={isPrivateMode}
      />
    </>
  );
}
